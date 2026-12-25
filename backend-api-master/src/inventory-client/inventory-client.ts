import { readFileSync } from "node:fs";
import http, { type IncomingMessage } from "node:http";
import https from "node:https";
import { Logger } from "@nestjs/common";

/**
 * api-master → backend-api-inventory client (ADR-0052 D16–D19/D21/D22, api-contract "Inventory internal"):
 * - base URL `INVENTORY_INTERNAL_URL` (unset → every call is `InventoryUnavailable("disabled")`: the picker degrades to
 *   Memo Stock only and own-stock saves get 503, the documented rollback switch);
 * - bearer `MASTER_INVENTORY_SERVICE_TOKEN_FILE` (32 random bytes base64url, 43 chars; never logged);
 * - keep-alive agent with ≤ 4 sockets; 2 s for the picker read, 5 s for batch reads and hold PUTs (node:http with one
 *   bounded timer per call, cleared on settle; bodies are always drained, no `AbortSignal.timeout` — see the inventory
 *   license-client note of 2026-11-17);
 * - `503 INVENTORY_BUSY` is retried once after 1 s; anything else unknown → `InventoryUnavailable`.
 * No call is made inside a database transaction (callers' rule, D19).
 */
export const PICKER_TIMEOUT_MS = 2_000;
export const WRITE_TIMEOUT_MS = 5_000;
/** Stock Card metadata PATCH (ADR-0056 D7) is best effort and must not hold a saved document's response for long. */
export const METADATA_TIMEOUT_MS = 2_000;
export const INVENTORY_MAX_SOCKETS = 4;
const MAX_RESPONSE_BYTES = 1024 * 1024;
const TOKEN = /^[A-Za-z0-9_-]{43,512}$/;

export class InventoryRefusal extends Error {
  constructor(readonly status: number, readonly code: string, readonly details: Record<string, unknown> | undefined) {
    super(code);
    this.name = "InventoryRefusal";
  }
}
export class InventoryUnavailable extends Error {
  constructor(readonly reason: string) {
    super(reason);
    this.name = "InventoryUnavailable";
  }
}

export type HoldDocType = "reserve" | "memo-out" | "memo-out-return";
/**
 * stock-value SA rev 6 D-R6-3: `unitPriceBase` (Reserve only, optional) = the Reserve's own unit price of the stock in company currency per
 * the stock's price_unit, 4 dp. Not part of the request hash; absent = NULL in inventory (Stock Value falls back to the card price).
 */
export type HoldEntry = { stockUuid: string; pcs: number; weightCt: string; unitPriceBase?: string };
export type OwnStockRow = {
  stockUuid: string; stockId: string; location: string; priceUnit: "PER_CT" | "PER_PCS";
  stoneCode: string; stone: string; shape: string; size: string; color: string; clarity: string; cutting: string; quality: string; lot: string; cerType: string; cerNo: string;
  pcs: number; weightCt: string; availablePcs: number; availableWeightCt: string; stockPrice: string; salePrice: string; currency: string;
  vendor: { id: string; code: string; name: string }; load: { id: string; docNo: string; docDate: string }; itemNote: string;
};
export type OwnStockBatchRow = OwnStockRow & { status: "ACTIVE" | "REVERSED"; stoneCodeId: string | null };
/** stock-card ADR-0056 D7: document date and account sent with a hold; absent leaves the stored value, null clears it. */
export type HoldMetadata = { docDate?: string | null; party?: { id: string; name: string } | null };
export type HoldResult = { revision: number; replayed: boolean; holds: HoldEntry[]; stocks: { stockUuid: string; stockId: string; availablePcs: number; availableWeightCt: string }[] };
export type CallOptions = { requestId?: string; actorId?: string };
/** lot-based-stock (ADR-0055 D3/D7): an own-stock lot row (no cost / price / vendor) and the FIFO candidates of a lot. */
export type OwnLotRow = {
  lotKey: string; source: "OWN_STOCK"; lot: string; merged: boolean; stoneCode: string; stone: string; shape: string; size: string; color: string; clarity: string;
  cutting: string; quality: string; cerType: string; cerNo: string; location: string; itemNote: string; ref: { type: "LOAD"; id: string; docNo: string; docDate: string };
  refCount: number; pendingPcs: number; pendingWeightCt: string; priceUnit: "PER_CT" | "PER_PCS"; unitPrice: null; netUnitPrice: null; amount: null; currency: null; vendor: null;
  salePrice?: string | null;
  /** Tester list 2026-12 #2: the lot's stock photos (inventory file ids, ≤ 5). */
  photoIds?: string[];
  saleAmount?: string | null;
};
/** `locations` (ADR-0068 Phase 2): the caller's scope as lower-case names; absent = every location. */
export type LotsAvailableInput = { q?: string; from?: string; to?: string; location?: string; locations?: string[]; cursor?: string; limit: number };
export type OwnLotCandidate = { stockUuid: string; stockId: string; refDocDate: string; onHandPcs: number; onHandWeightCt: string; loadSyncing: boolean };
/** lot-based-stock R2 (SA-LOT-R2-08): `currentLotKey` = the group a stored `OS…` key resolves to (= `lotKey` when unchanged); rows are that group's. */
export type OwnLotGroup = { lotKey: string; currentLotKey?: string; rows: OwnLotCandidate[] };

