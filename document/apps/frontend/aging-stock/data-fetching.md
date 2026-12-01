# Data fetching: aging-stock (UI revision 1)

Status: **pending-review**. **No Aging Stock API exists** (checked `backend-api-inventory/src/modules/reports/`: `stock-card`, `stock-value` only). The shapes below are the **assumed** contract the UI needs; SA aligns or replaces them ([handoff](../../../coordination/handoffs/aging-stock-sa.md)). Everything here is **requires-sa**. Following ADR-0056/0057, the assumption is a sibling REST module in `backend-api-inventory` (`/api/inventory/v1/aging-stock`), not a new service.

| Data / action | Assumed call | Client | Cache key | Bounds |
|---|---|---|---|---|
| Access (VIEW / PRINT / EXCEL) | existing `auth.me` permissions, leaf `aging-stock` | existing hook pattern (`useStockCardAccess`) | existing | — |
| Location options | `GET /aging-stock/options` -> `{ locations: string[] }` (or reuse Stock Card `options` if SA prefers) | `fetch` adapter as `stock-card/api.ts` | `["aging-stock","options"]` | Location master size |
| List page | `GET /aging-stock/rows?q&location&from&to&sort&dir&page&pageSize` | same | `["aging-stock","rows",query]` | pageSize 10 / 25 / 50, page <= 200, `q` <= 100, `location` <= 40, ISO dates, `from <= to` |

Assumed row:

```ts
type AgingRow = {
  stockUuid: string;           // React key only
  stockId: string;             // "YY####"
  loadDate: string;            // ISO date, stock.ref_doc_date (original Load date)
  loadNo: string;              // stock.ref_doc_no
  loadId: string | null;       // only if Q-AG-10 link is chosen
  account: string;             // vendor name
  stoneCode: string;
  attrs: { stone: string; shape: string; size: string; color: string; clarity: string; cutting: string; quality: string };
  location: string;            // for print / tooltip; not a column
  agingStartDate: string;      // ISO date, later of loadDate and last location change
  agingRestarted: boolean;     // true when agingStartDate comes from a location change
  agingDays: number;           // integer >= 0, as at today Asia/Bangkok, computed by the server
  balancePcs: number;
  balanceWeightCt: string;     // decimal string
  priceUnit: "CT" | "PCS";
  price: string | null;        // decimal string, company currency
  priceSource: "PRICE_LIST" | "LAST_SALE" | "NONE";
  amount: string | null;       // decimal string, server-computed
};
type AgingPage = { rows: AgingRow[]; total: number; page: number; pageSize: number; asOf: string /* ISO date used for agingDays */ };
```

Sort keys (server-side): `aging` (default desc), `stockId`, `loadDate`, `loadNo`, `account`, `stoneCode`, `balancePcs`, `balanceWeightCt`, `amount`; stable tie-break by `stockId`.

The client validates the response shape (unknown enum values tolerated, as Stock Value), never computes `agingDays`, `amount` or the 365 threshold from money/dates other than the display rule `agingDays > 365`. No mock data ships in a page; typed fixtures live only in tests.
