import fs from 'node:fs';
import crypto from 'node:crypto';
const read = file => fs.readFileSync(file, 'utf8');
function once(s, a, b) { if (s.split(a).length !== 2) throw new Error('Expected one anchor: ' + a.slice(0,90)); return s.replace(a,b); }
let app = read('public/app.js');
const bytes = Buffer.from(app);
if (crypto.createHash('sha1').update(Buffer.from(`blob ${bytes.length}\0`)).update(bytes).digest('hex') !== 'ae6a279809a8879d7de09525d531b047cf296df0') throw new Error('Client base changed; no blind patch');
app = once(app, 'const qs = new URLSearchParams(location.search);',
  'let locationQrEntry = SpyLocationQr.takeEntry();\nconst qs = new URLSearchParams(location.search);');
app = once(app, 'async function runPlayer() {\n  stopPlayerListeners();',
  'async function runPlayer() {\n  stopPlayerListeners();\n  if (locationQrEntry.error) { renderPlayerError(locationQrEntry.error); return; }');
app = once(app, '      await renderLocation(sessionId, playerId, player, locationFromUrl);',
  '      const scannedLocation = locationQrEntry.scan || locationFromUrl;\n      locationQrEntry = { scan: null, error: null };\n      await renderLocation(sessionId, playerId, player, scannedLocation);');
let start = app.indexOf('function parseLocationQr('), end = app.indexOf('function parseAgentQr(',start);
if (start < 0 || end <= start) throw new Error('Location parser bounds missing');
app = app.slice(0,start) + 'function parseLocationQr(rawValue) {\n  return SpyLocationQr.parse(rawValue, location.origin);\n}\n\n' + app.slice(end);
start = app.indexOf('async function processScannedLocation('); end = app.indexOf('async function openQrScanner(',start);
if (start < 0 || end <= start) throw new Error('Scan entry bounds missing');
app = app.slice(0,start) + `async function processScannedLocation(locationScan, scanContext = null) {
  if (locationScanPending || !currentPlayer || !currentPlayerSessionId || !currentPlayerId) return;
  if (scanContext && (scanContext.generation !== qrScanGeneration ||
      scanContext.sessionId !== currentPlayerSessionId || scanContext.playerId !== currentPlayerId)) return;
  let scanFields;
  try { scanFields = SpyLocationQr.fields(locationScan); }
  catch (_) { missionMessage("QR de lieu invalide. Scannez le QR complet.", "error"); return; }
  const sessionId = currentPlayerSessionId, playerId = currentPlayerId, player = currentPlayer;
  const missionId = scanContext?.missionId || "";
  locationScanPending = true;
  closeQrScanner();
  stopPlayerListeners();
  try { await renderLocation(sessionId, playerId, player, scanFields, missionId); }
  finally { locationScanPending = false; }
}

` + app.slice(end);
start = app.indexOf('async function openQrScanner('); end = app.indexOf('async function runOrganizer(',start);
let scanner = app.slice(start,end);
const manualStart = scanner.indexOf('      <div class="mission-form qr-manual">');
const manualEnd = scanner.indexOf('      ${agentMode ? `',manualStart);
if (manualStart < 0 || manualEnd <= manualStart) throw new Error('Manual location form missing');
scanner = scanner.slice(0,manualStart) + '      ${agentMode ? `\n        <div class="mission-form qr-manual">\n          <label class="eyebrow">SECOURS · LIEN OU TOKEN DE LA CARTE</label>\n          <input id="qrManualLocation" class="input compact-input" placeholder="Collez le lien QR de l\'agent" autocomplete="off" autocapitalize="none">\n          <button id="qrManualSubmit" class="button" type="button">VALIDER LA CARTE</button>\n        </div>\n      ` : ""}\n' + scanner.slice(manualEnd);
const bindStart = scanner.indexOf('  const manual = document.getElementById("qrManualLocation");');
const bindEnd = scanner.indexOf('  if (agentMode) {\n    const photoButton',bindStart);
if (bindStart < 0 || bindEnd <= bindStart) throw new Error('Manual binding bounds missing');
scanner = scanner.slice(0,bindStart) + `  // Only the separate agent-card fallback remains. No location text-entry path.
  const manual = document.getElementById("qrManualLocation");
  const manualSubmit = document.getElementById("qrManualSubmit");
  if (agentMode && manual && manualSubmit) manualSubmit.onclick = () => {
    const token = parseAgentQr(manual.value);
    if (!token) {
      document.getElementById("qrScannerStatus").innerHTML = "<strong>Carte non reconnue.</strong> Collez le lien complet de la carte.";
      return;
    }
    processScannedAgent(token);
  };

` + scanner.slice(bindEnd);
scanner = once(scanner, '    const processRaw = async raw => {\n      if (!raw) return false;',
  '    const processRaw = async raw => {\n      if (!raw || scanContext.generation !== qrScanGeneration) return false;');
