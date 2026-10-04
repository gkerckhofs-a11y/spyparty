import fs from 'node:fs';
const read=f=>fs.readFileSync(f,'utf8');
function once(s,a,b){if(s.split(a).length!==2)throw new Error('Expected unique contact anchor: '+a.slice(0,110));return s.replace(a,b);}
let server=read('functions/index.js');
server=once(server,'async function completePersonalMission(sessionId, playerId, missionId, patch = {}, intelReward = null, actor = {}) {',`async function completePersonalMission(sessionId, playerId, missionId, patch = {}, intelReward = null, actor = {}) {
  if (["M01", "M07"].includes(missionId)) {
    const previous = await contactAwards.replay({sessionId, playerId, missionId, uid: actor.uid});
    if (previous.handled) return previous;
  }`);
const familyStart=server.indexOf('exports.submitFamilyContact = onCall('),familyEnd=server.indexOf('exports.requestForeignContact = onCall(',familyStart);
let family=server.slice(familyStart,familyEnd);
family=once(family,'    const totalAward = sourceAward + targetAward;',`    const awardPlan = await contactAwards.prepare(tx, sessionRef, "M01", [
      {playerId, agencyId: source.agencyId, points: sourceAward, earned: sourceUpdate.completesNow},
      {playerId: targetPlayerId, agencyId: target.agencyId, points: targetAward, earned: targetUpdate.completesNow}
    ]);
    const totalAward = awardPlan ? (awardPlan.agencyTotals[source.agencyId] || 0) : sourceAward + targetAward;`);
family=once(family,'    result = {\n      status: "CONFIRMED",\n      message: `Contact confirmé', '    awardPlan?.record();\n    result = {\n      status: "CONFIRMED",\n      message: `Contact confirmé');
// Reopening requires a NEW player request in event-v2, never an automatic sync.
family=once(family,'    if (!contactSnap.exists) {',`    const reopenSession = await tx.get(sessionRef);
    const reopen = reopenSession.exists && reopenSession.data().eventRulesVersion === 2 &&
      contactSnap.exists && contactSnap.data().status === "CANCELLED" && contactSnap.data().cancellationReason === "PARTICIPANT_DEPARTED";
    if (!contactSnap.exists || reopen) {`);
server=server.slice(0,familyStart)+family+server.slice(familyEnd);
const requestStart=server.indexOf('exports.requestForeignContact = onCall('),requestEnd=server.indexOf('exports.confirmForeignContact = onCall(',requestStart);
let request=server.slice(requestStart,requestEnd);
request=once(request,'    if (contactSnap.exists) {',`    const reopenSession = await tx.get(sessionRef);
    const reopen = reopenSession.exists && reopenSession.data().eventRulesVersion === 2 &&
      contactSnap.exists && contactSnap.data().status === "CANCELLED" && contactSnap.data().cancellationReason === "PARTICIPANT_DEPARTED";
    if (contactSnap.exists && !reopen) {`);
server=server.slice(0,requestStart)+request+server.slice(requestEnd);
const foreignStart=server.indexOf('exports.confirmForeignContact = onCall('),foreignEnd=server.indexOf('async function stageVisitAnswer(',foreignStart);
let foreign=server.slice(foreignStart,foreignEnd);
foreign=once(foreign,'  let eligiblePlayerIds = null;', '  let eligiblePlayerIds = null;\n  let atomicContact = false;\n  let nextPlayers = [];');
foreign=once(foreign,'    if (contact.status !== "CONFIRMED") {',`    if (eligiblePlayerIds !== null) {
      atomicContact = true;
      if (contact.status === "CONFIRMED") { contactData = contact; return; }
      const players = await Promise.all(contact.participantIds.map(id => tx.get(sessionRef.collection("players").doc(id))));
      const candidates = eligiblePlayerIds.map(id => {
        const snap = players.find(s => s.id === id);
        return {playerId: id, agencyId: snap.data().agencyId, points: MISSION.M07.pointsAgent, earned: true};
      });
      const plan = await contactAwards.prepare(tx, sessionRef, "M07", candidates);
      const agencies = [...new Set(candidates.map(c => c.agencyId))];
      const scores = await Promise.all(agencies.map(id => tx.get(sessionRef.collection("scores").doc(id))));
      const now = Timestamp.now();
      for (const candidate of candidates) {
        const snap = players.find(s => s.id === candidate.playerId), player = snap.data();
        const otherId = contact.participantIds.find(id => id !== candidate.playerId);
        const next = withMissionCompletion(player, "M07", {progressValue: "1/1", lastInput: contact.playerCodes?.[otherId] || "",
          completedAt: now, pointsAwarded: candidate.points, agencyPointsAwarded: plan.byPlayer[candidate.playerId].agencyPoints,
          awardReceiptId: "M07-" + candidate.playerId});
        tx.update(snap.ref, {missions: next.missions, completedMissionIds: next.completedMissionIds, activeMissionIds: next.activeMissionIds,
          score: player.score + candidate.points});
      }
      for (const score of scores) {
        const delta = plan.agencyTotals[score.id];
        tx.update(score.ref, {score: score.data().score + delta, personalPoints: score.data().personalPoints + delta, updatedAt: now});
      }
      tx.update(contactRef, {status: "CONFIRMED", confirmedAt: now, toUid: request.auth.uid, awardedPlayerIds: eligiblePlayerIds});
      tx.set(playerRef.collection("notifications").doc(contactId), {status: "CONFIRMED", confirmedAt: now}, {merge: true});
      plan.record();
      nextPlayers = eligiblePlayerIds;
      contactData = contact;
      return;
    }

    if (contact.status !== "CONFIRMED") {`);
