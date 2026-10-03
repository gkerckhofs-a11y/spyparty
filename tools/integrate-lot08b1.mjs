import fs from 'node:fs';
import crypto from 'node:crypto';
const read = file => fs.readFileSync(file, 'utf8');
function once(source, before, after) {
  if (source.split(before).length !== 2) throw new Error('Expected one exact integration anchor: ' + before.slice(0, 80));
  return source.replace(before, after);
}
function verify(source, expected) {
  const bytes = Buffer.from(source);
  const sha = crypto.createHash('sha1').update(Buffer.from(`blob ${bytes.length}\0`)).update(bytes).digest('hex');
  if (sha !== expected) throw new Error('Source changed: refusing an unverified integration');
}
let server = read('functions/index.js'); verify(server, 'c6fcb196a0b813644261e8ce78a64b4a7feb2480');
server += `

// Lot 08b1: no set is installed on module load. The server gate is off by default.
const qrProvisioning = require("./lib/location-qr-provisioning").createQrProvisioning({
  db, Timestamp, HttpsError,
  getProjectId: () => {
    // Populated by the Firebase runtime; never taken from the client's request.
    try { return JSON.parse(process.env.FIREBASE_CONFIG || "{}").projectId; }
    catch (_) { return undefined; }
  }
});
exports.getLocationQrPreparation = onCall(qrProvisioning.preparation);
exports.installLocationQrSet = onCall(qrProvisioning.install);
`;
let tests = read('tests/runtime.test.mjs'); verify(tests, '70eec87dcfb6dd9211fdf0e175fc4313011c0735');
tests = once(tests, "import { registerLocationProofCases } from './location-proof-cases.mjs';",
  "import { registerLocationProofCases } from './location-proof-cases.mjs';\nimport { registerQrProvisioningCases } from './location-qr-provisioning-cases.mjs';");
tests = once(tests, "'./lib/location-proof'].includes(name)", "'./lib/location-proof','./lib/location-qr-provisioning'].includes(name)");
tests += '\nregisterQrProvisioningCases({ test, assert, load, plain });\n';
let pack = read('functions/lib/location-qr-pack.js');
pack = once(pack, '!IDS.includes(row.locationId) || !HASH.test(row.sha256)',
  '!IDS.includes(row.locationId) || typeof row.sha256 !== "string" || !HASH.test(row.sha256)');
pack = once(pack, 'if (!TOKEN.test(row.token) || names.get(row.locationId)',
  'if (typeof row.token !== "string" || !TOKEN.test(row.token) || names.get(row.locationId)');
