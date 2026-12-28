# InBetween app — rules for every session

## Publishing an OTA
- **Never run `eas update` by hand.** Always: `scripts/publish-ota.sh "What changed"`.
- Run it from the main checkout `/Users/loicp/inbetween-app` (not a `.claude/worktrees/*` worktree: local native modules don't resolve there), on `main`, after merging the change `[skip ci]`.
- The script adds 1 to `src/otaNumber.json`, commits and pushes it `[skip ci]`, then publishes to the `production` channel. The app shows "OTA N" under Log out; a bare `eas update` would leave phones showing the previous number.
- Details: `docs/DEV_ONBOARDING.md` §7 "Publishing an OTA".

## Paid AI calls: never without a limit
On 2026-12-27 one failing lesson was analysed 3,053 times in a night ($82); it had already happened on 2026-06-04 and 2026-12-08.
- **A lesson is analysed 5 times at most.** `claim_lesson_analysis` counts in the database before the call; no claim, no call. Never analyse a lesson another way, never raise or bypass the limit without Loïc's agreement.
- **An audio piece is sent to AssemblyAI 5 times at most** (and translated by the retry sweep 5 times at most): `claim_transcription_try`, same principle.
- **$15 of AI in a day** (London day, `ai_call_logs`) writes one alert and stops nothing. Every paid AI call must be logged there, or it is not counted. AssemblyAI is not.
- **At the limit, a person is told**: a row in `ai_alerts` (admin dashboard) and a Telegram message, both with the error code.
- **A lesson 15 minutes in `processing`** is dead, not slow: `alert_stuck_lessons` (cron, every 5 minutes) alerts once and starts nothing.
- **Any new automatic AI call** (webhook, trigger, cron, retry) needs the same: a count kept in the database, a maximum, an alert. Without a clear yes from the count, don't call.
- **A function fired by updates of a table must not be fired again by its own error write.** Check that path before deploying.
- Seeing repeated errors or unusual spend in `ai_call_logs`: tell Loïc at once, even when working on something else.
