import fs from 'node:fs';
import crypto from 'node:crypto';
const file = 'functions/index.js';
let source = fs.readFileSync(file, 'utf8');
const raw = Buffer.from(source);
const blob = crypto.createHash('sha1').update(Buffer.from(`blob ${raw.length}\0`)).update(raw).digest('hex');
if (blob !== '02ed2f89438ab5dab377545b67ee3925521e6873') throw new Error('Unexpected backend base; no blind patch');
function once(s, from, to) {
  if (s.split(from).length !== 2) throw new Error('Expected exactly one anchor: ' + from.slice(0, 80));
  return s.replace(from, to);
}
function replaceInBlock(s, begin, end, from, to) {
  const start = s.indexOf(begin), finish = s.indexOf(end, start);
  if (start < 0 || finish < start) throw new Error('Missing bounded block ' + begin);
  return s.slice(0, start) + once(s.slice(start, finish), from, to) + s.slice(finish);
}
source = once(source, 'const registration = require("./lib/registration");',
  'const registration = require("./lib/registration");\nconst fullCell = require("./lib/full-cell");');
source = once(source,
  'async function syncFullCellForAgency(sessionId, agencyId) {\n  if (MISSION.M02.enabled === false) return null;',
  `async function syncFullCellForAgency(sessionId, agencyId) {
  if (MISSION.M02.enabled === false) return null;
  const fullCellSession = await db.collection("sessions").doc(sessionId).get();
  if (fullCellSession.exists && registration.hasExplicitMode(fullCellSession.data())) {
    return fullCell.sync({ db, sessionId, agencyId, mission: MISSION.M02, Timestamp, HttpsError });
  }`);
source = replaceInBlock(source, 'exports.startSession = onCall(', 'exports.pauseSession = onCall(',
  '    const now = Timestamp.now();\n    tx.update(sessionRef, {',
  '    const now = Timestamp.now();\n    await fullCell.prepareAtStart({ tx, sessionRef, session, now, HttpsError });\n    tx.update(sessionRef, {');
source = replaceInBlock(source, 'exports.syncRendezvousGateOnPlayer09 =', 'exports.syncRendezvousGateOnAgency09 =',
  '      const beforeReady =',
  `      // Participation / M01 changes only, never a terminal or heartbeat change.
      // Re-read current documents; duplicate or out-of-order events are harmless
      // to the Full Cell award receipt. The other collective handlers are unchanged.
      if (fullCell.shouldSyncPlayer(before, after)) {
        await syncFullCellForAgency(event.params.sessionId, after.agencyId);
      }

      const beforeReady =`);

const testFile = 'tests/runtime.test.mjs';
let tests = fs.readFileSync(testFile, 'utf8');
tests = once(tests, "import { registerTerminalRecoveryCases } from './terminal-recovery-cases.mjs';",
  "import { registerTerminalRecoveryCases } from './terminal-recovery-cases.mjs';\nimport { registerFullCellCases } from './full-cell-cases.mjs';");
tests = once(tests, "if(name==='./lib/registration'||name==='./lib/terminal-recovery')return requireBackend(name);",
  "if(name==='./lib/registration'||name==='./lib/terminal-recovery'||name==='./lib/full-cell')return requireBackend(name);");
tests = once(tests,
  "test.todo('Full Cell must ignore an unclaimed absent slot (current implementation counts it)');",
  "// Explicit Full Cell absent-slot coverage now executes in full-cell-cases.mjs.\n// Legacy sessions intentionally keep the old behavior; they are not migrated.");
