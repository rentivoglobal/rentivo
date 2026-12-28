#!/usr/bin/env bash
# Rebuilds a throwaway database from every migration, then runs the tests in this folder.
# Usage: PGHOST=... PGPORT=... PGUSER=postgres ./run.sh
set -euo pipefail
cd "$(dirname "$0")"
DB=${DB:-rentivo_test}
q() { psql -qX -v ON_ERROR_STOP=1 -d "$DB" "$@" ; }
dropdb --if-exists "$DB"; createdb "$DB"
export PGOPTIONS='-c client_min_messages=warning'
q -f 00_local_stubs.sql
for f in ../migrations/*.sql; do
  [[ "$f" == *20261229* ]] && [[ -z "${LIVE_APPLIED:-}" ]] && { q -f 01_live_differences.sql; LIVE_APPLIED=1; }
  q -f "$f" || { echo "FAILED: $f"; exit 1; }
done
[[ "${1:-}" == "--only-build" ]] && exit 0
for t in test_*.sql; do echo "== $t"; q -f "$t"; done
echo "All database tests passed."
