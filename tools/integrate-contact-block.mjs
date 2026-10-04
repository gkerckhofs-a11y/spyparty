import fs from 'node:fs';
import crypto from 'node:crypto';
const read=p=>fs.readFileSync(p,'utf8');
function once(s,a,b){if(s.split(a).length!==2)throw new Error('Expected one contact anchor '+a.slice(0,100));return s.replace(a,b);}
let server=read('functions/index.js');const bytes=Buffer.from(server);
if(crypto.createHash('sha1').update(Buffer.from(`blob ${bytes.length}\0`)).update(bytes).digest('hex')!=='b8b6f98c386245b372f80cd320137c5d17aac84f')throw new Error('Contact base changed');
for(const [name,kind,nextName] of [['submitFamilyContact','FAMILY','requestForeignContact'],['requestForeignContact','FOREIGN_REQUEST','confirmForeignContact'],['confirmForeignContact','FOREIGN_CONFIRM','stageVisitAnswer']]){
 const start=server.indexOf('exports.'+name+' = onCall('),end=server.indexOf(nextName==='stageVisitAnswer'?'async function stageVisitAnswer(':'exports.'+nextName+' = onCall(',start);
 if(start<0||end<=start)throw new Error('Contact handler bounds missing');
 let part=server.slice(start,end);part=once(part,'  await departures.guard(request);',`  await departures.guard(request);\n  const newContact = await processFieldContact(request, "${kind}");\n  if (newContact.handled) return newContact;`);
 server=server.slice(0,start)+part+server.slice(end);
}
server=once(server,'async function completePersonalMission(sessionId, playerId, missionId, patch = {}, intelReward = null, actor = {}) {',
 `async function completePersonalMission(sessionId, playerId, missionId, patch = {}, intelReward = null, actor = {}) {
  if (["M01", "M07"].includes(missionId)) {
    const contact = await contactMissions.replay({ auth: { uid: actor.uid }, data: { sessionId, playerId } }, missionId);
    if (contact.handled) return contact;
  }`);
server+=`

const contactMissions = require("./lib/contact-missions").createContactMissions({
  db, Timestamp, HttpsError, getMission: id => MISSION[id], normalizePlayerMissions,
  withMissionCompletion, withPersonalMissionExit, agentCodeAliases
});
async function processFieldContact(request, operation) {
  const sid = clean(request.data?.sessionId), pid = clean(request.data?.playerId);
  if (!sid || !pid) throw new HttpsError("invalid-argument", "Contact incomplet.");
  const { session } = await getActiveSession(sid, true);
  if (session.fieldRulesVersion === undefined) return { handled: false };
  if (session.fieldRulesVersion !== "FIELD_V2") throw new HttpsError("failed-precondition", "Version de contacts inconnue.");
  await getOwnedPlayer(sid, pid, request.auth.uid);
  await syncContactDepartureDependencies(sid);
  const result = await contactMissions.handle(request, operation);
  if (!result.handled) throw new HttpsError("failed-precondition", "La version de partie a changé.");
  let followupPending = false;
  for (const p of result.completed || []) {
    try { await syncFullCellForAgency(sid, p.agencyId); await ensurePersonalTimedMissionStarted(sid, p.playerId); }
    catch (_) { followupPending = true; }
  }
  if (followupPending) result.message += " Rencontre et points enregistrés ; actualisez le terminal si la suite tarde à apparaître.";
  return { ...result, followupPending };
}
exports.waiveIsolatedFamily = onCall(async request => {
  requireOrganizer(request);
  const result = await contactMissions.waiveIsolated(request);
  if (result.playerId) {
    try { await ensurePersonalTimedMissionStarted(request.data.sessionId, result.playerId); }
    catch (_) { result.followupPending = true; }
  }
  return result;
});
exports.getFieldAdministration = onCall(async request => {
  requireOrganizer(request);
  const { sessionRef, session } = await getActiveSession(clean(request.data?.sessionId));
  if (session.fieldRulesVersion !== "FIELD_V2") return { ok: true, enabled: false };
  const [players, finals] = await Promise.all([sessionRef.collection("players").get(), sessionRef.collection("fieldFinalPublic").get()]);
  const rows = players.docs.map(d => ({ ...d.data(), id: d.id }));
  const active = rows.filter(p => p.participation?.status === "ACTIVE");
  const agencies = AGENCY_ORDER.map(agencyId => {
    const group = active.filter(p => p.agencyId === agencyId), state = finals.docs.find(d => d.id === agencyId)?.data() || {};
    return { agencyId, participantCount: group.length, finishedCount: group.filter(p => !normalizePlayerMissions(p).activeMissionIds.length).length,
      status: state.status || "COLLECTING", letterCount: state.letterCount || 0 };
  });
  const isolatedAgents = active.filter(p => normalizePlayerMissions(p).activeMissionIds[0] === "M01" && !active.some(q => q.id !== p.id && q.agencyId === p.agencyId))
    .map(p => ({ playerId: p.id, agentCode: p.agentCode, agencyId: p.agencyId }));
  return { ok: true, enabled: true, agencies, isolatedAgents };
});
`;
let service=read('functions/lib/contact-missions.js');
service=once(service,'    if (!request.auth?.uid) fail("Authentification requise.", "unauthenticated");\n    const sid', '    const sid');
service=once(service,'    if (!session.exists || session.data().fieldRulesVersion === undefined) return null;',
 '    if (!session.exists || session.data().fieldRulesVersion === undefined) return null;\n    if (!request.auth?.uid) fail("Authentification requise.", "unauthenticated");');
