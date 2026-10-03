import fs from 'node:fs';
import crypto from 'node:crypto';
const read=f=>fs.readFileSync(f,'utf8');
function verify(s,expected){const b=Buffer.from(s);if(crypto.createHash('sha1').update(Buffer.from(`blob ${b.length}\0`)).update(b).digest('hex')!==expected)throw new Error('Unexpected source: no blind patch');}
function once(s,a,b){if(s.split(a).length!==2)throw new Error('Expected one anchor: '+a.slice(0,90));return s.replace(a,b);}
let server=read('functions/index.js');verify(server,'38ee8cc35f335c38f075b90d8f209d4ca7bd8458');
const start=server.indexOf('exports.createSession = onCall('),end=server.indexOf('exports.startSession =',start);
if(start<0||end<=start)throw new Error('Missing creation bounds');
let block=server.slice(start,end);
block=once(block,'  requireOrganizer(request);','  requireOrganizer(request);\n  const creationContext = await sessionCreation.preflight(request);\n  if (creationContext.result) return creationContext.result;');
block=once(block,'  const batch = db.batch();','  const batch = sessionCreation.draft(creationContext, sessionRef, request);');
block=once(block,'  await batch.commit();\n\n  return {','  const creationResult = {');
block=once(block,'  };\n});','  };\n  return batch.commit(creationResult);\n});');
server=server.slice(0,start)+block+server.slice(end);
server+=`

// Lot 08b4: creation publishes a new READY session, never changes a live mode.
const sessionCreation = require("./lib/session-creation").createSessionCreation({
  db, Timestamp, HttpsError,
  getProjectId: () => {
    try { return JSON.parse(process.env.FIREBASE_CONFIG || "{}").projectId; }
    catch (_) { return undefined; }
  }
});
exports.getNewSessionOptions = onCall(sessionCreation.options);
`;
let service=read('functions/lib/session-creation.js');
service=once(service,'if (!/^NS1_[0-9a-f]{32}$/.test(meta.id || "")',
 'if (typeof meta.id !== "string" || !/^NS1_[0-9a-f]{32}$/.test(meta.id || "")');
let app=read('public/app.js');verify(app,'130f6b227bc4ef1c2dd5dc87e84068ec5864fb2c');
app=once(app,'            <button id="create" class="button primary full">Créer / relancer une partie</button>',
 '            <div id="newSessionControls"></div>\n            <button id="create" class="button primary full" disabled>Créer une nouvelle partie</button>');
app=once(app,'12 à 120 joueurs. Les premières cartes scannées dans chaque agence occupent automatiquement les places disponibles.',
 'Effectif prévu : 12 à 120 joueurs. Choisissez ci-dessous le mode de la nouvelle partie. En mode de test, la capacité maximale est distincte de cette prévision.');
const cs=app.indexOf('  document.getElementById("create").onclick = async () => {'),ce=app.indexOf('  async function sessionAction(',cs);
if(cs<0||ce<=cs)throw new Error('Missing old client create handler');
app=app.slice(0,cs)+`  const sessionCreationPanel = SpySessionCreation.mount({
    host: document.getElementById("newSessionControls"),
    createButton: document.getElementById("create"), countInput,
    routeInput: document.getElementById("randomMissionCount08"), call,
    getIdentity: () => ({ projectId: firebaseApp.options.projectId, uid: auth.currentUser?.uid || null }),
    onCreated: async () => {
      window.__SPY_ORG_ROUTE_PLAN_08 = null;
      await refreshOrganizerIntelNetwork();
    }
  });
  organizerUnsubs.push(() => sessionCreationPanel?.dispose());

`+app.slice(ce);
app=once(app,'      currentOrgSessionId = null;\n      departureOrganizer?.contextChanged();',
 '      currentOrgSessionId = null;\n      sessionCreationPanel?.observeRuntime(null);\n      departureOrganizer?.contextChanged();');
app=once(app,'    const runtime = snap.data();\n    const status = runtime.status || "READY";',
 '    const runtime = snap.data();\n    sessionCreationPanel?.observeRuntime(runtime);\n    const status = runtime.status || "READY";');
app=once(app,'document.getElementById("stop").hidden = !["RUNNING", "PAUSED"].includes(status);',
 'document.getElementById("stop").hidden = !["READY", "RUNNING", "PAUSED"].includes(status);');
const html=once(read('public/index.html'),'  <script src="/app.js"></script>',
 '  <script src="/session-creation.js"></script>\n  <script src="/app.js"></script>');
let tests=read('tests/runtime.test.mjs');verify(tests,'0c370a899025284b10783faf577c68309cf33e78');
tests=once(tests,"import { registerQrProvisioningCases } from './location-qr-provisioning-cases.mjs';",
 "import { registerQrProvisioningCases } from './location-qr-provisioning-cases.mjs';\nimport { registerSessionCreationCases } from './session-creation-cases.mjs';");
