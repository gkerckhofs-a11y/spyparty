import fs from 'node:fs';
import crypto from 'node:crypto';
const read = file => fs.readFileSync(file, 'utf8');
function once(text, from, to) {
  if (text.split(from).length !== 2) throw new Error('Expected one anchor: ' + from.slice(0, 90));
  return text.replace(from, to);
}
let source = read('functions/index.js');
const bytes = Buffer.from(source);
const hash = crypto.createHash('sha1').update(Buffer.from(`blob ${bytes.length}\0`)).update(bytes).digest('hex');
if (hash !== 'dcf79a92f545d56ed6e8fe8bb11842995a2c0bef') throw new Error('Backend base changed; refusing a blind patch');
source = once(source, '  // Lot 09a: only M03 in explicit sessions. Legacy and all other rewards stay below.',
`  // Lot 09b: no generic M06 payment without its recorded visit and answer.
  if (missionId === "M06") {
    const resolved = await submitNumbersStationAnswer({ sessionId, playerId, actorUid: actor.uid, answer: patch.lastInput });
    if (resolved.handled) return resolved;
  }
  // Lot 09a: M03 keeps its existing atomic award path.`);
const begin = source.indexOf('exports.submitMissionAnswer = onCall(');
const end = source.indexOf('function infiltrationIntelFromTarget(', begin);
if (begin < 0 || end <= begin) throw new Error('Missing answer handler boundaries');
let answerHandler = source.slice(begin, end);
answerHandler = once(answerHandler, '  const { player } = await getOwnedPlayer(sessionId, playerId, request.auth.uid);',
`  const { player } = await getOwnedPlayer(sessionId, playerId, request.auth.uid);

  if (missionId === "M06") {
    const resolved = await submitNumbersStationAnswer({ sessionId, playerId,
      actorUid: request.auth.uid, answer: request.data?.answer });
    if (resolved.handled) return numbersStationResponse(resolved);
  }`);
source = source.slice(0, begin) + answerHandler + source.slice(end);
source += `

// Lot 09b: M06 only. No new callable, migration, or change to M03/M04/M11.
const numbersStationAward = require("./lib/numbers-station-award").createNumbersStationAward({
  db, Timestamp, HttpsError, getMission: () => MISSION.M06,
  normalizePlayerMissions, withMissionCompletion, normalizeAnswer
});
async function submitNumbersStationAnswer(input) {
  const result = await numbersStationAward.submit(input);
  if (result.handled && result.status === "SUCCESS" && result.award) {
    try {
      await ensurePersonalTimedMissionStarted(input.sessionId, input.playerId);
      result.nextMissionPending = false;
    } catch (_) { result.nextMissionPending = true; }
  }
  return result;
}
function numbersStationResponse(result) {
  const location = { id: result.locationId, name: result.locationId };
  if (result.status === "FAIL") {
    return { ok: true, status: "FAIL", message: "Code non reconnu. Vérifiez la transmission et réessayez.",
      operation: operationBase("M06", location, { screenType: "ANSWER", tone: "error",
        classification: "OPÉRATION EN COURS", stateLabel: "CODE REFUSÉ",
        message: "Le code transmis n'est pas reconnu.",
        instruction: "Reprenez la séquence avec la clé alphabétique puis essayez à nouveau.",
        prompt: "Quelle ville est transmise par la station ?", answerEnabled: true,
        transmission: "2 · 5 · 18 · 12 · 9 · 14", decoderHint: "1=A · 2=B · 3=C · … · 26=Z" }) };
  }
  const contribution = Number.isFinite(result.agencyPoints) ? Number(result.agencyPoints.toFixed(2)) : 0;
  let instruction = result.historicalCompletion ? "Numbers Station était déjà accomplie. Aucun gain recalculé."
    : result.alreadyComplete ? \`Gain déjà enregistré : \${result.points} points personnels et \${contribution} points agence. Aucun nouveau versement.\`
    : \`+\${result.points} points personnels ajoutés à votre dossier. +\${contribution} points agence (prorata appliqué à ce gain).\`;
  if (result.nextMissionPending) instruction += " Gain enregistré ; contactez l'organisateur si la mission suivante ne démarre pas.";
  return { ok: true, status: "SUCCESS", alreadyComplete: !!result.alreadyComplete,
    nextMissionPending: !!result.nextMissionPending,
    message: result.alreadyComplete ? "Numbers Station déjà accomplie." : "Numbers Station accomplie.",
    operation: operationBase("M06", location, { screenType: "SUCCESS", tone: "success", classification: "MISSION ACCOMPLIE",
      stateLabel: "OBJECTIF VALIDÉ", message: result.alreadyComplete ? "Votre réussite est conservée." : "Le code transmis a été accepté par votre agence.",
      instruction, intelReward: result.intelReward || null }) };
}
`;
let tests = read('tests/runtime.test.mjs');
tests = once(tests, "import { registerDeadDropAwardCases } from './dead-drop-award-cases.mjs';",
  "import { registerDeadDropAwardCases } from './dead-drop-award-cases.mjs';\nimport { registerNumbersStationAwardCases } from './numbers-station-award-cases.mjs';");
