import fs from 'node:fs';
import crypto from 'node:crypto';
const read = path => fs.readFileSync(path, 'utf8');
function once(text, from, to) { if (text.split(from).length !== 2) throw new Error('Expected one anchor: '+from.slice(0,100)); return text.replace(from,to); }
function check(text, sha) { const b=Buffer.from(text); if(crypto.createHash('sha1').update(Buffer.from(`blob ${b.length}\0`)).update(b).digest('hex')!==sha)throw new Error('Base changed; no blind integration'); }
let server=read('functions/index.js');check(server,'8d5bdfaa4db743a1ebaa775bcdc3396ef2283d62');
server=once(server,'const registration = require("./lib/registration");','const registration = require("./lib/registration");\nconst fieldRulesSupport = require("./lib/field-rules");');
server=once(server,'  const distribution = distributionFor(\n    playerCount,',`  Object.assign(registrationFields.session, fieldRulesSupport.creationFields(request.data || {}));
  if (registrationFields.session.fieldRulesVersion) registrationFields.player.fieldRulesVersion = registrationFields.session.fieldRulesVersion;

  const distribution = distributionFor(
    playerCount,`);
server=once(server,'  batch.set(sessionRef, {\n    sessionId,',`  if (registrationFields.session.fieldRulesVersion) {
    batch.set(sessionRef.collection("admin").doc("fieldRules"), fieldRules.privateConfig(agencyMap, recognitionProtocolFor, MISSION.M12.pointsAgency));
  }
  batch.set(sessionRef, {
    sessionId,`);
server=once(server,'async function ensurePersonalTimedMissionStarted(sessionId, playerId) {',
 'async function ensurePersonalTimedMissionStarted(sessionId, playerId) {\n  await fieldRules.ensureRace(sessionId, playerId);');
// Preserve the established clock across all normalizer callers. For assigned
// races exactly two posts are authoritative, regardless of the global fallback.
server=once(server,'    const required = Math.max(1, Number(mission.requiredScans || 2));\n    missions[missionId] = {',
 '    const required = row.assignedLocations?.length === 2 ? 2 : Math.max(1, Number(mission.requiredScans || 2));\n    missions[missionId] = {');
server=once(server,'      durationMinutes: Math.max(1, Number(mission.durationMinutes || 5)),\n      progressValue:',
 '      durationMinutes: Math.max(1, Number(row.durationMinutes ?? mission.durationMinutes ?? 5)),\n      progressValue:');
const finalStart=server.indexOf('exports.submitCheckmate = onCall('), finalEnd=server.indexOf('// === BUILD 0.8 RANDOM ROUTES BEGIN ===',finalStart);
if(finalStart<0||finalEnd<=finalStart)throw new Error('Missing final handler');
let final=server.slice(finalStart,finalEnd);
final=once(final,'  requireAuth(request);','  requireAuth(request);\n  const fieldFinal = await fieldRules.finalSubmission(request);\n  if (fieldFinal.handled) return fieldFinal;');
server=server.slice(0,finalStart)+final+server.slice(finalEnd);
server+=`

// Requested gameplay revision. Only newly selected FIELD_V2 sessions use it.
const fieldRules = fieldRulesSupport.createFieldRules({
  db, Timestamp, HttpsError, getMission: id => MISSION[id], normalizePlayerMissions
});
exports.getFieldStatus = onCall(request => fieldRules.status(request));
exports.submitCollectedProtocols = onCall(request => fieldRules.collect(request));
exports.syncFieldRulesOnPlayer = onDocumentWritten({
  document: "sessions/{sessionId}/players/{playerId}", region: "europe-west1"
}, async event => {
  const before = event.data?.before?.exists ? event.data.before.data() : {};
  const after = event.data?.after?.exists ? event.data.after.data() : {};
  const signal = p => JSON.stringify({ participation: p.participation, active: p.activeMissionIds,
    statuses: Object.fromEntries(Object.entries(p.missions || {}).map(([id,s]) => [id,s.status])) });
  if (signal(before) === signal(after)) return;
  const agencyId = after.agencyId || before.agencyId;
  if (!AGENCY_ORDER.includes(agencyId)) return;
  if (event.data?.after?.exists) await fieldRules.ensureRace(event.params.sessionId, event.params.playerId);
  await fieldRules.syncFinal(event.params.sessionId, agencyId);
});
exports.syncFieldRulesOnSession = onDocumentWritten({
  document: "sessions/{sessionId}", region: "europe-west1"
}, async event => {
  const before = event.data?.before?.exists ? event.data.before.data() : {};
  const after = event.data?.after?.exists ? event.data.after.data() : {};
  if (after.fieldRulesVersion !== fieldRulesSupport.VERSION || after.status !== "RUNNING" ||
      (before.status === after.status && before.registrationRevision === after.registrationRevision)) return;
  for (const id of AGENCY_ORDER) await fieldRules.syncFinal(event.params.sessionId, id);
});
exports.notifyFieldRules = onDocumentCreated("sessions/{sessionId}/events/{eventId}", async event => {
  const data = event.data?.data(); if (!data) return;
  if (data.type === "PROTOCOL_COLLECTED") {
    await fanoutNotification(event.params.sessionId, { mode: "AGENCY", agencyId: data.targetAgencyId }, {
      type: "SECURITY_ALERT", category: "SECURITY", priority: "IMPORTANT", title: "PROTOCOLE COMPROMIS",
      message: \`Vos phrases de reconnaissance ont été identifiées. Votre agence perd \${data.pointsLost} points.\`
    }, event.params.eventId);
  } else if (data.type === "FIELD_FINAL_COMPLETE") {
    await fanoutNotification(event.params.sessionId, { mode: "AGENCY", agencyId: data.agencyId }, {
      type: "MISSION_ACTIVITY", category: "AGENCY", priority: "URGENT", title: "CHECKMATE ACCOMPLI",
      message: \`Mot de passe collectif validé : +\${data.pointsAgency} points agence.\`
    }, event.params.eventId);
  }
});
`;
let registration=read('functions/lib/registration.js');
registration=once(registration,'const patch = { participation: next, uid, claimedAt: original.claimedAt || now };',
 'const patch = { participation: next, uid, claimedAt: original.claimedAt || now,\n      ...(session.fieldRulesVersion ? { fieldRulesVersion: session.fieldRulesVersion } : {}) };');
