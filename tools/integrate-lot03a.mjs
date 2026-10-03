import fs from 'node:fs';
import crypto from 'node:crypto';

// One-time branch-local source edit. No Firebase SDK, credentials or network.
// The workflow tests the exact resulting files before its non-force Git push.
const file = 'functions/index.js';
let source = fs.readFileSync(file, 'utf8');
const raw = Buffer.from(source);
const blob = crypto.createHash('sha1').update(Buffer.from(`blob ${raw.length}\0`)).update(raw).digest('hex');
if (blob !== '612f0d6802ea0ddbf15f3e215119d85184fd8afc') throw new Error('Backend base changed; refuse blind patch');
function once(text, from, to) {
  if (text.split(from).length !== 2) throw new Error('Expected one exact anchor: ' + from.slice(0, 70));
  return text.replace(from, to);
}
source = once(source, 'const admin = require("firebase-admin");', 'const admin = require("firebase-admin");\nconst registration = require("./lib/registration");');
const start = source.indexOf('exports.createSession = onCall(');
const end = source.indexOf('exports.startSession = onCall(', start);
if (start < 0 || end < start) throw new Error('Missing createSession boundaries');
let block = source.slice(start, end);
block = once(block, '  requireOrganizer(request);', `  requireOrganizer(request);
  // Lot 03a: opt-in only; existing/default sessions keep the legacy flow.
  let registrationFields;
  try {
    registrationFields = registration.creationFields(request.data || {}, Timestamp.now().toMillis());
  } catch (_) {
    throw new HttpsError("invalid-argument", "Mode d'inscription non pris en charge.");
  }`);
block = once(block, '  batch.set(sessionRef, {\n    sessionId,', '  batch.set(sessionRef, {\n    sessionId,\n    ...registrationFields.session,');
block = once(block, '    batch.set(sessionRef.collection("players").doc(agent.id), {\n      agentKey: agent.id,', '    batch.set(sessionRef.collection("players").doc(agent.id), {\n      agentKey: agent.id,\n      ...registrationFields.player,');
source = source.slice(0, start) + block + source.slice(end);
const claimStart = source.indexOf('exports.claimAgent = onCall(');
const claimEnd = source.indexOf('exports.releaseMyAgent = onCall(', claimStart);
if (claimStart < 0 || claimEnd < claimStart) throw new Error('Missing claimAgent boundaries');
block = source.slice(claimStart, claimEnd);
block = once(block, '  if (directSnap.exists) {', `  if (registration.hasExplicitMode(session)) {
    player = await registration.claimPreparedParticipant({
      db, sessionId, playerId, uid: request.auth.uid, token, Timestamp, HttpsError
    });
  } else if (directSnap.exists) {`);
block = once(block, `  await ensurePersonalTimedMissionStarted(
    sessionId,
    playerId
  );`, `  // Explicit registration/reopening never starts or rewrites a mission timer.
  if (!registration.hasExplicitMode(session)) {
    await ensurePersonalTimedMissionStarted(sessionId, playerId);
  }`);
source = source.slice(0, claimStart) + block + source.slice(claimEnd);

const testFile = 'tests/runtime.test.mjs';
let tests = fs.readFileSync(testFile, 'utf8');
tests = once(tests, "import crypto from 'node:crypto';", `import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { registerRegistrationCases } from './registration-cases.mjs';
const requireBackend = createRequire(new URL('../functions/index.js', import.meta.url));`);
tests = once(tests, "      if(name==='firebase-admin')return admin;", "      if(name==='./lib/registration')return requireBackend(name);\n      if(name==='firebase-admin')return admin;");
tests += '\nregisterRegistrationCases({ test, assert, load, plain });\n';

const docsFile = 'docs/LOTS_IMPLEMENTATION.md';
const docs = fs.readFileSync(docsFile, 'utf8') + `

## Lot 03a — inscription préparée raccordée, mode expérimental uniquement

Le moteur appelle maintenant `functions/lib/registration.js` depuis `createSession` et `claimAgent`. Création opt-in via `participationMode: "EXPLICIT_V1"` (organisateur) ; aucun bouton d'activation n'est encore fourni. Par défaut, et pour les anciennes sessions sans ce champ, le comportement historique est conservé sans migration automatique.

La création initialise toutes les fiches préparées à NOT_JOINED. Le premier claim vérifié les passe à ACTIVE dans une transaction qui relit session, runtime, carte et fiche. Seuls participation, uid et claimedAt sont écrits. Une reprise par le même terminal ne crée pas de nouvelle inscription et ne relance pas de chrono. Un terminal détaché d'un participant actif nécessite une récupération contrôlée (lot 04), pas une place rendue libre. Une démission ou un retrait ne peut pas être annulé par un scan.

Les inscriptions nouvelles sont refusées pendant la pause, après FINISHED et lorsque registrationOpen n'est pas true. Le terminal déjà propriétaire peut relire sa fiche dans ces cas, sans écrire. Les cartes non préparées sont volontairement refusées en mode expérimental : il n'y a aucun remplacement de place dans ce chemin. Le mode historique n'est pas modifié.

Tests : nouveaux cas exercés via les vrais handlers createSession/claimAgent et des doublures Firestore locales, dont 35 fiches et 32 claims. Les résultats exacts sont consignés dans la PR après lecture des logs. Les doubles appels concurrents et les autorisations Firestore réelles nécessitent l'émulateur ; les tests séquentiels ne les prouvent pas.

**Ce sous-lot n'active pas la V2 complète.** playerCount et distribution restent les places préparées. Full Cell, autres collectives, prorata, UI et règles inter-agences ne sont pas encore raccordés au comptage explicite. Ne pas utiliser ce mode pour un événement. Aucun déploiement ni migration de production.

Prochaine passe : **03b seulement**, admission des cartes non présélectionnées, capacité globale et initialisation/liaison des parcours et renseignements sans voler une fiche existante. Ne pas annoncer 03 terminé avant ce raccordement. Les opérations collectives et dépendances restent dans les lots 05/06.
`;
// Compute every replacement before writing any file.
fs.writeFileSync(file, source);
fs.writeFileSync(testFile, tests);
fs.writeFileSync(docsFile, docs);
console.log('LOT03A_INTEGRATED_FILES', JSON.stringify([file, testFile, docsFile]));
