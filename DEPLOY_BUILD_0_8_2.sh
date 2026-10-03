#!/usr/bin/env bash
set -euo pipefail

cd ~/SPY_PARTY/spy_party_firebase_v01

node --check functions/index.js
node --check public/app.js
node tools/test-routes-082.mjs

echo
echo "🚀 BUILD 0.8.2 — déploiement ciblé"

# Parcours aléatoires + lecture du parcours
firebase deploy --only \
functions:assignRandomMissionRoutes08,functions:getMyMissionRoute08

# M01 = 3 collègues
firebase deploy --only \
functions:createSession,functions:claimAgent,functions:submitFamilyContact

# Paramètres missions + acceptation
firebase deploy --only \
functions:getOrganizerSettings,functions:saveMissionSettings,functions:acceptMission

# Interface
firebase deploy --only hosting

echo
echo "✅ BUILD 0.8.2 déployée."
echo "⚠️ Créer ensuite une NOUVELLE partie."
echo "ℹ️ Le pont des anciens QR Apps Script reste une étape séparée."
