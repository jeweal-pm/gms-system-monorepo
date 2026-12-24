import { AppError } from "./errors";
import { MasterRefusal, MasterUnavailable, mapReadError, type CallOptions, type MasterTransport } from "./master-client";

/** Typed calls of the master internal API (load-to-stock api-contract "Master internal API"). */
export type PriceUnit = "PER_CT" | "PER_PCS";
export type StoneAttrs = {
  stoneCodeId: string | null; stoneCode: string;
  stone: string; shape: string; size: string; color: string; clarity: string; cutting: string; quality: string;
  lot: string; cerType: string; cerNo: string;
};
export type PurchaseLineRef = StoneAttrs & {
  purchaseLineId: string;
  purchase: { id: string; docNo: string; docDate: string; currency: string; rate: string };
  location: string;
  priceUnit: PriceUnit;
  unitPrice: string; netUnitPrice: string; unitCostBase: string;
  pcs: number; weightCt: string;
  // SA rev 3 (INV-20261224-001): STOCK = bought from Memo Stock; remaining is its in-stock part.
  source?: "MANUAL" | "PURCHASE_ORDER" | "STOCK";
  remainingPcs: number; remainingWeightCt: string; remainingAmountBase: string;
  photoCount: number;
  itemNote: string;
};
export type BatchLine = PurchaseLineRef & { status: "OPEN" | "CLOSED" | "UNAVAILABLE"; vendorId: string };
/** `locationOptions` (ADR-0068 Phase 2): the active Location Master rows; absent from an older master. */
export type Reference = { companyCurrency: string | null; stone: unknown; locations: string[]; locationOptions?: { id: string; name: string }[] };
export type AllocationLine = { purchaseLineId: string; pcs: number; weightCt: string };
export type AllocationRequest = { vendorId: string; lines: AllocationLine[]; newStockIdCount: number };
export type AllocationResponse = { revision: number; stockIds: string[]; lines: { purchaseLineId: string; remainingPcs: number; remainingWeightCt: string }[]; replayed: boolean };
export type Numbering = { id: string; prefix: string; separator: string; startNo: number };
export type NumberingKey = "load-to-stock" | "sale" | "stock-transfer-location" | "stock-adjustment" | "merge-split" | "receivable";
/** ADR-0060 D6 (transfer) / merge-split SA-MS-07: inventory document types that take Stock IDs from master per revision (not Load to Stock). */
export type StockIdIssueType = "stock-transfer-location" | "merge-split";
export type StockIdIssueResponse = { revision: number; stockIds: string[]; replayed: boolean };

// ---------- sale (ADR-0054, api-contract "Master internal API") ----------
export type SaleStoneAttrs = {
  stoneCode: string; stone: string; shape: string; size: string; color: string; clarity: string; cutting: string; quality: string;
  lot: string; location: string; cerType: string; cerNo: string;
};
/** `source` (ADR-0058 phase B): whether the Reserve line holds Memo Stock or own stock; absent from an older master = Memo Stock. */
export type ReserveLineRef = SaleStoneAttrs & {
  source?: "MEMO_STOCK" | "OWN_STOCK";
  reserveLineId: string; reserveId: string; reserveNo: string; reserveDate: string; dueDate: string;
  /** Legacy Reserve line: its item; a lot Reserve line (ADR-0055): null with `lotKey`. `stockId` is "" on a lot line. */
  memoStockId: string | null; lotKey?: string | null; stockId: string; priceUnit: PriceUnit;
  netUnitPrice: string; openPcs: number; openWeightCt: string; openAmount: string;
  /** Tester list 2026-12 #2: the Reserve line's photos (master files; a Sale row references them). */
  photoIds?: string[];
};
export type SaleReference = {
  customers: { id: string; code: string; name: string; active: boolean; currency: string | null; addresses: { id: string; type: string; label: string; isDefault: boolean }[] }[];
  currencies: string[]; companyCurrency: string | null; chargeTypes: string[]; numbering: { configured: boolean }; stone: unknown;
};
/**
 * sale SA rev 2 api-contract `MemoOutLineRef`: an approved Memo Out line of the customer with stones still out. No cost, vendor or
 * Memo Stock price; `unitPrice` / `netUnitPrice` are the Memo Out line's own (customer document) price.
 */
