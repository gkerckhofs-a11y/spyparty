#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

echo "== Spy Party Firebase BUILD 0.2 =="
echo "Installation des dépendances Functions…"
(
  cd functions
  npm install
)

echo "Contrôle syntaxe…"
node --check functions/index.js
node --check public/app.js

echo "Déploiement Functions + Firestore Rules + Hosting…"
firebase deploy --only functions,firestore:rules,hosting

echo "Terminé. Créez une NOUVELLE session de test depuis ?organizer=1."
