\set ON_ERROR_STOP on

SELECT EXISTS (
  SELECT 1 FROM pg_roles
  WHERE rolname IN (
    'gms_partner',
    'gms_master_authz_reader',
    'gms_inventory_app',
    'gms_inventory_migrator',
    'gms_inventory_authz_reader'
  )
) AS any_target_role_exists \gset
\if :any_target_role_exists
\echo 'A target application role already exists; inspect the database before continuing.'
\quit 3
\endif

SELECT EXISTS (
  SELECT 1 FROM pg_namespace WHERE nspname IN ('partner', 'stone', 'inventory')
) AS any_application_schema_exists \gset
\if :any_application_schema_exists
\echo 'A target application schema already exists; inspect its owner and ACL before continuing.'
\quit 3
\endif

\echo 'Role bootstrap preflight passed: no target roles or application schemas exist.'