export type MemoOutLineRef = SaleStoneAttrs & {
  memoOutLineId: string; memoOutId: string; memoOutNo: string; memoOutDate: string; dueDate: string;
  stockKind: "MEMO_STOCK" | "OWN_STOCK"; stockId: string | null; lotKey: string | null; stockCount: number | null; priceUnit: PriceUnit;
  /** Tester list 2026-12 #2: the Memo Out line's photos (master files; a Sale row references them). */
  photoIds?: string[];
  sentPcs: number; sentWeightCt: string; returnedPcs: number; returnedWeightCt: string; soldPcs: number; soldWeightCt: string;
  outstandingPcs: number; outstandingWeightCt: string; unitPrice: string; netUnitPrice: string;
};
export type PreparedMemoOutLine = MemoOutLineRef & { status: "OPEN" | "CLOSED" | "UNAVAILABLE"; customerId: string; currency: string };
export type SaleReserveLineSearch = { customerId: string; currency: string; q?: string; from?: string; to?: string; exclude: string[]; cursor?: string | null; limit: number };
export type SalePrepareRequest = {
  party?: { customerId: string; shippingAddressId: string; invoiceAddressId: string; keepCustomerId?: string };
  currency: string; reserveLineIds: string[]; memoStockIds: string[]; lotKeys?: string[]; saleId?: string;
  /** sale SA rev 2: Memo Out lines of From Memo Out lines. */
  memoOutLineIds?: string[];
};
export type PreparedReserveLine = ReserveLineRef & { status: "OPEN" | "CLOSED" | "UNAVAILABLE"; customerId: string; currency: string };
export type PreparedStock = {
  memoStockId: string; stockId: string; priceUnit: PriceUnit; attrs: SaleStoneAttrs; memoReceive: { id: string; docNo: string };
  pendingPcs: number; pendingWeightCt: string; status: "OK" | "UNAVAILABLE";
};
/** Owner 2026-11-24: a Memo Receive photo a Sale line wants to reference, checked by master against the line's Memo Stock / lot. */
export type SalePhotoRef = { fileId: string; memoStockId?: string | null; lotKey?: string | null };
export type SalePrepared = {
  /** Keys `fileId|memoStockId|lotKey` of the requested photo references master confirmed. */
  photoRefsOk?: string[];
  party: { code: string; name: string; shippingText: string; invoiceText: string } | null;
  partyErrors: { path: string; code: string }[];
  currencyActive: boolean; companyCurrency: string | null;
  reserveLines: PreparedReserveLine[]; memoStocks: PreparedStock[];
  /** ADR-0055 D7: Memo Stock lots of From Stock lot lines (group snapshot, available incl. this Sale's own). */
  memoLots?: PreparedLot[];
  /** sale SA rev 2: Memo Out lines (absent from an older master = none). */
  memoOutLines?: PreparedMemoOutLine[];
};
export type PreparedLot = { lotKey: string; status: "OK" | "UNAVAILABLE"; stockCount?: number; priceUnit?: PriceUnit; attrs?: SaleStoneAttrs; pendingPcs?: number; pendingWeightCt?: string };
/** v2 (ADR-0055 D7): a STOCK line names `memoStockId` (legacy) or `lotKey`; a RESERVE line may omit `memoStockId`. */
/** sale SA rev 2: a MEMO_OUT line names only its Memo Out line. */
export type SaleConsumptionLine = { lineId: string; source: "RESERVE" | "STOCK" | "MEMO_OUT"; reserveLineId?: string; memoOutLineId?: string; memoStockId?: string; lotKey?: string; pcs: number; weightCt: string };
/** Master's per-stock allocation of a line (server-to-server only, copied into sale_line_alloc; never returned publicly). */
export type SaleLineAllocation = { lineId: string; rows: { seq: number; source?: "MEMO_STOCK" | "OWN_STOCK"; stockUuid: string; stockId: string; pcs: number; weightCt: string }[] };
export type SaleConsumptionRequest = { saleDocNo: string; customerId: string; currency: string; lines: SaleConsumptionLine[] };
export type SaleCapLine = { lineId: string; capPcs: number; capWeightCt: string };
export type SaleConsumptionResponse = { revision: number; replayed: boolean; lines: SaleCapLine[]; allocations?: SaleLineAllocation[] };

