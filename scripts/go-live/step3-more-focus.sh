#!/usr/bin/env bash
# Go-live — "More focus points".
#   1. migration 20261209d: rolled-back test, then apply
#   2. deploy yoda-extract, yoda-score, publish-expired-fps (they share _shared/yoda-score.ts)
#   3. demo states on David Yates' students (Daniel, Priya, Nina, Emma, Tom, Lucas)
#   4. OTA to 1.9.0 (iOS)
# Run from the worktree root:  bash scripts/go-live/step3-more-focus.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
set -a; . ./.env; set +a
REF="$SUPABASE_PROJECT_REF"
API="https://api.supabase.com/v1/projects/$REF/database/query"
sql() {
  python3 -c 'import json,sys;print(json.dumps({"query":open(sys.argv[1]).read()}))' "$1" > /tmp/golive_q.json
  local out
  out=$(curl -sS -X POST "$API" -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" -H "Content-Type: application/json" --data @/tmp/golive_q.json)
  echo "$out" | head -c 600; echo
  if echo "$out" | grep -q '"message"'; then echo "✗ SQL error — stopping."; exit 1; fi
}
M=supabase/migrations/20261209d_more_focus_points.sql
echo "── 1a. Migration — dry run (rolled back)"
sed 's/^commit;$/rollback;/' "$M" > /tmp/golive_dry_d.sql
grep -q '^rollback;$' /tmp/golive_dry_d.sql || { echo "✗ could not make the dry run"; exit 1; }
sql /tmp/golive_dry_d.sql
echo "── 1b. Migration — apply"
sql "$M"
echo "── 2. Deploy the three functions"
for f in yoda-extract yoda-score publish-expired-fps; do
  npx -y supabase@latest functions deploy "$f" --project-ref "$REF" --use-api --yes
done
echo "── 3. Demo states"
sql scripts/go-live/more-focus-demo.sql
echo "── 4. OTA to 1.9.0 (iOS)"
npx -y eas-cli@20.5.1 update --branch production --platform ios \
  --message "1.9.0: more focus points — bonus at 100%, levels, coach setting" --non-interactive
echo "✓ Done. On a 1.9.0 phone: close and reopen the app twice."
