# InBetween app — rules for every session

## Publishing an OTA
- **Never run `eas update` by hand.** Always: `scripts/publish-ota.sh "What changed"`.
- Run it from the main checkout `/Users/loicp/inbetween-app` (not a `.claude/worktrees/*` worktree: local native modules don't resolve there), on `main`, after merging the change `[skip ci]`.
- The script adds 1 to `src/otaNumber.json`, commits and pushes it `[skip ci]`, then publishes to the `production` channel. The app shows "OTA N" under Log out; a bare `eas update` would leave phones showing the previous number.
- Details: `docs/DEV_ONBOARDING.md` §7 "Publishing an OTA".
