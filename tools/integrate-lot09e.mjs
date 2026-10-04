import fs from 'node:fs';
import crypto from 'node:crypto';
const read=f=>fs.readFileSync(f,'utf8');
function once(s,a,b){if(s.split(a).length!==2)throw new Error('Expected one exact anchor: '+a.slice(0,95));return s.replace(a,b);}
let source=read('functions/index.js');
const bytes=Buffer.from(source);
if(crypto.createHash('sha1').update(Buffer.from(`blob ${bytes.length}\0`)).update(bytes).digest('hex')!=='5c3604fc526734b1f8dd7df78c5e962124ed7a76')throw new Error('Backend base changed: no blind integration');
source=once(source,'async function completePersonalMission(sessionId, playerId, missionId, patch = {}, intelReward = null, actor = {}) {',
`async function completePersonalMission(sessionId, playerId, missionId, patch = {}, intelReward = null, actor = {}) {
  // M13: retrieve a prior outcome only; do not fabricate visits or bypass time.
  if (missionId === "M13") {
    const previous = await courseExpressAward.replay({ sessionId, playerId, actorUid: actor.uid });
    if (previous.handled) return finishCourseExpressOutcome(previous, sessionId, playerId);
  }`);
source=once(source,'async function processQrRaceScan(sessionId, playerId, locationId, expectedMissionId = "") {',
`async function processQrRaceScan(sessionId, playerId, locationId, expectedMissionId = "", actor = {}) {
  const resolved = await courseExpressAward.scan({ sessionId, playerId, locationId,
    expectedMissionId: expectedMissionId || "M13", actorUid: actor.uid });
  if (resolved.handled) return finishCourseExpressOutcome(resolved, sessionId, playerId);`);
source=once(source,'const race = routeAllows("M13") ? await processQrRaceScan(sessionId, playerId, locationId, selectedMissionId || "") : null;',
 'const race = routeAllows("M13") ? await processQrRaceScan(sessionId, playerId, locationId, selectedMissionId || "", { uid: request.auth.uid }) : null;');
const start=source.indexOf('  if (race && race.handled) {'),end=source.indexOf('  const triangulation =',start);
if(start<0||end<=start)throw new Error('Race result boundaries missing');
let render=source.slice(start,end);
render=once(render,'instruction: "Aucun point n\'est attribué. Un nouvel ordre a été transmis."',
 `instruction: race.nextMissionPending
          ? "Aucun point n'est attribué. Échec enregistré ; contactez l'organisateur si la mission suivante ne démarre pas."
          : "Aucun point n'est attribué. Un nouvel ordre a été transmis."`);
render=once(render,'instruction: race.complete ? `+${race.points} points personnels ajoutés à votre dossier.` : `${race.required - race.count} QR distinct${race.required - race.count > 1 ? "s" : ""} encore à trouver.`',
 `instruction: race.complete
        ? (race.historicalCompletion ? "Course Express était déjà accomplie. Aucun gain recalculé."
          : race.alreadyComplete ? "Gain Course Express déjà enregistré. Aucun nouveau versement."
          : \`+\${race.points} points personnels ajoutés à votre dossier.\` +
            (Number.isFinite(race.agencyPoints) ? \` +\${Number(race.agencyPoints.toFixed(2))} points agence (prorata appliqué à ce gain).\` : "")) +
          (race.nextMissionPending ? " Gain enregistré ; contactez l'organisateur si la mission suivante ne démarre pas." : "")
        : \`\${race.required - race.count} QR distinct\${race.required - race.count > 1 ? "s" : ""} encore à trouver.\``);
