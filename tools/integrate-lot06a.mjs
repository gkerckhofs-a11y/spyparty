import fs from 'node:fs';
import crypto from 'node:crypto';
const read = f => fs.readFileSync(f,'utf8');
let source = read('functions/index.js');
const bytes = Buffer.from(source);
const sha = crypto.createHash('sha1').update(Buffer.from(`blob ${bytes.length}\0`)).update(bytes).digest('hex');
if(sha !== 'fff0823476955b6fc1ee6c003c745ca48430bd02') throw new Error('Backend changed: no blind patch');
function once(s,a,b){if(s.split(a).length!==2)throw new Error('Expected one anchor: '+a.slice(0,90));return s.replace(a,b);}
function rxOnce(s,rx,replacement){if([...s.matchAll(new RegExp(rx.source,'g'))].length!==1)throw new Error('Expected one pattern: '+rx);return s.replace(rx,replacement);}
function editFunction(marker,edit){
 const start=source.indexOf(marker);if(start<0)throw new Error('Missing function '+marker);
 const tail=source.slice(start+marker.length),next=tail.search(/\n(?:async function |function |exports\.)/);
 const end=next<0?source.length:start+marker.length+next;
 source=source.slice(0,start)+edit(source.slice(start,end))+source.slice(end);
}
source=once(source,'const registration = require("./lib/registration");','const registration = require("./lib/registration");\nconst flashDepartures = require("./lib/flash-departures");');
editFunction('async function activateFlashTransmissionForAgency(',b=>{
 b=once(b,'  const claimedPlayers =', '  const explicitPlayers = flashDepartures.activationPlayers(sessionSnap.data(), allPlayers);\n\n  const claimedPlayers =');
 return once(b,'claimedPlayers.length >= 2\n        ? claimedPlayers\n        : allPlayers','explicitPlayers !== null\n        ? explicitPlayers\n        : claimedPlayers.length >= 2\n          ? claimedPlayers\n          : allPlayers');
});
editFunction('async function ensureFlashExpiration(',b=>rxOnce(b,/async function ensureFlashExpiration\(\s*sessionId,\s*agencyId\s*\) \{/,
 m=>m+'\n  const reconciled = await syncFlashDepartureDependencies(sessionId, agencyId);\n  if (reconciled.supported) return reconciled;\n'));
editFunction('async function processFlashScan(',b=>{
 b=rxOnce(b,/async function processFlashScan\(\s*sessionId,\s*playerId,\s*player,\s*locationId\s*\) \{/,
  m=>m+'\n  await syncFlashDepartureDependencies(sessionId, player.agencyId);\n');
 b=once(b,'  if (!flashGateAssignment) {','  if (!flashGateAssignment || flashGateAssignment.excused === true) {');
 b=once(b,'    async tx => {','    async tx => {\n      await flashDepartures.assertActor({ tx, sessionRef, playerId, player, HttpsError });');
 b=rxOnce(b,/row &&\s*row.scanned\n/,m=>m.replace('row &&','row && row.excused !== true &&'));
 const last=b.lastIndexOf('  return result;');if(last<0)throw new Error('Missing scan return');
 return b.slice(0,last)+'  await syncFlashDepartureDependencies(sessionId, player.agencyId);\n'+b.slice(last);
});
editFunction('exports.submitMissionAnswer =',b=>{
 const from=b.indexOf('  if (missionId === "M11") {'),end=b.indexOf('  if (!["M04", "M06"].includes(missionId))');
 if(from<0||end<=from)throw new Error('Missing M11 answer bounds');let m=b.slice(from,end);
 m=once(m,'    if (expiration.expired) {',`    if (expiration.supported && expiration.status === "COMPLETE") {
      return { ok: true, status: "SUCCESS", complete: true,
        validatedCount: expiration.validatedCount, required: expiration.required,
        message: "Flash Transmission est déjà accomplie. La progression reste acquise." };
    }
    if (expiration.expired) {`);
 m=once(m,'      async tx => {','      async tx => {\n        await flashDepartures.assertActor({ tx, sessionRef, playerId, player, HttpsError });');
 m=once(m,'        if (!assignment) {','        if (!assignment || assignment.excused === true) {');
 m=rxOnce(m,/row &&\s*row.validated\n/,match=>match.replace('row &&','row && row.excused !== true &&'));
 return b.slice(0,from)+m+b.slice(end);
});
source=once(source,'  reconcileFullCell: (sessionId, agencyId) => syncFullCellForAgency(sessionId, agencyId)',
 '  reconcileFullCell: (sessionId, agencyId) => syncFullCellForAgency(sessionId, agencyId),\n  reconcileFlash: (sessionId, agencyId) => syncFlashDepartureDependencies(sessionId, agencyId)');
source+=`

// Lot 06a: reconciliation never starts/restarts a Flash timer or changes its codes.
async function syncFlashDepartureDependencies(sessionId, agencyId) {
  return flashDepartures.sync({ db, sessionId, agencyId, mission: MISSION.M11,
    checkmateEnabled: MISSION.M12.enabled !== false, Timestamp, HttpsError, gameElapsedMs });
}
exports.syncFlashDeparturesOnPlayer = onDocumentWritten({
  document: "sessions/{sessionId}/players/{playerId}", region: "europe-west1"
}, async event => {
  const before = event.data?.before?.exists ? event.data.before.data() : null;
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  if (!flashDepartures.shouldSync(before, after)) return;
  await syncFlashDepartureDependencies(event.params.sessionId, after.agencyId);
});
`;
let departures=read('functions/lib/departures.js');
departures=once(departures,'function createDepartureHandlers({ db, Timestamp, HttpsError, reconcileFullCell }) {',
 'function createDepartureHandlers({ db, Timestamp, HttpsError, reconcileFullCell, reconcileFlash = async () => {} }) {');
departures=once(departures,'      await reconcileFullCell(sessionId, agencyId);\n      return false;',
 `      // Attempt both dependencies even if one fails. Preserve the existing API flag.
      const results = await Promise.allSettled([
        reconcileFullCell(sessionId, agencyId), reconcileFlash(sessionId, agencyId)
      ]);
      return results.some(result => result.status === "rejected");`);
let ui=read('public/departures.js');
// Keep existing response fields compatible, but do not mislabel an M11 warning.
if(!ui.includes('synchronisation de Full Cell'))throw new Error('Warning wording not found');
ui=ui.replaceAll('synchronisation de Full Cell','synchronisation de Full Cell / Flash Transmission');
let tests=read('tests/runtime.test.mjs');
tests=once(tests,"import { registerDepartureCases } from './departure-cases.mjs';",
 "import { registerDepartureCases } from './departure-cases.mjs';\nimport { registerFlashDepartureCases } from './flash-departure-cases.mjs';");
tests=once(tests,"'./lib/full-cell','./lib/departures'].includes(name)","'./lib/full-cell','./lib/departures','./lib/flash-departures'].includes(name)");
tests=once(tests,'findSessionPlayerByCode,completePersonalMission})','findSessionPlayerByCode,completePersonalMission,syncFlashDepartureDependencies})');
tests+='\nregisterFlashDepartureCases({ test, assert, load, plain });\n';
const docs=read('docs/LOTS_IMPLEMENTATION.md')+[
 '', '', '## Lot 06a — dépendances de Flash Transmission après un départ', '',
 'Dans EXPLICIT_V1, les obligations M11 déjà attribuées restent figées. LEFT/REMOVED neutralise la ligne (excused) sans supprimer lieu, tentatives ni validations historiques. Les arrivants et personnes réintégrées après exemption ne sont pas ajoutés à une M11 engagée. Le nombre requis et la validation courante portent sur les participants encore requis. La sélection initiale explicite utilise maintenant participation ACTIVE, pas uid ; la gestion concurrente de cette activation historique reste un TODO séparé.', '',
 'Si un porteur part, le code attendu de chaque destinataire encore en attente est inchangé. Un autre membre encore requis, distinct du destinataire, devient porteur de secours. Les agents ayant déjà scanné leur poste sont privilégiés ; sinon la notification attend leur scan. Les codes de secours arrivent dans des notifications privées supplémentaires : ils ne remplacent pas flashM11.receivedCode. Une répétition ne recrée pas la notification ni son état non lu. Le départ du remplaçant entraîne une nouvelle réaffectation du même code. Les anciens codes déjà reçus ne sont pas effacés à distance.', '',
 'Les codes attendus et le journal privé de réaffectation restent sous admin/flashM11_agence ; aucune donnée secrète supplémentaire dans agencyMissions ou le journal public. Chrono, durée et activation d’origine sont conservés. Aucun recalcul rétroactif des scores personnels.', '',
 'Avec au moins deux participants encore requis, la mission se termine quand leurs validations sont faites ; une clôture par réconciliation utilise un reçu de bonus unique. Avec zéro ou un participant restant, M11 devient FAILED sans bonus, et Checkmate peut continuer avec son renseignement horaire. Une expiration réelle prime sur une réussite apparente. Les M11 terminales sont inchangées. Pause : aucune réaffectation ni récompense avant la reprise. La synchronisation relit la session active et refuse les données incohérentes plutôt que réinitialiser.', '',
 'Raccordement : départ/retrait et reprise, scan M11 avant/après, vérification d’expiration/réponse, nouveau callback syncFlashDeparturesOnPlayer. Contrôle de participation/propriété relu dans les transactions de scan/réponse. Les avertissements de réconciliation existants mentionnent maintenant Full Cell / Flash Transmission ; le nom fullCellPending reste un alias historique pour la liste d’agences à vérifier.', '',
 'Tests : vrais handlers et modules avec doublures Firestore ; callbacks explicitement exécutés. Résultats exacts consignés dans la PR après lecture des logs. Ni concurrence réelle, émulateur, navigateur ou téléphone. Le traitement conserve le chemin historique hors EXPLICIT_V1. La course d’initialisation M11, les délais des requêtes déjà en vol, les droits de lecture inter-agences et le routage explicite des QR restent à valider/corriger dans les lots dédiés. Un manque de joueurs AVANT activation reste le comportement NOT_ENOUGH_PLAYERS ; cette passe traite une M11 déjà active.', '',
 'Références consultées (3 octobre 2026) : https://firebase.google.com/docs/firestore/manage-data/transactions (lectures avant écritures, répétition des transactions) ; https://firebase.google.com/docs/functions/firestore-events (événements potentiellement répétés/désordonnés). Les sources décrivent les garanties Firebase, pas une preuve de validation réelle de notre jeu.', '',
 'Aucun déploiement, fusion dans main, migration ni donnée réelle modifiée. Le mode de test ne doit pas servir lors d’un événement avant recette globale. Prochaine passe : 06b, dépendances des contacts et renseignements après départ, à scinder mission par mission. Ne pas recommencer les lots précédents ni enchaîner toute la feuille de route.', ''
].join('\n');
for(const [file,content] of Object.entries({'functions/index.js':source,'functions/lib/departures.js':departures,
 'public/departures.js':ui,'tests/runtime.test.mjs':tests,'docs/LOTS_IMPLEMENTATION.md':docs}))fs.writeFileSync(file,content);
console.log('LOT06A_INTEGRATED: server hooks, M11 count filters, reconciliation warnings and tests');
