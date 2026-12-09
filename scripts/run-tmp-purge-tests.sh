#!/usr/bin/env bash
# Transpile the pure sweep core, then stress it with node:test.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf .test-build
npx --no-install tsc src/services/tmpPurgeCore.ts \
  --outDir .test-build --target es2022 --module es2022 --moduleResolution bundler --strict
node --test scripts/tmpPurge.stress.test.mjs
