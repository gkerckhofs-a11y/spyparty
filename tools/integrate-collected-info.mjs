import fs from 'node:fs';
import crypto from 'node:crypto';
const read=f=>fs.readFileSync(f,'utf8');
function once(s,a,b){if(s.split(a).length!==2)throw new Error('Expected unique anchor: '+a.slice(0,100));return s.replace(a,b);}
function verify(s,expected){const bytes=Buffer.from(s);const sha=crypto.createHash('sha1').update(Buffer.from(`blob ${bytes.length}\0`)).update(bytes).digest('hex');if(sha!==expected)throw new Error('Base changed: no blind patch');}
let server=read('functions/index.js');verify(server,'71fbdb0cae376743199257ba60d48f7f4a841533');
server+=`

// Requested gameplay phase 1. Configured explicitly before a new test session.
const collectedInfo = require("./lib/collected-info").createCollectedInfo({
  db, Timestamp, HttpsError, nowMs: () => Date.now()
});
exports.getCollectedInfoConfig = onCall(collectedInfo.getConfig);
exports.configureCollectedInfo = onCall(collectedInfo.configure);
exports.submitCollectedInfo = onCall(collectedInfo.submit);
`;
let app=read('public/app.js');verify(app,'aec7512826e3bdef232ce11855463dda3e73bbf8');
app=once(app,'let currentPlayer = null;','let currentPlayer = null;\nlet collectedInfoPlayer = null;');
app=once(app,'function stopPlayerListeners() {','function stopPlayerListeners() {\n  if (typeof collectedInfoPlayer !== "undefined") { collectedInfoPlayer?.dispose(); collectedInfoPlayer = null; }');
const start=app.indexOf('function renderIntel() {'),end=app.indexOf('function renderProtocol()',start);
if(start<0||end<=start)throw new Error('Intel view boundaries missing');
let intel=app.slice(start,end);const close=intel.lastIndexOf('\n}');
intel=intel.slice(0,close)+'\n  refreshCollectedInfoPlayer();'+intel.slice(close);
app=app.slice(0,start)+intel+app.slice(end);
app=once(app,'    currentSession = snap.data();\n    departureControls?.refresh();','    currentSession = snap.data();\n    departureControls?.refresh();\n    refreshCollectedInfoPlayer();');
app=once(app,'  organizerUnsubs.push(() => scoreAudit?.dispose());',`  organizerUnsubs.push(() => scoreAudit?.dispose());
  const collectedInfoOrganizer = SpyCollectedInfo.mountOrganizer({
    host: document.getElementById("cards").parentElement.parentElement, call,
    getContext: () => ({ uid: auth.currentUser?.uid, sessionId: currentOrgSessionId })
  });
  organizerUnsubs.push(() => collectedInfoOrganizer?.dispose());`);
if(app.split('scoreAudit?.contextChanged();').length!==3)throw new Error('Score lifecycle anchors changed');
app=app.replaceAll('scoreAudit?.contextChanged();','scoreAudit?.contextChanged();\n      collectedInfoOrganizer?.contextChanged();');
app+=`

function refreshCollectedInfoPlayer() {
  const host = document.getElementById("acquiredIntel")?.parentElement;
  if (!host || !currentPlayer) return;
  if (collectedInfoPlayer && !document.getElementById("collectedInfoPlayer")) {
    collectedInfoPlayer.dispose(); collectedInfoPlayer = null;
  }
  if (!collectedInfoPlayer) collectedInfoPlayer = SpyCollectedInfo.mountPlayer({
    host, call, getContext: () => ({ uid: auth.currentUser?.uid, sessionId: currentPlayerSessionId,
      playerId: currentPlayerId, agencyId: currentPlayer?.agencyId, participation: currentPlayer?.participation?.status,
      status: currentSession?.status, config: currentSession?.collectedInfo })
  });
  collectedInfoPlayer?.refresh();
}
`;
const html=once(read('public/index.html'),'  <script src="/app.js"></script>','  <script src="/collected-info.js"></script>\n  <script src="/app.js"></script>');
let tests=read('tests/runtime.test.mjs');verify(tests,'4be5a72b8c19662a20f4d56fbca4e8c686e0181d');
tests=once(tests,"import test from 'node:test';","import test from 'node:test';\nimport { registerCollectedInfoCases } from './collected-info-cases.mjs';");
tests=once(tests,"'./lib/infiltration-award'].includes(name)","'./lib/infiltration-award','./lib/collected-info'].includes(name)");
tests+='\nregisterCollectedInfoCases({ test, assert, load, plain });\n';
let rules=read('firestore.rules');verify(rules,'94d226eb5524cfbefff0f195a0b695062b60c8d7');
rules=once(rules,`    match /agencies/{docId} {
      allow read: if signedIn();
      allow write: if organizer();
    }`,`    // Protocols live in these master documents. Players receive only their
    // own session snapshot; the client never reads the agencies collection.
    match /agencies/{docId} {
      allow read, write: if organizer();
    }`);
