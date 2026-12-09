#!/usr/bin/env bash
# Go-live — More focus points + bug-hunt fixes.
#   1. migrations 20261209d then 20261209e: both tested together in one
#      rolled-back transaction, then applied one after the other
#   2. deploy the 7 edge functions
#   3. demo states on David Yates' students
#   4. OTA to 1.9.0 (iOS)
# Run from the worktree root:  bash scripts/go-live/step4-final.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
set -a; . ./.env; set +a
REF="$SUPABASE_PROJECT_REF"
API="https://api.supabase.com/v1/projects/$REF/database/query"
sql() {
  python3 -c 'import json,sys;print(json.dumps({"query":open(sys.argv[1]).read()}))' "$1" > /tmp/golive_q.json
  local out
  out=$(curl -sS -X POST "$API" -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" -H "Content-Type: application/json" --data @/tmp/golive_q.json)
  echo "$out" | head -c 400; echo
  if echo "$out" | grep -q '"message"'; then echo "✗ SQL error — stopping."; exit 1; fi
}
D=supabase/migrations/20261209d_more_focus_points.sql
E=supabase/migrations/20261209e_couple_and_guest_fixes.sql
echo "── 1a. Dry run d + e together (rolled back)"
python3 - "$D" "$E" > /tmp/golive_dry_de.sql <<'PY'
import sys
def body(f):
    m=open(f).read(); return m.split('\nbegin;\n',1)[1].rsplit('\ncommit;',1)[0]
print('begin;\n'+body(sys.argv[1])+'\n'+body(sys.argv[2])+'\nrollback;')
PY
sql /tmp/golive_dry_de.sql
echo "── 1b. Apply d"; sql "$D"
echo "── 1c. Apply e"; sql "$E"
echo "── 2. Deploy functions"
for f in yoda-extract yoda-score get-teacher-context practice-log student-class-score publish-expired-fps minor-consent; do
  npx -y supabase@latest functions deploy "$f" --project-ref "$REF" --use-api --yes
done
echo "── 3. Demo states"; sql scripts/go-live/more-focus-demo.sql
echo "── 4. OTA to 1.9.0 (iOS)"
npx -y eas-cli@20.5.1 update --branch production --platform ios \
  --message "1.9.0: more focus points (bonus at 100%, levels, coach setting) + bug-hunt fixes" --non-interactive
echo "✓ Done. On a 1.9.0 phone: close and reopen the app twice."