export interface InventoryClient {
  batch(ids: readonly string[], options?: CallOptions): Promise<OwnStockBatchRow[]>;
  putHolds(type: HoldDocType, id: string, body: { revision: number; documentNo: string | null; holds: HoldEntry[] } & HoldMetadata, options?: CallOptions): Promise<HoldResult>;
  /** Stock Card date / customer of an existing hold document without a revision (2 s); 404 (no hold document) → InventoryRefusal. */
  patchMetadata(type: HoldDocType, id: string, body: HoldMetadata, options?: CallOptions): Promise<void>;
  /** fromStock.lots: own lots page (2 s). */
  lotsAvailable(input: LotsAvailableInput, options?: CallOptions): Promise<OwnLotRow[]>;
  /** Own-stock lot candidates FIFO for allocation (≤ 200 keys, 5 s); > 500 per lot → InventoryRefusal 422 STOCK_LOT_TOO_LARGE. */
  /** `heldIds` (INV-20261209-001): stocks the edited document holds, listed even with nothing left on hand. */
  stockLots(lotKeys: readonly string[], options?: CallOptions, heldIds?: readonly string[]): Promise<OwnLotGroup[]>;
  /** Tester list 2026-12 #1: does any inventory row name this master record (id, or the lower-cased name)? (2 s) */
  masterDataUsed?(field: string, value: string, options?: CallOptions): Promise<boolean>;
}

/** Reads the token file (trailing newline trimmed); null when unset, unreadable or malformed. */
export function readInventoryToken(path: string | undefined): string | null {
  if (!path || path.length > 512) return null;
  try {
    let token = readFileSync(path, "utf8");
    if (token.endsWith("\r\n")) token = token.slice(0, -2);
    else if (token.endsWith("\n")) token = token.slice(0, -1);
    return TOKEN.test(token) ? token : null;
  } catch {
    return null;
  }
}

