import fs from 'node:fs';
import crypto from 'node:crypto';
const read = path => fs.readFileSync(path, 'utf8');
function checkBlob(text, expected) {
  const b = Buffer.from(text);
  const sha = crypto.createHash('sha1').update(Buffer.from(`blob ${b.length}\0`)).update(b).digest('hex');
  if (sha !== expected) throw new Error('Base changed: ' + sha);
}
function once(text, from, to) {
  if (text.split(from).length !== 2) throw new Error('Expected a unique anchor: ' + from.slice(0, 80));
  return text.replace(from, to);
}
let backend = read('functions/index.js');
checkBlob(backend, '7e994b2591bda13043d7af70de666a81ef7e718e');
backend += `

// Lot 04: explicit-session terminal recovery; no roster or score transition.
const terminalRecovery = require("./lib/terminal-recovery").createRecoveryHandlers({
  db, Timestamp, HttpsError, agentCodeAliases
});
exports.issueTerminalRecovery = onCall(terminalRecovery.issue);
exports.cancelTerminalRecovery = onCall(terminalRecovery.cancel);
exports.redeemTerminalRecovery = onCall(terminalRecovery.redeem);
`;
let client = read('public/app.js');
checkBlob(client, '98412124ed16b0c5b026e3842ca5111deb2dc35d');
client = once(client, '  loadOrganizerSettings();\n\n  const runtimeUnsub',
  '  window.SpyRecovery?.mountOrganizer({ call, getSessionId: () => currentOrgSessionId });\n\n  loadOrganizerSettings();\n\n  const runtimeUnsub');
let html = read('public/index.html');
checkBlob(html, 'c6e36688776ce0484f4938ebf0c1db623e514ae8');
html = once(html, '  <script src="/app.js"></script>', '  <script src="/terminal-recovery.js"></script>\n  <script src="/app.js"></script>');
let tests = read('tests/runtime.test.mjs');
tests = once(tests, "import { registerRegistrationCases } from './registration-cases.mjs';",
  "import { registerRegistrationCases } from './registration-cases.mjs';\nimport { registerTerminalRecoveryCases } from './terminal-recovery-cases.mjs';");
tests = once(tests, "      if(name==='./lib/registration')return requireBackend(name);",
  "      if(name==='./lib/registration'||name==='./lib/terminal-recovery')return requireBackend(name);");
tests += '\nregisterTerminalRecoveryCases({ test, assert, load, plain });\n';
const docs = read('docs/LOTS_IMPLEMENTATION.md') + `

## Lot 04 — reprise contrôlée du terminal, EXPLICIT_V1 seulement

Implémentation : functions/lib/terminal-recovery.js, trois vrais callables raccordés dans index.js, interface organisateur public/terminal-recovery.js et page indépendante public/recover.html. Le dashboard propose une recherche par matricule, la création d'un lien, sa copie et son annulation. Le joueur ouvre ce lien dans son navigateur et confirme explicitement. Aucune réclamation automatique au simple chargement.

L'autorisation est limitée à 10 minutes (choix technique de ce lot), aléatoire 192 bits et à usage unique. Son empreinte SHA-256 seule est stockée dans terminalRecoveries ; le jeton brut n'est pas placé dans les journaux. Le lien utilise un fragment URL, retiré de la barre d'adresse avant authentification. Un nouveau lien remplace le précédent. L'ancien terminal reste lié jusqu'à consommation réussie du lien, sans période où la carte serait libre. Un retry HTTP du même nouveau propriétaire, avant expiration, peut relire le résultat sans seconde mutation.

La transaction relit session active, participation, révision de terminal, preuve, carte maîtresse et autres associations UID. Elle remplace seulement uid et les métadonnées du terminal, consomme l'autorisation et écrit le journal privé. Les références UID des contacts concernés suivent le transfert ; leurs états PENDING/CONFIRMED, interlocuteurs et progression sont conservés. Les scores, compteurs de participation, chronos, missions, renseignements et claimedAt ne sont pas réinitialisés. Une démission/réintégration ou un autre transfert invalide un lien antérieur. Une personne déjà liée à une autre carte est refusée.

Permissions : émission/annulation réservées au claim organizer ; consommation authentifiée avec preuve. Les nouvelles collections restent sous le refus par défaut des règles Firestore existantes, sans API de liste pour les joueurs. Aucun assouplissement des règles. Le transfert ne supprime aucun compte Firebase Authentication.

Références de conception consultées le 3 octobre 2026 : https://firebase.google.com/docs/firestore/manage-data/transactions (lectures avant écritures, retries) et https://firebase.google.com/docs/firestore/security/rules-conditions (autorisation côté serveur indispensable pour le SDK Admin).

### Limites à conserver

Ce lot ne migre pas les anciennes sessions ; récupération réservée au mode expérimental EXPLICIT_V1, READY/RUNNING/PAUSED, participation ACTIVE. FINISHED, LEFT, REMOVED, NOT_JOINED sont refusés. Les étapes Full Cell, départs, prorata et QR sécurisés restent séparées. Le lien est une autorisation confidentielle à transmettre uniquement au bon joueur ; une copie divulguée avant consommation pourrait être utilisée par son détenteur. Ne pas présenter cela comme une vérification d'identité physique.

Tests : vrais handlers avec doublures locales et tests DOM simulé. Ce n'est ni un essai caméra/téléphone, ni un test de concurrence sur émulateur, ni une preuve d'annulation des requêtes de jeu déjà en vol. Les contrôles UID suivants refusent l'ancien terminal ; les informations déjà téléchargées ne peuvent pas être effacées à distance. Les déclencheurs Firestore et les autorisations inter-agences encore ouvertes doivent être vérifiés lors de la recette globale. Aucun déploiement, migration ni fusion.

Résultats exacts et commit final consignés dans la PR après exécution. Prochaine passe : lot 05 uniquement, retrait/démission et adaptation de Full Cell. Ne pas reprendre l'ensemble du chantier.
`;
const files = { 'functions/index.js': backend, 'public/app.js': client,
  'public/index.html': html, 'tests/runtime.test.mjs': tests, 'docs/LOTS_IMPLEMENTATION.md': docs };
for (const [path, content] of Object.entries(files)) fs.writeFileSync(path, content);
console.log('LOT04_INTEGRATED_FILES', JSON.stringify(Object.keys(files)));
