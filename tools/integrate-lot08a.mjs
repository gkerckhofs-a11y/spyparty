import fs from 'node:fs';
import crypto from 'node:crypto';
const read=f=>fs.readFileSync(f,'utf8');
function once(s,a,b){if(s.split(a).length!==2)throw new Error('Expected unique anchor: '+a.slice(0,90));return s.replace(a,b);}
let source=read('functions/index.js');
const bytes=Buffer.from(source);
const baseHash=crypto.createHash('sha1').update(Buffer.from(`blob ${bytes.length}\0`)).update(bytes).digest('hex');
if(baseHash!=='deeb1580ae3167e5363e1c0cdecb72c7d7d3dcf1')throw new Error('Server source changed; no blind patch');
source=once(source,'const registration = require("./lib/registration");',
 'const registration = require("./lib/registration");\nconst locationProofSupport = require("./lib/location-proof");');
const cs=source.indexOf('exports.createSession = onCall('),ce=source.indexOf('exports.startSession =',cs);
if(cs<0||ce<=cs)throw new Error('Missing creation handler bounds');
let create=source.slice(cs,ce);
create=once(create,'  const distribution = distributionFor(',
 '  // Opt-in only; no migration and no public/private QR credential generation here.\n  Object.assign(registrationFields.session, await locationProof.creationFields(request.data || {}));\n\n  const distribution = distributionFor(');
source=source.slice(0,cs)+create+source.slice(ce);
const ss=source.indexOf('exports.scanLocation = onCall('),se=source.indexOf('exports.submitMissionAnswer =',ss);
if(ss<0||se<=ss)throw new Error('Missing scan handler bounds');
let scan=source.slice(ss,se);
scan=once(scan,`  const locationSnap = await db.collection("locations").doc(locationId).get();
  if (!locationSnap.exists || locationSnap.data().enabled === false) {
    throw new HttpsError("not-found", "Lieu inconnu ou inactif.");
  }
  const location = { id: locationId, ...locationSnap.data() };
  const selectedMissionId = await scanRouting.resolve(request);`,
`  // Proof and selected mission are checked together, before logging or processors.
  const routedScan = await scanRouting.prepare(request);
  const location = routedScan.location;
  const selectedMissionId = routedScan.missionId;`);
source=source.slice(0,ss)+scan+source.slice(se);
source+='\n\n// Lot 08a: only read private QR-set configuration; no provisioning/deployment.\nconst locationProof = locationProofSupport.createLocationProof({ db, HttpsError });\n';
let tests=read('tests/runtime.test.mjs');
tests=once(tests,"import { registerScanRoutingCases } from './scan-routing-cases.mjs';",
 "import { registerScanRoutingCases } from './scan-routing-cases.mjs';\nimport { registerLocationProofCases } from './location-proof-cases.mjs';");