/** A plain http(s) base URL without credentials, query or fragment; null when unset or invalid. */
export function inventoryBaseUrl(value: string | undefined): URL | null {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash) return null;
    return url;
  } catch {
    return null;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function createInventoryClient(base: URL | null, token: string | null, logger = new Logger("InventoryClient")): InventoryClient {
  const secure = base?.protocol === "https:";
  const agent = secure
    ? new https.Agent({ keepAlive: true, maxSockets: INVENTORY_MAX_SOCKETS, maxFreeSockets: 2 })
    : new http.Agent({ keepAlive: true, maxSockets: INVENTORY_MAX_SOCKETS, maxFreeSockets: 2 });

  const once = (method: "POST" | "PUT" | "PATCH", path: string, body: unknown, timeoutMs: number, options: CallOptions): Promise<{ status: number; json: unknown; retryAfter: boolean }> =>
    new Promise((resolve, reject) => {
      if (!base) return reject(new InventoryUnavailable("disabled"));
      if (!token) {
        logger.error({ event: "master.inventory_token_missing" });
        return reject(new InventoryUnavailable("token_missing"));
      }
      const payload = Buffer.from(JSON.stringify(body), "utf8");
      const headers: Record<string, string> = {
        authorization: `Bearer ${token}`, accept: "application/json", "content-type": "application/json", "content-length": String(payload.length),
      };
      if (options.requestId) headers["x-request-id"] = options.requestId;
      if (options.actorId) headers["x-actor-user-id"] = options.actorId.slice(0, 64);
      let settled = false;
      const finish = (fn: () => void) => { if (!settled) { settled = true; clearTimeout(timer); fn(); } };
      const req = (secure ? https : http).request(new URL(`/internal/v1/master${path}`, base), { method, headers, agent }, (res: IncomingMessage) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_RESPONSE_BYTES) { res.destroy(); finish(() => reject(new InventoryUnavailable("response_too_large"))); return; }
          chunks.push(chunk);
        });
        res.on("error", () => finish(() => reject(new InventoryUnavailable("connection"))));
        res.on("end", () => {
          let json: unknown = {};
          try { const text = Buffer.concat(chunks).toString("utf8"); json = text ? JSON.parse(text) : {}; } catch { json = {}; }
          finish(() => resolve({ status: res.statusCode ?? 0, json, retryAfter: res.headers["retry-after"] !== undefined }));
        });
      });
      const timer = setTimeout(() => { req.destroy(); finish(() => reject(new InventoryUnavailable("timeout"))); }, timeoutMs);
      req.on("error", () => finish(() => reject(new InventoryUnavailable("connection"))));
      req.end(payload);
    });

  const call = async <T>(method: "POST" | "PUT" | "PATCH", path: string, body: unknown, timeoutMs: number, options: CallOptions = {}): Promise<T> => {
    for (let attempt = 0; ; attempt += 1) {
      const res = await once(method, path, body, timeoutMs, options);
      if (res.status >= 200 && res.status < 300) return res.json as T;
      const envelope = (res.json as { error?: { code?: unknown; details?: unknown } } | null)?.error;
      const code = typeof envelope?.code === "string" ? envelope.code : `HTTP_${res.status}`;
      if (res.status === 503 && code === "INVENTORY_BUSY" && attempt === 0) { await sleep(1_000); continue; }
      if (res.status === 401 || res.status === 403) {
        logger.error({ event: "master.inventory_auth_failed", status: res.status, requestId: options.requestId });
        throw new InventoryUnavailable("auth");
      }
      if (res.status >= 500 || res.status === 0) throw new InventoryUnavailable(`status_${res.status}`);
      throw new InventoryRefusal(res.status, code, envelope?.details && typeof envelope.details === "object" ? (envelope.details as Record<string, unknown>) : undefined);
    }
  };

  return {
    batch: async (ids, options) => (ids.length === 0 ? [] : (await call<{ items: OwnStockBatchRow[] }>("POST", "/stock/batch", { ids: [...ids] }, WRITE_TIMEOUT_MS, options)).items),
    putHolds: (type, id, body, options) => call<HoldResult>("PUT", `/stock-holds/${type}/${id}`, body, WRITE_TIMEOUT_MS, options),
    patchMetadata: async (type, id, body, options) => { await call("PATCH", `/stock-holds/${type}/${id}/metadata`, body, METADATA_TIMEOUT_MS, options); },
    lotsAvailable: async (input, options) => (await call<{ items: OwnLotRow[] }>("POST", "/stock/lots/available", input, PICKER_TIMEOUT_MS, options)).items,
    stockLots: async (lotKeys, options, heldIds) => (lotKeys.length === 0 ? [] : (await call<{ groups: OwnLotGroup[] }>("POST", "/stock/lots", { lotKeys: [...lotKeys], ...(heldIds && heldIds.length > 0 ? { heldIds: [...heldIds] } : {}) }, WRITE_TIMEOUT_MS, options)).groups),
    masterDataUsed: async (field, value, options) => (await call<{ used: boolean }>("POST", "/master-data/usage", { field, value }, PICKER_TIMEOUT_MS, options)).used === true,
  };
}

let current: InventoryClient | null = null;
/** The process client, created on first use from the environment (D21 secret + URL). */
export function inventoryClient(): InventoryClient {
  current ??= createInventoryClient(inventoryBaseUrl(process.env.INVENTORY_INTERNAL_URL), readInventoryToken(process.env.MASTER_INVENTORY_SERVICE_TOKEN_FILE));
  return current;
}
/** Tests and the operator script swap the client (null = rebuild from the environment). */
export function setInventoryClient(client: InventoryClient | null): void {
  current = client;
}
