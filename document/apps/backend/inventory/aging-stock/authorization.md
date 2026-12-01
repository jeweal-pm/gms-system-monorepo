# Authorization: inventory / aging-stock

- Source UI revision / SA revision: UI 1 / **1** (pending-review)
- Authentication chain, license check and live grants are the inventory platform's ([load-to-stock authorization](../load-to-stock/authorization.md)); the gate pattern is Stock Card's ([authorization](../stock-card/authorization.md)).
- ADR: [ADR-0061](../../../../adr/0061-aging-stock-report-and-stored-aging-start.md) D9.

## Catalog change (auth service, parent-serialized)

`backend-api-auth/src/permission/catalog.ts`, section `report`:

```ts
group("stock-movement", "Stock Movement", [ /* unchanged */ ]),
// aging-stock ADR-0061 D9: replaces group closing-stock (closing-stock-primary / -consignment); grants copied once by
// migration 20261201100000_aging_stock_grants (union of VIEW / PRINT / EXCEL).
leaf("aging-stock", "Aging Stock", ["VIEW", "PRINT", "EXCEL"]),
group("sale-report", "Sale Report", [ /* unchanged */ ]),
```

- Totals: **42 leaves, 341 applicable cells** (43 − 2 + 1 leaves; 356 − 2 x 9 + 3 cells). Update the header comment of `catalog.ts`, `test/permission/catalog.test.ts` (UT-CAT-01) and the catalog table in [user-permission api-contract](../../auth/user-permission/api-contract.md) (REPORT row: `closing-stock` group → leaf `aging-stock` "Aging Stock"; the `stock-movement` cells in that table are already stale and are corrected in the same edit to `stock-card` / `stock-value`).
- `src/trpc/auth-trpc.router.ts` menu list (Report): replace `{ label: "Closing Stock (Primary Stock)", slug: "closing-stock-primary" }, { label: "Closing Stock (Consignment Stock)", slug: "closing-stock-consignment" }` with `{ label: "Aging Stock", slug: "aging-stock" }`. **Do not touch** the uncommitted `src/trpc/auth-trpc.csrf.ts` or `test/trpc/auth-trpc.csrf.test.ts`.
- Frontend `navigation.ts` (FE-AG-009): link key `aging-stock`, `permission: "aging-stock"`, route `/report/aging-stock`; remove `closing-stock-primary` / `-consignment` from its key list.

## Grant migration

`backend-api-auth/prisma/migrations/20261201100000_aging_stock_grants/migration.sql`:

```sql
-- aging-stock SA rev 1 / ADR-0061 D9 (BE-AG-005): one-time grant copy for the leaf that replaces group closing-stock.
--   closing-stock-primary ∪ closing-stock-consignment, actions VIEW / PRINT / EXCEL -> aging-stock (same action)
-- Idempotent; old rows stay and are ignored on read (cells outside the catalog are filtered). Super Admin needs no rows.
-- Rollback (only before anyone edits these grants by hand):
--   DELETE FROM "auth"."UserPermission" WHERE "menu_key" = 'aging-stock';
INSERT INTO "auth"."UserPermission" ("user_id", "menu_key", "action")
SELECT DISTINCT p."user_id", 'aging-stock', p."action"
FROM "auth"."UserPermission" p
WHERE p."menu_key" IN ('closing-stock-primary', 'closing-stock-consignment') AND p."action" IN ('VIEW', 'PRINT', 'EXCEL')
ON CONFLICT ("user_id", "menu_key", "action") DO NOTHING;
```

Delegated administration (ADR-0023) and permission holders read the catalog; no further change. Role templates, if any reference the old keys, are covered by the same filter-on-read rule.

| Action | Needed by this feature | Backend enforcement |
|---|---|---|
| VIEW | every `GET /aging-stock/*` route | `requireGrant(principal, "aging-stock", "VIEW")` before any query |
| PRINT | browser print of the loaded page | frontend gating only; no endpoint |
| EXCEL | nothing in revision 1 (no export library approved) | no endpoint; a future export needs its own SA revision and a server check of `aging-stock:EXCEL` |

## Operations

| Operation / resource | Authentication | Allowed | Backend enforcement | Denied outcome | TODO / test IDs |
|---|---|---|---|---|---|
| `GET /aging-stock/options`, `GET /aging-stock/rows` | access cookie → JWT → live `auth.current_authorization` → license | holders of `aging-stock:VIEW`, or super admin | `requireGrant` before any query | 401, 403 `PERMISSION_DENIED` (`details.required = "aging-stock:VIEW"`), 503 fail-closed | BE-AG-003 / UT-AG-A1, IT-AG-A1 |

`stock-card:VIEW` and `stock-value:VIEW` do not grant Aging Stock, and the reverse.

## Data exposure

- An `aging-stock:VIEW` holder sees per Stock ID: Stock ID, Load no. and date, vendor name, stone attributes, location, lot, quantities, the Price list sell price, the Last sale price with Sale number and date (no customer), and the amount. This equals what Stock Card + Stock Value expose together, at Stock ID granularity. **Cost (`unit_cost_base`, `cost_amount_base`) is never returned.**
- `loadId` / `priceRef.docId` are identifiers only; opening those documents is checked by their own permissions.
- Logging: request id, user id, sort, page, counts and timings; never prices, vendor names or search text (length only).
- Injection: enumerated sort/dir/pageSize fragments; all other inputs bound; `LIKE` metacharacters escaped.
- Frontend hiding of the menu or print icon is convenience only.