tests=once(tests,"'./lib/location-qr-provisioning'].includes(name)","'./lib/location-qr-provisioning','./lib/session-creation'].includes(name)");
tests+='\nregisterSessionCreationCases({ test, assert, load, plain });\n';
const docs=read('docs/LOTS_IMPLEMENTATION.md')+[
 '', '', '## Lot 08b4 — choix explicite des modes pour une nouvelle session', '',
 'La zone Nouvelle partie est raccordée au panneau session-creation.js. Lecture explicite de getNewSessionOptions, puis choix Historique (par défaut), Test inscriptions souples avec QR existants, ou Test inscriptions souples et QR sécurisés. Les modes de test nécessitent une confirmation dédiée, une capacité maximale au moins égale à la prévision et, pour OPAQUE_V1, le choix explicite d’un jeu déjà installé ainsi que la vérification des impressions. Aucun bouton n’active un mode dans une session existante ni le gate de provisionnement.', '',
 'La liste de jeux est réservée à l’organisateur. Elle vérifie le projet serveur, l’état actif des jeux et leurs dix empreintes, l’empreinte du manifeste et le catalogue courant des lieux. Elle n’envoie que les identifiants de jeux et le nombre de lieux, aucun token, hash ou secret. Liste bornée à 50 jeux ; au-delà, refus explicite plutôt qu’une sélection partielle silencieuse. La lecture ne génère, installe, révoque ni imprime aucun QR.', '',
 'Protection commune au véritable createSession, y compris aux anciens clients : une session référencée READY/RUNNING/PAUSED bloque toute nouvelle création. Il faut la terminer explicitement avec Stop / Terminer (désormais accessible aussi avant top départ). Une référence incohérente bloque également. Les données de l’ancienne session ne sont pas mises à jour, migrées, déplacées ou supprimées ; après FINISHED, seul runtime/active bascule vers la nouvelle session READY.', '',
 'Le plan de création existant (dossiers, parcours, renseignements, scores initiaux) est conservé, mais sa publication passe par une transaction relisant la référence active et la nouvelle identité avant d’écrire. Une demande moderne inclut un identifiant de requête opaque, le projet, le mode, l’ancienne référence attendue et une confirmation. Son reçu dans sessionCreationRequests est écrit dans la même transaction. Répéter la demande identique du même organisateur renvoie la session déjà créée, même si le top départ a eu lieu entre-temps. Des arguments modifiés sous le même identifiant sont refusés. Les vieux clients n’ont pas ce reçu, mais le garde de session active empêche de remplacer la session READY obtenue.', '',
 'La transaction finale vérifie à nouveau les limites d’effectif et, pour SECURE, le jeu exact installé et son catalogue. Une révocation ou une modification après affichage des options ou durant la préparation empêche la publication. Un identifiant de session déjà présent n’est pas écrasé. Le buffering de préparation reste borné à moins de 400 écritures et est limité à la nouvelle session et runtime ; les 120 dossiers sont couverts par tests. Les modifications concurrentes du catalogue d’agents/intel ou des paramètres de missions ne sont pas globalement verrouillées par cette passe.', '',
 'UI : le choix et les acknowledgements sont affichés avant confirmation finale du projet, de l’effectif et du jeu. Double clic bloqué ; réponse incertaine conserve exactement la demande et désactive les changements de mode tant que le résultat reste inconnu. Pas de succès inventé pour une réponse d’un autre mode/jeu. Aucun top départ envoyé. Un changement de compte ferme le panneau ; le passage de session invalide une sélection devenue ancienne. La requête en attente reste seulement en mémoire : après rechargement, relire l’état existant avant toute action. Aucune partie supplémentaire n’est créée automatiquement pour reprendre.', '',
 'Tests du vrai createSession et endpoint de lecture avec Firestore simulé ; mode/confirmation, conservation de l’archive, bloqueurs READY/RUNNING/PAUSED, double création, réponse perdue, révocation entre préparation et commit, conflit d’identifiant et rollback simulé. Tests de l’interface réelle sous DOM/API simulés. Résultats CI exacts enregistrés dans la PR après lecture. Ces tests ne constituent pas une preuve de concurrence sur Firebase réel ou de recette navigateur/téléphone. Références consultées le 3 octobre 2026 : https://firebase.google.com/docs/firestore/manage-data/transactions et https://firebase.google.com/docs/functions/callable.', '',
 'Aucune création de session réelle, appel Firebase, installation/génération de nouveaux QR, migration, déploiement ou fusion dans main. Pas de changement des règles Firestore, des données maîtres, des identités d’agents ou configurations Firebase. Les modes EXPLICIT_V1/OPAQUE_V1 demeurent expérimentaux : aucune soirée avant recette globale. Les paramètres et clés de mode ne sont jamais choisis pour une partie réelle dans cette passe.', '',
 'Arrêt après 08b4. Prochaine passe : lot 09a, raccordement du prorata à un chemin de gain borné, avec journal et protection contre double gain ; étendre ensuite mission par mission. Ne pas refaire les lots 01–08b4. Sujets ouverts : droits inter-agences, concurrence de M11, M01 isolé, paires annulées, indices finaux, vérifications sur émulateur/navigateur/téléphones et impression réelle.', ''
].join('\n');
const audit=read('docs/AUDIT_2026-10-03.md')+'\n\n## Suivi 08b4 — création de nouvelle session et modes\n\nChoix explicite au dashboard, métadonnées de jeux QR vérifiées côté serveur et publication transactionnelle du plan de nouvelle session. READY/RUNNING/PAUSED ne sont plus remplacés par createSession, y compris pour un ancien client. Reçu idempotent pour les demandes modernes ; aucune migration d’une partie existante. Les jeux QR et les limites d’effectif sont revérifiés au commit. Les modifications du master agents/intel/missions pendant la préparation ne sont pas globalement figées. Tests via Firestore/DOM simulés, pas une validation de concurrence Firebase réelle. Résultats détaillés consignés dans la PR et reprise dans LOTS_IMPLEMENTATION.md. Aucun mode activé sur une partie réelle, aucune modification des règles ou du déploiement. Les constats globaux restants ne sont pas déclarés résolus.\n';
for(const [f,c] of Object.entries({'functions/index.js':server,'functions/lib/session-creation.js':service,'public/app.js':app,'public/index.html':html,'tests/runtime.test.mjs':tests,'docs/LOTS_IMPLEMENTATION.md':docs,'docs/AUDIT_2026-10-03.md':audit}))fs.writeFileSync(f,c);
console.log('LOT08B4_INTEGRATED: explicit selection and guarded new-session publication; no real Firebase access');
