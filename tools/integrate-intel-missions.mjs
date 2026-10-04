import fs from 'node:fs';
import crypto from 'node:crypto';
const read = file => fs.readFileSync(file, 'utf8');
function once(text, before, after) {
  if (text.split(before).length !== 2) throw new Error('Expected one exact anchor: ' + before.slice(0, 90));
  return text.replace(before, after);
}
function checked(file, expected) {
  const bytes = fs.readFileSync(file);
  const actual = crypto.createHash('sha1').update(Buffer.from(`blob ${bytes.length}\0`)).update(bytes).digest('hex');
  if (actual !== expected) throw new Error(file + ' changed: refusing a blind integration');
  return bytes.toString('utf8');
}
let source = checked('functions/index.js', 'b253a6a4abd4a4704a3ff475158b60a41e7c5617');
source = once(source,
  'async function completePersonalMission(sessionId, playerId, missionId, patch = {}, intelReward = null, actor = {}) {',
`async function completePersonalMission(sessionId, playerId, missionId, patch = {}, intelReward = null, actor = {}) {
  // Shared M08/M09 validation: no direct payment from caller-supplied progress.
  if (["M08", "M09"].includes(missionId)) {
    const resolved = await submitIntelMissionAward({ sessionId, playerId, missionId,
      actorUid: actor.uid, answer: patch.lastInput });
    if (resolved.handled) return resolved;
  }`);
const start = source.indexOf('exports.submitIntelMission = onCall(');
const end = source.indexOf('exports.submitCheckmate =', start);
if (start < 0 || end <= start) throw new Error('Missing intel callable boundaries');
let handler = source.slice(start, end);
handler = once(handler, '  await getActiveSession(sessionId, true);',
`  const { session: intelSession } = await getActiveSession(sessionId, true);
  if (Object.hasOwn(intelSession, "participationMode")) {
    if (intelSession.participationMode !== "EXPLICIT_V1" || intelSession.participationSchemaVersion !== 1) {
      throw new HttpsError("failed-precondition", "Mode de participation des renseignements inconnu.");
    }
    await getOwnedPlayer(sessionId, playerId, request.auth.uid);
    // Reconcile sources as before, without making a known answer unusable when
    // the independent repair fails. The award still verifies the private target.
    let intelAvailabilityPending = false;
    try { await syncIntelAvailability(sessionId); }
    catch (_) { intelAvailabilityPending = true; }
    const resolved = await submitIntelMissionAward({ sessionId, playerId, missionId,
      actorUid: request.auth.uid, answer: request.data?.answer });
    if (!resolved.handled) {
      throw new HttpsError("failed-precondition", "La session a changé pendant la transmission. Aucun résultat confirmé.");
    }
    return intelMissionAwardResponse(resolved, intelAvailabilityPending);
  }`);
source = source.slice(0, start) + handler + source.slice(end);
source += `

// Shared block for both intel missions. M04 deliberately remains unweighted.
const intelMissionAwards = require("./lib/intel-mission-awards").createIntelMissionAwards({
  db, Timestamp, HttpsError, getMission: id => MISSION[id],
  normalizePlayerMissions, withMissionCompletion, normalizeAnswer
});
async function submitIntelMissionAward(input) {
  const result = await intelMissionAwards.submit(input);
  if (result.handled && result.status === "SUCCESS" && result.award) {
    try {
      await ensurePersonalTimedMissionStarted(input.sessionId, input.playerId);
      result.nextMissionPending = false;
    } catch (_) { result.nextMissionPending = true; }
  }
  return result;
}
function intelMissionAwardResponse(result, intelAvailabilityPending = false) {
  let message;
  if (result.status === "FAIL") {
    message = "Renseignement non authentifié. Votre source est peut-être mal informée… ou elle vous ment.";
  } else if (result.historicalCompletion) {
    message = "Cette mission était déjà accomplie. Aucun gain recalculé.";
  } else if (result.alreadyComplete) {
    message = "Réussite déjà enregistrée. Aucun nouveau versement.";
  } else {
    message = \`\${MISSION[result.missionId].name} accomplie. +\${result.points} points personnels et +\${Number(result.agencyPoints.toFixed(2))} points agence.\`;
  }
  if (result.nextMissionPending) message += " Gain enregistré ; contactez l'organisateur si la mission suivante ne démarre pas.";
  if (intelAvailabilityPending) message += " La mise à jour des sources reste à vérifier par l'organisateur.";
  return { ok: true, status: result.status, message, alreadyComplete: !!result.alreadyComplete,
    nextMissionPending: !!result.nextMissionPending, intelAvailabilityPending,
    ...(result.award ? { points: result.points, agencyPoints: result.agencyPoints } : {}) };
}
`;
let tests = checked('tests/runtime.test.mjs', 'a05eb7259debe9f1866553a3c5570e4f119de7e7');
tests = once(tests, "import { registerCourseExpressAwardCases } from './course-express-award-cases.mjs';",
  "import { registerCourseExpressAwardCases } from './course-express-award-cases.mjs';\nimport { registerIntelMissionAwardCases } from './intel-mission-award-cases.mjs';");
tests = once(tests, "'./lib/course-express-award'].includes(name)", "'./lib/course-express-award','./lib/intel-mission-awards'].includes(name)");
tests += '\nregisterIntelMissionAwardCases({ test, assert, load, plain });\n';
let module = read('functions/lib/intel-mission-awards.js');
module = once(module, '        missions[id] = { ...missions[id], ...old, status: missions[id].status };',
`        // Keep the exact stored details of past missions, not new defaults
        // supplied by today's normalizer. Only a pending mission may advance.
        missions[id] = { ...old, status: ["COMPLETE", "FAILED", "ABANDONED", "DISABLED"].includes(old.status)
          ? old.status : missions[id].status };`);
