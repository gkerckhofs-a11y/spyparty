import fs from 'node:fs';
import crypto from 'node:crypto';
const read=f=>fs.readFileSync(f,'utf8');
function once(s,a,b){if(s.split(a).length!==2)throw new Error('Expected one integration anchor: '+a.slice(0,90));return s.replace(a,b);}
function verify(s,sha){const b=Buffer.from(s);if(crypto.createHash('sha1').update(Buffer.from(`blob ${b.length}\0`)).update(b).digest('hex')!==sha)throw new Error('Source changed; no blind integration');}
let server=read('functions/index.js');verify(server,'8d5bdfaa4db743a1ebaa775bcdc3396ef2283d62');
const cs=server.indexOf('exports.createSession = onCall('),ce=server.indexOf('exports.startSession =',cs);
let create=server.slice(cs,ce);
create=once(create,'  const sessionId = sessionIdNow();',`  const eventSetup = await eventRules.prepareCreation(request.data || {},
    Object.fromEntries(AGENCY_ORDER.map(id => [id, recognitionProtocolFor(id, agencyMap[id] || {})])),
    PERSONAL_MISSION_IDS.filter(id => MISSION[id].enabled !== false), MISSION.M12.pointsAgency);
  const sessionId = sessionIdNow();`);
create=once(create,'    ...registrationFields.session,','    ...registrationFields.session,\n    ...(eventSetup ? eventSetup.session : {}),');
create=once(create,'  for (const agencyId of AGENCY_ORDER) {\n    batch.set',`  if (eventSetup) batch.set(sessionRef.collection("privateEventState").doc("rules"), eventSetup.privateRules);

  for (const agencyId of AGENCY_ORDER) {
    batch.set`);
create=once(create,'      ...registrationFields.player,',`      ...registrationFields.player,
      ...(eventSetup ? { eventRulesVersion: 2, courseTargets: eventCore.pair(eventSetup.privateRules.locations) } : {}),`);
create=once(create,'  const creationResult = {\n    ok: true,','  const creationResult = {\n    ok: true,\n    ...(eventSetup ? { eventRulesVersion: 2 } : {}),');
server=server.slice(0,cs)+create+server.slice(ce);
server=once(server,'async function processQrRaceScan(sessionId, playerId, locationId, expectedMissionId = "", actor = {}) {',`async function processQrRaceScan(sessionId, playerId, locationId, expectedMissionId = "", actor = {}) {
  // Allocate without using the scanned location. This never starts or resets a timer.
  if (actor.uid) await eventRules.ensureCourse({ auth: { uid: actor.uid }, data: { sessionId, playerId } });`);
const fs0=server.indexOf('exports.submitCheckmate = onCall('),fe=server.indexOf('// === BUILD 0.8 RANDOM ROUTES BEGIN ===',fs0);
let final=server.slice(fs0,fe);
final=once(final,'  await getActiveSession(sessionId, true);',`  const { session: finalSession } = await getActiveSession(sessionId, true);
  if (eventRules.version(finalSession)) return eventRules.submitPassword(request);`);
server=server.slice(0,fs0)+final+server.slice(fe);
server=once(server,'  /*\n   * M11 → M12\n   */',`  // The new letter finale is independent of the former four-answer gate.
  const finalRulesSession = await sessionRef.get();
  if (finalRulesSession.exists && finalRulesSession.data().eventRulesVersion === 2) return;

  /*
   * M11 → M12
   */`);
server+='\n\n// New event mechanics are explicit session policy, never a live migration.\nconst eventCore = require("./lib/event-rules-core");\nconst eventRules = require("./lib/event-rules").createEventRules({ db, Timestamp, HttpsError });\nexports.getPlayerEventState = onCall(eventRules.getState);\nexports.submitCollectedInfo = onCall(eventRules.submitInfo);\n';
let course=read('functions/lib/course-express-award.js');
course=once(course,'    const mission = { ...configured, allowedLocations:', '    const baseMission = { ...configured, allowedLocations:');
course=once(course,'      const raw = player.missions?.M13 || {};',`      let mission = baseMission;
      if (session.eventRulesVersion === 2) {
        const targets = player.courseTargets;
        if (!Array.isArray(targets) || targets.length !== 2 || targets[0]?.id === targets[1]?.id || targets.some(t => !/^D\\d{2}$/.test(t?.id))) fail("Affectation des deux lieux absente ou incohérente. Actualisez votre terminal.");
        mission = { ...baseMission, requiredScans: 2, allowedLocations: targets.map(t => t.id), ordered: false };
      }
      const raw = player.missions?.M13 || {};`);
