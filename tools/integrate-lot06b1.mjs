import fs from 'node:fs';
import crypto from 'node:crypto';
const read=f=>fs.readFileSync(f,'utf8');
function check(s,expected){const b=Buffer.from(s);if(crypto.createHash('sha1').update(Buffer.from(`blob ${b.length}\0`)).update(b).digest('hex')!==expected)throw new Error('Unexpected base; refusing blind edit');}
function once(s,a,b){if(s.split(a).length!==2)throw new Error('Expected one anchor: '+a.slice(0,90));return s.replace(a,b);}
let source=read('functions/index.js');check(source,'46146da1a9607981fff674867bcfb0fdaddb87e8');
function edit(marker,fn){const start=source.indexOf(marker);if(start<0)throw new Error('Missing '+marker);const tail=source.slice(start+marker.length);
 const next=tail.search(/\n(?:async function |function |exports\.)/),end=next<0?source.length:start+marker.length+next;
 source=source.slice(0,start)+fn(source.slice(start,end))+source.slice(end);}
source=once(source,'const registration = require("./lib/registration");','const registration = require("./lib/registration");\nconst contactSupport = require("./lib/contact-departures");');
edit('function normalizePlayerMissions(',b=>once(b,'const required = Math.max(1, Number(MISSION.M01.requiredContacts || 2));',
 'const required = contactSupport.storedFamilyRequirement(player, MISSION.M01.requiredContacts);'));
edit('exports.submitFamilyContact =',b=>{
 b=once(b,'  await getActiveSession(sessionId, true);','  await getActiveSession(sessionId, true);\n  await syncContactDepartureDependencies(sessionId);');
 b=once(b,'    agencyId = source.agencyId;','    agencyId = source.agencyId;\n    const familyContext = await contactDependencies.familyContext(tx, sessionRef, playerId, targetPlayerId, request.auth.uid);');
 b=once(b,'    const contact = contactSnap.data();','    const contact = contactSnap.data();\n    contactDependencies.assertPendingOrConfirmed(contact);');
 b=once(b,'function updateFamily(player, normalized, otherCode) {','function updateFamily(player, normalized, otherCode, goal) {\n      const required = goal ? goal.required : MISSION.M01.requiredContacts;');
 b=once(b,'contacts.length >= MISSION.M01.requiredContacts','contacts.length >= required');
 b=once(b,'        requiredContacts: MISSION.M01.requiredContacts,','        requiredContacts: required,\n        ...(goal ? { effectiveRequiredContacts: required, contactAvailability: "READY" } : {}),');
 b=once(b,'`${Math.min(contacts.length, MISSION.M01.requiredContacts)}/${MISSION.M01.requiredContacts}`','`${Math.min(contacts.length, required)}/${required}`');
 b=once(b,'updateFamily(source, sourceNorm, target.agentCode)','updateFamily(source, sourceNorm, target.agentCode, familyContext?.source)');
 b=once(b,'updateFamily(target, targetNorm, source.agentCode)','updateFamily(target, targetNorm, source.agentCode, familyContext?.target)');
 return b;
});
edit('exports.requestForeignContact =',b=>{
 b=once(b,'  await getActiveSession(sessionId, true);','  await getActiveSession(sessionId, true);\n  await syncContactDepartureDependencies(sessionId);');
 b=once(b,'      const contact = contactSnap.data();','      const contact = contactSnap.data();\n      contactDependencies.assertPendingOrConfirmed(contact);');
 return b;
});
edit('exports.confirmForeignContact =',b=>{
 b=once(b,'  let contactData = null;','  let contactData = null;\n  let eligiblePlayerIds = null;');
 b=once(b,'    const contact = contactSnap.data();','    const contact = contactSnap.data();\n    eligiblePlayerIds = await contactDependencies.foreignConfirmation(tx, sessionRef, contact, playerId, request.auth.uid);');
 b=once(b,'  for (const id of participantIds) {','  for (const id of (eligiblePlayerIds ?? participantIds)) {');
 return b;
});
source=once(source,'  reconcileFlash: (sessionId, agencyId) => syncFlashDepartureDependencies(sessionId, agencyId)',
 '  reconcileFlash: (sessionId, agencyId) => syncFlashDepartureDependencies(sessionId, agencyId),\n  reconcileContacts: sessionId => syncContactDepartureDependencies(sessionId)');