const note = [
  '', '', '## Bloc groupé M08/M09 — validation et gains de renseignements (4 octobre 2026)', '',
  'Le travail de revue locale est désormais raccordé à submitIntelMission et completePersonalMission dans une même passe pour The Courier et Loose Lips. Le nouveau service commun est limité à EXPLICIT_V1. Les sessions historiques gardent leur chemin antérieur. Eyes Only / M04 reste sans prorata, selon la décision utilisateur ; ses postes et son télégramme ne sont pas modifiés.', '',
  'La transaction relit la session en cours, le propriétaire, la participation ACTIVE, la mission courante et son objectif privé. Une réponse privée manquante/corrompue ne se transforme plus en réponse générique en mode adaptatif. Le mode expressément non adaptatif sans objectif assigné conserve la réponse configurée. Une mauvaise réponse ne change que la tentative de cette mission et son événement de refus, sans score ni indice ajouté.', '',
  'Une réussite enregistre ensemble mission, points personnels bruts, contribution agence selon le calculateur existant (brut / ACTIVE de la même agence × 10), reçu personalAwards/M08-joueur ou M09-joueur et événement unique. Les reçus préservent les montants et effectifs observés ; pas de recalcul après un départ, pas de second paiement, pas de migration des anciennes réussites. Aucun renseignement final supplémentaire inventé. Les objectifs, dossiers confidentiels, indices acquis, bonus et détails déjà enregistrés des autres missions sont préservés. Le traitement laisse seulement les statuts de missions encore en attente avancer normalement.', '',
  'La redistribution des sources reste appelée par le handler. Son échec est signalé par intelAvailabilityPending, sans faire échouer une réponse connue vérifiée dans la transaction. Le prochain chrono reste demandé après réussite et son échec signalé par nextMissionPending, indépendamment du gain. Ces suivis ne sont pas dans la transaction ni une file durable de rattrapage. Une session disparue ou dont le mode a changé pendant la demande ne peut produire un faux succès.', '',
  'Vérifications groupées : les tests de la revue locale ont été raccordés au vrai chargeur du backend, en remplaçant ses normalisateurs simulés par les fonctions réelles. Deux tests complémentaires couvrent le handler historique et la disparition de session. La suite existante (dont redistribution des sources, M03/M05/M06/M13 et exception M04) est relancée. Les résultats exacts sont inscrits dans la PR après lecture de CI, jamais additionnés aux contrôles locaux antérieurs.', '',
  'Limites : Firestore et services Firebase simulés, pas de recette sur émulateur/navigateur/téléphone ou de concurrence réelle. Le maître des montants est capturé par appel, non verrouillé pendant toute une partie. Une mauvaise réponse répétée peut compter plusieurs tentatives. La préservation des autres missions dans ce module ne corrige pas globalement tous les usages du normalisateur partagé. Réponses dans la fiche et objectifs privés comme auparavant, jamais dans les reçus/événements publics. Les permissions inter-agences restent un chantier distinct.', '',
  'M03/M05/M06/M08/M09/M13 sont pondérées après intégration ; M04 reste l’exception voulue. Les gains de contacts M01/M07, bonus collectifs/transferts, cas isolés et indices finaux restent à revoir avant de déclarer un classement final. Prochain bloc fonctionnel : contacts et attribution des gains, sans reprendre les missions déjà raccordées. Aucun déploiement, migration, activation de mode, fusion main, QR ou donnée réelle modifié dans cette passe.', '',
  'Références techniques consultées le 4 octobre 2026 : Firebase, Transactions and batched writes (https://firebase.google.com/docs/firestore/manage-data/transactions), et Call functions from your app (https://firebase.google.com/docs/functions/callable). Ces contrats API ne remplacent pas la recette de Spy Party.', ''
].join('\n');
const audit = [
  '', '', '## Suivi — bloc commun M08/M09', '',
  'Reprise du paquet de revue locale, puis raccordement réel des deux missions de renseignements au même service de validation/gain. Contrôles de réponse privée et de participation dans la transaction, reçu anti-double versement, conservation des indices et anciens détails des missions. Le refus d’écriture constaté à la passe précédente ne s’est pas reproduit lors de cette reprise ; sa cause reste inconnue. Aucun contournement ni changement de règle M04.', '',
  'Les contrôles de raccordement auparavant ignorés sont maintenant inclus dans le chargeur du vrai backend. Les résultats CI exacts, le commit et les limites sont consignés dans la PR. Firebase demeure simulé. Sources et prochain chrono sont des suivis distincts signalés en cas d’échec, pas des tâches durables. Pas de refonte globale des permissions ni des autres récompenses ; aucune opération sur Firebase réel ou fusion automatique.', ''
].join('\n');
for (const [file, content] of Object.entries({
  'functions/index.js': source, 'functions/lib/intel-mission-awards.js': module,
  'tests/runtime.test.mjs': tests,
  'docs/LOTS_IMPLEMENTATION.md': read('docs/LOTS_IMPLEMENTATION.md') + note,
  'docs/AUDIT_2026-10-03.md': read('docs/AUDIT_2026-10-03.md') + audit
})) fs.writeFileSync(file, content);
console.log('INTEL_PAIR_INTEGRATED: shared M08/M09 validation and gain; M04 unchanged');
