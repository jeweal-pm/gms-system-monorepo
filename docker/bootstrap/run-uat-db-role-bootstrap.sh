#!/usr/bin/env bash
set -euo pipefail

stage=/srv/gms/db-role-bootstrap
app=/srv/gms/app
postgres_id=
auth_id=

cleanup() {
  if [[ -n "$postgres_id" ]]; then
    docker exec -u 0 "$postgres_id" rm -f \
      /tmp/gms-role-bootstrap.env /tmp/gms-check-db-roles.sql \
      /tmp/gms-sync-owner-password.sql \
      /tmp/gms-auth-schema-ready.sql /tmp/gms-provision-roles.sql >/dev/null 2>&1 || true
  fi
  rm -rf "$stage"
}
trap cleanup EXIT

[[ "$(id -u)" == 0 ]] || { echo 'DB role bootstrap requires root SSH.' >&2; exit 20; }
[[ -s "$stage/compose.env" && -s "$stage/docker-compose.yml" ]] || {
  echo 'PostgreSQL bootstrap inputs are missing.' >&2
  exit 21
}
[[ -s "$stage/role-bootstrap.env" && -s "$stage/provision-roles.sql" ]] || {
  echo 'Role bootstrap inputs are missing.' >&2
  exit 22
}
[[ -s "$stage/check-uat-db-role-bootstrap.sql" && -s "$stage/sync-postgres-owner-password.sql" \
  && -s "$stage/check-uat-auth-schema.sql" ]] || {
  echo 'Database startup repair inputs are missing.' >&2
  exit 22
}
[[ -s "$app/.env" && -s "$app/docker-compose.yml" && -s "$app/docker-compose.uat.yml" ]] || {
  echo 'The first UAT deploy must upload its runtime Compose bundle before DB role bootstrap.' >&2
  exit 24
}

postgres_id="$(docker compose -p gms --env-file "$stage/compose.env" \
  -f "$stage/docker-compose.yml" ps -q postgres)"
[[ -n "$postgres_id" ]] || { echo 'GMS PostgreSQL container is not present.' >&2; exit 23; }
docker exec "$postgres_id" sh -c 'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"' >/dev/null

docker cp "$stage/role-bootstrap.env" "$postgres_id:/tmp/gms-role-bootstrap.env"
docker cp "$stage/check-uat-db-role-bootstrap.sql" "$postgres_id:/tmp/gms-check-db-roles.sql"
docker cp "$stage/sync-postgres-owner-password.sql" "$postgres_id:/tmp/gms-sync-owner-password.sql"
docker cp "$stage/check-uat-auth-schema.sql" "$postgres_id:/tmp/gms-auth-schema-ready.sql"
docker cp "$stage/provision-roles.sql" "$postgres_id:/tmp/gms-provision-roles.sql"
docker exec -u 0 "$postgres_id" sh -c \
  'chown postgres:postgres /tmp/gms-role-bootstrap.env /tmp/gms-check-db-roles.sql /tmp/gms-sync-owner-password.sql /tmp/gms-auth-schema-ready.sql /tmp/gms-provision-roles.sql && chmod 600 /tmp/gms-role-bootstrap.env /tmp/gms-check-db-roles.sql /tmp/gms-sync-owner-password.sql /tmp/gms-auth-schema-ready.sql /tmp/gms-provision-roles.sql'
docker exec "$postgres_id" sh -c \
  'set -eu; psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /tmp/gms-check-db-roles.sql'
docker exec "$postgres_id" sh -c \
  'set -eu; set -a; . /tmp/gms-role-bootstrap.env; psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /tmp/gms-sync-owner-password.sql'

# The first deploy may have left old Auth/owner credentials in the runtime .env.
# Persist only these two current GitHub secret values before Compose recreates Auth.
(
  set -a
  . "$stage/role-bootstrap.env"
  set +a
  python3 - "$app/.env" <<'PY'
import os
import pathlib
import re
import sys
import tempfile

path = pathlib.Path(sys.argv[1])
updates = {
    "AUTH_DATABASE_URL": os.environ["AUTH_DATABASE_URL"],
    "POSTGRES_PASSWORD": os.environ["POSTGRES_PASSWORD"],
}
for key, value in updates.items():
    if any(ord(char) < 32 or ord(char) == 127 for char in value):
        raise SystemExit(f"{key} contains unsupported control characters")

existing = path.read_text(encoding="utf-8").splitlines(keepends=True)
keys = "|".join(re.escape(key) for key in updates)
assignment = re.compile(rf"^\s*(?:export\s+)?(?:{keys})\s*=")
kept = [line for line in existing if not assignment.match(line)]
if kept and not kept[-1].endswith(("\n", "\r")):
    kept[-1] += "\n"
for key, value in updates.items():
    # Compose single-quoted .env values are literal; escape embedded apostrophes.
    kept.append(f"{key}='{value.replace(chr(39), chr(92) + chr(39))}'\n")

fd, temp_name = tempfile.mkstemp(prefix=".gms-env-", dir=path.parent)
try:
    with os.fdopen(fd, "w", encoding="utf-8") as output:
        os.fchmod(output.fileno(), 0o600)
        output.writelines(kept)
        output.flush()
        os.fsync(output.fileno())
    os.replace(temp_name, path)
    os.chmod(path, 0o600)
finally:
    if os.path.exists(temp_name):
        os.unlink(temp_name)
PY
)

# Start Auth alone so its image applies the auth migrations before reader grants are made.
docker compose -p gms --env-file "$app/.env" -f "$app/docker-compose.yml" \
  -f "$app/docker-compose.uat.yml" up -d --no-deps --no-build --pull never backend-api-auth
auth_id="$(docker compose -p gms --env-file "$app/.env" -f "$app/docker-compose.yml" \
  -f "$app/docker-compose.uat.yml" ps -q backend-api-auth)"
auth_ready=no
for _ in $(seq 1 45); do
  ready="$(docker exec "$postgres_id" sh -c \
    'psql -X -A -t -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /tmp/gms-auth-schema-ready.sql' 2>/dev/null || true)"
  if [[ "$ready" == t ]]; then
    auth_ready=yes
    break
  fi
  sleep 2
done
if [[ "$auth_ready" != yes ]]; then
  echo 'Auth migrations did not create the required authorization views; DB role DDL was not run.' >&2
  if [[ -n "$auth_id" ]]; then
    docker logs --tail=100 "$auth_id" 2>&1 \
      | grep -Ei 'Prisma|P[0-9]{4}|error|migration|denied|failed|permission|schema' \
      | tail -n 30 \
      | sed -E 's#postgres(ql)?://[^[:space:]]+#postgresql://[redacted]#g; s/(password|token|secret)([=: ]+)[^[:space:],;]+/\1\2[redacted]/Ig' || true
  fi
  exit 25
fi

docker exec "$postgres_id" sh -c \
  'set -eu; set -a; . /tmp/gms-role-bootstrap.env; psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /tmp/gms-provision-roles.sql'
docker exec -u 0 "$postgres_id" rm -f /tmp/gms-provision-roles.sql
echo 'PostgreSQL owner password synchronized; Auth migrations and documented DB roles are ready.'
