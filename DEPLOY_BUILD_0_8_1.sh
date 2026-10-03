#!/usr/bin/env bash
set -euo pipefail
if [[ ! -f functions/index.js || ! -f public/app.js ]]; then
  echo "❌ Lance ce script depuis ~/SPY_PARTY/spy_party_firebase_v01"
  exit 1
fi
node --check functions/index.js
node --check public/app.js
node tools/test-routes-081.mjs

echo "🚀 BUILD 0.8.1 — déploiement prudent"
# Les deux callables de route portent encore le suffixe 08 pour compatibilité.
firebase deploy --only functions:assignRandomMissionRoutes08,functions:getMyMissionRoute08
firebase deploy --only functions:acceptMission
firebase deploy --only hosting

echo
printf '%s\n' "✅ BUILD 0.8.1 déployé." \
  "⚠️ Crée une NOUVELLE session pour régénérer les parcours." \
  "QR Firebase : https://spy-party-b48ad.web.app/?loc=TOKEN_LIEU" \
  "CSV QR : node tools/build-qr-urls-081.mjs data/master.seed.json"
