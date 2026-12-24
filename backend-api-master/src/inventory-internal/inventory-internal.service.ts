import { HttpStatus, Injectable, Logger } from "@nestjs/common";
import type { Readable } from "node:stream";
import { partnerException } from "../common/errors";
import { CURRENCY_OPTIONS_LIMIT } from "../currency/currency-directory";
import { isPrismaUnavailable, WRITE_TX } from "../common/persistence";
import { prisma } from "../database/prisma-client";
import { plainDocCode, resolveExternalNumbering } from "../document-setup/document-numbering";
import { Prisma } from "../generated/prisma/client";
import { activeLocationOptions } from "../location-master/location-master.service";
import { stoneLineOptions } from "../quotation/quotation.service";
import { createPhotoStore, sizeGuard, PHOTO_MAX_BYTES } from "../quotation/quotation-photo.storage";
import { LINE_PHOTO_DOCUMENTS } from "../trade-document/line-photos";
import { MEMO_RECEIVE_PHOTO_FILE_SOURCE, PURCHASE_ORDER_PHOTO_FILE_SOURCE } from "../trade-document/memo-photo-ref";
// Through memo-out.service (as memo-out-return): importing customer-stock-document first closes the
// customer-stock-document → memo-stock → memo-receive → memo-out-return → memo-out cycle before the class exists.
import { customerDocumentOptions } from "../trade-document/memo-out.service";
import { allocationException, applyAllocation, unpackResult, type AllocationResult } from "./allocation";
import { issueForDocument, type StockIdIssueResult } from "./stock-id-issue";
import type {
  StockIdIssuePutInput, StockIdIssueType,
  AllocationPutInput, LineBatchInput, LoadableSearchInput, MasterDataResolveInput, NumberingResolveInput, ReceivablePrepareQuery, ReceivableReferenceQuery,
  SaleConsumptionPutInput, SalePrepareInput, SaleReferenceQuery,
  SaleReserveLineSearchInput, VendorsQuery,
} from "./inventory-internal.schemas";
import { lineBatch, loadableVendors, searchLoadableLines } from "./purchase-lines";
import { applyConsumption, consumptionException, unpackAllocations, unpackCaps, type ConsumptionResult } from "./sale-consumption";
import { prepareSale, searchSaleMemoOutLines, searchSaleReserveLines } from "./sale-reads";
import { activeBankAccounts, PAYMENT_ACCOUNT_SELECT, toPaymentOption } from "../company-profile/bank-accounts";

const PURCHASE_PHOTO = LINE_PHOTO_DOCUMENTS.purchase;
/** receivable SA-RC-22 / SQ-RC-07: the customer list of the Receivable page is bounded like the other customer pickers. */
export const RECEIVABLE_CUSTOMERS_MAX = 1_000;
const RECEIVABLE_CUSTOMER_SELECT = { id: true, code: true, name: true, active: true } as const;

/**
 * The master side of Load to Stock (load-to-stock SA rev 1, ADR-0052, BE-LS-004/013): read paths for the inventory
 * service and the idempotent allocation. Master never calls inventory. Logs carry ids and counts only.
 */
@Injectable()
export class InventoryInternalService {
  private readonly logger = new Logger("InventoryInternal");
  /** Stock ID clock (read after the Stock ID lock); replaced in tests only. */
  clock: () => Date = () => new Date();
  private readonly photos = createPhotoStore(PURCHASE_PHOTO.module);

  /** Company currency, stone options as Purchase, and active Location Master names (ADR-0053 D3), ≤ 500. */
  async reference() {
    return this.read("reference", async () => {
      const [company, stone, options] = await Promise.all([
        prisma.companyProfile.findUnique({ where: { id: 1 }, select: { currencyCode: true } }),
        stoneLineOptions(),
        activeLocationOptions(),
      ]);
      // ADR-0068 Phase 2: `locationOptions` (id + name) lets inventory resolve a user's location ids to names.
      return { companyCurrency: company?.currencyCode ?? null, stone, locations: options.items.map((item) => item.name), locationOptions: options.items };
    });
  }

