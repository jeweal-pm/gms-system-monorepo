#!/usr/bin/env bash
set -euo pipefail

stage=/srv/gms/db-role-bootstrap
postgres_id=

cleanup() {
  if [[ -n "$postgres_id" ]]; then
    docker exec -u 0 "$postgres_id" rm -f \
      /tmp/gms-role-bootstrap.env /tmp/gms-provision-roles.sql >/dev/null 2>&1 || true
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

postgres_id="$(docker compose -p gms --env-file "$stage/compose.env" \
  -f "$stage/docker-compose.yml" ps -q postgres)"
[[ -n "$postgres_id" ]] || { echo 'GMS PostgreSQL container is not present.' >&2; exit 23; }
docker exec "$postgres_id" sh -c 'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"' >/dev/null

docker cp "$stage/role-bootstrap.env" "$postgres_id:/tmp/gms-role-bootstrap.env"
docker cp "$stage/provision-roles.sql" "$postgres_id:/tmp/gms-provision-roles.sql"
docker exec -u 0 "$postgres_id" sh -c \
  'chown postgres:postgres /tmp/gms-role-bootstrap.env /tmp/gms-provision-roles.sql && chmod 600 /tmp/gms-role-bootstrap.env /tmp/gms-provision-roles.sql'
docker exec "$postgres_id" sh -c \
  'set -eu; set -a; . /tmp/gms-role-bootstrap.env; rm -f /tmp/gms-role-bootstrap.env; exec psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /tmp/gms-provision-roles.sql'
docker exec -u 0 "$postgres_id" rm -f /tmp/gms-provision-roles.sql
echo 'Database role bootstrap completed; documented roles and schema grants were created.'
