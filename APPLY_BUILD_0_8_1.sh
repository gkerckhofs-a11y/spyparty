#!/usr/bin/env bash
set -euo pipefail
if [[ ! -f functions/index.js || ! -f public/app.js ]]; then
  echo "❌ Lance ce script depuis ~/SPY_PARTY/spy_party_firebase_v01"
  exit 1
fi
STAMP="$(date +%Y%m%d_%H%M%S)"
BACKUP="backups/build_0_8_1_${STAMP}"
mkdir -p "$BACKUP/functions" "$BACKUP/public" "$BACKUP/data"
cp functions/index.js "$BACKUP/functions/index.js"
cp public/app.js "$BACKUP/public/app.js"
[[ -f data/master.seed.json ]] && cp data/master.seed.json "$BACKUP/data/master.seed.json" || true
printf '%s\n' "$BACKUP" > .last_build_0_8_1_backup
node tools/apply-build-081.mjs
node --check functions/index.js
node --check public/app.js
node tools/test-routes-081.mjs
echo "✅ BUILD 0.8.1 prêt. Sauvegarde : $BACKUP"
