import fs from 'node:fs';
import crypto from 'node:crypto';
const read = file => fs.readFileSync(file,'utf8');
let source=read('public/app.js');
const bytes=Buffer.from(source);
const sha=crypto.createHash('sha1').update(Buffer.from(`blob ${bytes.length}\0`)).update(bytes).digest('hex');
if(sha!=='c3698e696b124a92369e5145a0b02d77d79597bd')throw new Error('Client base changed; no blind patch');
function once(s,a,b){if(s.split(a).length!==2)throw new Error('Expected one anchor: '+a.slice(0,90));return s.replace(a,b);}
const start=source.indexOf('function renderPlayerTerminal(');
const end=source.indexOf('function missionMessage(',start);
if(start<0||end<=start)throw new Error('Player terminal bounds missing');
let block=source.slice(start,end);
block=once(block,'function renderPlayerTerminal(sessionId, playerId, initialPlayer) {',`let disposeDepartureTerminal = null;
function renderPlayerTerminal(sessionId, playerId, initialPlayer) {
  if (disposeDepartureTerminal) disposeDepartureTerminal();
  stopPlayerListeners();
  let terminalClosed = false, superseded = false, departureControls = null;
  disposeDepartureTerminal = () => { superseded = true; departureControls?.dispose(); };
  const closeTerminal = (message, status = "ACCESS_LOST") => {
    if (superseded) return;
    terminalClosed = true;
    stopPlayerListeners();
    try { closeQrScanner(); } catch (_) {}
    currentPlayer = null;
    currentSession = null;
    currentPlayerSessionId = null;
    currentPlayerId = null;
    currentNotifications = [];
    currentAgencyMissions = {};
    currentScores = {};
    SpyDepartures.renderClosed({ host: app, message, status });
  };
  // Gate queued callbacks so a stale snapshot cannot rebuild a closed terminal.
  const watch = (ref, next) => ref.onSnapshot(snap => {
    if (!terminalClosed && !superseded) next(snap);
  }, error => {
    if (terminalClosed || superseded) return;
    if (ref === playerRef && initialPlayer.participation && SpyDepartures.isPermissionDenied(error)) {
      closeTerminal("L'accès à cette fiche a changé. Un retrait ou un changement de téléphone est possible : contactez l'organisateur.");
    } else {
      missionMessage(errorText(error), "error");
    }
  });`);
block=once(block,'  renderMissionBoard();\n\n  const sessionRef =',`  renderMissionBoard();
  departureControls = SpyDepartures.mountPlayer({
    host: app.querySelector('[data-panel="terminal"]'), call, errorText,
    getContext: () => ({ sessionId, playerId, player: currentPlayer, session: currentSession }),
    onExit: closeTerminal
  });

  const sessionRef =`);
const refs=[
  'sessionRef.collection("public").doc("appConfig")',
  'sessionRef.collection("public").doc("missionMeta")',
  'playerRef','sessionRef','sessionRef.collection("scores")',
  'sessionRef.collection("agencyMissions").where("agencyId", "==", initialPlayer.agencyId)',
  'playerRef.collection("notifications")'
];
for(const ref of refs)block=once(block,ref+'.onSnapshot(snap => {','watch('+ref+', snap => {');
block=once(block,'    currentPlayer = snap.data();',`    currentPlayer = snap.data();
    const participationStatus = currentPlayer.participation?.status;
    if (["LEFT", "REMOVED"].includes(participationStatus)) {
      closeTerminal(participationStatus === "LEFT"
        ? "Votre départ est enregistré. Votre dossier et vos points antérieurs sont conservés."
        : "L'organisateur a retiré ce personnage de la partie. Votre dossier et vos points antérieurs sont conservés.", participationStatus);
      return;
    }
    if (currentPlayer.participation && currentPlayer.uid !== auth.currentUser?.uid) {
      closeTerminal("Cette fiche n'est plus associée à ce téléphone. Contactez l'organisateur pour la récupérer.");
      return;
    }
    departureControls?.refresh();`);
block=once(block,'    currentSession = snap.data();','    currentSession = snap.data();\n    departureControls?.refresh();');
block=once(block,'  playerTimer = setInterval(() => {','  playerTimer = setInterval(() => {\n    if (terminalClosed || superseded) return;');
source=source.slice(0,start)+block+source.slice(end);
const orgStart=source.indexOf('function renderOrganizerDashboard() {');
const orgEnd=source.indexOf('let currentOrgSessionId',orgStart);
if(orgStart<0||orgEnd<=orgStart)throw new Error('Organizer bounds missing');
let org=source.slice(orgStart,orgEnd);
org=once(org,'  document.getElementById("logout").onclick = async () => {',`  const departureOrganizer = SpyDepartures.mountOrganizer({
    host: document.getElementById("cards").parentElement.parentElement,
    call, getSessionId: () => currentOrgSessionId, errorText
  });
  organizerUnsubs.push(() => departureOrganizer?.dispose());

  document.getElementById("logout").onclick = async () => {`);
