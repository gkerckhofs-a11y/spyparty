import fs from 'node:fs';
const read=f=>fs.readFileSync(f,'utf8');
function once(s,a,b){if(s.split(a).length!==2)throw new Error('Expected one contact anchor: '+a.slice(0,100));return s.replace(a,b);}
function section(s,a,b,fn){const i=s.indexOf(a),j=s.indexOf(b,i);if(i<0||j<=i)throw new Error('Missing '+a);return s.slice(0,i)+fn(s.slice(i,j))+s.slice(j);}
let source=read('functions/index.js');
source=once(source,'async function completePersonalMission(sessionId, playerId, missionId, patch = {}, intelReward = null, actor = {}) {',
`async function completePersonalMission(sessionId, playerId, missionId, patch = {}, intelReward = null, actor = {}) {
  if (["M01", "M07"].includes(missionId)) {
    const existing = await contactAwards.replay({ sessionId, playerId, missionId, actorUid: actor.uid });
    if (existing.handled) return existing;
  }`);
source=section(source,'exports.submitFamilyContact = onCall(','exports.requestForeignContact =',s=>{
  s=once(s,'    if (!contactSnap.exists) {',
    '    if (!contactSnap.exists || (familyContext?.gameplayV2 && contactSnap.data().status === "CANCELLED" && contactSnap.data().cancellationReason === "PARTICIPANT_DEPARTED")) {');
  s=once(s,'        createdAt: now,\n        confirmedAt: null',
    '        createdAt: contactSnap.exists ? contactSnap.data().createdAt : now,\n        requestGeneration: contactSnap.exists ? Number(contactSnap.data().requestGeneration || 1) + 1 : 1,\n        requestedAt: now, confirmedAt: null');
  s=once(s,'    const totalAward = sourceAward + targetAward;',
`    const totalAward = sourceAward + targetAward;
    const planned = familyContext ? await contactAwards.plan(tx, sessionRef, [
      ...(sourceUpdate.completesNow ? [{ playerId, missionId: "M01", state: sourceUpdate.next.missions.M01 }] : []),
      ...(targetUpdate.completesNow ? [{ playerId: targetPlayerId, missionId: "M01", state: targetUpdate.next.missions.M01 }] : [])
    ], contactRef.id) : null;`);
  s=once(s,'      missions: sourceUpdate.next.missions,','      missions: contactAwards.preserve(source, sourceUpdate.next, "M01"),');
  s=once(s,'      score: Number(source.score || 0) + sourceAward','      score: Number(source.score || 0) + sourceAward,\n      ...(planned?.patches.find(p => p.playerId === playerId)?.patch || {})');
  s=once(s,'      missions: targetUpdate.next.missions,','      missions: contactAwards.preserve(target, targetUpdate.next, "M01"),');
  s=once(s,'      score: Number(target.score || 0) + targetAward','      score: Number(target.score || 0) + targetAward,\n      ...(planned?.patches.find(p => p.playerId === targetPlayerId)?.patch || {})');
  s=once(s,'    if (totalAward > 0) {','    if (planned) planned.commit();\n    if (!planned && totalAward > 0) {');
  s=once(s,'      sourceCompleted: sourceUpdate.completesNow,','      weighted: !!planned,\n      sourceCompleted: sourceUpdate.completesNow,');
  s=once(s,'    if (result.sourceCompleted) {','    if (result.sourceCompleted && !result.weighted) {');
  s=once(s,'    if (result.targetCompleted) {','    if (result.targetCompleted && !result.weighted) {');
  s=once(s,'    await syncFullCellForAgency(sessionId, agencyId);\n    if (result.sourceCompleted) await ensurePersonalTimedMissionStarted(sessionId, playerId);\n    if (result.targetCompleted) await ensurePersonalTimedMissionStarted(sessionId, targetPlayerId);',
`    try {
      await syncFullCellForAgency(sessionId, agencyId);
      if (result.sourceCompleted) await ensurePersonalTimedMissionStarted(sessionId, playerId);
      if (result.targetCompleted) await ensurePersonalTimedMissionStarted(sessionId, targetPlayerId);
    } catch (_) { result.followupPending = true; result.message += " Contact enregistré ; la suite des missions reste à synchroniser."; }`);
  return s;
});
source=section(source,'exports.requestForeignContact = onCall(','exports.confirmForeignContact =',s=>{
  s=once(s,'  await getActiveSession(sessionId, true);','  const { session: contactSession } = await getActiveSession(sessionId, true);');
  s=once(s,'    const source = sourceSnap.data();',
    '    if (contactSession.participationMode === "EXPLICIT_V1") await contactAwards.plan(tx, sessionRef, [], contactRef.id);\n    const source = sourceSnap.data();');
  s=once(s,'    if (!sourceState || sourceState.status !== "ACTIVE") {','    if (!sourceState || (sourceState.status !== "ACTIVE" && !(sourceState.status === "COMPLETE" && contactSnap.exists && contactSnap.data().status === "CONFIRMED"))) {');
  s=once(s,'    if (contactSnap.exists) {',
    '    if (contactSnap.exists && !(contactSession.gameplayRules?.version === 2 && contactSnap.data().status === "CANCELLED" && contactSnap.data().cancellationReason === "PARTICIPANT_DEPARTED")) {');
  s=once(s,'        result = { status: "CONFIRMED", otherCode: target.agentCode, message: "Ce contact étranger est déjà authentifié." };',
`        const planned = contactSession.participationMode === "EXPLICIT_V1"
          ? await contactAwards.plan(tx, sessionRef, sourceState.status === "ACTIVE"
            ? [{ playerId, missionId: "M07", state: { ...sourceState, progressValue: "1/1", lastInput: target.agentCode } }] : [], contactRef.id) : null;
        if (planned) { for (const p of planned.patches) tx.update(sessionRef.collection("players").doc(p.playerId), p.patch); planned.commit(); }
        result = { status: "CONFIRMED", otherCode: target.agentCode, weighted: !!planned, message: "Ce contact étranger est déjà authentifié." };`);
  s=once(s,'      createdAt: now,\n      confirmedAt: null',
    '      createdAt: contactSnap.exists ? contactSnap.data().createdAt : now,\n      requestGeneration: contactSnap.exists ? Number(contactSnap.data().requestGeneration || 1) + 1 : 1,\n      requestedAt: now, confirmedAt: null');
  s=once(s,'  if (result.status === "CONFIRMED") {','  if (result.status === "CONFIRMED" && !result.weighted) {');
  return s;
});
source=section(source,'exports.confirmForeignContact = onCall(','async function stageVisitAnswer(',s=>{
  s=once(s,'  let eligiblePlayerIds = null;','  let eligiblePlayerIds = null;\n  let recordedAwards = [];');
  s=once(s,'    if (contact.status !== "CONFIRMED") {',
`    const candidates = [];
    for (const id of (eligiblePlayerIds || [])) {
      const snap = await tx.get(sessionRef.collection("players").doc(id));
      candidates.push({ playerId: id, missionId: "M07", state: { ...normalizePlayerMissions(snap.data()).missions.M07,
        progressValue: "1/1", lastInput: contact.playerCodes?.[(contact.participantIds || []).find(other => other !== id)] || "" } });
    }
    const planned = eligiblePlayerIds !== null ? await contactAwards.plan(tx, sessionRef, candidates, contactRef.id) : null;
    recordedAwards = planned?.awarded || [];
    if (planned) { for (const p of planned.patches) tx.update(sessionRef.collection("players").doc(p.playerId), p.patch); planned.commit(); }
    if (contact.status !== "CONFIRMED") {`);
  s=once(s,'  for (const id of (eligiblePlayerIds ?? participantIds)) {','  for (const id of (eligiblePlayerIds === null ? participantIds : [])) {');
  s=once(s,'  return { ok: true, status: "CONFIRMED", message: "Contact étranger authentifié." };',
`  let followupPending = false;
  for (const award of recordedAwards) { try { await ensurePersonalTimedMissionStarted(sessionId, award.playerId); } catch (_) { followupPending = true; } }
  return { ok: true, status: "CONFIRMED", followupPending,
    message: "Contact étranger authentifié." + (followupPending ? " Gain enregistré ; la suite des missions reste à synchroniser." : "") };`);
  return s;
});
source=once(source,'  db, Timestamp, HttpsError, getMissions: () => MISSION, normalizePlayerMissions, withMissionCompletion,\n  afterCompletion:',
 '  db, Timestamp, HttpsError, getMissions: () => MISSION, normalizePlayerMissions, withMissionCompletion,\n  planAward: (...args) => contactAwards.plan(...args),\n  afterCompletion:');
