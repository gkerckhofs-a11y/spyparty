#!/usr/bin/env bash
set -euo pipefail

if [[ ! -f .last_build_0_8_2_backup ]]; then
  echo "❌ Aucun backup BUILD 0.8.2 référencé."
  exit 1
fi

BACKUP="$(cat .last_build_0_8_2_backup)"
[[ -f "$BACKUP/functions/index.js" ]] || { echo "❌ Backup backend absent"; exit 1; }
[[ -f "$BACKUP/public/app.js" ]] || { echo "❌ Backup client absent"; exit 1; }

cp "$BACKUP/functions/index.js" functions/index.js
cp "$BACKUP/public/app.js" public/app.js
[[ -f "$BACKUP/data/master.seed.json" ]] && cp "$BACKUP/data/master.seed.json" data/master.seed.json || true

echo "✅ Rollback local restauré depuis $BACKUP"
echo "Pour remettre la version précédente en ligne :"
echo "firebase deploy --only functions:assignRandomMissionRoutes08,functions:getMyMissionRoute08,functions:acceptMission,hosting"
