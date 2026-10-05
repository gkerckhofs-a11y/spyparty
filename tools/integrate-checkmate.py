"""One-time checked wiring; no Firebase operations and no production configuration."""
from pathlib import Path
import subprocess

def replace(path, old, new):
    p=Path(path); s=p.read_text()
    if s.count(old)!=1: raise RuntimeError(f'{path}: expected one anchor, found {s.count(old)}: {old[:80]!r}')
    p.write_text(s.replace(old,new,1))

# Backend creation, admission and the actual Checkmate endpoint only.
replace('functions/index.js', '  const sessionId = sessionIdNow();', '  const checkmateSetup = checkmateLetters.prepareCreation(request.data || {}, selected);\n  const sessionId = sessionIdNow();')
replace('functions/index.js', '    ...registrationFields.session,', '    ...registrationFields.session,\n    ...(checkmateSetup ? { checkmateLetters: checkmateSetup.rule } : {}),')
replace('functions/index.js', '  batch.set(sessionRef.collection("public").doc("appConfig"), {', '''  if (checkmateSetup) {
    batch.set(sessionRef.collection("admin").doc("checkmateConfig"), checkmateSetup.config);
    batch.set(sessionRef.collection("admin").doc("checkmateLetters"), checkmateSetup.registry);
  }
  batch.set(sessionRef.collection("public").doc("appConfig"), {''')
replace('functions/index.js', '      normalizePlayerMissions, canonicalAgentCode\n', '      normalizePlayerMissions, canonicalAgentCode, prepareGameplay: checkmateLetters.prepareAdmission\n')
p=Path('functions/index.js'); s=p.read_text(); marker='exports.submitCheckmate = onCall(async request => {'
if s.count(marker)!=1: raise RuntimeError('Checkmate endpoint missing')
a,b=s.split(marker)
anchor='  await getActiveSession(sessionId, true);'
if anchor not in b: raise RuntimeError('Checkmate active-session guard missing')
b=b.replace(anchor, '''  const { session: finalSession } = await getActiveSession(sessionId, true);
  if (finalSession.checkmateLetters !== undefined) return checkmateLetters.checkmate(request);''',1)
p.write_text(a+marker+b+'''

// Final letters are independent of collected-info and Course Express policies.
const checkmateLetters = require("./lib/checkmate-letters").createCheckmateLetters({
  db, Timestamp, HttpsError, getMissions: () => MISSION, nowMs: () => Date.now()
});
exports.getCheckmateLettersStatus = onCall(checkmateLetters.status);
exports.syncCheckmateLettersOnPlayer = onDocumentWritten({
  document: "sessions/{sessionId}/players/{playerId}", region: "europe-west1"
}, async event => {
  const before = event.data?.before?.exists ? event.data.before.data() : null;
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  if (!after?.agencyId) return;
  const signature = p => JSON.stringify([p?.participation, p?.missions, p?.activeMissionIds, p?.completedMissionIds]);
  if (signature(before) !== signature(after)) await checkmateLetters.syncLetters(event.params.sessionId, after.agencyId);
});
exports.syncCheckmateLettersOnSession = onDocumentWritten({
  document: "sessions/{sessionId}", region: "europe-west1"
}, async event => {
  const before = event.data?.before?.exists ? event.data.before.data() : null;
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  if (after?.checkmateLetters?.version !== 1 || after.status !== "RUNNING" ||
      (before?.status === after.status && before?.registrationRevision === after.registrationRevision)) return;
  await Promise.all(AGENCY_ORDER.map(agencyId => checkmateLetters.syncLetters(event.params.sessionId, agencyId)));
});
''')
replace('functions/lib/registration.js','  normalizePlayerMissions, canonicalAgentCode }) {','  normalizePlayerMissions, canonicalAgentCode, prepareGameplay }) {')
replace('functions/lib/registration.js','    const original = data || fresh.player;','''    const original = data || fresh.player;
    const gameplay = prepareGameplay ? await prepareGameplay({ tx, sessionRef, session, playerId, player: original }) : { patch: {}, save() {} };''')
replace('functions/lib/registration.js','    const patch = { participation: next, uid, claimedAt: original.claimedAt || now };','    const patch = { ...gameplay.patch, participation: next, uid, claimedAt: original.claimedAt || now };')
replace('functions/lib/registration.js','    // No existing dossier, score or collective document is rewritten.','    gameplay.save();\n    // No existing dossier, score or collective document is rewritten.')
# Optional settings must participate in creation idempotency without changing old fingerprints.
replace('functions/lib/session-creation.js', '    const own = name => Object.hasOwn(data, name);', '''    const own = name => Object.hasOwn(data, name);
    if (own("checkmateLetters")) {
      if (meta.mode === "LEGACY") fail("invalid-argument", "Checkmate par lettres exige une nouvelle session explicite.");
      try { require("./checkmate-letters").settings(data.checkmateLetters); }
      catch (_) { fail("invalid-argument", "Règle de clôture Checkmate invalide."); }
    }''')