source+=`

// Lot 06b1: only contact availability and pending requests, not the intel network.
const contactDependencies = contactSupport.createContactSupport({
  db, Timestamp, HttpsError, getMissions: () => MISSION, normalizePlayerMissions, withMissionCompletion,
  afterCompletion: async (sessionId, playerId, agencyId) => {
    await syncFullCellForAgency(sessionId, agencyId);
    await ensurePersonalTimedMissionStarted(sessionId, playerId);
  }
});
async function syncContactDepartureDependencies(sessionId) {
  await refreshMissionConfig();
  return contactDependencies.sync(sessionId);
}
exports.syncContactDependenciesOnPlayer = onDocumentWritten({
  document: "sessions/{sessionId}/players/{playerId}", region: "europe-west1"
}, async event => {
  const before = event.data?.before?.exists ? event.data.before.data() : null;
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  if (contactSupport.shouldSync(before, after)) await syncContactDepartureDependencies(event.params.sessionId);
});
exports.syncContactDependenciesOnResume = onDocumentWritten({
  document: "sessions/{sessionId}", region: "europe-west1"
}, async event => {
  const before = event.data?.before?.exists ? event.data.before.data() : null;
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  if (after?.participationMode === "EXPLICIT_V1" && after.status === "RUNNING" && before?.status !== "RUNNING") {
    await syncContactDepartureDependencies(event.params.sessionId);
  }
});
`;
let departures=read('functions/lib/departures.js');
departures=once(departures,'reconcileFlash = async () => {} }) {','reconcileFlash = async () => {}, reconcileContacts = async () => {} }) {');
departures=once(departures,'async function reconcile(sessionId, agencyId) {','async function reconcile(sessionId, agencyId, includeContacts = true) {');
departures=once(departures,'        reconcileFullCell(sessionId, agencyId), reconcileFlash(sessionId, agencyId)',
 '        reconcileFullCell(sessionId, agencyId), reconcileFlash(sessionId, agencyId),\n        ...(includeContacts ? [reconcileContacts(sessionId)] : [])');
departures=once(departures,'for (const agencyId of AGENCIES) if (await reconcile(sessionId, agencyId)) pending.push(agencyId);',
 'for (const agencyId of AGENCIES) if (await reconcile(sessionId, agencyId, false)) pending.push(agencyId);\n    try { await reconcileContacts(sessionId); } catch (_) { return [...new Set([...pending, ...AGENCIES])]; }');
let module=read('functions/lib/contact-departures.js');
module=once(module,'if (missions.M07.enabled !== false && !terminal(m07.status)) {',
 'if (missions.M07.enabled !== false && !terminal(m07.status) && AGENCIES.includes(key(player.foreignContactTargetAgencyId))) {');
let tests=read('tests/runtime.test.mjs');
tests=once(tests,"import { registerFlashDepartureCases } from './flash-departure-cases.mjs';",
 "import { registerFlashDepartureCases } from './flash-departure-cases.mjs';\nimport { registerContactDepartureCases } from './contact-departure-cases.mjs';");
tests=once(tests,"'./lib/flash-departures'].includes(name)","'./lib/flash-departures','./lib/contact-departures'].includes(name)");
tests=once(tests,'completePersonalMission,syncFlashDepartureDependencies})','completePersonalMission,syncFlashDepartureDependencies,syncContactDepartureDependencies})');
tests+='\nregisterContactDepartureCases({ test, assert, load, plain });\n';
let cases=read('tests/contact-departure-cases.mjs');
const pLine=cases.split('\n').find(line=>line.startsWith('const P = require('));
if(!pLine)throw new Error('Missing participation import');
cases=once(cases,pLine,"const P = require('../functions/lib/participation.js');");
let app=read('public/app.js');check(app,'85c74fd9fc06dce615e42e02a62e201f37b7251f');
app=once(app,'function personalMissionActionHtml(missionId, state) {\n  if (missionId === "M01") {\n    return `',
 `function personalMissionActionHtml(missionId, state) {
  if (missionId === "M01") {
    const adjustedGoal = Number(state?.effectiveRequiredContacts || state?.requiredContacts || MISSION_META.M01.requiredContacts || 2);
    const availability = state?.contactAvailability === "WAITING_FOR_COLLEAGUE"
      ? "Aucun collègue disponible pour le moment. Attendez une inscription ou contactez l'organisateur. Aucun contact fictif n'est validé."
      : \`Objectif actuel : \${adjustedGoal} contact\${adjustedGoal > 1 ? "s" : ""} réciproque\${adjustedGoal > 1 ? "s" : ""}. Les contacts déjà confirmés restent acquis.\`;
    return \`
      <div class="notice compact mission-objective">\${esc(availability)}</div>`);
app=once(app,'  if (missionId === "M07") {\n\n    const targetAgency =',
 `  if (missionId === "M07") {
    if (currentPlayer?.foreignContactAvailability === "WAITING_FOR_FOREIGN_AGENCY") {
      return \`<div class="notice compact">Aucune agence étrangère n'est actuellement disponible. Attendez une inscription ou abandonnez cette mission sans points.</div>\${abandonButton(missionId)}\`;
    }
    const targetAgency =`);
