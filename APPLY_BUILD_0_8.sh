#!/usr/bin/env bash
set -euo pipefail

ROOT="$(pwd)"
STAMP="$(date +%Y%m%d_%H%M%S)"
BACKUP="$ROOT/backups/build_0_8_$STAMP"

if [[ ! -f "$ROOT/functions/index.js" || ! -f "$ROOT/public/app.js" ]]; then
  echo "❌ Lance ce script depuis la racine du projet Spy Party Firebase (functions/index.js + public/app.js attendus)."
  exit 1
fi

mkdir -p "$BACKUP/functions" "$BACKUP/public"
cp "$ROOT/functions/index.js" "$BACKUP/functions/index.js"
cp "$ROOT/public/app.js" "$BACKUP/public/app.js"

echo "✅ Sauvegarde pré-patch : $BACKUP"
node tools/apply-build-08.mjs
node --check functions/index.js
node --check public/app.js
node tools/test-routes-08.mjs

echo
echo "✅ BUILD 0.8 appliqué et contrôlé localement."
echo "   Prochaine étape : ./DEPLOY_BUILD_0_8.sh"