tests=once(tests,"'./lib/scan-routing'].includes(name)","'./lib/scan-routing','./lib/location-proof'].includes(name)");
tests+='\nregisterLocationProofCases({ test, assert, load, plain });\n';
const docs=read('docs/LOTS_IMPLEMENTATION.md')+[
 '', '', '## Lot 08a — preuve opaque des QR de lieux, serveur uniquement', '',
 'Le mode de session locationQrMode=OPAQUE_V1, lié à locationQrSetId, est opt-in et réservé à EXPLICIT_V1. createSession valide le jeu privé et une empreinte active pour chaque lieu actif AVANT les écritures. Les anciennes sessions et les nouvelles sessions sans ces champs restent inchangées : aucune migration ou activation silencieuse. Le mode demandé par un joueur n’a aucun pouvoir ; le serveur relit les champs persistés dans la session.', '',
 'Contrat d’appel : scanLocation et getScanMissionChoices exigent locationId et locationToken, en plus de l’identité et du missionId choisi lors de la validation. Le token a le format L1_ suivi de 64 caractères hexadécimaux minuscules, générés avec 32 octets aléatoires cryptographiques. La casse et le contenu du token ne sont pas normalisés. Un identifiant D02 seul, un token d’un autre lieu, un hash envoyé à la place du token, un faux mode client ou un jeu de QR différent sont refusés avant log LOCATION_SCAN et processeurs de mission.', '',
 'Le jeu est dans locationQrSets/{setId} (schemaVersion:1, enabled:true), ses empreintes dans credentials/{locationId} (schemaVersion:1, enabled:true, locationId, sha256). Seul le hash SHA-256 doit être stocké ; le token brut est destiné au QR imprimé. Les règles actuelles refusent par défaut ce chemin aux clients, même organisateurs : tout futur provisionnement doit passer par un outil serveur autorisé et testé. Ce lot ne crée aucune donnée réelle et n’ajoute aucun endpoint de lecture du registre. Les noms/emplacements et le setId ne sont pas secrets ; les tokens le sont.', '',
 'Les preuves, la session, le propriétaire et la mission sont lus dans la même transaction de sélection en lecture seule. Ouvrir les choix ne consomme rien. Le scan valide la preuve à nouveau ; désactiver un jeu/un lieu/une empreinte, changer le hash ou le jeu de la session invalide le prochain contrôle. Aucun cache d’autorisation. Les erreurs, logs de gameplay et réponses n’incluent ni token ni empreinte ; la réponse de lieu utilise une liste blanche, pas un spread des données maîtres.', '',
 'Helper createCredential pur disponible pour le lot 08b : génère un token et un record contenant son empreinte, sans écrire ni journaliser. Aucune clé de production dans le dépôt. Les tests utilisent volontairement des credentials prévisibles marqués UNIT TEST ; ne jamais les utiliser pour les événements. Les tokens ne sont pas à usage unique : plusieurs agents doivent pouvoir scanner le même lieu. Le contrôle prouve la connaissance du QR, PAS la présence physique. Une photo ou un partage d’un QR reste utilisable ; aucun faux gage anti-triche total.', '',
 'L’ensemble d’un scan n’est toujours pas une transaction globale. Une révocation après le contrôle, alors que le processeur est déjà en cours, n’annule pas rétroactivement cette requête. La préparation historique de session n’est pas rendue atomique avec les jeux de QR : une révocation entre sa vérification et l’écriture peut créer une session protégée non jouable ; les prochains scans échouent fermés. Recette sur émulateur et tests de concurrence/règles restent nécessaires. Ne pas affirmer que les contrôles de règles ont été exécutés sur Firebase.', '',
 'Tests : vrais handlers scanLocation, getScanMissionChoices, createSession avec doubles Firestore ; validation, révocation, changement de jeu/lieu, non-divulgation, compatibilité, conservation de Safe Route et refus sans mutation. Résultats réels dans la PR après lecture de CI. Pas de navigateur, caméra, téléphone ni émulateur dans ce lot.', '',
 '**Suite 08b obligatoire avant utilisation :** provisionnement contrôlé d’un jeu de 10 QR, génération des affiches/URL avec locationToken, parsing et transport du token côté client, suppression de saisie manuelle, configuration organisateur. Le client actuel n’envoie pas encore de preuve ; ne pas activer OPAQUE_V1 pour une soirée. Aucun changement public/, QR, données maîtres, règles ou config Firebase ; aucune fusion, migration ni déploiement.', '',
 'Références techniques vérifiées le 3 octobre 2026 : Node.js crypto (randomBytes, createHash, timingSafeEqual) https://nodejs.org/api/crypto.html ; Firebase transactions https://firebase.google.com/docs/firestore/manage-data/transactions ; règles https://firebase.google.com/docs/firestore/security/rules-structure. Ce sont des références de service, pas une recette de notre jeu.', '',
 'Arrêt après 08a. Prochaine passe : 08b, à scinder en provisionnement et interface/QR si nécessaire. Repartir de cette branche après vérification et ne pas recommencer les lots 01–08a. Les autres problèmes (droits inter-agences, M11 concurrente, cas M01 isolé, reprise des paires annulées, indices finaux et prorata) restent ouverts.', ''
].join('\n');
fs.writeFileSync('functions/index.js',source);
fs.writeFileSync('tests/runtime.test.mjs',tests);
fs.writeFileSync('docs/LOTS_IMPLEMENTATION.md',docs);
console.log('LOT08A_INTEGRATED: private proof checks in both scan endpoints and opt-in session creation; no frontend change');