tests += '\nregisterFullCellCases({ test, assert, load, plain });\n';
const docFile = 'docs/LOTS_IMPLEMENTATION.md';
const docs = fs.readFileSync(docFile, 'utf8') + `

## Lot 05a — Full Cell pour participants explicites, avant boutons de départ

Sous-division annoncée pour conserver une passe bornée. Ce lot prépare Full Cell ; il **ne fournit pas encore** les API/boutons de retrait ou démission. Ne pas marquer le lot 05 entier comme terminé.

Code raccordé : functions/lib/full-cell.js, dispatch depuis syncFullCellForAgency, capture de l'effectif dans la transaction startSession et réaction ciblée du déclencheur joueur existant. Seules les sessions EXPLICIT_V1 sont concernées. Aucun changement d'interface, règles Firebase, QR, données maîtres ou configurations de déploiement.

Au top départ, chaque agence fige les identifiants des joueurs dont participation.status vaut ACTIVE. Les cartes préparées non réclamées ne bloquent plus M02 ; ni UID, ni présence réseau ne déterminent l'effectif. Un nouveau participant ne s'ajoute pas à une Full Cell déjà engagée. Si une agence est vide au départ, elle reste sans bonus en attente, puis fige son premier groupe non vide lors d'une synchronisation.

Un état LEFT ou REMOVED enregistré est écarté des obligations restantes. Les validations déjà constatées restent dans validatedPlayerIds, les fiches ne sont pas supprimées, et les points personnels ne changent pas. Il s'agit de la réaction de M02 au nouvel état, pas d'une API de départ déjà livrée. Si tous les membres requis partent, 0/0 n'est pas une réussite gratuite. Une fiche du groupe supprimée physiquement provoque une erreur, pas une réduction implicite de l'effectif.

Une M02 terminée ne peut plus être rouverte ni donner à nouveau son bonus. Le bonus collectif reste non pondéré. Résultat de M02, score d'agence, reçu unique agencyAwards/M02-agence et événement de notification déterministe sont écrits dans une même transaction. Le reçu bloque une seconde attribution en cas de remise à ACTIVE accidentelle. Des synchronisations partielles identiques n'écrivent rien.

Aucune progression Full Cell pendant READY, PAUSED, FINISHED ou sur une session qui n'est plus active. Les anciennes sessions sans participationMode conservent le traitement historique ; les sessions de test déjà RUNNING sans capture de groupe exigent une nouvelle session ou migration approuvée, pas une conversion automatique.

Vérifications : nouveaux cas appelant les vrais handlers startSession et déclencheur joueur ainsi que la fonction syncFullCellForAgency, avec doublures Firestore. Tests couvrant 35 fiches/32 inscrits, UID détaché, retardataires, départs simulés, agence vide, non-réouverture, reçu unique, lectures avant écritures et événements répétés. Le TODO sur Full Cell et les places absentes est remplacé par des tests exécutables du mode explicite. Les autres TODO restent ouverts.

Sources techniques consultées le 3 octobre 2026 : Firebase Transactions and batched writes (https://firebase.google.com/docs/firestore/manage-data/transactions) et Cloud Firestore triggers (https://firebase.google.com/docs/functions/firestore-events). Les lectures précèdent les écritures ; aucun effet externe n'est exécuté dans les callbacks de transaction.

**Limites :** pas d'émulateur, de concurrence réelle ou de livraison réelle des événements Firebase ; le déclencheur joueur est appelé explicitement dans les tests, les réactions de toute la chaîne d'agence ne sont pas exécutées de bout en bout. M10/M15/M11, autorisations inter-agences et réseau de renseignements sont inchangés. Un départ pendant PAUSED doit être réconcilié à la reprise par le prochain lot. La version reste réservée aux tests, aucun événement réel.

**Prochaine passe : 05b uniquement**, API authentifiées de retrait/démission, leurs boutons, blocage des actions ultérieures, historique et synchronisation M02 au départ/reprise. Préserver les sessions anciennes. Les réparations des dépendances M11 et contacts/renseignements restent aux lots 06a/06b. Aucun déploiement, fusion ou migration automatique.
`;
fs.writeFileSync(file, source);
fs.writeFileSync(testFile, tests);
fs.writeFileSync(docFile, docs);
console.log('LOT05A_INTEGRATED_FILES', JSON.stringify([file, testFile, docFile]));
