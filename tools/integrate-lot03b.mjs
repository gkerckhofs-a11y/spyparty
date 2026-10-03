import fs from 'node:fs';
import crypto from 'node:crypto';
const file = 'functions/index.js';
let source = fs.readFileSync(file, 'utf8');
const raw = Buffer.from(source);
const hash = crypto.createHash('sha1').update(Buffer.from(`blob ${raw.length}\0`)).update(raw).digest('hex');
if (hash !== '4c2707da9a85bc31c25159a09c9ec78d7b83ef56') throw new Error('Unexpected backend base; no blind patch');
function once(s, from, to) {
  if (s.split(from).length !== 2) throw new Error('Expected one anchor: ' + from.slice(0, 80));
  return s.replace(from, to);
}
const start = source.indexOf('exports.createSession = onCall(');
const end = source.indexOf('exports.startSession = onCall(', start);
let block = source.slice(start, end);
const setupStart = block.indexOf('  // Lot 03a: opt-in only;');
const setupEnd = block.indexOf('  const playerCount =', setupStart);
if (start < 0 || end <= start || setupStart < 0 || setupEnd <= setupStart) throw new Error('Missing createSession bounds');
const oldSetup = block.slice(setupStart, setupEnd);
const setup = oldSetup.replace('// Lot 03a: opt-in only;', '// Lot 03b: opt-in only;')
  .replace('Timestamp.now().toMillis());', 'Timestamp.now().toMillis(), appConfig);')
  .replace('Mode d\'inscription non pris en charge.', 'Mode ou capacité d\'inscription non pris en charge.');
block = once(block, oldSetup, '');
block = once(block, '  const appConfig = configSnap.exists ? configSnap.data() : {};',
  '  const appConfig = configSnap.exists ? configSnap.data() : {};\n' + setup);
source = source.slice(0, start) + block + source.slice(end);
source = once(source,
  '      db, sessionId, playerId, uid: request.auth.uid, token, Timestamp, HttpsError\n',
  '      db, sessionId, playerId, uid: request.auth.uid, token, Timestamp, HttpsError,\n      normalizePlayerMissions, canonicalAgentCode\n');

const testsFile = 'tests/registration-cases.mjs';
let tests = fs.readFileSync(testsFile, 'utf8');
tests = once(tests, "import { createRequire } from 'node:module';", "import { createRequire } from 'node:module';\nimport { registerFlexibleRegistrationCases } from './flexible-registration-cases.mjs';");
tests = once(tests,
  "    assert.equal(h.writes.length, 1);\n    assert.equal(h.writes[0].path, playerPath('SIS-1'));",
  "    assert.equal(h.writes.length, 3);\n    assert.equal(h.writes[0].path, playerPath('SIS-1'));\n    assert.equal(h.writes[1].path, sessionPath);\n    assert.equal(h.writes[2].path, sessionPath + '/registrationEvents/JOIN-SIS-1');");
tests = once(tests, 'registration API: first scan changes only uid, claimedAt and participation',
  'registration API: first scan preserves dossier and records participation, counters and join');
tests = once(tests, `  test('registration API: not-yet-supported unprepared card never steals a slot', async () => {
    const h = await prepare(); const before = plain(participantRows(h));
    await assert.rejects(claim(h, 'SIS-12'), errorCode('failed-precondition'));
    assert.deepEqual(plain(participantRows(h)), before); assert.equal(h.writes.length, 0);
  });`, `  test('registration API: newly supported unprepared card never steals a slot', async () => {
    const h = await prepare(); const before = plain(participantRows(h));
    const result = await claim(h, 'SIS-12');
    assert.equal(result.player.participation.status, 'ACTIVE');
    assert.deepEqual(plain(participantRows(h).filter(p => p.id !== 'SIS-12')), before);
    assert.equal(participantRows(h).length, 36);
  });`);