// ---------- receivable (ADR-0062 D9, api-contract "Master internal API", SA-RC-22) ----------
export type ReceivableCustomer = { id: string; code: string; name: string; active: boolean };
/** company-bank-accounts SA-CBA-06, rev 2 (2026-12-10): an active company bank account for the Receivable picker (free-typed bank name). */
export type PaymentBankAccountOption = { id: string; bankName: string; accountDetails: string };
export type ReceivableReference = { customers: ReceivableCustomer[]; companyCurrency: string | null; numbering: { configured: boolean }; bankAccounts: PaymentBankAccountOption[] };
/** `bankAccount` (SA-CBA-08): null when not requested or not found; `active: false` when soft-deleted in master. */
export type ReceivablePrepared = { customer: ReceivableCustomer | null; companyCurrency: string | null; bankAccount: (PaymentBankAccountOption & { active: boolean }) | null };

/** stock-value SA rev 2 D-R2-1: Selling Rates by currency code (company currency omitted); `rates` is the copy kept for 60 s. */
export type CurrencyRates = { companyCurrency: string | null; rates: Map<string, string> };
type CurrencyRatesResponse = { companyCurrency: string | null; items: { code: string; sellingRate: string }[] };

/** Reads wrap failures as 503 MASTER_UNAVAILABLE; the allocation PUT/GET keep the raw outcome for the saga. */
export class MasterApi {
  private referenceCache: { value: Reference; expiresAt: number } | null = null;
  private ratesCache: { value: CurrencyRates; expiresAt: number } | null = null;
  private ratesInflight: Promise<CurrencyRates> | null = null;

  constructor(readonly transport: MasterTransport, private readonly now: () => number = Date.now) {}

  private async read<T>(run: () => Promise<T>): Promise<T> {
    try { return await run(); } catch (error) { throw mapReadError(error); }
  }

  reference(options?: CallOptions): Promise<Reference> {
    return this.read(async () => {
      const value = await this.transport.json<Reference>("GET", "/reference", undefined, options);
      this.referenceCache = { value, expiresAt: this.now() + 60_000 };
      return value;
    });
  }

  /** ADR-0068 Phase 2: the active Location Master rows from the 60 s reference copy (one master call at most); master down → 503. */
  async locationOptions(options?: CallOptions): Promise<{ id: string; name: string }[]> {
    const value = this.referenceCache && this.referenceCache.expiresAt > this.now() ? this.referenceCache.value : await this.reference(options);
    return value.locationOptions ?? [];
  }

  /** Company currency for a Save: a 60 s in-process copy (one value) keeps a Save at 3 master calls (NP-LS-04). */
  async companyCurrency(options?: CallOptions): Promise<string | null> {
    if (this.referenceCache && this.referenceCache.expiresAt > this.now()) return this.referenceCache.value.companyCurrency;
    return (await this.reference(options)).companyCurrency;
  }

  /**
   * stock-value SA rev 2 D-R2-2 (BE-SV-202): the master Selling Rates, one in-process copy for 60 s (<= 500 entries, no timer)
   * and one shared in-flight request, so a burst makes one master call. Master down / refusing / an older master (404) → 503
   * MASTER_UNAVAILABLE (a failure is not cached).
   */
  currencyRates(options?: CallOptions): Promise<CurrencyRates> {
    if (this.ratesCache && this.ratesCache.expiresAt > this.now()) return Promise.resolve(this.ratesCache.value);
    if (this.ratesInflight) return this.ratesInflight;
    const request = this.read(async () => {
      const body = await this.transport.json<CurrencyRatesResponse>("GET", "/currency-rates", undefined, options).catch((error) => {
        // An older master has no such route: not a user 404, the report cannot be valued.
        throw error instanceof MasterRefusal && error.status === 404 ? new MasterUnavailable("currency_rates_not_found") : error;
      });
      const value: CurrencyRates = { companyCurrency: body.companyCurrency, rates: new Map(body.items.slice(0, 500).map((item) => [item.code, item.sellingRate])) };
      this.ratesCache = { value, expiresAt: this.now() + 60_000 };
      return value;
    });
    this.ratesInflight = request;
    const clear = () => { if (this.ratesInflight === request) this.ratesInflight = null; };
    request.then(clear, clear);
    return request;
  }