let ignore = read('.gitignore'); verify(ignore, '8aef2c39b6b63e36f14cb9b01cdd4d592c710384');
ignore += '\n# Private generated location QR backups/manifests: keep outside this repository\nlocation-qr-pack.private.json\nlocation-qr-manifest.json\n';
const docs = read('docs/LOTS_IMPLEMENTATION.md') + [
  '', '', '## Lot 08b1 — préparation hors ligne et installation contrôlée des empreintes', '',
  'Nouveaux handlers réellement enregistrés : getLocationQrPreparation (lecture du catalogue) et installLocationQrSet (création d’un nouveau jeu privé). Le rôle organizer est obligatoire. Le projet est lu depuis FIREBASE_CONFIG côté serveur. Par défaut, un document config/locationQrProvisioning absent ou non activé interdit ces opérations ; il faut enabled:true et le même projectId. Aucun document de ce type n’a été créé en production dans cette passe.', '',
  'La préparation relit les dix lieux actifs D01–D10 et leurs noms, sans révéler les autres champs des lieux ni les clés d’autres jeux. Le descripteur contient le projet, le domaine Firebase par défaut et l’empreinte du catalogue. Le module pur location-qr-pack produit dix contenus de QR distincts, leurs URL et une sauvegarde privée. Les preuves sont dans #locationToken=... tandis que ?loc=D02 garde le lieu. Le parseur/effacement du fragment et son envoi au serveur sont à raccorder dans 08b2. Les URL produites ne sont donc pas encore utilisables avec l’interface actuelle.', '',
  'Séparation des données : location-qr-pack.private.json garde les vrais tokens, noms et URL à réimprimer ; location-qr-manifest.json ne contient que le manifeste d’installation (projet, jeu, empreinte du catalogue et dix hashes) et son empreinte. La création du manifeste revalide intégralement le backup. Les champs inattendus, tokens bruts dans un manifeste, clés répétées et mauvaises URL sont refusés. Aucun contenu généré pour une vraie partie n’est enregistré dans GitHub, les tests ni public/.', '',
  'Outil tools/prepare-location-qr-pack.cjs hors ligne : --catalogue <descripteur.json> --set-id <nouvel-identifiant> --out-dir <nouveau-dossier-hors-dépôt>. Il ne charge pas Firebase et ne se connecte à aucun service. Il crée exclusivement un nouveau dossier (0700) et deux fichiers (0600 sous POSIX), refuse l’écrasement et les sorties vers le dépôt/Hosting, y compris via un lien symbolique parent. Les deux noms de fichiers sont ajoutés à .gitignore en défense complémentaire. Le dossier doit être conservé en lieu sûr : perdre le backup ne permet pas de reconstruire les tokens depuis les hashes. Les permissions Windows et les sauvegardes système sont à valider séparément.', '',
  'Installation : le serveur accepte uniquement un manifeste hash-only, son empreinte, privateBackupSaved:true et la confirmation exacte INSTALL <projectId>/<setId>. Cette déclaration de sauvegarde est un garde-fou d’ergonomie, pas une preuve que le fichier est réellement sauvegardé. L’outil CLI NE lance PAS cette installation. Un futur écran organisateur fera ces étapes distinctement (08b2). Le serveur relit autorisation, catalogue, parent, credentials et historique avant toute écriture.', '',
  'Une transaction crée le parent locationQrSets/{setId}, dix credentials et un journal privé locationQrProvisioningEvents/{setId}, soit douze écritures. Aucune session, runtime, carte agent, lieu, mission ou score n’est modifié. Répéter exactement la même installation avec le même organisateur est une lecture si tout est intact. Un jeu révoqué/partiel/modifié, un changement de catalogue, des enfants orphelins ou un historique existant interdisent le remplacement. Pour de nouvelles preuves, créer un nouveau jeu ; aucune rotation en place, réactivation ou changement automatique de partie.', '',
  'Limites de ce sous-lot : dix lieux actifs obligatoires ; seulement les domaines par défaut <projectId>.web.app ou <projectId>.firebaseapp.com, pas de domaines personnalisés/multi-sites. Aucun rendu graphique PNG/PDF/A6 ni affiche finale dans cette passe : ce sont les contenus des futurs QR et leur backup. Aucune émission de tokens par une Function avec risque de réponse perdue : les tokens sont sauvegardés localement avant envoi de leurs empreintes. La photo/recopie d’un QR reste possible ; il ne prouve pas la présence physique.', '',
  'Tests : module de préparation réel, vraie commande Node hors ligne avec répertoire temporaire, vrais handlers dans le chargeur Firebase simulé ; installation suivie d’un appel au vrai getScanMissionChoices du lot 08a. Chiffres exacts et logs CI consignés dans la PR après exécution. Les fichiers temporaires ne sont pas publiés comme artefacts. Pas d’émulateur, concurrence réelle ou règles exécutées dans cette passe. Le chemin du nouveau journal est couvert par le refus client par défaut des règles lues, sans modification de ces règles.', '',
  'Références primaires consultées le 3 octobre 2026 : Firebase transactions (lectures avant écritures et répétitions) https://firebase.google.com/docs/firestore/manage-data/transactions ; environnement FIREBASE_CONFIG https://firebase.google.com/docs/functions/config-env ; Node crypto/fs pour la génération et les modes POSIX https://nodejs.org/api/crypto.html et https://nodejs.org/api/fs.html. Références de service, pas preuve de recette du jeu.', '',
  'Aucun déploiement, fusion dans main, création de config/QR réels, export de données de partie ou migration. Ancien jeu et cartes physiques inchangés. EXPLICIT_V1/OPAQUE_V1 restent réservés aux tests. Prochaine passe : 08b2, transport du fragment dans le scanner et suppression de la saisie manuelle, puis écran organisateur/rendu des QR à subdiviser si nécessaire. Ne pas refaire les lots précédents. Les autres TODO (prorata, droits inter-agences, M11 concurrente et cas isolés) restent ouverts.', ''
].join('\n');
for (const [file, content] of Object.entries({ 'functions/index.js': server, 'functions/lib/location-qr-pack.js': pack,
  'tests/runtime.test.mjs': tests, '.gitignore': ignore, 'docs/LOTS_IMPLEMENTATION.md': docs })) fs.writeFileSync(file, content);
console.log('LOT08B1_INTEGRATED: offline preparation and gated organizer install; no client or Firebase configuration change');