let diagnostic=read('public/score-audit.js');verify(diagnostic,'75a480e702252e9b5b04b1336e319cb48bfd8f5f');
diagnostic=once(diagnostic,'bonus et transferts nets.','bonus, transferts et pénalités nets.');
diagnostic=once(diagnostic,'après un vol de points.','après un vol ou une pénalité.');
diagnostic=once(diagnostic,'"Bonus / transferts nets"','"Bonus / transferts / pénalités nets"');
const plan=`# Évolutions de missions — 5 octobre 2026

Demande utilisateur prioritaire : travailler par phases sur Info collectée, Course Express et le remplacement de Checkmate. Ces changements passent avant la recette de l'ancien final. M04 demeure sans prorata.

## Phase 1 — Info collectée (raccordée dans cette branche, non déployée)

Le joueur trouve dans ses renseignements un champ de phrase complète et un choix d'agence adverse. La phrase d'approche et la phrase de réponse sont comparées séparément aux protocoles copiés dans les fiches de la session ; le geste n'est pas une phrase. Une réussite retire des points à l'agence visée, sans gain pour le déclarant ni transfert vers sa propre agence.

Le montant de pénalité, la tolérance et le délai individuel ne sont PAS déduits de la demande utilisateur : l'organisateur doit les renseigner explicitement dans le nouveau panneau, avant le top départ. Aucun montant n'est prérempli/activé. Option réservée à une session EXPLICIT_V1 READY, non commencée ; la partie historique n'est pas modifiée. Les snapshots privés sont fixés lors de cette préparation et la modification est refusée dès RUNNING, même après une pause.

Choix de fonctionnement implémentés pour cette version, à modifier si l'organisateur souhaite une autre règle : chaque phrase est pénalisable une fois par agence adverse qui la découvre, pas une fois par joueur ; approche et réponse indépendantes. Un solde nul consomme la découverte sans retrait futur différé. La pénalité est plafonnée au solde disponible, sans prorata et sans retrait aux fiches personnelles. Un délai individuel réglable (5–300 s) et un délai d'agence de 2 s limitent les essais ; pas d'indicateur de proximité ni d'affichage de la bonne phrase en cas d'échec.

Tolérance orthographique, pas sémantique : normalisation casse/accents/ponctuation/espaces puis distance de caractères. Seuil de 0–15 % choisi par l'organisateur, au maximum 3 éditions. En dessous de 20 caractères normalisés : correspondance exacte. Les chiffres ne peuvent changer. Une phrase tronquée, trop différente, commune à plusieurs références ou attribuée à la mauvaise agence n'est pas validée. Le système ne prétend pas comprendre des paraphrases.

Transmission et pénalité enregistrées dans une transaction avec reçu de requête, découverte unique, score et notifications. Réponse perdue : même identifiant et même contenu peuvent être renvoyés sans nouveau retrait. Départ, pause ou clôture interdisent les nouveaux essais. Un protocole ciblé changé en cours de session provoque un refus avant retrait, pas un changement silencieux de référence. Les notifications à la cible n'indiquent ni la phrase ni l'identité du déclarant.

Protection de confidentialité nécessaire pour ne pas lire directement les réponses : agencies est désormais réservé à l'organisateur dans firestore.rules ; le joueur continue à lire son propre recognitionProtocol dans sa fiche. Le frontend actuel n'effectue aucune lecture directe de la collection agencies (contrôle statique ajouté). Les autres règles inter-agences attendent toujours leur audit. L'évaluation sur émulateur n'a pas été exécutée dans cette phase : les règles et le code devront être livrés/testés ensemble avant une activation réelle. Les documents admin, claims, requests et throttles restent sous le refus client par défaut. Les références normalisées restent privées ; aucun texte saisi/attendu dans événements, reçus publics ou notifications.

Diagnostic : score = personalPoints + agencyBonus reste vrai. agencyBonus contient désormais aussi ces pénalités, sans leur inventer une provenance de bonus collectif. Le panneau de diagnostic le précise. Les points de M01–M15 existants ne sont pas recalculés.

## Phase 2 — Course Express à deux lieux attribués (à faire)

Remplacer la collecte de deux QR quelconques par exactement deux lieux distincts choisis aléatoirement côté serveur et attribués au joueur. Noms précis affichés au terminal (exemple demandé : Valise diplomatique). La paire reste stable après un rechargement ou un nouveau scan : pas de nouveau tirage pour contourner une destination. Préserver chrono/pause, QR protégés, doublons, reçu et formule de points déjà intégrés. L'utilisateur n'a pas imposé un ordre entre les deux lieux : ne pas créer cette contrainte sans le signaler. Anciennes parties inchangées. Ne pas annoncer cette phase livrée depuis le travail sur Info collectée.

## Phase 3 — Nouveau Checkmate par lettres (à concevoir puis coder)

Remplacer le questionnaire actuel par un mot de passe collectif : une lettre remise à chaque joueur ayant terminé son parcours, puis recomposition et validation par l'agence, avec récompense finale unique. Ne pas ajouter ces lettres à l'ancien final comme une épreuve supplémentaire. Conserver la séparation missions personnelles/final et l'exception M04.

Décisions à régler à cette phase avec l'organisateur : une mission échouée ou abandonnée compte-t-elle comme terminée pour obtenir la lettre ? Comment choisir un mot/mot de passe de longueur compatible avec un effectif variable ? Quelle règle de récupération des lettres lorsqu'un membre quitte la partie, et d'intégration d'un retardataire ? Ne pas faire de lettre indispensable accessible uniquement à un absent. Il faut fixer cette mécanique avant d'implémenter et avant de réécrire la chaîne M11→M12 ou les anciens indices finaux.

## Vérifications et livraison

Tests groupés des vrais handlers, de la correspondance et de l'interface avec doubles Firestore/DOM, suivis de la suite existante. Résultats réellement lus consignés dans la PR, pas présumés depuis le nombre de fichiers. Pas de téléphone/caméra/Firestore réel dans cette phase, pas de déploiement, migration, activation de partie ni fusion dans main.

Références techniques vérifiées le 5 octobre 2026 : Firebase transactions https://firebase.google.com/docs/firestore/manage-data/transactions ; confidentialité par document https://firebase.google.com/docs/firestore/security/rules-fields. Les règles lisent des documents complets : les références privées ne doivent pas être dans un document public. Les transactions relisent avant écriture et peuvent réexécuter le callback ; les tests injectés ne reproduisent pas toute la concurrence réelle.
`;
const docs=read('docs/LOTS_IMPLEMENTATION.md')+'\n\n## Priorité nouvelle — évolutions de missions du 5 octobre 2026\n\nVoir docs/MISSION_EVOLUTIONS_2026-10-05.md : phase 1 Info collectée dans cette branche ; phase 2 Course Express à deux lieux assignés ; phase 3 remplacement de Checkmate par mot de passe à lettres distribuées en fin de parcours. La nouvelle demande remplace la recette prévue de l’ancien final. Ne pas refaire les gains. M04 reste sans prorata. Phase 1 opt-in, pénalité et tolérance choisies dans le panneau avant la partie, restriction du master agencies pour ne pas exposer les phrases adverses ; aucune partie réelle modifiée.\n';
const audit=read('docs/AUDIT_2026-10-03.md')+'\n\n## Évolution demandée — Info collectée\n\nNouveau champ joueur et paramétrage READY pour les phrases adverses, seuil orthographique et pénalité explicites. Retrait cible uniquement, unicité par phrase/agence source et anti-spam, snapshot privé. Restriction de agencies à organizer nécessaire à cette mécanique ; aucun accès direct à cette collection dans le frontend joueur repéré par le contrôle statique. Pas encore de test de règles sur émulateur ni d’audit complet des autres chemins de divulgation. Perte de réponse gérée par reçu ; transactions/DOM simulés pour les tests. Points passés et missions non modifiés, Course Express et Checkmate restent à changer dans les deux phases suivantes. Pas de production ni déploiement ; chiffres précis dans la PR après lecture des logs.\n';
for(const [f,c] of Object.entries({'functions/index.js':server,'public/app.js':app,'public/index.html':html,'public/score-audit.js':diagnostic,
 'tests/runtime.test.mjs':tests,'firestore.rules':rules,'docs/MISSION_EVOLUTIONS_2026-10-05.md':plan,'docs/LOTS_IMPLEMENTATION.md':docs,'docs/AUDIT_2026-10-03.md':audit}))fs.writeFileSync(f,c);
console.log('COLLECTED_INFO_INTEGRATED: explicit pre-game settings, private phrases, atomic target-only penalty; M13/M12 unchanged');