foreign=once(foreign,'  const participantIds = contactData.participantIds || [];',`  if (atomicContact) {
    let nextMissionPending = false;
    for (const id of nextPlayers) {
      try { await ensurePersonalTimedMissionStarted(sessionId, id); } catch (_) { nextMissionPending = true; }
    }
    return {ok: true, status: "CONFIRMED", nextMissionPending,
      message: "Contact étranger authentifié. Les récompenses correspondantes sont enregistrées." +
        (nextMissionPending ? " Contactez l'organisateur si la mission suivante ne démarre pas." : "")};
  }
  const participantIds = contactData.participantIds || [];`);
server=server.slice(0,foreignStart)+foreign+server.slice(foreignEnd);
server+='\n\nconst contactAwards = require("./lib/contact-awards").createContactAwards({db, Timestamp, HttpsError});\n';
let support=read('functions/lib/contact-departures.js');
support=once(support,'const P = require("./participation");','const P = require("./participation");\nconst {createContactAwards} = require("./contact-awards");');
support=once(support,'  const sessionRefFor = sid =>', '  const contactAwards = createContactAwards({db, Timestamp, HttpsError});\n  const sessionRefFor = sid =>');
support=once(support,'      let completed = false;', '      let completed = false, awardPlan = null;');
support=once(support,'        if (goal.confirmed >= goal.required) {',`        const soloWaiver = context.session.eventRulesVersion === 2 && goal.confirmed === 0 &&
          rows.filter(p => p.agencyId === player.agencyId && active(p)).length === 1;
        if (goal.confirmed >= goal.required || soloWaiver) {`);
support=once(support,'          const points = missions.M01.pointsAgent;',`          const points = soloWaiver ? 0 : missions.M01.pointsAgent;
          awardPlan = await contactAwards.prepare(tx, sessionRef, "M01", [{playerId, agencyId: player.agencyId, points, earned: true,
            reason: soloWaiver ? "SOLO_AGENCY_WAIVER" : "AVAILABLE_CONTACTS_RECONCILED"}]);
          const agencyPoints = awardPlan.byPlayer[playerId].agencyPoints;`);
support=once(support,'const total = (score.score ?? 0) + points, personal = (score.personalPoints ?? 0) + points, own = (player.score ?? 0) + points;',
 'const total = (score.score ?? 0) + agencyPoints, personal = (score.personalPoints ?? 0) + agencyPoints, own = (player.score ?? 0) + points;');
support=once(support,'completionReason: "AVAILABLE_CONTACTS_RECONCILED"', 'completionReason: soloWaiver ? "SOLO_AGENCY_WAIVER" : "AVAILABLE_CONTACTS_RECONCILED"');
support=once(support,'          writes.push(["set", receiptRef, { missionId: "M01", playerId, points, completedAt: now }]);', '          // The reward plan owns the receipt and unique completion event.');
const begin=support.indexOf('          writes.push(["set", sessionRef.collection("events").doc(`CONTACT_M01_COMPLETE__${playerId}`)');
const end=support.indexOf('          }]);',begin)+'          }]);'.length;
if(begin<0||end<=begin)throw new Error('M01 event anchor missing');support=support.slice(0,begin)+support.slice(end);
support=once(support,'      for (const [method, dest, data] of writes) tx[method](dest, data);', '      awardPlan?.record();\n      for (const [method, dest, data] of writes) tx[method](dest, data);');
// Starting a v2 event reconciles initial single-member agencies without fabricated meetings.
server=once(server,'  return { ok: true, sessionId, status: "RUNNING" };\n});',`  const started = await db.collection("sessions").doc(sessionId).get();
  if (started.exists && started.data().eventRulesVersion === 2) await syncContactDepartureDependencies(sessionId);
  return { ok: true, sessionId, status: "RUNNING" };
});`);
let tests=read('tests/runtime.test.mjs');
tests=once(tests,"'./lib/event-rules'].includes(name)","'./lib/event-rules','./lib/contact-awards'].includes(name)");
tests=once(tests,"import { registerEventRulesCases } from './event-rules-cases.mjs';", "import { registerEventRulesCases } from './event-rules-cases.mjs';\nimport { registerContactAwardCases } from './contact-award-cases.mjs';");
tests+='\nregisterContactAwardCases({test,assert,load,plain});\n';
let old=read('tests/contact-departure-cases.mjs');
old=once(old,"assert.equal(h.store.get(root+'/scores/SIS').score,40);", "assert.equal(h.store.get(root+'/scores/SIS').score,400); // 40 personal x 10 / one active member");
old=once(old,"assert.equal(h.store.get(root+'/scores/SIS').score,80);", "assert.equal(h.store.get(root+'/scores/SIS').score,400); // Two gains of 40 x 10 / two active members");
for(const [f,c]of Object.entries({'functions/index.js':server,'functions/lib/contact-departures.js':support,'tests/runtime.test.mjs':tests,'tests/contact-departure-cases.mjs':old}))fs.writeFileSync(f,c);
console.log('CONTACTS_INTEGRATED: reciprocal confirmation and rewards are atomic; solo v2 waiver gives no points');
