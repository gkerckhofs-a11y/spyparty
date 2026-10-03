#!/usr/bin/env bash
set -e

ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"

echo "=== SPY PARTY · BUILD 0.7 · ADAPTIVE INTELLIGENCE ==="
node --check functions/index.js
node --check public/app.js
node --check tools/upgrade-build-07.mjs
node tools/test-adaptive-intel-07.mjs
node tools/check-build.mjs

# Déploiement séquentiel : évite les ratés API observés lors des gros lots.
for fn in \
  createSession \
  submitIntelMission \
  getOrganizerSettings \
  saveMissionSettings \
  getIntelNetworkStatus \
  claimAgent \
  scanLocation \
  submitMissionAnswer \
  abandonMission \
  submitInfiltration
  do
    echo "--- deploy $fn ---"
    firebase deploy --only "functions:$fn"
  done

firebase deploy --only hosting

cd tools
GOOGLE_CLOUD_PROJECT=spy-party-b48ad GCLOUD_PROJECT=spy-party-b48ad node upgrade-build-07.mjs
cd ..

echo ""
echo "✅ BUILD 0.7 déployé. Créez maintenant une nouvelle session de test."
