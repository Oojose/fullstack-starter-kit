#!/usr/bin/env bash
# Restores the operational Supabase structure from reference/ WITHOUT changing any logic:
#   reference/edge-functions/*  -> supabase/functions/*   (55 function directories + _shared)
#   reference/migrations/*.sql  -> supabase/migrations/    (52 numbered files, same names)
# Existing files are never overwritten (cp -n), so re-running is safe and any edit you made stays.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p supabase/functions supabase/migrations
cp -Rn reference/edge-functions/. supabase/functions/
cp -n reference/migrations/*.sql supabase/migrations/
echo "functions : $(find supabase/functions -mindepth 1 -maxdepth 1 -type d ! -name _shared | wc -l) directories (+ _shared)"
echo "migrations: $(ls supabase/migrations/*.sql | wc -l) files ($(ls supabase/migrations | grep -c '^[0-9]\{4\}_') numbered)"
