#!/usr/bin/env bash
# Go-live, step 2 — turns the couple / guest-partner features on.
#   1. coach functions migration (20261209c): rolled-back test, then apply
#   2. deploy yoda-extract + yoda-score (lessons with a guest partner)
#   3. OTA to the 1.9.0 builds (iOS) — the switches are on in this code.
#      Phones on 1.8.3 don't get it (different runtime).
# Run from the worktree root:  bash scripts/go-live/step2.sh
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

M=supabase/migrations/20261209c_coach_couple_audience.sql
echo "── 1a. Coach functions — dry run (rolled back)"
sed 's/^commit;$/rollback;/' "$M" > /tmp/golive_dry_c.sql
grep -q '^rollback;$' /tmp/golive_dry_c.sql || { echo "✗ could not make the dry run"; exit 1; }
sql /tmp/golive_dry_c.sql
echo "── 1b. Coach functions — apply"
sql "$M"

echo "── 2. Deploy yoda-extract and yoda-score"
npx -y supabase@latest functions deploy yoda-extract --project-ref "$REF" --use-api --yes
npx -y supabase@latest functions deploy yoda-score --project-ref "$REF" --use-api --yes

echo "── 3. OTA to 1.9.0 (iOS)"
grep -q '^export const GUEST_LIVE = true;' src/services/couple/guestPartner.js || { echo "✗ GUEST_LIVE is off"; exit 1; }
grep -q '^export const AUDIENCE_LIVE = true;' src/services/couple/coachAudience.js || { echo "✗ AUDIENCE_LIVE is off"; exit 1; }
npx -y eas-cli@20.5.1 update --branch production --platform ios \
  --message "1.9.0: couples with a guest partner, invite codes, coach couple tools" --non-interactive

echo "✓ Step 2 done. On a 1.9.0 phone: close and reopen the app twice to pick up the update."
