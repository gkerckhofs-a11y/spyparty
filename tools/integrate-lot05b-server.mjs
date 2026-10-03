import fs from 'node:fs';
import crypto from 'node:crypto';
const read = file => fs.readFileSync(file, 'utf8');
let source = read('functions/index.js');
const bytes = Buffer.from(source);
const sha = crypto.createHash('sha1').update(Buffer.from(`blob ${bytes.length}\0`)).update(bytes).digest('hex');
if (sha !== '9bfa66324243dc2515ee2bb1e0b82b761ac58f5b') throw new Error('Backend changed: refusing an unverified patch');
function once(s, a, b) {
  if (s.split(a).length !== 2) throw new Error('Expected one anchor: ' + a.slice(0, 90));
  return s.replace(a, b);
}
function editCallable(name, edit) {
  const marker = 'exports.' + name + ' =';
  const start = source.indexOf(marker);
  if (start < 0) throw new Error('Missing handler ' + name);
  const next = source.indexOf('\nexports.', start + marker.length);
  const end = next < 0 ? source.length : next;
  source = source.slice(0, start) + edit(source.slice(start, end)) + source.slice(end);
}
source = once(source, 'const registration = require("./lib/registration");',
  'const registration = require("./lib/registration");\nconst departureSupport = require("./lib/departures");');
const actions = ['syncMyRendezvousGate09', 'expirePersonalTimedMission', 'expireRendezvous', 'expireTriangulation',
  'expireFlashTransmission', 'releaseMyAgent', 'acceptMission', 'abandonMission', 'submitFamilyContact',
  'requestForeignContact', 'confirmForeignContact', 'scanLocation', 'submitMissionAnswer', 'submitInfiltration',
  'markNotificationsRead', 'submitIntelMission', 'submitCheckmate'];
for (const name of actions) editCallable(name, block => once(block, 'requireAuth(request);',
  'requireAuth(request);\n  await departures.guard(request);'));
for (const name of ['submitFamilyContact', 'requestForeignContact', 'submitInfiltration']) {
  editCallable(name, block => {
    block = once(block, 'const source = sourceSnap.data();', 'const source = sourceSnap.data();\n    departureSupport.assertActiveIfInitialized(source, HttpsError);');
    return once(block, 'const target = targetSnap.data();', 'const target = targetSnap.data();\n    departureSupport.assertActiveIfInitialized(target, HttpsError);');
  });
}
const completionStart = source.indexOf('async function completePersonalMission(');
const completionEnd = source.indexOf('async function syncFullCellForAgency(', completionStart);
if (completionStart < 0 || completionEnd <= completionStart) throw new Error('Missing completion helper');
let completion = source.slice(completionStart, completionEnd);
completion = once(completion, '    const player = playerSnap.data();',
  '    const player = playerSnap.data();\n    departureSupport.assertActiveIfInitialized(player, HttpsError);');
source = source.slice(0, completionStart) + completion + source.slice(completionEnd);
editCallable('getMyMissionRoute08', block => once(block, '  const data = resolved.player.data || {};',
  '  await departures.guard({ ...request, data: { sessionId: resolved.sessionId, playerId: resolved.player.id } });\n  const data = resolved.player.data || {};'));
editCallable('resumeSession', block => once(block,
  '  return { ok: true, sessionId, status: "RUNNING" };',
  '  const fullCellPending = await departures.afterResume(sessionId);\n  return { ok: true, sessionId, status: "RUNNING", fullCellPending };'));
source += `

// Lot 05b1: explicit departure APIs. UI is deliberately deferred to 05b2.
const departures = departureSupport.createDepartureHandlers({
  db, Timestamp, HttpsError,
  reconcileFullCell: (sessionId, agencyId) => syncFullCellForAgency(sessionId, agencyId)
});
exports.getParticipationRoster = onCall(departures.roster);
exports.leaveSession = onCall(departures.leave);
exports.removeParticipant = onCall(departures.remove);
`;

let tests = read('tests/runtime.test.mjs');
tests = once(tests, "import { registerFullCellCases } from './full-cell-cases.mjs';",
  "import { registerFullCellCases } from './full-cell-cases.mjs';\nimport { registerDepartureCases } from './departure-cases.mjs';");
