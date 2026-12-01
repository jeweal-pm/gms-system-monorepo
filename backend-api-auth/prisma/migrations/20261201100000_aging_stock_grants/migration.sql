-- aging-stock SA rev 1 / ADR-0061 D9 (BE-AG-005): one-time grant copy for the leaf that replaces group closing-stock in the
-- permission catalog (src/permission/catalog.ts).
--   closing-stock-primary ∪ closing-stock-consignment, actions VIEW / PRINT / EXCEL -> aging-stock (same action)
-- Idempotent (ON CONFLICT DO NOTHING); other actions of the old leaves are not copied (the new leaf has only these three). The old
-- rows stay in the table and are ignored on read (cells outside the catalog are filtered). Super Admin needs no rows.
-- Rollback (only before anyone edits these grants by hand):
--   DELETE FROM "auth"."UserPermission" WHERE "menu_key" = 'aging-stock';
INSERT INTO "auth"."UserPermission" ("user_id", "menu_key", "action")
SELECT DISTINCT p."user_id", 'aging-stock', p."action"
FROM "auth"."UserPermission" p
WHERE p."menu_key" IN ('closing-stock-primary', 'closing-stock-consignment') AND p."action" IN ('VIEW', 'PRINT', 'EXCEL')
ON CONFLICT ("user_id", "menu_key", "action") DO NOTHING;
