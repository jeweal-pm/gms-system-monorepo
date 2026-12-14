-- ADR-0068 D1/D7 (user-location-scope Phase 1, owner approval 2026-12-11 "อนุมัติ เริ่มเฟส 1 เลย"): the user Location
-- field now holds `all` or Location Master ids (backend-api-master `partner.location.id`). The only static key so far
-- was `primary`; every existing user keeps full access by becoming `all`, and a user without a location gets `all`
-- too (Q-UL-01 requires at least one). Data only: no table, column, view or grant changes. `current_authorization`
-- already exposes `location_keys` and keeps doing so unchanged.
--
-- Rollback (only after the code that writes ids is reverted), in one transaction:
--   DELETE FROM "auth"."UserLocation" WHERE "location_key" <> 'all';
--   UPDATE "auth"."UserLocation" SET "location_key" = 'primary' WHERE "location_key" = 'all';
DELETE FROM "auth"."UserLocation" WHERE "location_key" <> 'primary';
UPDATE "auth"."UserLocation" SET "location_key" = 'all' WHERE "location_key" = 'primary';
INSERT INTO "auth"."UserLocation" ("user_id", "location_key")
SELECT u."id", 'all' FROM "auth"."User" u
WHERE NOT EXISTS (SELECT 1 FROM "auth"."UserLocation" l WHERE l."user_id" = u."id");