let session=read('functions/lib/session-creation.js');verify(session,'cccf1ac2ef1a9d4c93b84649bb2061dcfea13f0c');
session=once(session,'const Pack = require("./location-qr-pack");','const Pack = require("./location-qr-pack");\nconst EventCore = require("./event-rules-core");');
session=once(session,'    const fingerprint = hash({ mode: meta.mode,',`    let eventRules;
    try { eventRules = EventCore.options(data.eventRules); }
    catch (_) { fail("invalid-argument", "Règles d'opération invalides."); }
    if (eventRules && meta.mode === "LEGACY") fail("invalid-argument", "Les nouvelles règles exigent les inscriptions souples.");
    const fingerprint = hash({ eventRules, mode: meta.mode,`);
let front=read('public/app.js');verify(front,'e56b2cf8410e732fdf929b9a5ea656c3428a68d5');
front=once(front,'  } else if (missionId === "M12") {\n    action = `', '  } else if (missionId === "M12") {\n    if (currentSession?.eventRulesVersion === 2) return "";\n    action = `');
front=once(front,'  if (meta.type === "QR_RACE") {\n    const remaining =',`  if (meta.type === "QR_RACE") {
    const targeted = missionId === "M13" && currentSession?.eventRulesVersion === 2;
    const targets = targeted && Array.isArray(currentPlayer?.courseTargets) ? currentPlayer.courseTargets : [];
    const targetHtml = targeted ? '<div class="notice compact mission-objective"><strong>VOS DEUX LIEUX ASSIGNÉS</strong><br>' +
      (targets.length === 2 ? targets.map(t => esc(t.name) + ' · ' + esc(t.id)).join('<br>') : 'Affectation en cours. Actualisez le terminal.') + '</div>' : '';
    const remaining =`);
front=once(front,'      ${scannerButton("SCANNER UN QR DE TERRAIN", missionId)}',`      \${targetHtml}
      \${!targeted || targets.length === 2 ? scannerButton(targeted ? "SCANNER UN DE MES DEUX LIEUX" : "SCANNER UN QR DE TERRAIN", missionId) : ""}`);
front=once(front,'<p class="mission-brief">${esc(meta.instruction || "")}</p>', '<p class="mission-brief">${esc(missionId === "M13" && currentSession?.eventRulesVersion === 2 ? "Rejoignez vos deux lieux assignés et scannez leurs QR avant la fin du compte à rebours. Aucun autre lieu ne compte." : meta.instruction || "")}</p>');
front=once(front,'  let terminalClosed = false, superseded = false, departureControls = null;', '  let terminalClosed = false, superseded = false, departureControls = null, eventControls = null;');
front=once(front,'  disposeDepartureTerminal = () => { superseded = true; departureControls?.dispose(); };', '  disposeDepartureTerminal = () => { superseded = true; departureControls?.dispose(); eventControls?.dispose(); };');
front=once(front,'    terminalClosed = true;\n    stopPlayerListeners();','    terminalClosed = true;\n    eventControls?.dispose();\n    stopPlayerListeners();');
front=once(front,'  const playerRef = sessionRef.collection("players").doc(playerId);\n\n  playerUnsubs.push(',`  const playerRef = sessionRef.collection("players").doc(playerId);
  if (typeof SpyEventRules !== "undefined") eventControls = SpyEventRules.mount({
    host: app.querySelector('[data-panel="terminal"]'), missionHost: app.querySelector('[data-panel="missions"]'), rulesHost: app.querySelector('[data-panel="rules"]'), call,
    getContext: () => ({ sessionId: currentPlayerSessionId, playerId: currentPlayerId, player: currentPlayer, session: currentSession })
  });

  playerUnsubs.push(`);
