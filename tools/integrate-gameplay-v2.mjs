import fs from 'node:fs';
import crypto from 'node:crypto';
const read = file => fs.readFileSync(file, 'utf8');
function once(s,a,b) { if (s.split(a).length !== 2) throw new Error('Expected one integration anchor: '+a.slice(0,110)); return s.replace(a,b); }
function section(s,a,b,fn) { const i=s.indexOf(a),j=s.indexOf(b,i);if(i<0||j<=i)throw new Error('Missing section '+a);return s.slice(0,i)+fn(s.slice(i,j))+s.slice(j); }
function verify(s,sha) { const b=Buffer.from(s);if(crypto.createHash('sha1').update(Buffer.from(`blob ${b.length}\0`)).update(b).digest('hex')!==sha)throw new Error('Base changed; refusing unverified integration'); }
let server=read('functions/index.js');
// The base tree is pinned by the workflow. Every textual edit also has a unique anchor.
server=section(server,'exports.createSession = onCall(','exports.startSession =',s=>{
  s=once(s,'  const sessionId = sessionIdNow();','  const gameplaySetup = await gameplayV2.prepareCreation(request.data || {}, agencyMap, selected);\n  const sessionId = sessionIdNow();');
  s=once(s,'    ...registrationFields.session,','    ...registrationFields.session,\n    ...(gameplaySetup ? { gameplayRules: gameplaySetup.rule } : {}),');
  s=once(s,'      agentKey: agent.id,','      agentKey: agent.id,\n      ...(gameplaySetup ? gameplaySetup.playerFields(agent.id) : {}),');
  s=once(s,'  batch.set(sessionRef.collection("public").doc("appConfig"), {',
    '  if (gameplaySetup) {\n    batch.set(sessionRef.collection("privateGame").doc("config"), gameplaySetup.config);\n    batch.set(sessionRef.collection("privateGame").doc("letters"), gameplaySetup.letters);\n  }\n\n  batch.set(sessionRef.collection("public").doc("appConfig"), {');
  return s;
});
server=once(server,'      normalizePlayerMissions, canonicalAgentCode\n    });','      normalizePlayerMissions, canonicalAgentCode, prepareGameplay: gameplayV2.prepareAdmission\n    });');
server=section(server,'exports.submitCheckmate = onCall(','// === BUILD 0.8 RANDOM ROUTES BEGIN ===',s=>once(s,
 '  await getActiveSession(sessionId, true);',
 '  const { session: finalSession } = await getActiveSession(sessionId, true);\n  if (finalSession.gameplayRules?.version === 2) return gameplayV2.checkmate(request);'));
server+=`

// Gameplay V2 is frozen on explicitly created sessions, never migrated in place.
const gameplayV2 = require("./lib/gameplay-v2").createGameplayV2({
  db, Timestamp, HttpsError, getMissions: () => MISSION,
  normalizePlayerMissions, protocolFor: recognitionProtocolFor
});
exports.submitCollectedInfo = onCall(request => gameplayV2.collect(request));
exports.getGameplayV2Status = onCall(async request => {
  await refreshMissionConfig();
  return gameplayV2.status(request);
});
exports.syncGameplayV2OnPlayer = onDocumentWritten({
  document: "sessions/{sessionId}/players/{playerId}", region: "europe-west1"
}, async event => {
  const before = event.data?.before?.exists ? event.data.before.data() : null;
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  if (!after?.agencyId) return;
  const changed = !before || JSON.stringify([before.participation, before.activeMissionIds, before.completedMissionIds]) !==
    JSON.stringify([after.participation, after.activeMissionIds, after.completedMissionIds]);
  if (changed) await gameplayV2.syncLetters(event.params.sessionId, after.agencyId);
});
exports.syncGameplayV2OnSession = onDocumentWritten({
  document: "sessions/{sessionId}", region: "europe-west1"
}, async event => {
  const before = event.data?.before?.exists ? event.data.before.data() : null;
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  if (after?.gameplayRules?.version !== 2 || after.status !== "RUNNING" ||
      (before?.status === after.status && before?.registrationRevision === after.registrationRevision)) return;
  await Promise.all(AGENCY_ORDER.map(agencyId => gameplayV2.syncLetters(event.params.sessionId, agencyId)));
});
`;
let registration=read('functions/lib/registration.js');
registration=once(registration,'  normalizePlayerMissions, canonicalAgentCode }) {','  normalizePlayerMissions, canonicalAgentCode, prepareGameplay }) {');
registration=once(registration,'    const original = data || fresh.player;','    const original = data || fresh.player;\n    const gameplay = prepareGameplay ? await prepareGameplay({ tx, sessionRef, session, playerId, player: original }) : { patch: {}, save() {} };');
registration=once(registration,'    const patch = { participation: next, uid, claimedAt: original.claimedAt || now };','    const patch = { ...gameplay.patch, participation: next, uid, claimedAt: original.claimedAt || now };');
registration=once(registration,'    // No existing dossier, score or collective document is rewritten.','    gameplay.save();\n    // No existing dossier, score or collective document is rewritten.');
let creation=read('functions/lib/session-creation.js');
creation=once(creation,'    const fingerprint = hash({ mode: meta.mode, projectId: meta.projectId, expectedSessionId: meta.expectedSessionId,',
 '    let gameplay = null;\n    if (Object.hasOwn(data, "gameplayV2")) {\n      if (meta.mode === "LEGACY") fail("invalid-argument", "Les nouvelles règles exigent le mode de participation explicite.");\n      try { gameplay = require("./gameplay-v2").settings(data.gameplayV2); } catch (_) { fail("invalid-argument", "Réglages des nouvelles règles invalides."); }\n    }\n    const fingerprint = hash({ gameplay, mode: meta.mode, projectId: meta.projectId, expectedSessionId: meta.expectedSessionId,');
