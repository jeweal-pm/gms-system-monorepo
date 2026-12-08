# Authorization: export-print (SA revision 1, pending-review)

Session, live authorization and license checks are the existing ones in each service (master
`MasterTrpcHandler.createContext` / `requireMasterSession`; inventory principal middleware). All new
operations are queries, so no CSRF. Grants are checked **before input validation and before any query**.
Super Admin passes every check (existing rule).

| Operation | Required grants | Notes |
|---|---|---|
| `printContext.get({ target })` | `<target>:PRINT` | `target` is a fixed enum (api-contract §1). Returns only header fields; never contact name, numbering rows or versions. Validation of `target` happens first only to know which grant to check; an unknown target is a validation error, never a pass. |
| Logo GET without `for` | `company-profile:VIEW` | unchanged |
| Logo GET with `for=<target>` | `company-profile:VIEW` **or** `<target>:PRINT` | unknown `for` → 400; does not widen access for invalid values |
| `<doc>.printDetail` / `GET /<path>/print-detail` | `<menu>:VIEW` **and** `<menu>:PRINT` | not available to approver-only viewers (`viewOrApprover` is not used) |
| Report export reads | `<menu>:VIEW` **and** (`<menu>:PRINT` **or** `<menu>:EXCEL`) | same menu key as the page read (`purchase-outstanding`, `memo-outstanding-vendor`, `memo-outstanding-customer`, `outstanding-payable`, `outstanding-receivable`, `aging-stock`, `stock-card`, `stock-value`) |
| Existing reads used for prints (document `get`, lists, report pages, setup lists) | unchanged (VIEW) | PRINT / EXCEL stay frontend gates there (ADR-0065 precedent); the data is already authorized by VIEW |

## Helpers

- master: extend `MasterAction` with `"PRINT" | "EXCEL"`; add `requireAnyMasterGrant(ctx, menu, actions[])`
  next to the existing all-of helper (`requireMasterGrants`), and a procedure builder
  `permittedAll(menu, ["VIEW","PRINT"])` / `permittedViewAndAny(menu, ["PRINT","EXCEL"])`.
- inventory: existing `requireGrant(principal, menu, ...actions)` is any-of; call it twice
  (`requireGrant(p, menu, "VIEW")`, then `requireGrant(p, menu, "PRINT")` or `(..., "PRINT", "EXCEL")`).
- Every leaf involved already offers PRINT and EXCEL in the auth catalog (`catalog.ts` default nine
  actions; stock-card and aging-stock list them explicitly). No catalog or grant migration.

## Data exposure review

- `printContext` exposes company name, address, phone, email, website, tax id, logo version and (only when
  "show bank details on invoice" is on) bank details — the same data printed on every customer
  document. Accepted for any user with PRINT on any print target.
- `printDetail` returns a subset of what `get` already returns to VIEW holders (no photos, no approval
  notes beyond `submittedByName`, no internal ids except the document id).
- Report exports return exactly the page read's row type; only the row count differs.
- Logging: no request bodies or row data in logs; log operation, row count, duration (existing request log).
