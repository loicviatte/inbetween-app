#!/usr/bin/env bash
# Go-live, step 1 — server side only. Turns nothing on in the app.
#   1. publish-expired-fps: couple focus points publish after the 18h window
#   2. class_inputs.summary_json column + yoda-extract (structured lesson summary)
#   3. guest-partner migration: tested in a rolled-back transaction, then applied
# Run from the worktree root:  bash scripts/go-live/step1.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
set -a; . ./.env; set +a
REF="$SUPABASE_PROJECT_REF"
API="https://api.supabase.com/v1/projects/$REF/database/query"

sql() { # sql <file> : runs the file's SQL, prints the response, fails on an error
  python3 -c 'import json,sys;print(json.dumps({"query":open(sys.argv[1]).read()}))' "$1" > /tmp/golive_q.json
  local out
  out=$(curl -sS -X POST "$API" -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" -H "Content-Type: application/json" --data @/tmp/golive_q.json)
  echo "$out" | head -c 600; echo
  if echo "$out" | grep -q '"message"'; then echo "✗ SQL error — stopping."; exit 1; fi
}

echo "── 1. Deploy publish-expired-fps"
npx -y supabase@latest functions deploy publish-expired-fps --project-ref "$REF" --use-api --yes

echo "── 2a. Add class_inputs.summary_json"
sql supabase/migrations/20261209b_lesson_summary_json.sql
echo "── 2b. Deploy yoda-extract"
npx -y supabase@latest functions deploy yoda-extract --project-ref "$REF" --use-api --yes

echo "── 3a. Guest migration — dry run (rolled back, nothing kept)"
sed 's/^commit;$/rollback;/' supabase/migrations/20261209a_guest_partner_and_audience.sql > /tmp/golive_dry.sql
grep -q '^rollback;$' /tmp/golive_dry.sql || { echo "✗ could not make the dry run"; exit 1; }
sql /tmp/golive_dry.sql
echo "   dry run OK"

echo "── 3b. Guest migration — apply"
sql supabase/migrations/20261209a_guest_partner_and_audience.sql

echo "✓ Step 1 done. The app still shows nothing new until step 2 (switches + OTA)."