tests = once(tests, "'./lib/dead-drop-award'].includes(name)", "'./lib/dead-drop-award','./lib/numbers-station-award'].includes(name)");
tests += '\nregisterNumbersStationAwardCases({ test, assert, load, plain });\n';
let oldTests = read('tests/dead-drop-award-cases.mjs');
const oldBegin = oldTests.indexOf("  test('Dead Drop prorata: other personal rewards still use their existing calculation in this bounded lot'");
if (oldBegin < 0) throw new Error('Missing old nonintegrated-mission regression');
const oldEnd = oldTests.indexOf('\n  });', oldBegin) + '\n  });'.length;
if (oldEnd <= oldBegin) throw new Error('Regression boundary missing');
let unchangedPath = oldTests.slice(oldBegin, oldEnd).replaceAll('M06', 'M04');
unchangedPath = unchangedPath.replace('other personal rewards still use their existing calculation in this bounded lot',
  'M04 remains on its prior calculation while M03 and M06 are integrated');
oldTests = oldTests.slice(0, oldBegin) + unchangedPath + oldTests.slice(oldEnd);
const docs = read('docs/LOTS_IMPLEMENTATION.md') + [
  '', '', '## Lot 09b — deuxième gain au prorata : Numbers Station / M06', '',
  'Périmètre EXPLICIT_V1 uniquement, avec ou sans QR sécurisés. M03 reste inchangée. M06 passe par un module dédié raccordé au vrai submitMissionAnswer et au helper completePersonalMission, sans nouvelle API callable. Une utilisation interne du helper ne peut plus accorder M06 sans contexte propriétaire, visite enregistrée et réponse correcte. Les autres missions et les sessions historiques conservent leurs traitements.', '',
  'L’UID, la participation ACTIVE, runtime/session RUNNING, mission personnelle active, lastLocation enregistré par le scan, réponse attendue et registre de la même agence sont relus dans la transaction. L’état de visite vient de la fiche serveur, pas du lastLocation fourni dans la demande. Un contrôle OPAQUE_V1 reste du ressort du scan validé précédemment ; ce lot ne fusionne pas rétroactivement les transactions scan/réponse. La mission M06 de référence n’a pas de chrono propre ; cette passe n’en invente pas.', '',
  'Bonne réponse : montant personnel brut inchangé ; contribution agence = brut / ACTIVE de l’agence × 10, sans arrondi stocké. Fiche réussie, renseignements acquis (I101 si configuré), scores personnel/agence, reçu personalAwards/M06-joueur et événement PRORATA_M06__joueur sont écrits ensemble. Les bonus collectifs et les autres champs de score sont conservés. Le renseignement existant de même identifiant et même valeur reste inchangé, sans doublon ; un contenu contradictoire provoque un refus sans perte d’indice ni paiement partiel.', '',
  'Réponse incorrecte : état de visite et mission conservés, tentative incrémentée avec un événement sans réponse attendue ni saisie brute ; pas de score, de reçu de gain ou de renseignement ajouté. La saisie reste dans lastInput de la fiche privée comme précédemment. Une répétition HTTP d’une mauvaise réponse peut compter une nouvelle tentative ; le reçu anti-double versement concerne la réussite, pas la déduplication de toutes les tentatives.', '',
  'Réponse attendue : valeur de configuration comme précédemment ; si adaptiveIntel n’est pas false et qu’un objectif privé M06 existe, celui-ci est relu dans la transaction. Aucun objectif privé n’est créé/modifié ici. Une valeur privée présente mais corrompue échoue fermée au lieu d’utiliser une réponse de repli. La transmission visuelle historique et la récompense configurée ne sont pas recalculées pour des variantes privées : la cohérence éditoriale d’une variante doit être testée séparément.', '',
  'Le reçu conserve politique, montant brut/personnel/agence, effectif, révisions, totaux avant/après et copie de la récompense configurée au gain. Retry du propriétaire actif : résultat historique sans nouveau calcul, montant ni indice, même après changement de configuration/effectif. M06 artificiellement réactivée malgré un reçu : refus ; anciens gains sans reçu : aucune migration ou information réinjectée. Les états bruts FAILED/ABANDONED/DISABLED sont contrôlés avant la normalisation partagée pour éviter une fausse ancienne réussite.', '',
  'La demande d’ouverture du prochain chrono reste après commit. Une erreur est rendue explicitement par nextMissionPending, sans nier les points et le renseignement déjà enregistrés. Pas de file durable de rattrapage créée. Les messages du résultat M06 affichent points personnels et contribution arrondie à deux décimales sans changer les valeurs conservées. Aucun fichier public/ modifié : l’écran existant utilise ces opérations serveur.', '',
  'Tests des vrais scanLocation, submitMissionAnswer et completePersonalMission, y compris scan avec preuve générée et registre QR simulé, réponse incorrecte avant réussite, I101 conservé et présent une seule fois, effectif variable, reçu réutilisé, rollback et callback rejoué. Le test antérieur garantissant un autre gain non pondéré utilise désormais M04, puisque M06 est précisément intégré dans cette passe ; les tests M03 ne sont pas retirés. Chiffres réels de CI consignés dans la PR après exécution. Firebase/callbacks sont simulés, pas d’émulateur ou de concurrence Firebase réelle, navigateur ou téléphone.', '',
  'Attention : seules M03 et M06 sont maintenant pondérées. Le classement demeure temporairement mixte et ne doit pas servir d’équilibre final pour un événement. Les autres missions, transferts Infiltration, droits inter-agences, M11 concurrente, cas isolés et indices finaux restent ouverts. Pas de factorisation du code M03 ou de refonte globale des récompenses dans ce lot ; une extraction des contrôles communs pourra être revue après validation des contraintes des missions.', '',
  'Références primaires vérifiées le 4 octobre 2026 : Firebase transactions https://firebase.google.com/docs/firestore/manage-data/transactions et callable https://firebase.google.com/docs/functions/callable. Les transactions exigent les lectures avant écritures et peuvent rejouer leur callback ; les tests de replay injecté ne prouvent pas la concurrence réelle du service. La configuration de récompense est capturée pour l’appel, pas verrouillée dans son document maître pendant toute la requête.', '',
  'Aucun déploiement, appel Firebase réel, migration, QR/donnée réelle modifiée, changement de règles ou fusion dans main. Arrêt après 09b. Prochaine passe bornée : 09c, Eyes Only / M04 si le prochain audit confirme le chemin, avec son télégramme et ses étapes conservés. Ne pas recommencer 01–09b ni enchaîner toutes les récompenses.', ''
].join('\n');
const audit = read('docs/AUDIT_2026-10-03.md') + '\n\n## Suivi 09b — prorata Numbers Station\n\nM06 rejoint M03 dans le mode EXPLICIT_V1 : validation de visite, réponse et participants relue dans la transaction de récompense, I101 acquis avec les points et reçu durable. Une réponse erronée ne reçoit ni points ni indice. Un reçu empêche le recalcul rétroactif et les doubles versements ; une configuration d’indice contradictoire est refusée plutôt que remplacée. Les autres gains restent inchangés, classement temporairement mixte. Rattrapage du prochain chrono après commit non durable, configuration maître non verrouillée globalement, historique de scan distinct de la réponse. Tests sur code réel mais Firebase simulé ; pas de recette de concurrence/appareil réel. Résultats exacts dans la PR de ce lot et reprise dans LOTS_IMPLEMENTATION.md. Aucun déploiement, données réelles, règles ou interface publique modifiés.\n';
for (const [file, content] of Object.entries({ 'functions/index.js': source, 'tests/runtime.test.mjs': tests,
  'tests/dead-drop-award-cases.mjs': oldTests, 'docs/LOTS_IMPLEMENTATION.md': docs, 'docs/AUDIT_2026-10-03.md': audit })) fs.writeFileSync(file, content);
console.log('LOT09B_INTEGRATED: M06 validated answer, atomic prorata and earned intel; M03 preserved');