org=once(org,'      await call(name)({});','      const actionResponse = await call(name)({});\n      const warning = name === "resumeSession" ? SpyDepartures.resumeWarning(actionResponse.data) : "";');
org=once(org,'${esc(message)}</div>`;','${esc(warning || message)}</div>`;');
org=once(org,'    attachOrganizerSession(runtime.sessionId);','    attachOrganizerSession(runtime.sessionId);\n    departureOrganizer?.contextChanged();');
org=once(org,'      document.getElementById("sessionBadges").innerHTML = `<span class="badge">Aucune session</span>`;',
  '      currentOrgSessionId = null;\n      departureOrganizer?.contextChanged();\n      document.getElementById("sessionBadges").innerHTML = `<span class="badge">Aucune session</span>`;');
source=source.slice(0,orgStart)+org+source.slice(orgEnd);
const html=once(read('public/index.html'),'  <script src="/app.js"></script>','  <script src="/departures.js"></script>\n  <script src="/app.js"></script>');
const docs=read('docs/LOTS_IMPLEMENTATION.md')+[
  '', '', '## Lot 05b2 — interface des départs raccordée, sans changement serveur', '',
  'Le précédent refus de création du fichier public/departures.js a été réexaminé lors de la nouvelle demande explicite de continuer. La création directe via GitHub a réussi dans cette branche. Aucun appel de départ ni donnée de production n’a été exécuté : seuls du code, des tests et leur documentation ont été écrits.', '',
  'Dashboard : Actualiser les participants (lecture), sélection explicite par matricule/agence/état, bouton Retirer avec confirmation. Le corps envoyé utilise le playerId et la révision de la liste validée, pas un matricule recalculé. Le montage ne lit ni ne modifie les participants. Une session terminée ne propose pas de retrait ; un changement de session invalide la liste et les réponses anciennes. Les valeurs affichées sont insérées comme texte, jamais comme HTML fourni par les joueurs.', '',
  'Joueur : rubrique repliable Quitter la partie dans le panneau TERMINAL, distincte de l’abandon de mission et du changement de téléphone. Visible uniquement pour une participation ACTIVE et une session EXPLICIT_V1 READY/RUNNING/PAUSED. Confirmation obligatoire avant leaveSession. Double clic bloqué ; réponse réseau incertaine : nouvelle tentative du même corps confirmé et de la même révision. Aucun passage visuel à LEFT n’est inventé en cas de refus.', '',
  'Après réponse de départ validée, snapshot LEFT/REMOVED ou refus de lecture de la fiche, le terminal ferme les abonnements et son intervalle, ferme le scanner et retire les commandes. Le refus de lecture est présenté comme une perte d’accès, sans affirmer que le joueur a démissionné. Une panne réseau seule n’est pas un départ. Les callbacks tardifs des abonnements sont ignorés ; les réponses de toutes les anciennes actions en vol ne sont pas globalement annulées. Les données historiques serveur et les cartes physiques ne sont pas effacées.', '',
  'reconciliationPending est affiché comme un avertissement après départ déjà enregistré. fullCellPending après reprise affiche les agences à vérifier, au lieu de masquer l’avertissement sous Partie reprise. Les dépendances M11 et autres missions restent au lot 06 ; ne pas promettre que tous les départs sont déjà sans effet bloquant.', '',
  'Vérification : nouveaux tests exécutant le véritable module d’interface avec DOM et réponses callables simulés, plus contrôles de raccordement du client et les tests serveur existants. Résultat exact de CI consigné dans la PR après lecture. Ni navigateur réel, ni téléphone, ni émulateur, ni concurrence Firebase. Ce sous-lot ne modifie pas functions/, firestore.rules, les QR, les données maîtres ou les configurations Firebase.', '',
  'Aucun déploiement, migration, activation du mode expérimental ou fusion dans main. EXPLICIT_V1 reste réservé aux tests avant recette globale. Point de reprise : lot 06a seulement, dépendances de Flash Transmission après un départ ; ne pas reprendre 01–05 ni enchaîner tous les lots.', ''
].join('\n');
fs.writeFileSync('public/app.js',source);
fs.writeFileSync('public/index.html',html);
fs.writeFileSync('docs/LOTS_IMPLEMENTATION.md',docs);
console.log('DEPARTURE_UI_INTEGRATED: public/app.js public/index.html docs/LOTS_IMPLEMENTATION.md');
