\set ON_ERROR_STOP on

-- Existing PG volumes do not apply the POSTGRES_PASSWORD image variable again.
-- This guarded one-time operation aligns the current owner credential to the
-- already-configured GitHub secret; it never changes role attributes or grants.
\getenv postgres_owner_user POSTGRES_USER
\getenv postgres_owner_password POSTGRES_PASSWORD
\if :{?postgres_owner_user}
\else
\echo 'POSTGRES_USER is required in the psql environment.'
\quit 3
\endif
\if :{?postgres_owner_password}
\else
\echo 'POSTGRES_PASSWORD is required in the psql environment.'
\quit 3
\endif

SELECT EXISTS (
  SELECT 1 FROM pg_roles
  WHERE rolname = :'postgres_owner_user' AND rolsuper
) AS configured_owner_is_superuser \gset
\if :configured_owner_is_superuser
\else
\echo 'Configured POSTGRES_USER is not an existing superuser; refusing password sync.'
\quit 3
\endif

SET log_statement = 'none';
SET log_min_duration_statement = -1;
SET password_encryption = 'scram-sha-256';
ALTER ROLE :"postgres_owner_user" PASSWORD :'postgres_owner_password';
\echo 'Existing PostgreSQL owner password synchronized to POSTGRES_PASSWORD; role privileges unchanged.'
