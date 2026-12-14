#!/bin/sh
# Publish an OTA with a number the app shows under Log out ("OTA 15").
# Run from the main checkout, on main, with the changes already merged:
#   scripts/publish-ota.sh "What changed"
# Bumps src/otaNumber.json, commits it [skip ci], pushes, then runs eas update.
# Numbers count every OTA ever published, across app versions.
set -e
msg="$1"
[ -n "$msg" ] || { echo 'usage: scripts/publish-ota.sh "message"'; exit 1; }
cd "$(git rev-parse --show-toplevel)"
[ "$(git branch --show-current)" = main ] || { echo 'run this on main'; exit 1; }
git diff --quiet -- src/otaNumber.json || { echo 'src/otaNumber.json has local changes'; exit 1; }
n=$(node -p "require('./src/otaNumber.json').ota + 1")
printf '{ "ota": %s }\n' "$n" > src/otaNumber.json
git add src/otaNumber.json
git commit -q -m "chore: OTA $n [skip ci]"
git push -q origin main
npx eas-cli@20.5.1 update --branch production --non-interactive --message "OTA $n: $msg"
echo "Published OTA $n"