  vendors(query: { q?: string; cursor?: string; limit?: number }, options?: CallOptions) {
    const params = new URLSearchParams();
    if (query.q) params.set("q", query.q);
    if (query.cursor) params.set("cursor", query.cursor);
    if (query.limit) params.set("limit", String(query.limit));
    const suffix = params.toString() ? `?${params}` : "";
    return this.read(() => this.transport.json<{ items: { id: string; code: string; name: string }[]; nextCursor: string | null }>("GET", `/vendors/loadable${suffix}`, undefined, options));
  }

  search(input: Record<string, unknown>, options?: CallOptions) {
    return this.read(() => this.transport.json<{ items: PurchaseLineRef[]; nextCursor: string | null; total: number }>("POST", "/purchase-lines/loadable/search", input, options));
  }

  batch(ids: string[], excludeAllocationOf: string | undefined, options?: CallOptions) {
    return this.read(() => this.transport.json<{ items: BatchLine[] }>("POST", "/purchase-lines/batch", { ids, ...(excludeAllocationOf ? { excludeAllocationOf } : {}) }, options));
  }

  resolve(stoneCodeIds: string[], locationNames: string[], options?: CallOptions) {
    return this.read(() => this.transport.json<{ stoneCodes: { id: string; code: string; active: boolean }[]; locations: { input: string; name: string }[] }>(
      "POST", "/master-data/resolve", { stoneCodeIds, locationNames }, options));
  }

  /** Document Setup row in effect (ADR-0052 D10); `transactionKey` from the master allow-list (sale ADR-0054 D10). */
  numbering(docDate: string, markUsed: boolean, options?: CallOptions, transactionKey: NumberingKey = "load-to-stock") {
    return this.read(() => this.transport.json<{ numbering: Numbering | null; code?: string }>("POST", "/document-numbering/resolve", { transactionKey, docDate, markUsed }, options));
  }

  // ---------- sale SA rev 1 api-contract "Master internal API" (BE-SL-002/005) ----------

  /** Options of the Sale page (`quotation.options` shape for key `sale`). */
  saleReference(includeCustomerId: string | undefined, options?: CallOptions) {
    const suffix = includeCustomerId ? `?includeCustomerId=${encodeURIComponent(includeCustomerId)}` : "";
    return this.read(() => this.transport.json<SaleReference>("GET", `/sale/reference${suffix}`, undefined, options));
  }

  /** From Reserve picker page (one master query). */
  saleReserveLines(input: SaleReserveLineSearch, options?: CallOptions) {
    return this.read(() => this.transport.json<{ items: ReserveLineRef[]; nextCursor: string | null }>("POST", "/sale/reserve-lines/search", input, options));
  }

  /** Save / Submit / detail validation reads (≤ 4 master queries, no lock). */
  /** sale SA rev 2 / ADR-0069 D7: the From Memo Out picker page (same search shape as the Reserve picker). */
  saleMemoOutLines(input: SaleReserveLineSearch, options?: CallOptions) {
    return this.read(() => this.transport.json<{ items: MemoOutLineRef[]; nextCursor: string | null }>("POST", "/sale/memo-out-lines/search", input, options));
  }

  salePrepare(input: SalePrepareRequest, options?: CallOptions) {
    return this.read(() => this.transport.json<SalePrepared>("POST", "/sale/prepare", input, options));
  }

  // ---------- receivable SA rev 1 (BE-RC-003): read-only, before any inventory transaction ----------

  /** Options / picker: active customers (≤ 1,000, plus `includeCustomerId`), company currency, numbering configured. */
  receivableReference(includeCustomerId: string | undefined, options?: CallOptions) {
    const suffix = includeCustomerId ? `?includeCustomerId=${encodeURIComponent(includeCustomerId)}` : "";
    return this.read(() => this.transport.json<ReceivableReference>("GET", `/receivable/reference${suffix}`, undefined, options));
  }