let race=read('functions/lib/course-express-award.js');check(race,'64f9a6610f946ae46e9a17082a268891136db0d9');
race=once(race,'const Scoring = require("./scoring");','const Scoring = require("./scoring");\nconst { assignedRaceMission } = require("./field-rules");');
race=once(race,'    const mission = { ...configured, allowedLocations:', '    const configuredMission = { ...configured, allowedLocations:');
race=once(race,'      const player = ps.data();','      const player = ps.data();\n      let mission;\n      try { mission = assignedRaceMission(configuredMission, session, player); }\n      catch (_) { fail("Les deux postes de Course Express doivent être attribués avant de scanner."); }');
let sessions=read('functions/lib/session-creation.js');
sessions=once(sessions,'locationQrMode: data.locationQrMode ?? null, locationQrSetId: data.locationQrSetId ?? null });',
 'locationQrMode: data.locationQrMode ?? null, locationQrSetId: data.locationQrSetId ?? null,\n      ...(data.fieldRulesVersion ? { fieldRulesVersion: data.fieldRulesVersion, collectedIntelPenalty: data.collectedIntelPenalty ?? 30 } : {}) });');
let creationUI=read('public/session-creation.js');
creationUI=once(creationUI,'    const capacity = field("newSessionCapacity",',
 '    const penalty = field("newSessionIntelPenalty", "Pénalité maximale pour un protocole adverse identifié (nouvelles règles)"); penalty.type = "number"; penalty.min = "0"; penalty.max = "1000"; penalty.value = "30";\n    const capacity = field("newSessionCapacity",');
creationUI=once(creationUI,'const all = [refresh, mode, capacity, qr, ack, paper, createButton];', 'const all = [refresh, mode, capacity, qr, ack, paper, penalty, createButton];');
creationUI=once(creationUI,'      capacity.parentElement.hidden = !experimental;', '      penalty.parentElement.hidden = !experimental; penalty.disabled = busy || !!pending;\n      capacity.parentElement.hidden = !experimental;');
creationUI=once(creationUI,'        if (mode.value !== "LEGACY") Object.assign(data, { participationMode: "EXPLICIT_V1", participantCapacity: max });',
 `        if (mode.value !== "LEGACY") {
          const loss = Number(penalty.value);
          if (!Number.isSafeInteger(loss) || loss < 0 || loss > 1000) { status.textContent = "Pénalité invalide : choisissez de 0 à 1000 points."; return; }
          Object.assign(data, { participationMode: "EXPLICIT_V1", participantCapacity: max, fieldRulesVersion: "FIELD_V2", collectedIntelPenalty: loss });
        }`);