  /**
   * stock-value SA rev 2 D-R2-1 (BE-SV-201): the Setup > Currency Selling Rates for Stock Value's Price list conversion. Two
   * statements (company profile, currency), no join; the company currency and currencies without a selling rate are omitted;
   * active flag ignored (a stock already carries its currency); ordered by code, <= CURRENCY_OPTIONS_LIMIT rows.
   */
  currencyRates() {
    return this.read("currency_rates", async () => {
      const [company, rows] = await Promise.all([
        prisma.companyProfile.findUnique({ where: { id: 1 }, select: { currencyCode: true } }),
        prisma.currency.findMany({ select: { code: true, sellingRate: true }, orderBy: { code: "asc" }, take: CURRENCY_OPTIONS_LIMIT }),
      ]);
      const companyCurrency = company?.currencyCode ?? null;
      return {
        companyCurrency,
        items: rows.filter((row) => row.sellingRate !== null && row.code !== companyCurrency).map((row) => ({ code: row.code, sellingRate: row.sellingRate!.toFixed(4) })),
      };
    });
  }

  vendors(query: VendorsQuery) {
    return this.read("vendors", () => loadableVendors(query));
  }

  search(input: LoadableSearchInput) {
    return this.read("search", () => searchLoadableLines(input));
  }

  batch(input: LineBatchInput) {
    return this.read("batch", () => lineBatch(input));
  }

  /**
   * ADR-0052 D11: one query per kind. Stone codes by id (with `active`); location names matched to ACTIVE Location
   * Master rows case-insensitively, answering master's spelling; unmatched inputs are absent.
   */
  async resolveMasterData(input: MasterDataResolveInput) {
    return this.read("master_data", async () => {
      const ids = [...new Set(input.stoneCodeIds)];
      const names = [...new Set(input.locationNames)];
      const [stoneCodes, locations] = await Promise.all([
        ids.length === 0 ? Promise.resolve([]) : prisma.$queryRaw<{ id: string; code: string; active: boolean }[]>(Prisma.sql`
          SELECT "id", "code", "active" FROM "stone"."stone_code" WHERE "id" = ANY(${ids}::uuid[]) ORDER BY "id"`),
        names.length === 0 ? Promise.resolve([]) : prisma.$queryRaw<{ input: string; name: string }[]>(Prisma.sql`
          SELECT i."input", l."name" FROM unnest(${names}::text[]) AS i("input")
          JOIN "partner"."location" l ON lower(l."name") = lower(i."input") AND l."active"
          ORDER BY i."input"`),
      ]);
      return { stoneCodes, locations };
    });
  }

  /** ADR-0052 D10: the Document Setup row in effect; `markUsed` sets `external_used_at` once (idempotent). */
  async resolveNumbering(input: NumberingResolveInput) {
    return this.read("numbering", async () => {
      const row = await resolveExternalNumbering(prisma, input.transactionKey, new Date(`${input.docDate}T00:00:00Z`), input.markUsed);
      // Owner 2026-12-11: `code` prefixes a plain number when no row is in effect (e.g. LS1).
      const code = await plainDocCode(prisma, input.transactionKey);
      return { numbering: row ? { id: row.id, prefix: row.prefix, separator: row.separator, startNo: row.startNo } : null, code };
    });
  }

  /** ADR-0052 D4: one WRITE_TX (4 s, below inventory's 5 s client timeout). */
  async putAllocation(loadId: string, input: AllocationPutInput, actorId: string | null): Promise<AllocationResult> {
    try {
      const result = await prisma.$transaction((tx) => applyAllocation(tx, loadId, input, actorId, this.clock), WRITE_TX);
      this.logger.log({ event: result.replayed ? "load_allocation.replayed" : "load_allocation.applied", loadId, revision: result.revision, lineCount: input.lines.length, stockIdCount: result.stockIds.length });
      return result;
    } catch (error) {
      throw this.mapError(error, "allocation");
    }
  }

