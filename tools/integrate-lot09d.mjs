import fs from 'node:fs';
import crypto from 'node:crypto';
const read = f => fs.readFileSync(f, 'utf8');
function once(s, a, b) { if (s.split(a).length !== 2) throw new Error('Expected exact anchor: '+a.slice(0,95)); return s.replace(a,b); }
let server=read('functions/index.js');
const bytes=Buffer.from(server);
if(crypto.createHash('sha1').update(Buffer.from(`blob ${bytes.length}\0`)).update(bytes).digest('hex')!=='bf0c093dd7657ed9bcac8ed61c9ba17c73a50a24')throw new Error('Backend changed: no blind integration');
server=once(server,'async function completePersonalMission(sessionId, playerId, missionId, patch = {}, intelReward = null, actor = {}) {',
`async function completePersonalMission(sessionId, playerId, missionId, patch = {}, intelReward = null, actor = {}) {
  // M05 can only be completed by its ordered scan transaction. This entry may
  // recover an existing receipt, never trust caller-supplied route progress.
  if (missionId === "M05") {
    const previous = await safeRouteAward.replay({ sessionId, playerId, actorUid: actor.uid });
    if (previous.handled) return finishSafeRouteOutcome(previous, sessionId, playerId);
  }`);
server=once(server,'async function processSequenceScan(sessionId, playerId, locationId) {',
`async function processSequenceScan(sessionId, playerId, locationId, actor = {}) {
  const result = await safeRouteAward.scan({ sessionId, playerId, locationId, actorUid: actor.uid });
  if (result.handled) return finishSafeRouteOutcome(result, sessionId, playerId);`);
server=once(server,'const sequence = routeAllows("M05") ? await processSequenceScan(sessionId, playerId, locationId) : null;',
 'const sequence = routeAllows("M05") ? await processSequenceScan(sessionId, playerId, locationId, { uid: request.auth.uid }) : null;');
const start=server.indexOf('  if (sequence && sequence.handled) {'),end=server.indexOf('  const latestPlayerSnap =',start);
if(start<0||end<=start)throw new Error('Missing Safe Route response block');
let responses=server.slice(start,end);
responses=once(responses,'  if (sequence && sequence.handled) {','  if (sequence && sequence.handled) {\n    const required = sequence.required || MISSION.M05.route.length;');
responses=once(responses,'`ÉTAPE ${sequence.currentIndex}/3`','`ÉTAPE ${sequence.currentIndex}/${required}`');
responses=once(responses,'"3/3 RELAIS VALIDÉS"','`${required}/${required} RELAIS VALIDÉS`');
responses=once(responses,'`ÉTAPE ${sequence.currentIndex}/3 VALIDÉE`','`ÉTAPE ${sequence.currentIndex}/${required} VALIDÉE`');
responses=once(responses,'instruction: `+${MISSION.M05.pointsAgent} points personnels ajoutés à votre dossier.`',
`instruction: (sequence.historicalCompletion ? "Safe Route était déjà accomplie. Aucun gain recalculé."
            : sequence.alreadyComplete ? "Gain Safe Route déjà enregistré. Aucun nouveau versement."
            : \`+\${sequence.points ?? MISSION.M05.pointsAgent} points personnels ajoutés à votre dossier.\` +
              (Number.isFinite(sequence.agencyPoints) ? \` +\${Number(sequence.agencyPoints.toFixed(2))} points agence (prorata appliqué à ce gain).\` : "")) +
            (sequence.nextMissionPending ? " Gain enregistré ; contactez l'organisateur si la mission suivante ne démarre pas." : "")`);
server=server.slice(0,start)+responses+server.slice(end);
server+=`

// Lot 09d: Safe Route only. Eyes Only deliberately stays unweighted.
const safeRouteAward = require("./lib/safe-route-award").createSafeRouteAward({
  db, Timestamp, HttpsError, getMission: () => MISSION.M05,
  normalizePlayerMissions, withMissionCompletion
});
async function finishSafeRouteOutcome(result, sessionId, playerId) {
  if (result.award) {
    try {
      await ensurePersonalTimedMissionStarted(sessionId, playerId);
      result.nextMissionPending = false;
    } catch (_) { result.nextMissionPending = true; }
  }
  return result;
}
`;
let tests=read('tests/runtime.test.mjs');
tests=once(tests,"import { registerNumbersStationAwardCases } from './numbers-station-award-cases.mjs';",
 "import { registerNumbersStationAwardCases } from './numbers-station-award-cases.mjs';\nimport { registerSafeRouteAwardCases } from './safe-route-award-cases.mjs';");
tests=once(tests,"'./lib/numbers-station-award'].includes(name)","'./lib/numbers-station-award','./lib/safe-route-award'].includes(name)");
tests+='\nregisterSafeRouteAwardCases({ test, assert, load, plain });\n';
let docs=read('docs/LOTS_IMPLEMENTATION.md');
docs=once(docs,'# Spy Party — reprise en petits lots',
 '# Spy Party — reprise en petits lots\n\n> Décision utilisateur prioritaire du 4 octobre 2026 : **Eyes Only / M04 reste sans prorata**, montant configuré brut pour le joueur et pour l’agence. Le lot 09c proposé n’a pas été intégré et ne doit pas être relancé. M03 et M06 gardent leur prorata ; la suite reprend sur M05 (09d).');