let app=read('public/app.js');check(app,'e56b2cf8410e732fdf929b9a5ea656c3428a68d5');
// No fourth navigation button; the new input lives in the intelligence section.
app=once(app,'function personalMissionActionHtml(missionId, state) {', 'let fieldFinalState = null;\nconst fieldActionsPending = new Set();\nfunction fieldUiEnabled() { return typeof SpyFieldUI !== "undefined" && SpyFieldUI.enabled(currentSession, currentPlayer); }\n\nfunction personalMissionActionHtml(missionId, state) {');
app=once(app,'    const required = Math.max(1, Number(meta.requiredScans || 2));', '    const required = missionId === "M13" && fieldUiEnabled() ? 2 : Math.max(1, Number(meta.requiredScans || 2));');
app=once(app,'      ${scannerButton("SCANNER UN QR DE TERRAIN", missionId)}',
 '      ${missionId === "M13" && fieldUiEnabled() ? SpyFieldUI.race(state) : ""}\n      ${scannerButton("SCANNER UN QR DE TERRAIN", missionId)}');
app=once(app,'  const enabledIds = AGENCY_IDS.filter(id =>\n    MISSION_META[id]',
 '  const enabledIds = AGENCY_IDS.filter(id =>\n    !(id === "M12" && fieldUiEnabled()) && MISSION_META[id]');
app=once(app,'    ${agencyOperationHtml()}','    ${agencyOperationHtml()}\n    ${fieldUiEnabled() ? SpyFieldUI.finale(currentPlayer, fieldFinalState) : ""}');
app=once(app,'            <div id="acquiredIntel"></div>','            <div id="acquiredIntel"></div>'); // verified anchor kept intact
app=once(app,'          <section class="card">\n            <div class="eyebrow">Données interceptées</div>',
 '          <div id="collectedProtocols"></div>\n          <section class="card">\n            <div class="eyebrow">Données interceptées</div>');
app=once(app,'        <div data-panel="rules" hidden>','        <div data-panel="rules" hidden>\n          ${fieldUiEnabled() ? SpyFieldUI.rules() : ""}');
app=once(app,'  document.getElementById("missionBoard").onclick = handleMissionAction;',
 '  document.getElementById("missionBoard").onclick = handleMissionAction;\n  document.getElementById("collectedProtocols").onclick = handleMissionAction;');
app=once(app,'function renderIntel() {','function renderIntel() {\n  const collector = document.getElementById("collectedProtocols");\n  if (collector) collector.innerHTML = fieldUiEnabled() ? SpyFieldUI.collector(currentPlayer, currentSession) : "";');
// Prepare membership before subscriptions; old clients/fixtures keep their flow.
const rp=app.indexOf('async function runPlayer() {'), re=app.indexOf('function spyTerminalTestToolsEnabled()',rp);
let run=app.slice(rp,re);
const apply='      applyMissionMeta(missionMeta || {});';
run=once(run,apply,'      if (player.fieldRulesVersion === "FIELD_V2") await prepareFieldAccess(sessionId, playerId);\n'+apply);
run=once(run,'    applyMissionMeta(missionMeta || {});','    if (player.fieldRulesVersion === "FIELD_V2") await prepareFieldAccess(sessionId, playerId);\n    applyMissionMeta(missionMeta || {});');
app=app.slice(0,rp)+run+app.slice(re);
app=once(app,'  playerUnsubs.push(watch(sessionRef.collection("agencyMissions").where',
 `  if (initialPlayer.fieldRulesVersion === "FIELD_V2") playerUnsubs.push(watch(sessionRef.collection("fieldFinalPublic").doc(initialPlayer.agencyId), snap => {
    fieldFinalState = snap.exists ? snap.data() : null; renderMissionBoard();
  }));
  playerUnsubs.push(watch(sessionRef.collection("agencyMissions").where`);