front=once(front,'    currentPlayer = snap.data();\n    const participationStatus', '    currentPlayer = snap.data();\n    eventControls?.refresh();\n    const participationStatus');
front=once(front,'    currentSession = snap.data();\n    departureControls?.refresh();','    currentSession = snap.data();\n    eventControls?.refresh();\n    departureControls?.refresh();');
let ui=read('public/session-creation.js');verify(ui,'0197114deb02e5b9463c0307f4f050d205be2f33');
ui=once(ui,'    const info = el("p",',`    const newRules = field("newEventRules", "Nouvelles règles : phrases collectées, deux lieux assignés, Checkmate par lettres."); newRules.type = "checkbox"; newRules.checked = true; newRules.className = "";
    const penalty = field("newPhrasePenalty", "Points retirés pour une phrase authentifiée"); penalty.type = "number"; penalty.min = "0"; penalty.max = "500"; penalty.value = "30";
    const tolerance = field("newPhraseThreshold", "Seuil de ressemblance de la phrase (80 à 100 %)"); tolerance.type = "number"; tolerance.min = "80"; tolerance.max = "100"; tolerance.value = "90";
    const info = el("p",`);
ui=once(ui,'const all = [refresh, mode, capacity, qr, ack, paper, createButton];','const all = [refresh, mode, capacity, qr, ack, paper, createButton, newRules, penalty, tolerance];');
ui=once(ui,'      capacity.parentElement.hidden = !experimental;',`      newRules.parentElement.hidden = !experimental;
      penalty.parentElement.hidden = tolerance.parentElement.hidden = !experimental || !newRules.checked;
      newRules.disabled = penalty.disabled = tolerance.disabled = busy || !!pending;
      capacity.parentElement.hidden = !experimental;`);
ui=once(ui,'    mode.onchange = changed;', '    mode.onchange = changed;\n    newRules.onchange = controls;');
ui=once(ui,'        pending = Object.freeze(data);',`        if (mode.value !== "LEGACY" && newRules.checked) {
          const points = Number(penalty.value), threshold = Number(tolerance.value) / 100;
          if (!Number.isSafeInteger(points) || points < 0 || points > 500 || !Number.isFinite(threshold) || threshold < .8 || threshold > 1) { status.textContent = "Vérifiez la pénalité et le seuil de ressemblance."; return; }
          data.eventRules = Object.freeze({ version: 2, phrasePenalty: points, phraseTolerance: threshold });
        }
        pending = Object.freeze(data);`);
const html=once(read('public/index.html'),'  <script src="/app.js"></script>','  <script src="/event-rules.js"></script>\n  <script src="/app.js"></script>');
let rules=read('firestore.rules');
rules=once(rules,'    match /agencies/{docId} {\n      allow read: if signedIn();','    // Protocol phrases must not be readable from every signed-in phone.\n    // Each player already receives their own protocol in their private dossier.\n    match /agencies/{docId} {\n      allow read: if organizer();');
let tests=read('tests/runtime.test.mjs');
tests=once(tests,"const requireBackend = createRequire(","import { registerEventRulesCases } from './event-rules-cases.mjs';\nconst requireBackend = createRequire(");
tests=once(tests,"'./lib/intel-mission-awards'].includes(name)","'./lib/intel-mission-awards','./lib/event-rules-core','./lib/event-rules'].includes(name)");
tests+='\nregisterEventRulesCases({test,assert,load,plain});\n';
for(const [file,content] of Object.entries({'functions/index.js':server,'functions/lib/course-express-award.js':course,'functions/lib/session-creation.js':session,'public/app.js':front,'public/session-creation.js':ui,'public/index.html':html,'firestore.rules':rules,'tests/runtime.test.mjs':tests}))fs.writeFileSync(file,content);
console.log('EVENT_V2_INTEGRATED: three mechanics, new sessions only; no Firebase deployment');