docs += [
 '', '', '## Lot 09d — Safe Route / M05, après exception M04', '',
 'La progression M05 en EXPLICIT_V1 et son dernier gain passent par safe-route-award.js. L’ordre de la route configurée est conservé ; les étapes déjà enregistrées ne sont pas réinitialisées. Chaque scan relit la session RUNNING, le propriétaire, la participation et l’indice actuel de progression avant de décider du point attendu. Un mauvais ordre, un ancien point ou un lieu hors route ne modifient rien dans ce traitement ; le journal générique de scan du moteur reste distinct.', '',
 'Les étapes intermédiaires enregistrent uniquement la fiche et un événement SAFE_ROUTE_STEP. Le dernier relais valide la mission, le score personnel brut, la contribution agence pondérée, le reçu personalAwards/M05-joueur et l’événement PRORATA_M05__joueur dans une même transaction. L’effectif ACTIVE est celui de l’agence relu lors du gain, pas le quota préparé ni les UID/caches/paramètres du client. Formule du calculateur inchangée : brut / participants actifs × 10 ; pas d’arrondi stocké. Les bonus collectifs, indices, autres agences et chronos présents restent conservés.', '',
 'Le reçu garde montant brut/personnel/agence, effectif, règle/version, révisions, totaux avant/après et copie de la route utilisée à la réussite. Une nouvelle invocation trouve le reçu sans nouveau paiement ni recalcul après départ/configuration modifiée. Une mission remise à ACTIVE malgré un reçu échoue fermée. Ancienne réussite sans reçu : aucun gain réinjecté ou migration. Le helper générique ne peut pas fabriquer les derniers relais via un progressIndex/lastLocation fourni : en M05 explicite il relit uniquement une réussite déjà enregistrée ; l’attribution initiale exige le traitement de scan.', '',
 'Résultat de mission : points personnels et contribution agence distingués ; nombre de relais issu de la configuration/résultat au lieu d’un 3 en dur dans l’écran de scan. Le prochain chrono habituel est demandé après commit ; nextMissionPending distingue une erreur de ce suivi d’un gain déjà enregistré. Pas de nouvelle tâche durable. Les QR et leur preuve restent vérifiés par le routage existant avant le traitement ; la preuve QR et les effets de mission ne sont pas une transaction unique.', '',
 'Compatibilité : anciennes sessions sans participationMode conservent le traitement ordonné et non pondéré. M04 demeure sans prorata par décision explicite, confirmée par test du montant brut. Ses postes, son télégramme et ses étapes ne sont pas modifiés. M03/M06/scoring/participation ne sont pas réécrits. Seules M03/M05/M06 sont pondérées à ce stade ; les autres gains et transferts restent à raccorder. Le classement global n’est pas encore final et M04 est désormais une exception voulue, pas un oubli.', '',
 'Limites précises : la route de configuration est capturée par appel, mais non verrouillée entre plusieurs scans. Les anciennes progressions sans journal sont acceptées comme état serveur existant, sans fabrication de preuves historiques. Un parcours comportant deux étapes consécutives identiques ne distingue pas, sans identifiant de requête supplémentaire, un nouveau scan physique d’une répétition réseau ; la protection du reçu concerne toujours le paiement final. Les recettes existantes supposent la route normale à relais distincts. Les callbacks relancés dans les tests simulent des conflits contrôlés, pas une concurrence Firestore réelle.', '',
 'Vérifications : vrais scanLocation, processSequenceScan, helper générique et module, sous doublures Firestore. Scans sécurisés, ordre erroné, répétitions, effectifs, configuration changée, reçu conservé, étapes atomiques, rollback et retry injectés. Les suites des lots précédents sont relancées sans les retirer ; chiffres exacts consignés dans la PR après lecture des logs. Aucune validation sur téléphone, émulateur ou caméra physique dans cette passe.', '',
 'Références techniques consultées le 4 octobre 2026 : documentation Firebase Transactions and batched writes https://firebase.google.com/docs/firestore/manage-data/transactions ; Call functions from your app https://firebase.google.com/docs/functions/callable. Les lectures transactionnelles précèdent les écritures, et le callback peut être réexécuté. Ces garanties documentées ne constituent pas une preuve de recette de l’application.', '',
 'Aucun déploiement, fusion dans main, migration, session réelle créée ni donnée réelle modifiée. La passe est limitée à M05. Prochaine phase : M13 / Course Express avec son chrono et sa déduplication, puis autres gains et transferts avant recette d’intégration. Ne pas réintroduire le prorata M04. Maintenir les sujets ouverts : permissions inter-agences, double activation M11, M01 isolé, paires annulées, indices finaux, affichage global et validation émulateur/appareils.', ''
].join('\n');
const audit=read('docs/AUDIT_2026-10-03.md')+'\n\n## Suivi 09d — Safe Route, M04 explicitement exclue du prorata\n\nM05 utilise une validation transactionnelle de chaque étape et du gain final au prorata, avec reçu durable et événement unique. L’indice attendu n’est plus calculé hors transaction puis imposé à une progression relue. Un helper générique ne peut plus fabriquer une fin de route en mode explicite. Tests réels du code avec Firestore simulé ; conflits/rollback injectés, pas de recette concurrente du service. Les contrôles QR et le suivi du prochain chrono restent des étapes séparées. La route maître n’est pas figée pendant tout un parcours et les étapes consécutives identiques n’ont pas de nonce de scan dédié. M04 reste sur montant brut à la demande de l’utilisateur ; son module proposé/refusé n’est pas repris. Aucun déploiement, migration ou données réelles. Bilan de CI exact dans la PR et prochaine étape dans LOTS_IMPLEMENTATION.md.\n';
for(const [file,content] of Object.entries({'functions/index.js':server,'tests/runtime.test.mjs':tests,'docs/LOTS_IMPLEMENTATION.md':docs,'docs/AUDIT_2026-10-03.md':audit}))fs.writeFileSync(file,content);
console.log('LOT09D_INTEGRATED: M05 route and award; M04 remains unweighted');