source=source.slice(0,start)+render+source.slice(end);
source+=`

// Lot 09e: M13 only, preserving the shared game clock and M04 exception.
const courseExpressAward = require("./lib/course-express-award").createCourseExpressAward({
  db, Timestamp, HttpsError, getMission: () => MISSION.M13,
  normalizePlayerMissions, withMissionCompletion, withPersonalMissionExit,
  gameElapsedMs, timestampMs, nowMs: () => Date.now()
});
async function finishCourseExpressOutcome(result, sessionId, playerId) {
  if (result.award || result.expired) {
    try {
      await ensurePersonalTimedMissionStarted(sessionId, playerId);
      result.nextMissionPending = false;
    } catch (_) { result.nextMissionPending = true; }
  }
  return result;
}
`;
let tests=read('tests/runtime.test.mjs');
tests=once(tests,"import { registerSafeRouteAwardCases } from './safe-route-award-cases.mjs';",
 "import { registerSafeRouteAwardCases } from './safe-route-award-cases.mjs';\nimport { registerCourseExpressAwardCases } from './course-express-award-cases.mjs';");
tests=once(tests,"'./lib/safe-route-award'].includes(name)","'./lib/safe-route-award','./lib/course-express-award'].includes(name)");
tests+='\nregisterCourseExpressAwardCases({ test, assert, load, plain });\n';
let cases=read('tests/course-express-award-cases.mjs');
cases=once(cases,"    const h=fixture();const actualStart=vm.runInContext('(async function(s,p){const f=ensurePersonalTimedMissionStarted;return f(s,p);})',h.context);",
 "    const h=fixture();");
