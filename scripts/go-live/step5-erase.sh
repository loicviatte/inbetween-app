#!/usr/bin/env bash
# Go-live — erasing an account keeps the partner's couple history (20261210a).
#   1. the test: migration + checks in one transaction, ROLLED BACK
#   2. apply the migration
#   3. deploy minor-consent (calls the same function)
# Run from the worktree root:  bash scripts/go-live/step5-erase.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
set -a; . ./.env; set +a
REF="$SUPABASE_PROJECT_REF"
API="https://api.supabase.com/v1/projects/$REF/database/query"
sql() {
  python3 -c 'import json,sys;print(json.dumps({"query":open(sys.argv[1]).read()}))' "$1" > /tmp/golive_q.json
  local out
  out=$(curl -sS -X POST "$API" -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" -H "Content-Type: application/json" --data @/tmp/golive_q.json)
  echo "$out" | head -c 1500; echo
  if echo "$out" | grep -q '"message"'; then echo "✗ SQL error — stopping."; exit 1; fi
}
echo "── 1. Test (rolled back)"; sql supabase/tests/erase_keeps_partner_test.sql
echo "── 2. Apply 20261210a"; sql supabase/migrations/20261210a_erase_keeps_partner_history.sql
echo "── 3. Deploy minor-consent"
npx -y supabase@latest functions deploy minor-consent --project-ref "$REF" --use-api --yes
echo "✓ Done."