let dependencies=read('functions/lib/contact-departures.js');
dependencies=once(dependencies,'const P = require("./participation");','const P = require("./participation");\nconst Scoring = require("./scoring");');
dependencies=once(dependencies,'          const score = scoreSnap.data();\n          const total = (score.score ?? 0) + points, personal = (score.personalPoints ?? 0) + points, own = (player.score ?? 0) + points;',
 `          const score = scoreSnap.data();
          const award = context.session.fieldRulesVersion === "FIELD_V2"
            ? Scoring.calculatePersonalAward({ points, activeAgencyParticipants: P.countActiveParticipants(rows, player.agencyId) }) : null;
          const contribution = award ? award.agencyPoints : points;
          const total = (score.score ?? 0) + contribution, personal = (score.personalPoints ?? 0) + contribution, own = (player.score ?? 0) + points;`);
dependencies=once(dependencies,'...state, completedAt: now, pointsAwarded: points, completionReason: "AVAILABLE_CONTACTS_RECONCILED"',
 '...state, completedAt: now, pointsAwarded: points, completionReason: "AVAILABLE_CONTACTS_RECONCILED",\n            ...(award ? { agencyPointsAwarded: award.agencyPoints, scorePolicyVersion: award.policyVersion, awardReceiptId: receiptRef.id } : {})');
dependencies=once(dependencies,'{ missionId: "M01", playerId, points, completedAt: now }',
 '{ missionId: "M01", playerId, points, completedAt: now, ...(award ? { schemaVersion: 1, agencyId: player.agencyId, ...award, createdAt: now } : {}) }');
dependencies=once(dependencies,'agentCode: player.agentCode, pointsAgent: points, createdAt: now',
 'agentCode: player.agentCode, pointsAgent: points, ...(award ? { agencyPoints: award.agencyPoints, scorePolicyVersion: award.policyVersion, receiptId: receiptRef.id } : {}), createdAt: now');
let app=read('public/app.js');
app=once(app,'  organizerUnsubs.push(() => qrOrganizer?.dispose());',
 `  organizerUnsubs.push(() => qrOrganizer?.dispose());
  const fieldAdmin = SpyFieldAdmin.mount({ host: document.getElementById("cards").parentElement.parentElement,
    call, getContext: () => ({ sessionId: currentOrgSessionId, uid: auth.currentUser?.uid || null }) });
  organizerUnsubs.push(() => fieldAdmin?.dispose());`);
const html=once(read('public/index.html'),'  <script src="/app.js"></script>','  <script src="/field-admin-ui.js"></script>\n  <script src="/app.js"></script>');
let tests=read('tests/runtime.test.mjs');
tests=once(tests,"import { registerFieldRulesCases } from './field-rules-cases.mjs';","import { registerFieldRulesCases } from './field-rules-cases.mjs';\nimport { registerContactMissionsCases } from './contact-missions-cases.mjs';");
tests=once(tests,"'./lib/field-rules'].includes(name)","'./lib/field-rules','./lib/contact-missions'].includes(name)");
tests+='\nregisterContactMissionsCases({test,assert,load,plain});\n';
for(const [f,s] of Object.entries({'functions/index.js':server,'functions/lib/contact-missions.js':service,'functions/lib/contact-departures.js':dependencies,'public/app.js':app,'public/index.html':html,'tests/runtime.test.mjs':tests}))fs.writeFileSync(f,s);
console.log('CONTACT_BLOCK_INTEGRATED: FIELD_V2 encounters, reconciliation and explicit solitary recovery; M04 unchanged');
