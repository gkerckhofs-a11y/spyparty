#!/usr/bin/env bash
set -e

ROOT="$(pwd)"
if [ ! -f "$ROOT/functions/index.js" ] || [ ! -f "$ROOT/public/app.js" ]; then
  echo "❌ Lancez ce script depuis ~/SPY_PARTY/spy_party_firebase_v01"
  exit 1
fi

STAMP="$(date +%Y%m%d_%H%M%S)"
mkdir -p "backups/build_0_7_$STAMP"
cp functions/index.js "backups/build_0_7_$STAMP/index.js"
cp public/app.js "backups/build_0_7_$STAMP/app.js"
cp public/styles.css "backups/build_0_7_$STAMP/styles.css"
cp data/master.seed.json "backups/build_0_7_$STAMP/master.seed.json"

echo "✓ Sauvegarde : backups/build_0_7_$STAMP"

# Certains tests précédents ont déjà appliqué le verrouillage du scope.
# On normalise uniquement ce petit bloc vers la base 0.6 afin que le patch
# unifié puisse s'appliquer proprement, puis le BUILD 0.7 remet le verrou.
python3 - <<'PY'
from pathlib import Path
import re
p=Path('functions/index.js')
s=p.read_text(encoding='utf-8')
patterns = [
    r'''\s*// PERSONAL / AGENCY est une propriété structurelle du moteur\.\n\s*// Une ancienne valeur Firestore ne doit jamais pouvoir changer\n\s*// la nature d'une mission canonique\.\n\s*scope: base\.scope,''',
    r'''\s*// PERSONAL / AGENCY est structurel : une ancienne valeur Firestore\n\s*// ne peut pas changer la nature canonique d'une mission\.\n\s*scope: base\.scope,''',
    r'''\s*scope: base\.scope,'''
]
for pattern in patterns:
    m=re.search(pattern,s)
    if m:
        prefix='\n    '
        s=s[:m.start()]+prefix+'scope: clean(data.scope).toUpperCase() || base.scope,'+s[m.end():]
        break
p.write_text(s,encoding='utf-8')
PY

patch --forward -p1 < BUILD_0_7.patch


node --check functions/index.js
node --check public/app.js
node --check tools/upgrade-build-07.mjs
node tools/check-build.mjs

echo ""
echo "✅ BUILD 0.7 appliqué au code local."
echo "   Étape suivante : chmod +x DEPLOY_BUILD_0_7.sh && ./DEPLOY_BUILD_0_7.sh"
