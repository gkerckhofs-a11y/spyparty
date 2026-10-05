"""One-time source integration. No Firebase, credentials or production data.
The source commits are immutable; replacements fail rather than guess context.
"""
from pathlib import Path
import subprocess

BASE = '57ce05ec4e227c7e745e8f0a1c9beacdd55c1686'
INFO = '36fa85a5f7222e20384972adbb3a83189560d407'

def source(commit, path):
    return subprocess.check_output(['git', 'show', f'{commit}:{path}'], text=True)

def replace(path, old, new):
    p = Path(path)
    s = p.read_text()
    if s.count(old) != 1:
        raise RuntimeError(f'{path}: expected exactly one integration anchor ({old[:70]!r}), got {s.count(old)}')
    p.write_text(s.replace(old, new, 1))

for path in ['functions/lib/collected-info.js', 'public/collected-info.js',
             'tests/collected-info-cases.mjs', 'tests/collected-info-ui.test.mjs']:
    p = Path(path)
    if p.exists():
        raise RuntimeError(f'{path} already exists; refusing to overwrite it')
    p.write_text(source(INFO, path))
for path in ['firestore.rules', 'public/score-audit.js']:
    p = Path(path)
    if p.read_text() != source(BASE, path):
        raise RuntimeError(f'{path} diverged; inspect before replacing')
    p.write_text(source(INFO, path))

old = source(BASE, 'functions/index.js')
info = source(INFO, 'functions/index.js')
if not info.startswith(old):
    raise RuntimeError('Info collectee backend is not a pure append')
p = Path('functions/index.js')
p.write_text(p.read_text() + info[len(old):])

replace('tests/runtime.test.mjs', "import test from 'node:test';", "import test from 'node:test';\nimport { registerCollectedInfoCases } from './collected-info-cases.mjs';")
replace('tests/runtime.test.mjs', "'./lib/infiltration-award'", "'./lib/infiltration-award','./lib/collected-info'")
p = Path('tests/runtime.test.mjs')
p.write_text(p.read_text() + '\nregisterCollectedInfoCases({ test, assert, load, plain });\n')

replace('public/app.js', 'let currentPlayer = null;', 'let currentPlayer = null;\nlet collectedInfoPlayer = null;')
replace('public/app.js', 'function stopPlayerListeners() {', 'function stopPlayerListeners() {\n  if (typeof collectedInfoPlayer !== "undefined") { collectedInfoPlayer?.dispose(); collectedInfoPlayer = null; }')
replace('public/app.js', '\n}\n\nfunction renderProtocol() {', '\n  refreshCollectedInfoPlayer();\n}\n\nfunction renderProtocol() {')
replace('public/app.js', '  organizerUnsubs.push(() => scoreAudit?.dispose());', '''  organizerUnsubs.push(() => scoreAudit?.dispose());
  const collectedInfoOrganizer = SpyCollectedInfo.mountOrganizer({
    host: document.getElementById("cards").parentElement.parentElement, call,
    getContext: () => ({ uid: auth.currentUser?.uid, sessionId: currentOrgSessionId })
  });
  organizerUnsubs.push(() => collectedInfoOrganizer?.dispose());''')
p = Path('public/app.js')
s = p.read_text()
anchor = 'scoreAudit?.contextChanged();'
if s.count(anchor) != 2:
    raise RuntimeError('Unexpected number of organizer context hooks')
s = s.replace(anchor, anchor + '\n      collectedInfoOrganizer?.contextChanged();')
p.write_text(s)
replace('public/app.js', '    currentSession = snap.data();\n    departureControls?.refresh();', '    currentSession = snap.data();\n    departureControls?.refresh();\n    refreshCollectedInfoPlayer();')
info_app = source(INFO, 'public/app.js')
marker = '\nfunction refreshCollectedInfoPlayer() {'
if info_app.count(marker) != 1:
    raise RuntimeError('Missing Info collectee player hook')
p.write_text(p.read_text() + '\n' + marker + info_app.split(marker)[1])
replace('public/index.html', '  <script src="/app.js"></script>', '  <script src="/collected-info.js"></script>\n  <script src="/app.js"></script>')

Path('docs/RELEASE_V2.md').write_text('''# Spy Party — candidat unifie

Branche de travail unique : `release/spy-party-v2`.
Publication Firebase manuelle par Guilz. Aucun workflow de deploiement.

## Integration du 5 octobre 2026

- Base exacte : PR30 / `911965cdf19eb994cc4221f00d0d30ec04fe1d7a`, contenant Course Express et les gains de contacts et Infiltration des PR27/28.
- Info collectee reprise de PR29 / `36fa85a5f7222e20384972adbb3a83189560d407`, sans reprendre les anciens calculs contradictoires de PR26.
- Deux lieux nommes attribues a l'activation de Course Express, attribution et chrono persistants. L'ordre des scans est libre.
- Info collectee : penalite, tolerance et delai choisis explicitement avant le depart dans le panneau organisateur. Une decouverte par phrase et par agence qui la rapporte ; aucune penalite repetee par les collegues. Le solde ne devient pas negatif et une decouverte a zero est consommee.
- Le total reste `score = personalPoints + agencyBonus` ; le bonus net peut etre negatif. Eyes Only / M04 reste sans prorata.

Le final a lettres de PR26 ne doit pas etre fusionne avec son ancien module de penalites, ni ses versions precedentes des gains. Il fait l'objet d'une reprise isolee dans ce candidat.

## Etat des verifications

Lire les resultats GitHub Actions sur le commit exact. Les tests de cette premiere integration utilisent Firestore et DOM simules ; aucun acces Firebase, aucune operation sur une partie reelle et aucune fusion dans main.
Ce document n'annonce pas l'application prete pour un evenement. La recette integrale et les verifications sur appareils restent necessaires.
''')
print('INTEGRATED: named Course Express + collected information; current scoring and M04 retained')