const moduleGuard = /if\(name==='\.\/lib\/registration'[^\n]*return requireBackend\(name\);/g;
if ([...tests.matchAll(moduleGuard)].length !== 1) throw new Error('Missing local module test allowlist');
tests = tests.replace(moduleGuard, "if(['./lib/registration','./lib/terminal-recovery','./lib/full-cell','./lib/departures'].includes(name))return requireBackend(name);");
tests = once(tests, 'requireOrganizer,findSessionPlayerByCode})', 'requireOrganizer,findSessionPlayerByCode,completePersonalMission})');
tests += '\nregisterDepartureCases({ test, assert, load, plain });\n';
const docs = read('docs/LOTS_IMPLEMENTATION.md') + [
  '', '', '## Lot 05b1 — API de départ et contrôles serveur (interface reportée)', '',
  'leaveSession et removeParticipant sont raccordées uniquement pour EXPLICIT_V1. Confirmation explicite et révision attendue obligatoires. Démission : le propriétaire seulement ; retrait et lecture du registre : organisateur seulement. Les états NOT_JOINED peuvent être retirés sans inventer une inscription. Pas de réintégration dans ce lot.', '',
  'La transaction relit session active, fiche, événement et registre, puis modifie participation, détache uid, garde la date initiale et le dossier, recalcule les comptes actifs et avance registrationRevision. Un événement participationEvents unique garde la trace du départ. Une répétition par le même auteur de la même opération ne soustrait pas une seconde fois. Les requêtes obsolètes sont refusées.', '',
  'Full Cell est synchronisée après le départ et à la reprise de la pause. Son reçu empêche le double bonus. Un échec de synchronisation ne fait pas passer un départ déjà enregistré pour un échec : reconciliationPending (ou fullCellPending à la reprise) est retourné explicitement. Le déclencheur joueur peut aussi réconcilier le changement enregistré ; il ne constitue pas une preuve de livraison réelle dans ces tests.', '',
  '17 callables joueur avec sessionId/playerId ont un contrôle explicite avant traitement, ainsi que la lecture de parcours par token. Les transactions de contacts/infiltration vérifient également les états des participants ; le helper de récompense personnelle refuse une fiche partie. Le détachement UID empêche les contrôles historiques de reconnaître le téléphone comme propriétaire. Les requêtes déjà en vol ne sont pas globalement annulées : recette concurrence et contrôle transactionnel exhaustif restent nécessaires. Les références UID des contacts et les informations déjà téléchargées ne sont pas effacées par ce lot. Les règles générales de lecture inter-agences restent à corriger.', '',
  'Périmètre UI : aucune interface ajoutée. La tentative de création de public/departures.js a été refusée par les contrôles de l’outil ; elle n’a pas été répétée ou remplacée par une écriture indirecte. Le sous-lot est volontairement borné au serveur plutôt que de contourner ce refus. Les boutons Retirer/Démissionner et le message de terminal fermé restent 05b2.', '',
  'Tests des vrais handlers avec doubles Firestore. Le total exact et le résultat CI sont consignés dans la PR après exécution. Ni navigateur, émulateur, concurrence réelle, ni recette de toute la chaîne. Aucun déploiement, migration ou fusion. Anciennes sessions : chemin historique inchangé ; les nouvelles API y sont refusées.', '',
  'Références techniques consultées : Firebase, transactions (lectures avant écritures et répétition des transactions) et callables authentifiés : https://firebase.google.com/docs/firestore/manage-data/transactions ; https://firebase.google.com/docs/functions/callable.', '',
  'Prochaine passe : 05b2 uniquement, interface et confirmation des départs avec tests. Ne pas annoncer les boutons comme déjà livrés, ni dire que les départs ne peuvent plus bloquer M11 : la réparation des dépendances reste au lot 06.', ''
].join('\n');
fs.writeFileSync('functions/index.js', source);
fs.writeFileSync('tests/runtime.test.mjs', tests);
fs.writeFileSync('docs/LOTS_IMPLEMENTATION.md', docs);
console.log('DEPARTURE_SERVER_INTEGRATED', JSON.stringify(actions));