  async getAllocation(loadId: string) {
    return this.read("allocation_get", async () => {
      const header = await prisma.loadAllocation.findUnique({
        where: { loadDocumentId: loadId },
        select: { appliedRevision: true, result: true, lines: { orderBy: { purchaseLineId: "asc" }, select: { purchaseLineId: true, pcs: true, weightCt: true } } },
      });
      if (!header) throw allocationException("LOAD_ALLOCATION_NOT_FOUND", HttpStatus.NOT_FOUND);
      return {
        revision: header.appliedRevision,
        lines: header.lines.map((line) => ({ purchaseLineId: line.purchaseLineId, pcs: line.pcs, weightCt: line.weightCt.toFixed(3) })),
        stockIds: unpackResult(header.result).stockIds,
      };
    });
  }

  /** ADR-0060 D6: Stock IDs for one revision of an inventory document, idempotent; one WRITE_TX (below inventory's 5 s timeout). */
  async issueStockIds(documentType: StockIdIssueType, documentId: string, input: StockIdIssuePutInput, actorId: string | null): Promise<StockIdIssueResult> {
    try {
      const result = await prisma.$transaction((tx) => issueForDocument(tx, documentType, documentId, input, actorId, this.clock), WRITE_TX);
      this.logger.log({ event: result.replayed ? "stock_id_issue.replayed" : "stock_id_issue.issued", documentType, documentId, revision: result.revision, count: result.stockIds.length });
      return result;
    } catch (error) {
      throw this.mapError(error, "stock_id_issue");
    }
  }

  // ---------- sale SA rev 1 / ADR-0054 (BE-SL-002) ----------

  /** Options of the Sale page: the `quotation.options` shape for Document Setup key `sale`. */
  saleReference(query: SaleReferenceQuery) {
    return this.read("sale_reference", () => customerDocumentOptions("sale", query.includeCustomerId));
  }

  /** From Reserve picker page (one keyset query, no count). */
  saleReserveLines(input: SaleReserveLineSearchInput) {
    return this.read("sale_reserve_lines", () => searchSaleReserveLines(input));
  }

  /** sale SA rev 2: From Memo Out picker page (one keyset query, no count, no cost / vendor fields). */
  saleMemoOutLines(input: SaleReserveLineSearchInput) {
    return this.read("sale_memo_out_lines", () => searchSaleMemoOutLines(input));
  }

  /** Save / Submit / detail validation reads (≤ 5 queries, no lock). */
  salePrepare(input: SalePrepareInput) {
    return this.read("sale_prepare", () => prepareSale(input));
  }

  /** ADR-0054 D6: one WRITE_TX (4 s, below inventory's 5 s client timeout); no lock is held outside it. */
  async putSaleConsumption(saleId: string, input: SaleConsumptionPutInput, actorId: string | null): Promise<ConsumptionResult> {
    try {
      const result = await prisma.$transaction((tx) => applyConsumption(tx, saleId, input, actorId), WRITE_TX);
      this.logger.log({ event: result.replayed ? "sale_consumption.replayed" : "sale_consumption.applied", saleId, revision: result.revision, lineCount: input.lines.length });
      return result;
    } catch (error) {
      throw this.mapError(error, "sale_consumption");
    }
  }

  /** Recovery read of the applied revision and lines (set + caps of the last apply). */
  async getSaleConsumption(saleId: string) {
    return this.read("sale_consumption_get", async () => {
      const header = await prisma.saleConsumption.findUnique({
        where: { saleId },
        select: { revision: true, result: true },
      });
      if (!header) throw consumptionException("SALE_CONSUMPTION_NOT_FOUND", HttpStatus.NOT_FOUND);
      return { revision: header.revision, lines: unpackCaps(header.result), allocations: unpackAllocations(header.result) };
    });
  }

  // ---------- receivable SA rev 1 / ADR-0062 D9 (BE-RC-001) ----------