source+=`\n\n// Shared receipts for reciprocal M01/M07 gains; M04 remains unweighted.\nconst contactAwards = require("./lib/contact-awards").createContactAwards({\n  db, Timestamp, HttpsError, getMissions: () => MISSION, normalizePlayerMissions, withMissionCompletion\n});\n`;
let support=read('functions/lib/contact-departures.js');
support=once(support,'  withMissionCompletion, afterCompletion = async () => {} }) {','  withMissionCompletion, planAward = null, afterCompletion = async () => {} }) {');
support=once(support,'return { source: familyGoal(source, rows, configured), target: familyGoal(target, rows, configured) };',
 'return { source: familyGoal(source, rows, configured), target: familyGoal(target, rows, configured), gameplayV2: context.session.gameplayRules?.version === 2 };');
const a=support.indexOf('        if (goal.confirmed >= goal.required) {'),b=support.indexOf('        } else if (!same(state, player.missions?.M01))',a);
if(a<0||b<=a)throw new Error('Missing M01 reconciliation block');
support=support.slice(0,a)+`        if (goal.confirmed >= goal.required) {
          if (!planAward) fail("Le traitement de gain Family Reunion n'est pas raccordé.");
          const planned = await planAward(tx, sessionRef, [{ playerId, missionId: "M01", state,
            reason: "AVAILABLE_CONTACTS_RECONCILED" }], null);
          Object.assign(patch, planned.patches[0].patch); completed = true;
          // Save only after all reads in this reconciliation have finished.
          writes.push(["commitAward", planned]);
`+support.slice(b);
support=once(support,'      for (const [method, dest, data] of writes) tx[method](dest, data);',
 '      for (const [method, dest, data] of writes) { if (method === "commitAward") dest.commit(); else tx[method](dest, data); }');
