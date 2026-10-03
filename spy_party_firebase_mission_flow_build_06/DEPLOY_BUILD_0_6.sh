#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
node --check functions/index.js
node --check public/app.js
node --check tools/upgrade-build-06.mjs
node tools/check-build.mjs

# Les nouvelles fonctions sont déployées d'abord, puis les fonctions gameplay modifiées.
firebase deploy --only functions:sendOrganizerNotification,functions:markNotificationsRead,functions:notificationEventRouter
firebase deploy --only functions:submitInfiltration,functions:abandonMission,functions:expirePersonalTimedMission
firebase deploy --only functions:scanLocation,functions:submitMissionAnswer,functions:submitIntelMission,functions:confirmForeignContact
firebase deploy --only functions:submitCheckmate,functions:saveAppSettings,functions:getOrganizerSettings
firebase deploy --only firestore:rules,hosting

cd tools
GOOGLE_CLOUD_PROJECT=spy-party-b48ad GCLOUD_PROJECT=spy-party-b48ad node upgrade-build-06.mjs
cd ..

echo "✅ Spy Party 0.6 déployé"