scanner = once(scanner, '${esc(loc)} détecté.', '${esc(loc.locationId)} détecté.');
const streamStart = scanner.indexOf('    qrScannerStream =\n      await navigator.mediaDevices.getUserMedia(');
const streamEnd = scanner.indexOf('    // Optimisation pour les petits QR',streamStart);
if (streamStart < 0 || streamEnd <= streamStart) throw new Error('Camera acquisition bounds missing');
scanner = scanner.slice(0,streamStart) + `    const openedStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } }, audio: false
    });
    if (scanContext.generation !== qrScanGeneration) {
      openedStream.getTracks().forEach(track => track.stop());
      return;
    }
    qrScannerStream = openedStream;
    video.srcObject = openedStream;
    await video.play();
    if (scanContext.generation !== qrScanGeneration) {
      openedStream.getTracks().forEach(track => track.stop());
      return;
    }

` + scanner.slice(streamEnd);
app = app.slice(0,start) + scanner + app.slice(end);
start = app.indexOf('async function renderLocation('); end = app.indexOf('function renderOperationScreen(',start);
if (start < 0 || end <= start) throw new Error('Location view bounds missing');
app = app.slice(0,start) + `async function renderLocation(sessionId, playerId, player, locationScan, selectedMissionId = "") {
  const generation = ++locationRenderGeneration;
  if (typeof disposeDepartureTerminal === "function") disposeDepartureTerminal();
  currentPlayer = player;
  currentPlayerSessionId = sessionId;
  currentPlayerId = playerId;
  stopPlayerListeners();
  applyPlayerVisuals(player);
  try {
    const scanFields = SpyLocationQr.fields(locationScan);
    const locationId = scanFields.locationId;
    renderLoading(selectedMissionId ? \`Validation du point \${locationId} pour \${selectedMissionId}…\` : "Choix de la mission…");
    if (!selectedMissionId) {
      const response = await call("getScanMissionChoices")({ sessionId, playerId, ...scanFields });
      if (generation !== locationRenderGeneration) return;
      const data = response.data || {};
      if (data.sessionId !== sessionId || data.playerId !== playerId || data.locationId !== locationId || !Array.isArray(data.choices)) throw new Error("Choix de mission non confirmé. Revenez au terminal.");
      SpyScanRouting.showChoices({ host: app, locationId, choices: data.choices,
        returnUrl: playerTerminalUrl(activeAgentToken, "missions"), errorText,
        onSelect: missionId => generation === locationRenderGeneration
          ? renderLocation(sessionId, playerId, player, scanFields, missionId) : undefined });
      return;
    }
    const result = await call("scanLocation")({ sessionId, playerId, ...scanFields, missionId: selectedMissionId });
    if (generation !== locationRenderGeneration) return;
    if (result.data?.operation?.missionId !== selectedMissionId) throw new Error("Le serveur n'a pas confirmé la mission choisie. Revenez au terminal.");
    renderOperationScreen(sessionId, playerId, player, result.data.location || { id: locationId }, result.data.operation);
  } catch (error) {
    if (generation === locationRenderGeneration) renderPlayerError(errorText(error));
  }
}

` + app.slice(end);
const html = once(read('public/index.html'), '  <link rel="stylesheet" href="/styles.css">',
  '  <!-- Capture/remove the QR secret before Firebase, other scripts or app boot. -->\n  <script src="/location-qr.js"></script>\n  <link rel="stylesheet" href="/styles.css">');
let tests = read('tests/scan-routing-ui.test.mjs');
tests = once(tests, "const ui=fs.readFileSync(new URL('../public/scan-routing.js',import.meta.url),'utf8');",
  "const ui=fs.readFileSync(new URL('../public/scan-routing.js',import.meta.url),'utf8');\nconst locationQrSource=fs.readFileSync(new URL('../public/location-qr.js',import.meta.url),'utf8');");
tests = once(tests, "  vm.runInContext(processSource+'\\n'+renderSource,context);",
  "  vm.runInContext(locationQrSource,context);\n  vm.runInContext(processSource+'\\n'+renderSource,context);");
tests = once(tests, "Scan UI: manual and camera decoding both forward the immutable opening context", "Scan UI: camera decoding forwards the immutable opening context without manual location input");
tests = once(tests, 'assert.equal((scanner.match(/processScannedLocation\\(loc, scanContext\\)/g)||[]).length,2);',
  'assert.equal((scanner.match(/processScannedLocation\\(loc, scanContext\\)/g)||[]).length,1);\n  assert.ok(!scanner.includes("parseLocationQr(manual.value)"));\n  assert.ok(!scanner.includes("VALIDER LE POINT"));');