  /**
   * `GET receivable/reference`: active customers (≤ 1,000, name order, plus `includeCustomerId` even when inactive), the
   * Company Profile currency and whether Document Setup key `receivable` is configured. Three bounded queries, no lock.
   */
  receivableReference(query: ReceivableReferenceQuery) {
    return this.read("receivable_reference", async () => {
      const [customers, company, setup, accounts] = await Promise.all([
        prisma.customer.findMany({
          where: query.includeCustomerId ? { OR: [{ active: true }, { id: query.includeCustomerId }] } : { active: true },
          orderBy: [{ nameKey: "asc" }, { id: "asc" }],
          take: RECEIVABLE_CUSTOMERS_MAX,
          select: RECEIVABLE_CUSTOMER_SELECT,
        }),
        prisma.companyProfile.findUnique({ where: { id: 1 }, select: { currencyCode: true } }),
        prisma.documentSetup.findUnique({ where: { transactionKey: "receivable" }, select: { transactionKey: true } }),
        activeBankAccounts(prisma),
      ]);
      // company-bank-accounts SA-CBA-06: + the active company bank accounts (≤ 20, one more parallel indexed statement).
      return { customers, companyCurrency: company?.currencyCode ?? null, numbering: { configured: setup !== null }, bankAccounts: accounts.map(toPaymentOption) };
    });
  }

  /**
   * `GET receivable/prepare`: one customer (or null) + the company currency, read before an inventory save. Two queries;
   * company-bank-accounts SA-CBA-08: with `bankAccountId`, one more PK read → `bankAccount` (`active: false` when
   * soft-deleted; null when not requested or not found).
   */
  receivablePrepare(query: ReceivablePrepareQuery) {
    return this.read("receivable_prepare", async () => {
      const [customer, company, account] = await Promise.all([
        prisma.customer.findUnique({ where: { id: query.customerId }, select: RECEIVABLE_CUSTOMER_SELECT }),
        prisma.companyProfile.findUnique({ where: { id: 1 }, select: { currencyCode: true } }),
        query.bankAccountId
          ? prisma.companyBankAccount.findUnique({ where: { id: query.bankAccountId }, select: PAYMENT_ACCOUNT_SELECT })
          : Promise.resolve(null),
      ]);
      return {
        customer: customer ?? null,
        companyCurrency: company?.currencyCode ?? null,
        bankAccount: account ? { ...toPaymentOption(account), active: account.deletedAt === null } : null,
      };
    });
  }

  /** Photos of a line of an approved, live Purchase (≤ 5, in order); any other line → 404. One query. */
  async linePhotos(lineId: string) {
    return this.read("line_photos", async () => {
      const rows = await prisma.$queryRaw<{ line_id: string; file_id: string | null; position: number | null; content_type: string | null; size_bytes: bigint | null; sha256: string | null }[]>(Prisma.sql`
        SELECT l."id" AS "line_id", f."id" AS "file_id", ph."position", f."content_type", f."size_bytes", f."sha256"
        FROM "partner"."purchase_line" l
        JOIN "partner"."purchase" p ON p."id" = l."purchase_id" AND p."status" = 'APPROVED' AND p."deleted_at" IS NULL
        LEFT JOIN "partner"."purchase_line_photo" ph ON ph."line_id" = l."id"
        LEFT JOIN "partner"."stored_files" f ON f."id" = ph."file_id" AND f."status" = 'ready'
          AND f."source_type" IN (${PURCHASE_PHOTO.source}, ${MEMO_RECEIVE_PHOTO_FILE_SOURCE}, ${PURCHASE_ORDER_PHOTO_FILE_SOURCE})
        WHERE l."id" = ${lineId}::uuid
        ORDER BY ph."position"`);
      if (rows.length === 0) throw partnerException("NOT_FOUND", HttpStatus.NOT_FOUND);
      return {
        items: rows.filter((row) => row.file_id !== null).slice(0, 5).map((row) => ({
          fileId: row.file_id!, position: Number(row.position), contentType: row.content_type!, sizeBytes: Number(row.size_bytes), sha256: row.sha256!,
        })),
      };
    });
  }

