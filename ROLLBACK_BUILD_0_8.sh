#!/usr/bin/env bash
set -euo pipefail

LATEST="$(find backups -maxdepth 1 -type d -name 'build_0_8_*' 2>/dev/null | sort | tail -n 1 || true)"
if [[ -z "$LATEST" ]]; then
  echo "❌ Aucune sauvegarde BUILD 0.8 trouvée dans ./backups."
  exit 1
fi

if [[ ! -f "$LATEST/functions/index.js" || ! -f "$LATEST/public/app.js" ]]; then
  echo "❌ Sauvegarde incomplète : $LATEST"
  exit 1
fi

cp "$LATEST/functions/index.js" functions/index.js
cp "$LATEST/public/app.js" public/app.js
node --check functions/index.js
node --check public/app.js

echo "✅ Sources restaurées depuis : $LATEST"
echo "Pour remettre cette version en production : firebase deploy --only functions,hosting"