// Update the old static call-shape assertion; executable legacy identity tests remain.
tests = once(tests, 'const result = await call\\("scanLocation"\\)\\(\\{ sessionId, playerId, locationId, missionId: selectedMissionId \\}\\)',
  'const result = await call\\("scanLocation"\\)\\(\\{ sessionId, playerId, \\.\\.\\.scanFields, missionId: selectedMissionId \\}\\)');
const docs = read('docs/LOTS_IMPLEMENTATION.md') + [
  '', '', '## Lot 08b2 — transport du QR de lieu côté client, sans saisie manuelle', '',
  'Un module location-qr.js est chargé dans le head avant Firebase/app. Il capture le fragment #locationToken en mémoire, puis le retire avec history.replaceState. Pas de stockage local/session, de token en DOM, de journal client ou de nouvelle URL de retour contenant la preuve. Le QR de carte agent ?t= reste séparé et son identité n’est pas réécrite par la preuve de lieu. Un lien combinant carte et lieu ou des paramètres ambigus est refusé avant l’authentification applicative. Un échec de suppression du fragment interdit son traitement.', '',
  'Le parseur transporte locationId ET locationToken, sans changer la casse ni tronquer la preuve. Il accepte les URL générées au lot 08b1 et les anciens QR de lieu sans preuve pour compatibilité serveur. Un token présent mais mal formé, multiple ou mis dans la query n’est jamais transformé en scan Dxx seul. Seule l’origine courante ou son alias Firebase du même projet est acceptée, en HTTPS et au chemin / ou /index.html. Domaines personnalisés croisés/multi-sites et anciens liens exotiques ne sont pas devinés. Un QR imprimé ne donne pas sa mission : le choix du lot 07 reste obligatoire.', '',
  'Scanner intégré : le résultat complet décodé accompagne la mission capturée à son ouverture. QR ouvert avec la caméra habituelle : la preuve reste en mémoire pendant l’authentification, l’appel de choix puis l’appel de validation. Les deux endpoints reçoivent le même token ; aucune preuve dans le texte du choix ou du résultat. Rechargement après nettoyage : la preuve n’est pas reconstruite depuis le stockage, il faut rescanner le QR physique. Ne pas revendiquer un effacement de l’historique de l’application caméra, de la mémoire du navigateur ou de données déjà copiées.', '',
  'Le formulaire et le bouton de saisie manuelle sont supprimés pour les lieux, y compris lorsque la caméra est refusée/absente. Le secours de carte agent reste distinct ; les champs de réponses, matricules, codes M11 et Checkmate sont inchangés. Navigation inférieure inchangée. Les callbacks d’un ancien scanner sont ignorés, et une caméra accordée après fermeture de la fenêtre est arrêtée sans ouvrir un lecteur périmé.', '',
  'Limites : le serveur OPAQUE_V1 n’est pas activé par cette passe et aucun jeu réel n’est installé. Les anciennes sessions restent compatibles avec les QR sans preuve ; supprimer le champ seul n’y constitue pas un contrôle anti-triche serveur. Un vrai QR photographié/partagé reste utilisable. Les tests de transport/parser et vrais points d’entrée client utilisent VM/DOM/API/caméra simulés, pas une caméra physique, Firebase concurrent ni une recette globale. Les contrôles serveur précédents sont relancés sans modification.', '',
  'Références consultées le 3 octobre 2026 : MDN URI Fragment (non envoyé lors de la requête HTTP initiale), History.replaceState (suppression sans navigation) et MediaDevices.getUserMedia (promesse/autorisation caméra) : https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Fragment ; https://developer.mozilla.org/en-US/docs/Web/API/History/replaceState ; https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia. Ce sont des références API, pas une preuve de recette sur téléphone.', '',
  'Aucun changement de functions/, firestore.rules, QR imprimés, données maîtres ou configuration Firebase. Aucune fusion, migration, activation OPAQUE_V1 ni opération Firebase. Prochaine passe : 08b3, écran organisateur de préparation/installation et rendu des QR à subdiviser si nécessaire. Conserver les autres chantiers ouverts (prorata, droits inter-agences, double activation M11, cas isolés et indices finaux). Ne pas reprendre 01–08b2.', ''
].join('\n');
fs.writeFileSync('public/app.js', app);
fs.writeFileSync('public/index.html', html);
fs.writeFileSync('tests/scan-routing-ui.test.mjs', tests);
fs.writeFileSync('docs/LOTS_IMPLEMENTATION.md', docs);
console.log('LOT08B2_INTEGRATED: full proof transport and camera-only location scanner; backend unchanged');
