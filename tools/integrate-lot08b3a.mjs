import fs from 'node:fs';
import crypto from 'node:crypto';
const read = path => fs.readFileSync(path, 'utf8');
function verify(text, expected) {
  const bytes = Buffer.from(text);
  const hash = crypto.createHash('sha1').update(Buffer.from(`blob ${bytes.length}\0`)).update(bytes).digest('hex');
  if (hash !== expected) throw new Error('Source changed: refusing a blind integration');
}
function once(text, from, to) {
  if (text.split(from).length !== 2) throw new Error('Expected unique anchor: ' + from.slice(0, 90));
  return text.replace(from, to);
}
let app = read('public/app.js'); verify(app, 'a8b81b9bcd370b554c1353c851874675f88eea9f');
app = once(app, '  organizerUnsubs.push(() => departureOrganizer?.dispose());',
`  organizerUnsubs.push(() => departureOrganizer?.dispose());

  const qrOrganizer = SpyQrOrganizer.mount({
    host: document.getElementById("cards").parentElement.parentElement,
    call,
    getIdentity: () => ({ projectId: firebaseApp.options.projectId, uid: auth.currentUser?.uid || null })
  });
  organizerUnsubs.push(() => qrOrganizer?.dispose());`);
let html = read('public/index.html'); verify(html, '440d21c80e7b98aa3b49c601d38b655a09a5465d');
html = once(html, '  <script src="/app.js"></script>',
  '  <script src="/qr-pack-client.js"></script>\n  <script src="/qr-organizer.js"></script>\n  <script src="/app.js"></script>');
const ignore = read('.gitignore') + '\n# Browser-generated backups remain private and outside Hosting\nlocation-qr-*.private.json\n';
const docs = read('docs/LOTS_IMPLEMENTATION.md') + [
  '', '', '## Lot 08b3a — panneau organisateur des QR (rendu imprimable séparé)', '',
  'Périmètre : interface organisateur de préparation/installation uniquement. Nouvelle rubrique repliable QR de lieux sécurisés dans le dashboard, utilisant le compte organisateur et le projectId Firebase configuré. Aucun nouvel endpoint serveur. Aucune création de session, liaison à la partie active, activation du gate ou génération à l’ouverture de l’écran. Le montage ajoute son dispose aux nettoyages organisateur pour vider l’état en mémoire au changement de compte.', '',
  'Parcours : Lire les dix lieux via getLocationQrPreparation, choisir un nouvel identifiant de jeu, préparer les clés dans le navigateur, demander le téléchargement du paquet privé, rouvrir ce fichier localement et confirmer sa conservation. La relecture vérifie les dix clés/URL et le manifeste calculé contre le paquet courant et le catalogue du projet ; une autre sauvegarde du même nom/jeu mais avec des clés différentes est refusée. Une sauvegarde antérieure du préparateur CLI peut aussi être reprise sans générer de nouvelles clés.', '',
  'Adaptateur Web Crypto du format 08b1 : 32 octets aléatoires par token, SHA-256 pour les empreintes, validations strictes, aucune source aléatoire de repli. Les tests comparent les paquets/manifests aux vrais modules Node. Les clés ne sont ni affichées dans le DOM, ni mises au presse-papiers, ni envoyées au serveur de préparation/installation, ni stockées dans localStorage/sessionStorage. Le paquet privé téléchargé contient les clés en clair : à conserver hors dépôt, Hosting et partage public. .gitignore reçoit le motif des nouveaux noms. Contrairement au CLI, un navigateur ne peut imposer le dossier choisi ni les permissions du fichier.', '',
  'Un clic de téléchargement n’est pas présenté comme une sauvegarde validée. L’installation reste bloquée tant qu’un fichier privé cohérent n’a pas été relu et la conservation confirmée. La phrase INSTALL <projet>/<jeu> puis la confirmation finale précèdent le seul appel de mutation installLocationQrSet, qui reçoit uniquement manifeste hash-only, empreinte, confirmation et privateBackupSaved. Le serveur demeure le contrôle d’autorisation ; le gate du lot 08b1 n’est ni ouvert ni contourné par ce panneau.', '',
  'Double clic bloqué. Réponse réseau incertaine : demande exacte conservée, génération/import/réinitialisation bloqués, reprise de la même installation uniquement. Réponse serveur definitive négative : pas de succès simulé ni remplacement forcé. Réponse réussie vérifiée (projet/jeu/dix lieux/sessionChanged:false) : message installé ou déjà installé, aucune association automatique à une partie. Les erreurs d’API sont traduites depuis un code connu sans afficher un message brut pouvant contenir un secret.', '',
  'Fermeture du panneau ou changement de compte : aucune réponse tardive ne réactive l’ancien état. Les liens blob temporaires sont révoqués après délai ou dispose. Une alerte beforeunload protège le travail local non encore installé sans garantir qu’un navigateur mobile la présentera. La relecture prouve seulement qu’un fichier cohérent a été présenté à ce moment-là, pas qu’il sera conservé ou sauvegardé durablement. Le nettoyage des références n’est pas un effacement sécurisé de la mémoire ou des téléchargements.', '',
  'Tests exécutant les vrais modules navigateur sous VM/DOM/API simulés avec Web Crypto réel de Node. Aller-retour testé avec le vrai module Node de préparation ; flux navigateur vers le vrai module serveur de provisionnement avec Firestore simulé, incluant réponse perdue après commit et reprise sans deuxième écriture. Chiffres exacts et checks finaux dans la PR après lecture de logs. Aucun navigateur réel, téléchargement physique sur Android/Windows, émulateur Firebase, contrôle exécuté des règles ni concurrence réelle ; la recette reste à faire.', '',
  'Références primaires consultées le 3 octobre 2026 : MDN getRandomValues https://developer.mozilla.org/en-US/docs/Web/API/Crypto/getRandomValues ; SubtleCrypto.digest https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/digest ; URL.revokeObjectURL https://developer.mozilla.org/en-US/docs/Web/API/URL/revokeObjectURL_static. Ce sont des contrats API, pas une preuve de recette du jeu.', '',
  'Aucun changement du code functions/, règles Firestore, données maîtres, QR imprimés ou configuration Firebase. Aucun appel aux endpoints réels, installation réelle de QR, migration, déploiement ou fusion dans main. EXPLICIT_V1/OPAQUE_V1 restent réservés aux tests. **Pas encore de rendu graphique imprimable, ni de sélecteur d’activation pour créer une session sécurisée dans le dashboard.** Ces étapes sont séparées pour ne pas coupler installation et bascule d’une partie.', '',
  'Arrêt après 08b3a. Prochaine passe : 08b3b, rendu imprimable à partir du paquet privé déjà sauvegardé, sans régénérer les clés ni modifier une session ; puis choix explicite de mode/jeu pour les nouvelles sessions dans une étape validée séparément. Ne pas recommencer les lots précédents ou enchaîner tous les chantiers. Conserver les sujets ouverts (prorata, droits inter-agences, double activation M11, cas isolés et indices finaux).', ''
].join('\n');
fs.writeFileSync('public/app.js', app);
fs.writeFileSync('public/index.html', html);
fs.writeFileSync('.gitignore', ignore);
fs.writeFileSync('docs/LOTS_IMPLEMENTATION.md', docs);
console.log('LOT08B3A_INTEGRATED: organizer-only QR workflow; no server, session or deployment change');
