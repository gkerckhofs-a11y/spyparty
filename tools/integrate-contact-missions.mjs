import fs from 'node:fs';
import crypto from 'node:crypto';
const read=f=>fs.readFileSync(f,'utf8');
function once(s,a,b){if(s.split(a).length!==2)throw new Error('Expected one integration anchor: '+a.slice(0,90));return s.replace(a,b);}
function verify(s,hash){const b=Buffer.from(s);if(crypto.createHash('sha1').update(Buffer.from(`blob ${b.length}\0`)).update(b).digest('hex')!==hash)throw new Error('Base changed: no blind patch');}
let server=read('functions/index.js');verify(server,'8d5bdfaa4db743a1ebaa775bcdc3396ef2283d62');
server=once(server,'async function completePersonalMission(sessionId, playerId, missionId, patch = {}, intelReward = null, actor = {}) {',
`async function completePersonalMission(sessionId, playerId, missionId, patch = {}, intelReward = null, actor = {}) {
  if (["M01", "M07"].includes(missionId)) {
    const s = await db.collection("sessions").doc(sessionId).get();
    if (s.exists && Object.hasOwn(s.data(), "participationMode")) {
      return contactMissionAwards.replay({ sessionId, playerId, missionId, actorUid: actor.uid });
    }
  }`);
for(const [name,method] of [['submitFamilyContact','family'],['requestForeignContact','requestForeign']]) {
  const start=server.indexOf('exports.'+name+' = onCall('),end=server.indexOf('\nexports.',start+1);
  if(start<0||end<0)throw new Error('Missing handler '+name);
  let handler=server.slice(start,end);
  handler=once(handler,'  await getActiveSession(sessionId, true);',
`  const { session: contactSession } = await getActiveSession(sessionId, true);
  if (Object.hasOwn(contactSession, "participationMode")) {
    await getOwnedPlayer(sessionId, playerId, request.auth.uid);
    let reconciliationPending = false;
    try { await syncContactDepartureDependencies(sessionId); }
    catch (_) { reconciliationPending = true; }
    const target = await findSessionPlayerByCode(db.collection("sessions").doc(sessionId), targetCode);
    if (!target) throw new HttpsError("not-found", "Ce matricule n'existe pas dans cette partie.");
    const result = await contactMissionAwards.${method}({ sessionId, playerId, actorUid: request.auth.uid, targetPlayerId: target.id });
    return finishContactResult(result, sessionId, "${method==='family'?'M01':'M07'}", playerId, reconciliationPending);
  }`);
  server=server.slice(0,start)+handler+server.slice(end);
}
const confirmStart=server.indexOf('exports.confirmForeignContact = onCall('),confirmEnd=server.indexOf('\nasync function stageVisitAnswer',confirmStart);
let confirm=server.slice(confirmStart,confirmEnd);
confirm=once(confirm,'  await getActiveSession(sessionId, true);',
`  const { session: contactSession } = await getActiveSession(sessionId, true);
  if (Object.hasOwn(contactSession, "participationMode")) {
    const result = await contactMissionAwards.confirmForeign({ sessionId, playerId, actorUid: request.auth.uid, contactId });
    return finishContactResult(result, sessionId, "M07", playerId);
  }`);
server=server.slice(0,confirmStart)+confirm+server.slice(confirmEnd);
server=once(server,'const contactDependencies = contactSupport.createContactSupport({\n  db, Timestamp, HttpsError, getMissions: () => MISSION, normalizePlayerMissions, withMissionCompletion,',
`const contactDependencies = contactSupport.createContactSupport({
  db, Timestamp, HttpsError, getMissions: () => MISSION, normalizePlayerMissions, withMissionCompletion,
  planFamilyCompletion: input => contactMissionAwards.plan(input),`);
server+=`

// Shared contact block, including M01 completions after a participant departure.
const contactMissionAwards = require("./lib/contact-mission-awards").createContactMissionAwards({
  db, Timestamp, HttpsError, getMissions: () => MISSION, normalizePlayerMissions, withMissionCompletion, canonicalAgentCode
});
async function finishContactResult(result, sessionId, missionId, viewerId, reconciliationPending = false) {
  let fullCellPending = false, nextMissionPending = false;
  if (result.status === "CONFIRMED") {
    if (missionId === "M01") {
      try { await syncFullCellForAgency(sessionId, result.agencyId); }
      catch (_) { fullCellPending = true; }
    }
    const followUps = new Set([...(result.completedPlayerIds || []), ...(result.awards || []).map(a => a.playerId)]);
    for (const id of followUps) {
      try { await ensurePersonalTimedMissionStarted(sessionId, id); }
      catch (_) { nextMissionPending = true; }
    }
  }
  const own = (result.awards || []).find(a => a.playerId === viewerId);
  let message = result.message;
  if (own) message += \` +\${own.points} points personnels et +\${Number(own.agencyPoints.toFixed(2))} points agence.\`;
  if (fullCellPending || nextMissionPending) message += " Rencontre enregistrée ; le suivi de mission reste à vérifier par l'organisateur.";
  if (reconciliationPending) message += " La mise à jour des disponibilités reste à vérifier.";
  return { ...result, message, fullCellPending, nextMissionPending, reconciliationPending };
}
`;
let support=read('functions/lib/contact-departures.js');verify(support,'a00704a049ce821ef06742cb7102fb793da555ec');
support=once(support,'  withMissionCompletion, afterCompletion = async () => {} }) {',
 '  withMissionCompletion, planFamilyCompletion, afterCompletion = async () => {} }) {');