  /**
   * Save / Submit: one customer snapshot (null when missing) + the company currency; with `bankAccountId` (company-bank-accounts
   * SA-CBA-08) also that company bank account (incl. a soft-deleted one, `active: false`).
   */
  receivablePrepare(customerId: string, options?: CallOptions, bankAccountId?: string) {
    const account = bankAccountId ? `&bankAccountId=${encodeURIComponent(bankAccountId)}` : "";
    return this.read(async () => {
      const prepared = await this.transport.json<ReceivablePrepared>("GET", `/receivable/prepare?customerId=${encodeURIComponent(customerId)}${account}`, undefined, options);
      // An older master (before SA-CBA-08) omits the field: treat as "not found".
      return { ...prepared, bankAccount: prepared.bankAccount ?? null };
    });
  }

  /** Raw outcome (MasterRefusal / MasterUnavailable propagate) — the saga decides. */
  putSaleConsumption(saleId: string, revision: number, request: SaleConsumptionRequest, options?: CallOptions) {
    return this.transport.json<SaleConsumptionResponse>("PUT", `/sale-consumptions/${saleId}`, { revision, ...request }, { ...options, retry: false });
  }

  getSaleConsumption(saleId: string, options?: CallOptions) {
    return this.transport.json<{ revision: number; lines: SaleCapLine[]; allocations?: SaleLineAllocation[] }>("GET", `/sale-consumptions/${saleId}`, undefined, options);
  }

  /** Raw outcome (MasterRefusal / MasterUnavailable propagate) — the saga decides. */
  putAllocation(loadId: string, revision: number, request: AllocationRequest, options?: CallOptions) {
    return this.transport.json<AllocationResponse>("PUT", `/load-allocations/${loadId}`, { revision, ...request }, { ...options, retry: false });
  }

  getAllocation(loadId: string, options?: CallOptions) {
    return this.transport.json<{ revision: number; lines: AllocationLine[]; stockIds: string[] }>("GET", `/load-allocations/${loadId}`, undefined, options);
  }

  /**
   * ADR-0060 D6: Stock IDs for one revision of a document, before the inventory transaction. Idempotent per (type, id,
   * revision), so a transient failure is retried once here; unavailable → 503 MASTER_UNAVAILABLE, stale → 409 VERSION_CONFLICT.
   */
  async issueStockIds(documentType: StockIdIssueType, documentId: string, revision: number, count: number, options?: CallOptions): Promise<StockIdIssueResponse> {
    try {
      return await this.transport.json<StockIdIssueResponse>("PUT", `/stock-id-issues/${documentType}/${documentId}`, { revision, count }, { ...options, retry: true });
    } catch (error) {
      if (error instanceof MasterRefusal && error.code === "STOCK_ID_ISSUE_STALE") throw new AppError(409, "VERSION_CONFLICT", {});
      throw mapReadError(error);
    }
  }

  linePhotos(lineId: string, options?: CallOptions) {
    return this.read(() => this.transport.json<{ items: { fileId: string; position: number; contentType: string; sizeBytes: number; sha256: string }[] }>("GET", `/purchase-lines/${lineId}/photos`, undefined, options));
  }

  /** The bytes of a Memo Receive photo referenced by a Sale line; master checks it belongs to the Memo Stock / lot named (404 otherwise). */
  saleMemoPhoto(fileId: string, ref: { memoStockId: string | null; lotKey: string | null; reserveLineId?: string | null; memoOutLineId?: string | null }, options?: CallOptions) {
    // Tester list 2026-12 #2: or a photo of the Reserve / Memo Out line the Sale row was picked from.
    const query = ref.reserveLineId ? `reserveLineId=${ref.reserveLineId}` : ref.memoOutLineId ? `memoOutLineId=${ref.memoOutLineId}` : ref.memoStockId ? `memoStockId=${ref.memoStockId}` : `lotKey=${encodeURIComponent(ref.lotKey ?? "")}`;
    return this.transport.stream(`/sale/memo-photos/${fileId}?${query}`, options);
  }

  fileContent(fileId: string, options?: CallOptions) {
    return this.transport.stream(`/files/${fileId}/content`, options);
  }
}