// Existing request receipts were computed without a gameplay key: preserve their exact hash.
creation=once(creation,'const fingerprint = hash({ gameplay, mode:', 'const fingerprint = hash({ ...(gameplay ? { gameplay } : {}), mode:');
let course=read('functions/lib/course-express-award.js');
course=once(course,'const Scoring = require("./scoring");','const Scoring = require("./scoring");\nconst { validAssignment } = require("./gameplay-v2");');
course=once(course,'      const required = mission.requiredScans ?? 2, allowed = mission.allowedLocations ?? [];',
 '      const assigned = session.gameplayRules?.version === 2;\n      if (assigned && !validAssignment(player.courseAssignment, playerId)) fail("Vos deux points assignés sont absents ou incohérents. Contactez l’organisateur.");\n      const required = assigned ? 2 : (mission.requiredScans ?? 2);\n      const allowed = assigned ? player.courseAssignment.targets.map(p => p.id) : (mission.allowedLocations ?? []);\n      const ordered = assigned ? false : mission.ordered === true;');
course=course.replaceAll('mission.ordered === true && allowed.length','ordered && allowed.length').replace('ordered: mission.ordered === true','ordered');
let app=read('public/app.js');
app=once(app,'    const required = Math.max(1, Number(meta.requiredScans || 2));','    const required = currentPlayer?.courseAssignment ? 2 : Math.max(1, Number(meta.requiredScans || 2));');
app=once(app,'      ${scannerButton("SCANNER UN QR DE TERRAIN", missionId)}','      ${typeof SpyGameplayV2 !== "undefined" ? SpyGameplayV2.courseHtml(currentPlayer, esc) : ""}\n      ${scannerButton(currentPlayer?.courseAssignment ? "SCANNER UN DES DEUX POINTS ASSIGNÉS" : "SCANNER UN QR DE TERRAIN", missionId)}');
app=once(app,'  } else if (missionId === "M12") {','  } else if (missionId === "M12") {\n    if (currentSession?.gameplayRules?.version === 2) return "";');
app=once(app,'  let terminalClosed = false, superseded = false, departureControls = null;','  let terminalClosed = false, superseded = false, departureControls = null, gameplayControls = null;');
app=once(app,'  disposeDepartureTerminal = () => { superseded = true; departureControls?.dispose(); };','  disposeDepartureTerminal = () => { superseded = true; departureControls?.dispose(); gameplayControls?.dispose(); };');
app=once(app,'    terminalClosed = true;\n    stopPlayerListeners();','    terminalClosed = true;\n    gameplayControls?.dispose();\n    stopPlayerListeners();');
app=once(app,'    if (!terminalClosed && !superseded) next(snap);','    if (!terminalClosed && !superseded) { next(snap); gameplayControls?.update(); }');
app=once(app,'  playerTimer = setInterval(() => {',
 '  if (typeof SpyGameplayV2 !== "undefined") gameplayControls = SpyGameplayV2.mount({\n    intelHost: document.getElementById("acquiredIntel")?.parentElement,\n    missionHost: document.getElementById("missionBoard")?.parentElement, call,\n    getContext: () => ({ sessionId: currentPlayerSessionId, playerId: currentPlayerId, player: currentPlayer, session: currentSession })\n  });\n  gameplayControls?.update(true);\n\n  playerTimer = setInterval(() => {');