const docs=read('docs/LOTS_IMPLEMENTATION.md')+[
 '', '', '## Lot 09e — Course Express / M13, scans chronométrés au prorata', '',
 'M13 en EXPLICIT_V1 passe par course-express-award.js depuis le vrai processQrRaceScan. Le helper générique ne peut plus terminer une course active avec une liste de scans fournie ; il peut uniquement récupérer un résultat antérieur. M03/M05/M06 ne sont pas refactorisées et M04 conserve expressément son montant brut, sans prorata. Les anciens clients/sessions sans participationMode conservent leur chemin de course historique.', '',
 'Chaque scan relit session RUNNING, référence active, propriétaire du téléphone, participation ACTIVE, mission et liste de lieux déjà visités. Les QR non autorisés et les doublons ne comptent pas ; le mode ordonné optionnel conserve sa contrainte. Liste corrompue ou doublonnée : refus au lieu de la nettoyer implicitement. Le gain personnel reste brut ; seule sa contribution à l’agence utilise brut / participants ACTIVE de la même agence × 10, effectif relu au dernier point.', '',
 'Compte à rebours : l’origine startedGameElapsedMs et la durée déjà enregistrées sont conservées. Le temps restant utilise le même temps de jeu (temps réel moins les pauses) et une horloge serveur relue à chaque tentative de transaction. L’expiration prime, même si le QR aurait terminé la course ou est un doublon. À la borne exacte zéro, aucun gain ; à une milliseconde avant la fin, une réussite reste possible. Aucun scan en pause et aucun redémarrage d’un chrono existant.', '',
 'L’activation habituelle du chrono à l’ouverture de M13 est conservée dans le helper existant. Si une mission ACTIVE vide n’a encore aucun départ de chrono, le traitement possède un repli transactionnel qui le démarre une seule fois au premier passage, comme l’ancien processQrRaceScan demandait l’initialisation avant son contrôle. Une progression ou un startedAt sans origine de jeu provoque au contraire un refus, pas un nouveau délai. Les helpers partagés d’activation/expiration ne sont pas globalement réécrits dans cette passe : leurs autres entrées demandent encore une recette de concurrence/permissions dédiée.', '',
 'Dernier point dans le délai : fiche réussie, score personnel, contribution agence, reçu personalAwards/M13-joueur et événement PRORATA_M13__joueur sont écrits ensemble. Le reçu garde effectif, montants, politique, révisions, totaux, lieux visités et temps restant au gain. Une répétition retrouve le résultat historique, même si durée/points/effectif changent ensuite ; aucun gain rétroactif sur une ancienne réussite sans reçu. Une réactivation incohérente avec reçu échoue fermée.', '',
 'À expiration détectée par ce nouveau scan, sortie FAILED et événement déterministe sont atomiques ; pas de point ni de QR ajouté à la liste. Le traitement historique d’expiration appelé séparément reste compatible avec la réussite/échec déjà stocké, mais n’a pas été converti au nouveau journal dans toutes ses entrées. Le prochain chrono est demandé après le résultat terminal ; son échec est signalé par nextMissionPending sans nier une attribution ou une expiration déjà enregistrée. Pas de file durable de rattrapage.', '',
 'Configuration : la durée stockée prévaut sur les changements de durée ultérieurs. Le nombre requis, les lieux autorisés, l’ordre et les points restent ceux de la configuration capturée pour la requête, conformément au traitement de course précédent ; ils ne sont pas figés pour toute la session. Un nombre requis devenu incompatible avec les visites ou le nombre de lieux autorisés est refusé sans transformer des visites historiques en récompense automatique. La preuve QR et le journal générique LOCATION_SCAN sont encore séparés de la transaction de course.', '',
 'Tests : vrais scanLocation/processQrRaceScan/helper générique et fonctions de temps, avec Firestore simulé. Validation sécurisée, scans distincts, doublons, limites temporelles -1/0/+1 ms, pause/reprise des horodatages, même chrono, durée conservée, gain nul, reçus, effectif variable, rollback et retries injectés après délai/pause/doublon. Les anciens tests restent exécutés. Les données de test sont fictives ; aucune clé/partie réelle n’est lue ou modifiée. Résultats CI exacts dans la PR après lecture des logs, sans présenter les trois TODO comme réussites.', '',
 'Limites : pas de Firebase réel, émulateur, navigateur, téléphone ou caméra physique. Les conflits sont simulés par replay contrôlé, pas par une campagne de charge réelle. Précision numérique JavaScript conservée, pas de calcul rationnel exact. Les écritures score et journal sont atomiques par gain, pas l’ensemble QR/chronomètre/transition de missions de toute l’application. Les autres gains de contacts/renseignements/transferts restent sur leurs chemins précédents et le classement global demeure mixte.', '',
 'Références primaires consultées le 4 octobre 2026 : Firebase Transactions and batched writes https://firebase.google.com/docs/firestore/manage-data/transactions (lectures avant écritures, aucune écriture partielle, callback répétable) ; Call functions from your app https://firebase.google.com/docs/functions/callable. Ces contrats du service ne remplacent pas la recette de l’application.', '',
 'Aucun déploiement, migration, fusion dans main, donnée réelle modifiée ou changement de QR, règles Firestore, fichiers public/ ou configuration Firebase. Arrêt après 09e. Prochaine phase bornée : gains des missions de renseignements M08/M09, à examiner puis scinder si nécessaire, sans réintroduire le prorata M04. Conserver ouverts les gains de contacts, transferts Infiltration, permissions inter-agences, M11 concurrente, cas isolés, paires annulées, indices finaux et recette complète.', ''
].join('\n');
const audit=read('docs/AUDIT_2026-10-03.md')+'\n\n## Suivi 09e — Course Express, gain chronométré M13\n\nM13 en EXPLICIT_V1 dispose d’un scan/reçu dédié : validation du temps de jeu, des points distincts et de l’effectif dans la transaction du dernier gain. Aucun délai redonné par répétition, expiration prioritaire à zéro, montant historique repris depuis le reçu. M04 reste non pondérée à la demande de l’utilisateur. Helpers partagés d’activation/expiration et preuve QR distincts du traitement : pas de réécriture globale ou de garantie de concurrence de toute l’application. Tests avec horloge/Firestore simulés et callbacks rejoués, pas d’émulateur ou de téléphone réel. Résultats exacts dans la PR après exécution. Aucun déploiement, migration, règle ou donnée réelle modifiée ; classement encore mixte et autres gains à raccorder.\n';
for(const [file,content] of Object.entries({'functions/index.js':source,'tests/runtime.test.mjs':tests,'tests/course-express-award-cases.mjs':cases,'docs/LOTS_IMPLEMENTATION.md':docs,'docs/AUDIT_2026-10-03.md':audit}))fs.writeFileSync(file,content);
console.log('LOT09E_INTEGRATED: M13-only timed reward and receipt; M04 exception and other missions preserved');
