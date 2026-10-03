#!/usr/bin/env bash
set -euo pipefail

if [[ ! -f functions/index.js || ! -f public/app.js ]]; then
  echo "❌ Lance ce script depuis la racine du projet Spy Party Firebase."
  exit 1
fi

node --check functions/index.js
node --check public/app.js
node tools/test-routes-08.mjs

echo "🚀 Déploiement BUILD 0.8 — functions + hosting"
firebase deploy --only functions,hosting

echo
echo "✅ Déploiement terminé."
echo "⚠️ Crée une NOUVELLE session avant de tester les parcours aléatoires."
echo "QR terrain : https://spy-party-b48ad.web.app/?loc=TOKEN_LIEU"
echo "Pour produire le CSV des liens QR : node tools/build-qr-urls-08.mjs data/master.seed.json"
