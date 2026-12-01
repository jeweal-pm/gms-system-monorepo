\set ON_ERROR_STOP on

-- UAT/production one-time database bootstrap, run only through the explicit
-- bootstrap-db-roles operation as the PostgreSQL owner. Never run at app startup.
\getenv partner_role_password PARTNER_ROLE_PASSWORD
\if :{?partner_role_password}
\else
\echo 'PARTNER_ROLE_PASSWORD is required in the psql environment.'
\quit 3
\endif

SELECT current_database() AS partner_database \gset
SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gms_partner') AS partner_role_exists \gset
\if :partner_role_exists
\echo 'gms_partner already exists; inspect it manually and do not alter it here.'
\quit 3
\endif
SELECT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname IN ('partner', 'stone')) AS partner_schema_exists \gset
\if :partner_schema_exists
\echo 'Schema partner or stone already exists; inspect its owner and ACL manually.'
\quit 3
\endif

CREATE ROLE gms_partner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS
  CONNECTION LIMIT 8 PASSWORD :'partner_role_password';
GRANT CONNECT ON DATABASE :"partner_database" TO gms_partner;
CREATE SCHEMA partner AUTHORIZATION gms_partner;
CREATE SCHEMA stone AUTHORIZATION gms_partner;
ALTER ROLE gms_partner IN DATABASE :"partner_database" SET search_path = partner;
REVOKE CREATE ON SCHEMA public FROM gms_partner;

SELECT NOT EXISTS (
  SELECT 1 FROM pg_auth_members m JOIN pg_roles u ON u.oid = m.member
  WHERE u.rolname = 'gms_partner'
) AS partner_role_has_no_memberships \gset
\if :partner_role_has_no_memberships
\echo 'Partner and stone schemas created for the dedicated gms_partner owner role.'
\else
\echo 'Unexpected role membership; inspect and revoke manually.'
\quit 3
\endif
