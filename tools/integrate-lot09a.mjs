import fs from 'node:fs';
import crypto from 'node:crypto';
const read = file => fs.readFileSync(file, 'utf8');
function once(s, a, b) { if (s.split(a).length !== 2) throw new Error('Expected one anchor: '+a.slice(0,100)); return s.replace(a,b); }
let source = read('functions/index.js');
const bytes = Buffer.from(source);
if (crypto.createHash('sha1').update(Buffer.from(`blob ${bytes.length}\0`)).update(bytes).digest('hex') !== 'b237e017bacaa380c3a653487f10a6a3f99e91e6') throw new Error('Backend base changed: no blind edit');
source = once(source,
 'async function completePersonalMission(sessionId, playerId, missionId, patch = {}, intelReward = null) {',
 'async function completePersonalMission(sessionId, playerId, missionId, patch = {}, intelReward = null, actor = {}) {');
const start = source.indexOf('async function completePersonalMission('), end = source.indexOf('async function syncFullCellForAgency(', start);
let complete = source.slice(start,end);
complete = once(complete, '  const sessionRef = db.collection("sessions").doc(sessionId);', `  // Lot 09a: only M03 in explicit sessions. Legacy and all other rewards stay below.
  if (missionId === "M03") {
    const awarded = await deadDropAward.complete({ sessionId, playerId,
      actorUid: actor.uid, locationId: patch.lastLocation });
    if (awarded.handled) {
      if (awarded.award) {
        try {
          await ensurePersonalTimedMissionStarted(sessionId, playerId);
          awarded.nextMissionPending = false;
        } catch (_) {
          // The atomic award already committed; never report it as unpaid.
          awarded.nextMissionPending = true;
        }
      }
      return awarded;
    }
  }
  const sessionRef = db.collection("sessions").doc(sessionId);`);
source = source.slice(0,start) + complete + source.slice(end);
source = once(source, `    await completePersonalMission(sessionId, playerId, "M03", {
      progressValue: "1/1",
      lastLocation: locationId
    });`, `    const deadDropResult = await completePersonalMission(sessionId, playerId, "M03", {
      progressValue: "1/1",
      lastLocation: locationId
    }, null, { uid: request.auth.uid });`);
source = once(source, '      instruction: `+${MISSION.M03.pointsAgent} points personnels ajoutés à votre dossier.`',
 `      instruction: \`+\${deadDropResult.points} points personnels ajoutés à votre dossier.\` +
        (Number.isFinite(deadDropResult.agencyPoints)
          ? \` +\${Number(deadDropResult.agencyPoints.toFixed(2))} points agence (prorata appliqué à ce gain).\` : "") +
        (deadDropResult.nextMissionPending ? " Gain enregistré ; contactez l'organisateur si la mission suivante ne démarre pas." : "")`);
source += `

// Lot 09a: the pure lot-01 calculator is now used for the M03 award only.
const deadDropAward = require("./lib/dead-drop-award").createDeadDropAward({
  db, Timestamp, HttpsError, getMission: () => MISSION.M03,
  normalizePlayerMissions, withMissionCompletion
});
`;
let tests = read('tests/runtime.test.mjs');
tests = once(tests, "import { registerSessionCreationCases } from './session-creation-cases.mjs';",
 "import { registerSessionCreationCases } from './session-creation-cases.mjs';\nimport { registerDeadDropAwardCases } from './dead-drop-award-cases.mjs';");