const tail = tests.lastIndexOf('\n}');
if (tail < 0 || tests.slice(tail).trim() !== '}') throw new Error('Unexpected test tail');
tests = tests.slice(0, tail) + '\n  registerFlexibleRegistrationCases({ test, assert, prepare, fixture, claim, participantRows, sessionPath, playerPath, plain });\n' + tests.slice(tail);

const docsFile = 'docs/LOTS_IMPLEMENTATION.md';
const docs = fs.readFileSync(docsFile, 'utf8') + `

## Lot 03b — cartes non préparées et capacité globale, mode de test

Le chemin EXPLICIT_V1 accepte désormais les cartes maîtresses valides non présélectionnées. Il crée un nouveau document joueur et un document d'objectifs privés ; aucune place ni progression d'autrui n'est transférée ou supprimée. Les dossiers déjà préparés restent compatibles. Le chemin historique sans participationMode est inchangé.

Le nouveau dossier commence à M01, zéro point, aucun contact confirmé ni renseignement acquis. Il réutilise uniquement une liste blanche de paramètres de départ d'un dossier de la même agence (parcours, protocole et réseau de renseignements), jamais son état d'avancement, ses notifications ou ses codes M11. Cette réutilisation peut donner deux parcours identiques : elle préserve les autres attributions, elle ne prétend pas rééquilibrer toutes les colonnes après chaque arrivée.

participantCapacity est fixé à la création, par défaut au maxPlayers serveur (limite 120). Il peut être réduit explicitement par l'organisateur. La prévision playerCount/distribution reste inchangée ; activeParticipantCount et activeDistribution enregistrent les inscriptions réelles. La capacité est vérifiée par lecture du registre explicite, pas en faisant confiance à un compteur fourni par le client. Chaque première inscription modifie la même registrationRevision de session et enregistre un événement JOIN unique dans la transaction. Rescanner sa propre carte est une lecture même à capacité pleine ; un UID ne peut pas réclamer une deuxième carte.

Les nouvelles lectures de carte, session, participants et objectifs précèdent toutes les écritures. Référence vérifiée : https://firebase.google.com/docs/firestore/manage-data/transactions et https://cloud.google.com/nodejs/docs/reference/firestore/latest/firestore/transaction (3 octobre 2026). La concurrence réelle reste à valider sur émulateur ; les tests locaux n'en constituent pas une preuve.

**Limites de ce lot :** pas de boutons UI, pas de récupération organisateur, pas de Full Cell adapté ni de réparation des dépendances après départ. Les objectifs privés d'un nouveau dossier utilisent le réseau initial de session. Leur holderCount mesure les détenteurs actifs au moment de l'inscription et peut être nul : la redistribution/attente d'inscription et les objectifs des anciens joueurs sont encore à traiter au lot 06. Les résumés historiques du réseau ne sont pas recalculés. Les déclencheurs Firestore ne sont pas exécutés par les doublures. Il ne faut donc pas utiliser ce mode pour un événement.

Les sessions expérimentales 03a sans capacité/révision exigent une nouvelle session de test ou une migration séparément approuvée ; aucune migration automatique. L'accès en lecture par leur propriétaire reste possible. Les anciennes sessions de production ne sont pas modifiées.

Validation : tests via les vrais handlers, contrôle de syntaxe et diff ; résultats exacts enregistrés dans la PR après lecture des logs. Aucun déploiement, aucune fusion, aucune donnée réelle touchée.

Prochaine passe : lot 04 uniquement (récupération du terminal par l'organisateur). L'inscription souple est raccordée côté serveur expérimental ; sa recette globale, le réseau de renseignements et l'interface ne sont pas terminés. Ne pas recommencer 03a/03b ni enchaîner tous les lots.
`;
fs.writeFileSync(file, source);
fs.writeFileSync(testsFile, tests);
fs.writeFileSync(docsFile, docs);
console.log('LOT03B_INTEGRATED', JSON.stringify([file, testsFile, docsFile]));