let module=once(read('functions/lib/contact-awards.js'),'Object.freeze({ plan, replay });','Object.freeze({ plan, replay, preserve });');
let tests=read('tests/runtime.test.mjs');
tests=once(tests,"import { registerGameplayV2Cases } from './gameplay-v2-cases.mjs';",
 "import { registerGameplayV2Cases } from './gameplay-v2-cases.mjs';\nimport { registerContactAwardCases } from './contact-award-cases.mjs';");
tests=once(tests,"'./lib/gameplay-v2'].includes(name)","'./lib/gameplay-v2','./lib/contact-awards'].includes(name)");
tests+='\nregisterContactAwardCases({ test, assert, load, plain });\n';
let regressions=read('tests/contact-departure-cases.mjs');
regressions=once(regressions,"assert.equal(h.store.get(root+'/scores/SIS').score,40);", "assert.equal(h.store.get(root+'/scores/SIS').score,400); // 40 personal / 1 active x 10");
regressions=once(regressions,"assert.equal(h.store.get(root+'/scores/SIS').score,80);", "assert.equal(h.store.get(root+'/scores/SIS').score,400); // 2 x (40 personal / 2 active x 10)");
for(const [path,content] of Object.entries({'functions/index.js':source,'functions/lib/contact-departures.js':support,'functions/lib/contact-awards.js':module,'tests/runtime.test.mjs':tests,'tests/contact-departure-cases.mjs':regressions}))fs.writeFileSync(path,content);
console.log('CONTACT_AWARDS_INTEGRATED: reciprocal gains and resumed V2 requests; M04 exception unchanged');