tests = once(tests, "'./lib/session-creation'].includes(name)", "'./lib/session-creation','./lib/dead-drop-award'].includes(name)");
tests += '\nregisterDeadDropAwardCases({ test, assert, load, plain });\n';
const docs = read('docs/LOTS_IMPLEMENTATION.md') + [
 '', '', '## Lot 09a — premier gain au prorata : Dead Drop / M03 uniquement', '',
 'Le calculateur pur du lot 01 est raccordé à completePersonalMission pour M03 en EXPLICIT_V1 (avec ou sans QR sécurisés). Le scan réel fournit l’UID de l’appelant au helper ; la nouvelle voie relit participation, propriété, session active et lieu de M03 avant récompense. Les autres gains gardent strictement leur voie actuelle. Les sessions historiques sans participationMode restent non pondérées. Aucun nouveau paramètre client ne décide du nombre de participants ni du montant.', '',
 'Formule inchangée : points personnels bruts, contribution agence = points personnels / participants ACTIVE de cette agence × 10. L’effectif provient des fiches de la même agence, pas des caches de session, du nombre de cartes préparées ou des UID. Un téléphone déconnecté/libéré ne sort pas un ACTIVE ; NOT_JOINED/LEFT/REMOVED sont exclus. Registre incomplet ou score manquant/invalide : refus, sans migration ni total inventé. Le calculateur n’arrondit pas le montant stocké ; seuls les points présentés dans le message M03 sont arrondis à deux décimales.', '',
 'Transaction unique : fiche joueur (réussite M03 et points personnels), score d’agence (score et personalPoints, qui représente sa contribution issue des missions personnelles), reçu personnel et événement de réussite déterministe. Le champ agencyBonus et les autres champs de score ne sont pas modifiés. Aucun autre dossier, indice, chrono courant ou état collectif ne change par l’attribution. L’ouverture normale de la mission suivante reste demandée après commit ; une erreur est signalée séparément (nextMissionPending) sans prétendre que les points n’ont pas été attribués.', '',
 'Reçu sous sessions/{sessionId}/personalAwards/M03-{playerId} : politique/version, montant brut, points personnels, points agence, effectif au gain, référence 10, révision de participation, horodatage et totaux avant/après. Répétition : montants historiques renvoyés, sans recalcul avec le nouvel effectif ou la nouvelle configuration. M03 remise à ACTIVE malgré un reçu : refus du deuxième paiement, correction organisateur requise. M03 déjà complète sans reçu (ancien gain) : aucune conversion rétroactive et aucun nouveau reçu ou point fabriqué. L’événement PRORATA_M03__joueur est écrit avec la récompense, pas via un log externe susceptible d’être répété.', '',
 'Les changements de participants n’actualisent pas les anciens reçus. Les nouvelles réussites voient le nouvel effectif dans leur transaction ; la lecture du document session se combine aux écritures de révision existantes des inscriptions/départs pour détecter un changement concurrent. Les tests de callback rejoué ne simulent qu’un abandon/recalcul contrôlé ; il faut une recette réelle de concurrence sur émulateur avant de garantir les comportements du service.', '',
 '**Portée à ne pas sur-vendre :** seul M03 est intégré. M01, M04/M05/M06/M07/M08/M09/M13, les bonus collectifs et les transferts/vols d’Infiltration restent sur leurs traitements précédents. Le score global de cette branche est donc temporairement mixte : contributions M03 pondérées et autres contributions brutes. Ce n’est pas encore un classement global équilibré prêt pour une soirée. Le module scoring.js du lot 01 et les règles Firestore ne sont pas changés. Pas de nouvelle migration, bascule globale ou configuration de tarification.', '',
 'Vérifications : nouveaux tests passant par le vrai scanLocation et le vrai completePersonalMission, avec Firestore simulé ; équivalence 8/10 participants, fractions, effectif changé, reçu conservé, montant client falsifié, états/UID/requêtes périmés, zéro, valeurs invalides, rollback et callback rejoué. Les anciens tests de parcours sont relancés. Les chiffres exacts sont consignés après lecture des logs CI, pas inférés. Pas de navigateur/téléphone, émulateur, Firebase réel ou simultanéité réelle dans ce lot.', '',
 'Sources primaires consultées le 3 octobre 2026 : Firebase transactions https://firebase.google.com/docs/firestore/manage-data/transactions (lecture avant écriture et callback répété) ; Firestore triggers https://firebase.google.com/docs/functions/firestore-events (livraison répétée/désordonnée). Ces références décrivent Firebase, pas une validation du moteur. Les règles et le calcul métier viennent des lots 01/02 et des décisions validées du projet.', '',
 'Aucun déploiement, fusion dans main, donnée réelle modifiée, migration, QR créé ni opération Firebase. Arrêt après 09a. Prochaine passe bornée : 09b, un autre chemin de gain personnel via le helper existant, en conservant les contraintes de sa mission et la même logique de reçu ; décider le périmètre après lecture du point de reprise. Ne pas refaire 01–09a ni enchaîner tous les gains. Maintenir les sujets ouverts (droits inter-agences, double activation M11, cas isolés, paires annulées, indices finaux et recette globale).', ''
].join('\n');
const audit = read('docs/AUDIT_2026-10-03.md') + '\n\n## Suivi 09a — premier gain pondéré M03\n\nDead Drop en EXPLICIT_V1 utilise désormais le calcul du lot 01 dans une transaction réunissant effectif relu, réussite, deux incréments de score, reçu et événement. Pas de montant/effectif fourni par le joueur, pas de recalcul rétroactif, pas de deuxième récompense si la mission est remise à active. Les autres récompenses sont volontairement inchangées : cette branche n’est pas encore équilibrée globalement. Firestore simulé et callbacks de retry injectés, pas de recette réelle de concurrence ou d’émulateur. Les limites d’ouverture du prochain chrono après commit sont signalées sans nier l’attribution enregistrée. Résultats détaillés dans la PR après exécution et point de reprise dans LOTS_IMPLEMENTATION.md. Aucun déploiement, migration, règle modifiée ou donnée réelle écrite.\n';
fs.writeFileSync('functions/index.js', source);
fs.writeFileSync('tests/runtime.test.mjs', tests);
fs.writeFileSync('docs/LOTS_IMPLEMENTATION.md', docs);
fs.writeFileSync('docs/AUDIT_2026-10-03.md', audit);
console.log('LOT09A_INTEGRATED: M03-only prorata; other rewards and production unchanged');