const a=support.indexOf('          const scoreRef = sessionRef.collection("scores").doc(player.agencyId);');
const b=support.indexOf('\n        } else if (!same(state, player.missions?.M01))',a);
if(a<0||b<=a)throw new Error('M01 departure completion block missing');
support=support.slice(0,a)+`          if (typeof planFamilyCompletion !== "function") fail("Attribution Family Reunion non configurée.");
          const planned = await planFamilyCompletion({ tx, sessionRef, session: context.session, rows,
            claims: [{ playerId, missionId: "M01", complete: true,
              reason: "AVAILABLE_CONTACTS_RECONCILED", patch: { ...state, completionReason: "AVAILABLE_CONTACTS_RECONCILED" } }] });
          for (const [method, dest, data] of planned.writes) {
            if (dest.path === ref.path) Object.assign(patch, data);
            else writes.push([method, dest, data]);
          }
          completed = planned.awards.some(award => award.playerId === playerId);`+support.slice(b);
let module=read('functions/lib/contact-mission-awards.js');
module=once(module,'awards: [], message: "Ce contact est déjà authentifié. Aucune nouvelle récompense."',
 'awards: [], completedPlayerIds: players.filter(p => state(p, mid).finished).map(p => p.id), message: "Ce contact est déjà authentifié. Aucune nouvelle récompense."');
module=once(module,'        agencyId: source.agencyId, awards: planned.awards,',
 '        agencyId: source.agencyId, awards: planned.awards, completedPlayerIds: players.filter(p => state(p, mid).finished).map(p => p.id),');
let runtime=read('tests/runtime.test.mjs');verify(runtime,'1f7437e5a9d80aff061775dc55a4ff6ba01d417a');
runtime=once(runtime,"import { registerIntelMissionAwardCases } from './intel-mission-award-cases.mjs';",
 "import { registerIntelMissionAwardCases } from './intel-mission-award-cases.mjs';\nimport { registerContactMissionAwardCases } from './contact-mission-award-cases.mjs';");
