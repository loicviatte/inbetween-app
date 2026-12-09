#!/usr/bin/env bash
# Go-live, Studio Pro on real data (studio dashboard).
#   1. migration 20261211a: dry run (rolled back), then applied
#   2. studio-ask edge function
# Run from the worktree root:  bash scripts/go-live/studio-pro.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
set -a; . ./.env; set +a
REF="$SUPABASE_PROJECT_REF"
API="https://api.supabase.com/v1/projects/$REF/database/query"
TMP="${TMPDIR:-/tmp}"

sql() { # sql <file> : runs the file's SQL, prints the response, fails on an error
  python3 -c 'import json,sys;print(json.dumps({"query":open(sys.argv[1]).read()}))' "$1" > "$TMP/golive_q.json"
  local out
  out=$(curl -sS -X POST "$API" -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" -H "Content-Type: application/json" --data @"$TMP/golive_q.json")
  echo "$out" | head -c 600; echo
  if echo "$out" | grep -q '"message"'; then echo "✗ SQL error — stopping."; exit 1; fi
}

M=supabase/migrations/20261211a_studio_pro_insights_competitions.sql
echo "── 1a. Migration — dry run (rolled back, nothing kept)"
sed 's/^commit;$/rollback;/' "$M" > "$TMP/golive_dry.sql"
grep -q '^rollback;$' "$TMP/golive_dry.sql" || { echo "✗ could not make the dry run"; exit 1; }
sql "$TMP/golive_dry.sql"
echo "   dry run OK"
echo "── 1b. Migration — apply"
sql "$M"

echo "── 2. Deploy studio-ask"
npx -y supabase@latest functions deploy studio-ask --project-ref "$REF" --use-api --no-verify-jwt --yes

echo "✓ Done. The site shows it once the studio-pro-live PR is merged."