app=once(app,'  if (action === "scan-qr") {','  if (action.startsWith("field-")) { await handleFieldAction(action, button); return; }\n\n  if (action === "scan-qr") {');
app+=`

async function prepareFieldAccess(sessionId, playerId) {
  const response = await call("getFieldStatus")({ sessionId, playerId });
  if (!response.data?.enabled) throw new Error("Les nouvelles règles ne sont pas disponibles pour cette session.");
  fieldFinalState = response.data.finalState;
}
async function handleFieldAction(action, button) {
  if (!fieldUiEnabled() || !currentPlayerSessionId || !currentPlayerId) return;
  const sessionId = currentPlayerSessionId, playerId = currentPlayerId;
  const key = sessionId + ":" + playerId + ":" + action;
  if (fieldActionsPending.has(key)) return;
  fieldActionsPending.add(key); button.disabled = true;
  try {
    let response;
    if (action === "field-refresh") {
      response = await call("getFieldStatus")({ sessionId, playerId });
    } else if (action === "field-final") {
      response = await call("submitCheckmate")({ sessionId, playerId, password: document.getElementById("field-password")?.value || "" });
    } else if (action === "field-collect") {
      response = await call("submitCollectedProtocols")({ sessionId, playerId,
        targetAgencyId: document.getElementById("field-target")?.value,
        approachPhrase: document.getElementById("field-approach")?.value || "",
        confirmationPhrase: document.getElementById("field-response")?.value || "" });
    } else return;
    if (currentPlayerSessionId !== sessionId || currentPlayerId !== playerId) return;
    if (action === "field-refresh") {
      fieldFinalState = response.data.finalState;
      currentPlayer = { ...currentPlayer, finalPieces: response.data.pieces || [] }; renderMissionBoard();
    } else if (action === "field-collect") {
      const feedback = document.getElementById("field-feedback");
      if (feedback) feedback.textContent = response.data.message || "Transmission traitée.";
    } else missionMessage(response.data.message || "Transmission traitée.", response.data.status === "SUCCESS" ? "success" : "error");
  } catch (error) {
    if (currentPlayerSessionId === sessionId && currentPlayerId === playerId) {
      const feedback = action === "field-collect" && document.getElementById("field-feedback");
      if (feedback) feedback.textContent = errorText(error); else missionMessage(errorText(error), "error");
    }
  } finally { fieldActionsPending.delete(key); button.disabled = false; }
}
`;
const html=once(read('public/index.html'),'  <script src="/app.js"></script>','  <script src="/field-rules-ui.js"></script>\n  <script src="/app.js"></script>');
let rules=read('firestore.rules');
rules=once(rules,'    // MASTER : les tokens, réponses et renseignements de départ restent privés.',`    function sameAgency(sessionId, agencyId) {
      let m = get(/databases/$(database)/documents/sessions/$(sessionId)/memberships/$(request.auth.uid)).data;
      let p = get(/databases/$(database)/documents/sessions/$(sessionId)/players/$(m.playerId)).data;
      return signedIn() && m.agencyId == agencyId && p.agencyId == agencyId
        && p.uid == request.auth.uid && p.participation.status == 'ACTIVE';
    }
    function newFieldSession(sessionId) {
      return 'fieldRulesVersion' in get(/databases/$(database)/documents/sessions/$(sessionId)).data;
    }

    // MASTER : les tokens, réponses et renseignements de départ restent privés.`);
rules=once(rules,'    match /agencies/{docId} {\n      allow read: if signedIn();','    match /agencies/{docId} {\n      allow read: if organizer();');
rules=once(rules,'      match /agencyMissions/{docId} {\n        allow read: if signedIn();',
 '      match /fieldFinalPublic/{agencyId} {\n        allow read: if organizer() || (signedIn() && sameAgency(sessionId, agencyId));\n        allow write: if false;\n      }\n\n      match /agencyMissions/{docId} {\n        allow read: if organizer() || (signedIn() && (!newFieldSession(sessionId) || sameAgency(sessionId, resource.data.agencyId)));');
let tests=read('tests/runtime.test.mjs');
tests=once(tests,"import { registerIntelMissionAwardCases } from './intel-mission-award-cases.mjs';", "import { registerIntelMissionAwardCases } from './intel-mission-award-cases.mjs';\nimport { registerFieldRulesCases } from './field-rules-cases.mjs';");
tests=once(tests,"'./lib/intel-mission-awards'].includes(name)","'./lib/intel-mission-awards','./lib/field-rules'].includes(name)");
tests+='\nregisterFieldRulesCases({ test, assert, load, plain });\n';
for(const [path,content] of Object.entries({'functions/index.js':server,'functions/lib/registration.js':registration,
 'functions/lib/course-express-award.js':race,'functions/lib/session-creation.js':sessions,'public/session-creation.js':creationUI,
 'public/app.js':app,'public/index.html':html,'firestore.rules':rules,'tests/runtime.test.mjs':tests})) fs.writeFileSync(path,content);
console.log('FIELD_RULES_INTEGRATED: new sessions only, three requested mechanics and private agency protocols');
