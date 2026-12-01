#!/bin/sh
set -eu

case "${GMS_PUBLIC_HOST:-}" in
  ''|*[!A-Za-z0-9.-]*|.*|*.)
    echo "GMS_PUBLIC_HOST must be a DNS hostname (letters, digits, dots and hyphens only)." >&2
    exit 1
    ;;
esac

exec /docker-entrypoint.sh "$@"