let ui=read('public/session-creation.js');
ui=once(ui,'    const info = el("p",',
 '    const v2 = field("newSessionGameplayV2", "Nouvelles règles : deux points attribués, info collectée et finale par lettres."); v2.type = "checkbox"; v2.className = ""; v2.checked = true;\n    const penalty = field("newSessionPhrasePenalty", "Points retirés pour une phrase compromise (proposition modifiable : 50)"); penalty.type = "number"; penalty.min = "1"; penalty.max = "1000"; penalty.value = "50";\n    const tolerance = field("newSessionPhraseTolerance", "Correspondance minimale d’une phrase en % (proposition : 90)"); tolerance.type = "number"; tolerance.min = "85"; tolerance.max = "100"; tolerance.value = "90";\n    const info = el("p",');
ui=once(ui,'const all = [refresh, mode, capacity, qr, ack, paper, createButton];','const all = [refresh, mode, capacity, qr, ack, paper, createButton, v2, penalty, tolerance];');
ui=once(ui,'      capacity.parentElement.hidden = !experimental; ack.parentElement.hidden = !experimental;',
 '      capacity.parentElement.hidden = !experimental; ack.parentElement.hidden = !experimental;\n      v2.parentElement.hidden = !experimental; penalty.parentElement.hidden = tolerance.parentElement.hidden = !experimental || !v2.checked;\n      v2.disabled = penalty.disabled = tolerance.disabled = busy || !!pending || !options;');
ui=once(ui,'    mode.onchange = changed;','    mode.onchange = changed;\n    v2.onchange = controls;');
ui=once(ui,'        const label = mode.value === "LEGACY"',
 '        if (mode.value !== "LEGACY" && v2.checked && (!Number.isSafeInteger(Number(penalty.value)) || Number(penalty.value) < 1 || Number(penalty.value) > 1000 || !Number.isSafeInteger(Number(tolerance.value)) || Number(tolerance.value) < 85 || Number(tolerance.value) > 100)) { status.textContent = "Vérifiez la pénalité (1–1000) et la tolérance (85–100 %)."; return; }\n        const label = mode.value === "LEGACY"');
ui=once(ui,'        pending = Object.freeze(data);','        if (mode.value !== "LEGACY" && v2.checked) data.gameplayV2 = Object.freeze({ version: 2, phrasePenalty: Number(penalty.value), phraseTolerance: Number(tolerance.value) });\n        pending = Object.freeze(data);');
let rules=read('firestore.rules');
rules=once(rules,'    match /agencies/{docId} {\n      allow read: if signedIn();',
 '    // Protocols contain the phrases used by Info collectée. Players already\n    // receive their own protocol on their owner-only player document.\n    match /agencies/{docId} {\n      allow read: if organizer();');
let html=once(read('public/index.html'),'  <script src="/app.js"></script>','  <script src="/gameplay-v2.js"></script>\n  <script src="/app.js"></script>');
let tests=read('tests/runtime.test.mjs');
tests=once(tests,"import { registerIntelMissionAwardCases } from './intel-mission-award-cases.mjs';",
 "import { registerIntelMissionAwardCases } from './intel-mission-award-cases.mjs';\nimport { registerGameplayV2Cases } from './gameplay-v2-cases.mjs';");
tests=once(tests,"'./lib/intel-mission-awards'].includes(name)","'./lib/intel-mission-awards','./lib/gameplay-v2'].includes(name)");
tests+='\nregisterGameplayV2Cases({ test, assert, load, plain });\n';
for(const [path,value] of Object.entries({'functions/index.js':server,'functions/lib/registration.js':registration,'functions/lib/session-creation.js':creation,'functions/lib/course-express-award.js':course,
 'public/app.js':app,'public/session-creation.js':ui,'public/index.html':html,'firestore.rules':rules,'tests/runtime.test.mjs':tests})) fs.writeFileSync(path,value);
console.log('GAMEPLAY_V2_INTEGRATED: new sessions only; fixed targets, protocol penalties, letter finale; no deployment');
