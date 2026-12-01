# Auth permission-holder view grant

- Date: 2026-11-19 (Asia/Bangkok)
- Scope: Existing local `f1_system` database; the `gms_master_authz_reader` role.
- Authorization/design: [ADR-0049 D4](../../adr/0049-notifications-sse.md) defines the auth-owned read-only `auth.permission_holders` view and grants master read access. Used the existing [scoped SQL grant](../../backend-api-master/prisma/roles/grant-master-permission-holders.sql).
- Finding: Prisma migrations for `user_permission`, `username_permission_v2`, and `permission_holders` were already finished. The existing master reader had `SELECT` on `auth.current_authorization` but not on `auth.permission_holders`.
- Action: Applied only `GRANT SELECT ON TABLE auth.permission_holders TO gms_master_authz_reader`; no user rows, passwords, schemas, or database volumes were changed.
- Verification: `has_table_privilege` now returns true for `SELECT` on both views. Auth migrations report no pending work; `api-master` and Postgres are healthy.
- User permission data: `UserPermission` currently has one row (`dashboard:VIEW`) for the non-admin account. The `admin` account gets implicit Super Admin access and has no stored grant rows. No permission seed or per-user grant changes were made; the intended grants must be assigned per user.