runtime=once(runtime,"'./lib/intel-mission-awards'].includes(name)","'./lib/intel-mission-awards','./lib/contact-mission-awards'].includes(name)");
runtime+='\nregisterContactMissionAwardCases({ test, assert, load, plain });\n';
let previous=read('tests/contact-departure-cases.mjs');verify(previous,'3a21587424c6b401f48c52635638d9a1880b118b');
previous=once(previous,"assert.equal(h.store.get(root+'/scores/SIS').score,40)","assert.equal(h.store.get(root+'/scores/SIS').score,400)");
previous=once(previous,"assert.equal(h.store.get(root+'/scores/SIS').score,80)","assert.equal(h.store.get(root+'/scores/SIS').score,400)");
const docs=read('docs/LOTS_IMPLEMENTATION.md')+[
 '', '', '## Bloc contacts M01/M07 — confirmations, gains et départs (5 octobre 2026)', '',
 'Les trois handlers existants (submitFamilyContact, requestForeignContact, confirmForeignContact) utilisent un service partagé en EXPLICIT_V1. Family Reunion garde la saisie réciproque des deux matricules ; Foreign Contact garde sa demande puis la confirmation du destinataire dans les alertes. Le serveur relit la session RUNNING, les deux participations, le propriétaire du terminal, les agences/objectif et la demande avant les écritures. Aucun nouveau QR, formulaire ou mode de jeu.', '',
 'La confirmation et tous les gains éligibles sont dans la même transaction. M01 peut terminer les deux fiches : leurs contributions sont additionnées dans le même score sans écrasement. M07 ne récompense que les joueurs dont M07 est active et dont l’agence demandée correspond à l’autre agent ; le destinataire peut aider sans gagner de points s’il réalise une autre mission ou cherche une autre agence. Une rencontre déjà confirmée peut servir à sa propre M07 devenue éligible ensuite, mais chaque fiche/mission ne reçoit qu’un gain.', '',
 'Chaque réussite garde les points personnels bruts et une contribution calculée par le module existant : brut / participants ACTIVE de l’agence × 10. Un reçu personalAwards/M01-joueur ou M07-joueur et un événement PRORATA_Mxx__joueur sont enregistrés avec le contact, les scores et la notification. Les dénominateurs des deux agences d’un contact M07 sont distincts. Aucun bonus Full Cell n’est recalculé par ce bloc. Les contacts, indices et anciens détails d’autres missions restent conservés, notamment les durées enregistrées ; une notification confirmée conserve son état lu/non lu.', '',
 'Le rapprochement après départ utilise le même planificateur de gain M01 : un objectif abaissé déjà atteint par de vrais contacts peut se terminer au prorata, sans nouvelle rencontre inventée. Un joueur seul sans contact validé reste en attente ; la limite abaissée ne remonte pas au retour d’un collègue. Les demandes PENDING annulées par départ ne sont pas réactivées silencieusement ; les contacts CONFIRMED et anciens reçus restent inchangés. Le retour d’une paire annulée nécessite toujours une reprise explicite à concevoir, pas un second clic de confirmation ancien.', '',
 'Le helper générique M01/M07 ne peut plus fabriquer un gain depuis une liste/code fourni en mode explicite. Les anciennes réussites, y compris reçus M01 de l’ancien format, ne sont pas migrées ; une mission réactivée malgré un reçu ne peut recevoir un second gain. Le suivi Full Cell et prochain chrono est postérieur au commit : échecs signalés séparément, pas de gain annoncé échoué alors qu’il est enregistré. Ces suivis ne sont pas une file durable.', '',
 'Tests groupés utilisant les vrais handlers et les réconciliations du dépôt avec Firebase simulé : réciprocité, deux récompenses, objectifs M07 asymétriques, départ/retour, doublons, reprise, rollback, callback rejoué et état lu des notifications. Les deux anciennes assertions de score agence M01 dans les tests de départ changent selon la formule (400 plutôt que 40 ou 80) ; leurs assertions de points personnels/contacts sont conservées. Les résultats exacts de la suite existante sont consignés dans la PR après exécution, sans les inventer depuis le nombre de fichiers.', '',
 'Limites : aucune recette sur émulateur, téléphone ou concurrence Firebase réelle. Le roster complet est relu pour chaque contact (maximum 120 fiches), avec coût/contention à mesurer ; ce choix privilégie la cohérence d’effectif, pas une optimisation de charge prouvée. Les règles de participation et les autres maîtres sont inchangés. Les fonctions de disponibilité peuvent agir séparément avant une demande ; leurs erreurs sont signalées. Les paramètres de points sont côté serveur, pas figés par session. Aucun rééquilibrage rétroactif.', '',
 'M01/M03/M05/M06/M07/M08/M09/M13 sont maintenant raccordées au prorata dans le mode expérimental. **M04 demeure sans prorata à la demande utilisateur.** Infiltration (gains/vols), cohérence des bonus collectifs et affichages, permissions inter-agences, concurrence M11, indices finaux et recette intégrée restent à examiner. Ne pas déclarer l’application finale sur la seule réussite des tests simulés.', '',
 'Référence technique consultée le 5 octobre 2026 : Firebase, Transactions and batched writes — https://firebase.google.com/docs/firestore/manage-data/transactions ; cette documentation explique les lectures avant écritures et le rejeu du callback, sans prouver une recette de Spy Party. Aucun déploiement, migration, modification de QR/règles/maîtres/configuration Firebase ni fusion main. Prochain bloc : Infiltration et cohérence des totaux, puis contrôle transversal des parcours ; ne pas refaire les missions déjà raccordées.', ''
].join('\n');
const audit=read('docs/AUDIT_2026-10-03.md')+'\n\n## Suivi — bloc contacts M01/M07\n\nConfirmations et gains réunis, planificateur commun avec la complétion M01 lors des départs. Les anciennes rencontres et notifications ne sont pas réinitialisées, le gain des deux acteurs est agrégé par agence. M07 reste conditionné par la cible propre à chaque joueur. Les nouveaux reçus empêchent les doubles attributions, sans migrer les anciens reçus M01. Le retour des paires annulées n’est pas réactivé implicitement. Lecture complète du roster : coût et contention à mesurer sur émulateur ; Full Cell et chronos demeurent des suivis hors transaction. Suite de tests sur code réel/Firebase simulé, chiffres exacts dans la PR. M04 reste explicitement sans prorata. Aucun déploiement, changement des règles, données réelles ou fusion automatique.\n';
for(const [f,c] of Object.entries({'functions/index.js':server,'functions/lib/contact-departures.js':support,'functions/lib/contact-mission-awards.js':module,
 'tests/runtime.test.mjs':runtime,'tests/contact-departure-cases.mjs':previous,'docs/LOTS_IMPLEMENTATION.md':docs,'docs/AUDIT_2026-10-03.md':audit}))fs.writeFileSync(f,c);
console.log('CONTACT_BLOCK_INTEGRATED: M01/M07 confirmations and reconciled awards; M04 unchanged');