  /** Bytes of a ready Purchase line photo of an approved, live Purchase only; anything else → 404. Streamed. */
  /**
   * Owner 2026-11-24: the bytes of a Memo Receive photo that a Sale line references (Sale lives in inventory and cannot see master files).
   * The file must be a photo of the Memo Stock / lot the caller names (checked here, never trusted), ready, ≤ PHOTO_MAX_BYTES; streamed.
   */
  async memoPhotoContent(fileId: string, ref: { memoStockId: string | null; lotKey: string | null; reserveLineId?: string | null; memoOutLineId?: string | null }): Promise<{ contentType: string; size: number; sha256: string; stream: Readable }> {
    if (ref.reserveLineId || ref.memoOutLineId) return this.linePhotoContent(fileId, ref.reserveLineId ? { table: "reserve_line_photo", lineId: ref.reserveLineId } : { table: "memo_out_line_photo", lineId: ref.memoOutLineId! });
    if (!ref.memoStockId && !ref.lotKey) throw partnerException("NOT_FOUND", HttpStatus.NOT_FOUND);
    const file = await this.read("memo_photo_content", async () => {
      const rows = await prisma.$queryRaw<{ object_key: string; content_type: string; sha256: string }[]>(Prisma.sql`
        SELECT f."object_key", f."content_type", f."sha256" FROM "partner"."stored_files" f
        WHERE f."id" = ${fileId}::uuid AND f."status" = 'ready' AND f."source_type" = 'memo_receive.line-photo' AND f."bucket" = 'files'
          AND EXISTS (SELECT 1 FROM "partner"."memo_receive_line_photo" p JOIN "partner"."memo_stock" s ON s."memo_receive_line_id" = p."line_id"
            WHERE p."file_id" = f."id" AND ((${ref.memoStockId}::uuid IS NOT NULL AND s."id" = ${ref.memoStockId}::uuid) OR (${ref.lotKey}::varchar IS NOT NULL AND s."lot_key" = ${ref.lotKey}::varchar)))
        LIMIT 1`);
      return rows[0] ?? null;
    });
    if (!file) throw partnerException("NOT_FOUND", HttpStatus.NOT_FOUND);
    let opened: { size: number; stream: Readable } | null;
    try {
      opened = await createPhotoStore("memo-receive-photo").open(file.object_key);
    } catch {
      opened = null;
    }
    if (!opened) throw partnerException("NOT_FOUND", HttpStatus.NOT_FOUND);
    const size = Math.min(opened.size, PHOTO_MAX_BYTES);
    return { contentType: file.content_type, size, sha256: file.sha256, stream: opened.stream.pipe(sizeGuard(size)) };
  }

  /**
   * Tester list 2026-12 #2 (owner 2026-12-24): the bytes of a photo of the Reserve / Memo Out line a Sale row was picked from. The
   * file must be linked to that line (checked here, never trusted) and ready; it is read from the store of the document that uploaded
   * it (the line's own upload, or a Memo Receive photo the line referenced). Streamed, ≤ PHOTO_MAX_BYTES.
   */
  private async linePhotoContent(fileId: string, ref: { table: "reserve_line_photo" | "memo_out_line_photo"; lineId: string }): Promise<{ contentType: string; size: number; sha256: string; stream: Readable }> {
    const stores: Record<string, string> = { "reserve.line-photo": "reserve-photo", "memo_out.line-photo": "memo-out-photo", [MEMO_RECEIVE_PHOTO_FILE_SOURCE]: "memo-receive-photo" };
    const file = await this.read("line_photo_content", async () => {
      const rows = await prisma.$queryRaw<{ object_key: string; content_type: string; sha256: string; source_type: string }[]>(Prisma.sql`
        SELECT f."object_key", f."content_type", f."sha256", f."source_type" FROM "partner"."stored_files" f
        WHERE f."id" = ${fileId}::uuid AND f."status" = 'ready' AND f."bucket" = 'files'
          AND EXISTS (SELECT 1 FROM ${Prisma.raw(`"partner"."${ref.table}"`)} p WHERE p."file_id" = f."id" AND p."line_id" = ${ref.lineId}::uuid)
        LIMIT 1`);
      return rows[0] ?? null;
    });
    const module = file ? stores[file.source_type] : undefined;
    if (!file || !module) throw partnerException("NOT_FOUND", HttpStatus.NOT_FOUND);
    let opened: { size: number; stream: Readable } | null;
    try {
      opened = await createPhotoStore(module).open(file.object_key);
    } catch {
      opened = null;
    }
    if (!opened) throw partnerException("NOT_FOUND", HttpStatus.NOT_FOUND);
    const size = Math.min(opened.size, PHOTO_MAX_BYTES);
    return { contentType: file.content_type, size, sha256: file.sha256, stream: opened.stream.pipe(sizeGuard(size)) };
  }