let ui=read('public/departures.js');ui=ui.replaceAll('Full Cell / Flash Transmission','Full Cell / Flash Transmission / contacts');
const docs=read('docs/LOTS_IMPLEMENTATION.md')+[
 '', '', '## Lot 06b1 — contacts après départ (renseignements hors périmètre)', '',
 'Mode EXPLICIT_V1 uniquement. Les demandes M01/M07 PENDING dont un participant est LEFT/REMOVED sont annulées, notifications en attente neutralisées, références de terminal de ces demandes retirées. Les demandes et les contacts CONFIRMED restent en historique ; aucune validation confirmée ni ancien gain ne disparaît. Une demande CANCELLED ne redevient pas confirmable par un clic ancien, même après réintégration. La recréation d’un nouveau cycle pour la même paire annulée n’est pas implémentée : choisir un autre contact ou intervention organisateur.', '',
 'Family Reunion : seuil adapté au nombre de contacts réellement possibles, en conservant les authentifications historiques avec les partants. Le seuil ne remonte pas avec les retardataires et ne descend jamais à zéro. Avec deux collègues restants au total, un contact réciproque suffit. Si une validation déjà acquise satisfait le seuil abaissé, la mission est clôturée une seule fois, sans inventer de rencontre ; la synchronisation Full Cell et le prochain chrono personnel sont demandés. La normalisation et le handler réel utilisent le même seuil.', '',
 'Foreign Contact : si l’agence cible est vide, remplacement par une agence étrangère encore représentée, sans divulguer les identités ; l’objectif reste précis. Priorité à la cible encore viable ; changement équilibré selon les affectations actives. Objectifs déjà terminés inchangés. Confirmation : relecture des deux participations et de l’objectif de l’émetteur dans la transaction ; la récompense éventuelle du destinataire ne s’applique que si sa propre agence cible correspond aussi. Une confirmation réciproque n’est pas automatiquement deux réussites.', '',
 '**Limite de jouabilité volontairement explicite :** sans collègue et sans aucun contact déjà confirmé, M01 reste en attente affichée (pas de victoire gratuite ni de skip automatique). Sans aucune agence étrangère, M07 affiche une attente et conserve son abandon sans points. L’arrivée d’un participant réévalue la disponibilité. La sortie de secours organisateur pour une personne totalement seule en M01 reste à décider/implémenter ; ce lot ne prétend pas rendre ce cas jouable sans partenaire.', '',
 'Raccordement : départ/retrait et reprise, nouvelles demandes de contacts, callbacks participation et passage de session à RUNNING. Les changements de téléphone seuls ne déclenchent pas de redistribution. Nettoyage transaction par contact et adaptation transaction par joueur, pas un batch illimité ; chaque transaction relit session active et états actuels avant écriture. Les callbacks répétés ne recréent pas les mêmes notifications. Les nouvelles dépendances sont signalées par l’avertissement commun de réconciliation.', '',
 'Les tests appellent les vrais handlers avec Firestore simulé, ainsi que le rendu réel des missions. Les résultats exacts sont consignés dans la PR après lecture des logs. Ni émulateur, concurrence réelle, navigateur/caméra/téléphone ou simulation exhaustive de tous les triggers. Les lectures globales d’effectif par joueur restent à mesurer en charge. L’émission M07 historique garde sa structure, et les récompenses de confirmation M07 sont encore traitées après sa transaction (rattrapage possible par nouvelle confirmation, pas de file de tâches automatique). Le prorata n’est pas raccordé ici.', '',
 'Aucun changement de règles, QR, données maîtres, déploiement ou migration. Les quatre TODO préexistants restent ouverts. Références vérifiées : https://firebase.google.com/docs/firestore/manage-data/transactions et https://firebase.google.com/docs/functions/firestore-events (3 octobre 2026). Ces documents décrivent le service, pas une preuve de recette du jeu.', '',
 'Arrêt après ce lot. Prochaine passe : 06b2, disponibilité des renseignements après départ, sans refaire les contacts. Garder en suivi la sortie de secours M01 isolé, le renouvellement des paires annulées et la recette concurrente. Ne pas activer le mode expérimental pour un événement avant recette globale.', ''
].join('\n');
for(const [file,content] of Object.entries({'functions/index.js':source,'functions/lib/contact-departures.js':module,
 'functions/lib/departures.js':departures,'public/app.js':app,'public/departures.js':ui,'tests/runtime.test.mjs':tests,
 'tests/contact-departure-cases.mjs':cases,'docs/LOTS_IMPLEMENTATION.md':docs}))fs.writeFileSync(file,content);
console.log('LOT06B1_INTEGRATED: contact cancellation, effective goals, target eligibility, triggers and UI notices');