replace('functions/lib/session-creation.js','    const fingerprint = hash({ mode: meta.mode,','    const fingerprint = hash({ ...(own("checkmateLetters") ? { checkmateLetters: data.checkmateLetters } : {}), mode: meta.mode,')
replace('functions/lib/session-creation.js','            mode: context.meta.mode, locationQrSetId:', '            ...(request.data.checkmateLetters !== undefined ? { checkmateLetters: request.data.checkmateLetters } : {}),\n            mode: context.meta.mode, locationQrSetId:')

# Explicit organizer selection; old-mode defaults and old request tests remain unchanged.
replace('public/session-creation.js','    const all = [refresh, mode, capacity, qr, ack, paper, createButton];','    const all = [refresh, mode, capacity, qr, ack, paper, createButton, letters, letterPolicy];')
replace('public/session-creation.js','    const info = el("p",', '''    const letters = field("newSessionCheckmateLetters", "Activer le nouveau Checkmate par lettres (remplace les quatre anciennes réponses)."); letters.type = "checkbox"; letters.className = ""; letters.checked = false;
    const letterPolicy = field("newSessionLetterPolicy", "Condition de remise de la lettre", "select");
    for (const [value, label] of [["", "Choisir explicitement…"], ["TREATED", "Parcours traité : échecs et abandons admis, Family Reunion réussie"], ["SUCCESS_ONLY", "Toutes les missions réussies — un échec peut bloquer le final"]]) { const option = el("option", label); option.value = value; letterPolicy.appendChild(option); }
    letterPolicy.value = "";
    const info = el("p",''')
replace('public/session-creation.js','      capacity.parentElement.hidden = !experimental;', '''      letters.parentElement.hidden = !experimental; letterPolicy.parentElement.hidden = !experimental || !letters.checked;
      letters.disabled = letterPolicy.disabled = busy || !!pending || !options || !options.current.canCreate;
      capacity.parentElement.hidden = !experimental;''')
replace('public/session-creation.js','    mode.onchange = changed;', '    mode.onchange = changed;\n    letters.onchange = letterPolicy.onchange = changed;')
replace('public/session-creation.js','        const label = mode.value === "LEGACY"', '''        if (mode.value !== "LEGACY" && letters.checked && !["TREATED", "SUCCESS_ONLY"].includes(letterPolicy.value)) { status.textContent = "Choisissez la condition de remise des lettres Checkmate."; return; }
        const label = mode.value === "LEGACY"''')
replace('public/session-creation.js','        pending = Object.freeze(data);','''        if (mode.value !== "LEGACY" && letters.checked) data.checkmateLetters = Object.freeze({ version: 1, completionPolicy: letterPolicy.value });
        pending = Object.freeze(data);''')
replace('public/session-creation.js','(request.courseExpressMode !== undefined && result.creation.courseExpressMode !== request.courseExpressMode))', '(request.courseExpressMode !== undefined && result.creation.courseExpressMode !== request.courseExpressMode) ||\n            (request.checkmateLetters && JSON.stringify(result.creation.checkmateLetters) !== JSON.stringify(request.checkmateLetters)))')

# Dedicated final panel. The old four fields remain available only for old sessions.
replace('public/app.js','  } else if (missionId === "M12") {','  } else if (missionId === "M12") {\n    if (currentSession?.checkmateLetters?.version === 1) return "";')
replace('public/app.js','  let terminalClosed = false, superseded = false, departureControls = null;', '  let terminalClosed = false, superseded = false, departureControls = null, checkmateControls = null;')
replace('public/app.js','  disposeDepartureTerminal = () => { superseded = true; departureControls?.dispose(); };', '  disposeDepartureTerminal = () => { superseded = true; departureControls?.dispose(); checkmateControls?.dispose(); };')
replace('public/app.js','    terminalClosed = true;\n    stopPlayerListeners();','    terminalClosed = true;\n    checkmateControls?.dispose();\n    stopPlayerListeners();')
replace('public/app.js','    if (!terminalClosed && !superseded) next(snap);','    if (!terminalClosed && !superseded) { next(snap); checkmateControls?.update(); }')
replace('public/app.js','  playerTimer = setInterval(() => {','''  checkmateControls = SpyCheckmateLetters.mount({
    missionHost: document.getElementById("missionBoard")?.parentElement, call,
    getContext: () => ({ uid: auth.currentUser?.uid, sessionId: currentPlayerSessionId,
      playerId: currentPlayerId, player: currentPlayer, session: currentSession })
  });
  checkmateControls?.update(true);
  playerTimer = setInterval(() => {''')
replace('public/index.html','  <script src="/app.js"></script>','  <script src="/checkmate-letters.js"></script>\n  <script src="/app.js"></script>')
replace('tests/runtime.test.mjs', "import test from 'node:test';", "import test from 'node:test';\nimport { registerCheckmateLetterCases } from './checkmate-letter-cases.mjs';")
replace('tests/runtime.test.mjs', "'./lib/infiltration-award'", "'./lib/infiltration-award','./lib/checkmate-letters'")
p=Path('tests/runtime.test.mjs');p.write_text(p.read_text()+'\nregisterCheckmateLetterCases({ test, assert, load, plain });\n')
print('WIRED: isolated letters, explicit completion policy, new-session fingerprint, actual handlers and player panel')