  /**
   * Owner 2026-12-24: a Purchase line's photos include those it references from its PO line or Memo Stock (no copy), so Load to
   * Stock copies them too. Each is still served only while a line of an approved, live Purchase links it; its bytes come from
   * the store of the document that uploaded it.
   */
  async fileContent(fileId: string): Promise<{ contentType: string; size: number; sha256: string; stream: Readable }> {
    const file = await this.read("file_content", async () => {
      const rows = await prisma.$queryRaw<{ object_key: string; content_type: string; size_bytes: bigint; sha256: string; source_type: string }[]>(Prisma.sql`
        SELECT f."object_key", f."content_type", f."size_bytes", f."sha256", f."source_type" FROM "partner"."stored_files" f
        WHERE f."id" = ${fileId}::uuid AND f."status" = 'ready' AND f."bucket" = 'files'
          AND f."source_type" IN (${PURCHASE_PHOTO.source}, ${MEMO_RECEIVE_PHOTO_FILE_SOURCE}, ${PURCHASE_ORDER_PHOTO_FILE_SOURCE})
          AND EXISTS (SELECT 1 FROM "partner"."purchase_line_photo" ph JOIN "partner"."purchase_line" l ON l."id" = ph."line_id"
            JOIN "partner"."purchase" p ON p."id" = l."purchase_id" WHERE ph."file_id" = f."id" AND p."status" = 'APPROVED' AND p."deleted_at" IS NULL)
        LIMIT 1`);
      return rows[0] ?? null;
    });
    if (!file) throw partnerException("NOT_FOUND", HttpStatus.NOT_FOUND);
    let opened: { size: number; stream: Readable } | null;
    try {
      const store = file.source_type === MEMO_RECEIVE_PHOTO_FILE_SOURCE ? createPhotoStore("memo-receive-photo") : file.source_type === PURCHASE_ORDER_PHOTO_FILE_SOURCE ? createPhotoStore("purchase-order-photo") : this.photos;
      opened = await store.open(file.object_key);
    } catch {
      opened = null;
    }
    if (!opened) throw partnerException("NOT_FOUND", HttpStatus.NOT_FOUND);
    const size = Math.min(opened.size, PHOTO_MAX_BYTES);
    return { contentType: file.content_type, size, sha256: file.sha256, stream: opened.stream.pipe(sizeGuard(size)) };
  }

  private async read<T>(operation: string, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      throw this.mapError(error, operation);
    }
  }

  private mapError(error: unknown, operation: string) {
    if (error && typeof error === "object" && "getStatus" in error) return error as unknown as Error;
    if (isPrismaUnavailable(error)) {
      this.logger.warn({ event: "inventory_internal.db_unavailable", operation });
      return partnerException("PARTNER_UNAVAILABLE", HttpStatus.SERVICE_UNAVAILABLE);
    }
    this.logger.error({ event: "inventory_internal.failed", operation, errorName: error instanceof Error ? error.name : typeof error });
    return partnerException("INTERNAL_SERVER_ERROR", HttpStatus.INTERNAL_SERVER_ERROR);
  }
}
