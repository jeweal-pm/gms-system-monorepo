# Authorization: Daybook filters (SA revision 1)

No change to the permission model ([ADR-0016](../../../../adr/0016-per-user-menu-action-permissions.md), [ADR-0020](../../../../adr/0020-username-login-and-permission-matrix-v2.md), [ADR-0031](../../../../adr/0031-private-master-authorization-boundary.md)).

| Operation | Required grant | Where checked |
|---|---|---|
| `<router>.list` (master, 9) with new inputs | `<menu>:VIEW` | `permitted(menu, "VIEW")` middleware, before input parsing and before any query (unchanged) |
| `<router>.daybookCounts` (master, 9) | `<menu>:VIEW` (same menu as the list) | `permitted(menu, "VIEW")` → `withFieldErrors(schema)` → `domainCall` |
| `GET /<path>` (inventory, 6) with new query | `<leaf>:VIEW` | `requireGrant(principal, leaf, "VIEW")` first line of the handler (unchanged) |
| `GET /<path>/daybook-counts` (inventory, 6) | `<leaf>:VIEW` | `requireGrant` as the first statement, before `parse(...)` |

Menu keys: `quotation`, `reserve`, `memo-out`, `memo-out-return`, `memo-receive`, `memo-return`, `purchase-order`, `purchase`, `payable`, `sale`, `receivable`, `load-to-stock`, `merge-split`, `stock-adjustment`, `stock-transfer-location`.

Notes:

- Counts expose only aggregate numbers of documents that the same user can already list, so no new data is disclosed.
- The party filter accepts any UUID. An unknown or foreign id returns zero rows (no existence oracle beyond what VIEW on the list already gives).
- Super-admin bypass and live authorization (ADR-0026) behave as they do for the list.
- Print is client-side from rows the user can already read. The existing PRINT action gate on the page (if ui-spec uses one) is a frontend check; no server print endpoint is added.
- CSRF: the new reads are GET / tRPC queries with no side effects; the existing session-cookie and origin rules apply unchanged.
