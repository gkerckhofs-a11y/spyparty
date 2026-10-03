import fs from 'node:fs';
import crypto from 'node:crypto';
const read = f => fs.readFileSync(f,'utf8');
function check(s,expected){const b=Buffer.from(s);if(crypto.createHash('sha1').update(Buffer.from(`blob ${b.length}\0`)).update(b).digest('hex')!==expected)throw new Error('Unexpected base: no blind patch');}
function once(s,a,b){if(s.split(a).length!==2)throw new Error('Expected one anchor: '+a.slice(0,100));return s.replace(a,b);}
let source=read('functions/index.js');check(source,'5b2259660a3f45f14c0e6d80685c3244984b72d5');
source=once(source,'const registration = require("./lib/registration");','const registration = require("./lib/registration");\nconst scanSupport = require("./lib/scan-routing");');
const start=source.indexOf('exports.scanLocation = onCall('),end=source.indexOf('exports.submitMissionAnswer =',start);
if(start<0||end<=start)throw new Error('Missing scan handler boundaries');
let scan=source.slice(start,end);
scan=once(scan,'  const location = { id: locationId, ...locationSnap.data() };',`  const location = { id: locationId, ...locationSnap.data() };
  const selectedMissionId = await scanRouting.resolve(request);
  const routeAllows = id => selectedMissionId === null || selectedMissionId === id;`);
scan=once(scan,'    type: "LOCATION_SCAN",','    type: "LOCATION_SCAN",\n    ...(selectedMissionId ? { missionId: selectedMissionId } : {}),');
scan=once(scan,'const race = await processQrRaceScan(sessionId, playerId, locationId);',
 'const race = routeAllows("M13") ? await processQrRaceScan(sessionId, playerId, locationId, selectedMissionId || "") : null;');
function gateCall(text,name,id){
 const rx=new RegExp('await '+name+'\\([\\s\\S]*?\\);','g');
 if([...text.matchAll(rx)].length!==1)throw new Error('Missing unique processor '+name);
 return text.replace(rx,m=>`routeAllows("${id}") ? ${m.slice(0,-1)} : null;`);
}
for(const [fn,id] of [['processTriangulationScan','M15'],['processRendezvousScan','M10'],['processFlashScan','M11'],['processEyesOnlyTelegramScan','M04'],['processSequenceScan','M05']]) scan=gateCall(scan,fn,id);
for(const id of ['M04','M06','M03'])scan=once(scan,`if (normalized.missions.${id}.status === "ACTIVE"`,
 `if (routeAllows("${id}") && normalized.missions.${id}.status === "ACTIVE"`);
scan=once(scan,'  if (personalOperation) {\n    return { ok: true, location, operation: personalOperation };\n  }',`  if (personalOperation) {
    return { ok: true, location, operation: personalOperation };
  }
  if (selectedMissionId) {
    throw new HttpsError("failed-precondition", "La mission choisie a changé ou n'accepte pas ce point. Aucun autre parcours n'a été sélectionné. Revenez à votre terminal.");
  }`);
// The obsolete on-site-code sentence must not reappear after a successful M11 scan.
scan=once(scan,'"Repérez maintenant le code de transmission présent sur ce poste et encodez-le dans votre terminal."',
 '"Consultez vos Alertes : transmettez le code reçu à son destinataire et retrouvez le collègue qui détient le vôtre."');
source=source.slice(0,start)+scan+source.slice(end);
source=once(source,'async function processQrRaceScan(sessionId, playerId, locationId) {',
 'async function processQrRaceScan(sessionId, playerId, locationId, expectedMissionId = "") {');
// Check the same mission again in the race transaction; never switch to the next personal mission.
const rs=source.indexOf('async function processQrRaceScan('),re=source.indexOf('async function processEyesOnlyTelegramScan(',rs);
let race=source.slice(rs,re);
race=once(race,'    const missionId = normalized.activeMissionIds[0] || "";',`    const missionId = normalized.activeMissionIds[0] || "";
    if (expectedMissionId && missionId !== expectedMissionId) {
      throw new HttpsError("failed-precondition", "Votre mission personnelle a changé pendant le scan. Revenez au terminal.");
    }`);
source=source.slice(0,rs)+race+source.slice(re);
source+=`

// Lot 07: a place is not a mission. No write is performed by this chooser API.
const scanRouting = scanSupport.createScanRouting({ db, HttpsError, getMissions: () => MISSION, normalizePlayerMissions });
exports.getScanMissionChoices = onCall(async request => {
  await refreshMissionConfig();
  return scanRouting.choices(request);
});
`;
let app=read('public/app.js');check(app,'42e60246aa676bf8c48dea94bab1e7dd00d6934c');
app=once(app,'function closeQrScanner() {','let qrScanGeneration = 0;\nlet locationScanPending = false;\nlet locationRenderGeneration = 0;\nfunction closeQrScanner() {\n  qrScanGeneration++;');
const ps=app.indexOf('async function processScannedLocation('),pe=app.indexOf('async function openQrScanner(',ps);
if(ps<0||pe<=ps)throw new Error('Missing processScannedLocation');
app=app.slice(0,ps)+`async function processScannedLocation(locationId, scanContext = null) {
  if (locationScanPending || !currentPlayer || !currentPlayerSessionId || !currentPlayerId) return;
  if (scanContext && (scanContext.generation !== qrScanGeneration ||
      scanContext.sessionId !== currentPlayerSessionId || scanContext.playerId !== currentPlayerId)) return;
  const sessionId = currentPlayerSessionId, playerId = currentPlayerId, player = currentPlayer;
  const missionId = scanContext?.missionId || "";
  locationScanPending = true;
  closeQrScanner();
  stopPlayerListeners();
  try { await renderLocation(sessionId, playerId, player, locationId, missionId); }
  finally { locationScanPending = false; }
}

`+app.slice(pe);
const os=app.indexOf('async function openQrScanner('),oe=app.indexOf('async function runOrganizer(',os);
let open=app.slice(os,oe);
open=once(open,'  closeQrScanner();',`  closeQrScanner();
  const scanContext = Object.freeze({ generation: qrScanGeneration,
    sessionId: currentPlayerSessionId, playerId: currentPlayerId, missionId: contextMissionId });`);
if(open.split('processScannedLocation(loc)').length!==3)throw new Error('Expected manual and camera entry points');
open=open.replaceAll('processScannedLocation(loc)','processScannedLocation(loc, scanContext)');
app=app.slice(0,os)+open+app.slice(oe);
const ls=app.indexOf('async function renderLocation('),le=app.indexOf('function renderOperationScreen(',ls);
if(ls<0||le<=ls)throw new Error('Missing renderLocation');
app=app.slice(0,ls)+`async function renderLocation(sessionId, playerId, player, locationId, selectedMissionId = "") {
  const generation = ++locationRenderGeneration;
  currentPlayer = player;
  currentPlayerSessionId = sessionId;
  currentPlayerId = playerId;
  stopPlayerListeners();
  applyPlayerVisuals(player);
  renderLoading(selectedMissionId ? \`Validation du point \${locationId} pour \${selectedMissionId}…\` : "Choix de la mission…");
  try {
    if (!selectedMissionId) {
      const response = await call("getScanMissionChoices")({ sessionId, playerId, locationId });
      if (generation !== locationRenderGeneration) return;
      const data = response.data || {};
      if (data.sessionId !== sessionId || data.playerId !== playerId || data.locationId !== locationId || !Array.isArray(data.choices)) throw new Error("Choix de mission non confirmé. Revenez au terminal.");
      SpyScanRouting.showChoices({ host: app, locationId, choices: data.choices,
        returnUrl: playerTerminalUrl(activeAgentToken, "missions"), errorText,
        onSelect: missionId => generation === locationRenderGeneration
          ? renderLocation(sessionId, playerId, player, locationId, missionId) : undefined });
      return;
    }
    const result = await call("scanLocation")({ sessionId, playerId, locationId, missionId: selectedMissionId });
    if (generation !== locationRenderGeneration) return;
    if (result.data?.operation?.missionId !== selectedMissionId) throw new Error("Le serveur n'a pas confirmé la mission choisie. Revenez au terminal.");
    renderOperationScreen(sessionId, playerId, player, result.data.location || { id: locationId }, result.data.operation);
  } catch (error) {
    if (generation === locationRenderGeneration) renderPlayerError(errorText(error));
  }
}

`+app.slice(le);
// Retire only the obsolete independent automatic validator, not the modern QR entry.
const ds=app.indexOf('async function handleDirectLocation08_() {'),de=app.indexOf('window.addEventListener("load",',ds);
if(ds<0||de<=ds)throw new Error('Missing deprecated direct QR handler');
app=app.slice(0,ds)+`async function handleDirectLocation08_() {
  // runPlayer -> renderLocation handles this QR once, with an explicit choice.
  // Never issue a parallel token-only scan from a window load callback.
}

`+app.slice(de);
const html=once(read('public/index.html'),'  <script src="/app.js"></script>','  <script src="/scan-routing.js"></script>\n  <script src="/app.js"></script>');
let tests=read('tests/runtime.test.mjs');
tests=once(tests,"import { registerIntelAvailabilityCases } from './intel-availability-cases.mjs';","import { registerIntelAvailabilityCases } from './intel-availability-cases.mjs';\nimport { registerScanRoutingCases } from './scan-routing-cases.mjs';");
tests=once(tests,"'./lib/intel-availability'].includes(name)","'./lib/intel-availability','./lib/scan-routing'].includes(name)");
tests=once(tests,"test.todo('a personal QR at the active M11 assigned post needs explicit mission routing');",'// Lot 07: selected-mission routing is covered by executable handler tests.');
tests+='\nregisterScanRoutingCases({ test, assert, load, plain });\n';
const docs=read('docs/LOTS_IMPLEMENTATION.md')+[
 '', '', '## Lot 07 — scan affecté à la mission choisie', '',
 'Le bouton de mission transmet son identifiant au serveur avec l’identité capturée à l’ouverture du scanner. Les callbacks d’un ancien scanner et les doubles validations locales sont ignorés. QR ouvert par la caméra habituelle : appel de lecture getScanMissionChoices puis choix explicite, même s’il ne reste qu’une mission. Aucun QR ne fournit lui-même une mission ou une agence à autoriser. Le vieux validateur automatique parallèle de build 0.8 est désactivé ; runPlayer reste l’entrée normale.', '',
 'scanLocation vérifie session RUNNING, propriété/participation et mission scannable disponible avant de journaliser le scan. En EXPLICIT_V1, un identifiant de mission manquant est refusé sans validation. Pour compatibilité seulement, une session historique avec un ancien client sans mission conserve son ancien chemin ; tout client fournissant missionId utilise le routage ciblé. Un scan personnel ne lance pas les processeurs M10/M15/M11, et un scan collectif ne passe pas par les processeurs personnels. Les effets normaux de réussite (mission suivante, ouverture de chaîne) ne sont pas supprimés.', '',
 'M03/M06/M10 vérifient le lieu configuré ; M04 utilise ses postes D03/D10 et conserve son contrôle d’ordre ; M05 conserve l’ordre de Safe Route ; M13 et M15 conservent leurs contrôles des points autorisés et doublons. M11 exige l’affectation du participant et son poste. M12 et les missions de contacts/renseignements ne sont pas des missions de scan de lieu. Une mission verrouillée/terminée/désactivée ou une requête devenue obsolète n’entraîne aucune sélection automatique d’une autre mission.', '',
 'Le nouvel endpoint de choix est une transaction en lecture seule, renvoyant seulement identifiant, nom et portée des missions du joueur. Aucun changement de chrono, score, mission, log ou réseau de renseignements à son ouverture. Les instructions M11 sur le scan renvoient vers les Alertes et l’échange des codes, pas vers un code affiché sur place.', '',
 'Limites : pas encore de suppression de saisie manuelle ni de jetons opaques pour les lieux (lot 08) ; cette passe n’est pas une preuve de présence physique. Le routage et le choix sont contrôlés, mais l’ensemble du scan n’est pas une transaction globale. Les fonctions de traitement conservent leurs séquences et leurs courses historiques, dont Safe Route et le démarrage des chronos. Une vérification supplémentaire empêche le processeur de course de choisir une mission personnelle différente si son état change. Recette concurrence, caméra et navigateur réel à effectuer séparément. La génération de requête client n’annule pas une requête déjà engagée au serveur.', '',
 'Tests des véritables handlers scanLocation/getScanMissionChoices, processors réels pour les cas personnels, espions pour vérifier l’exclusion des autres processeurs ; tests du client avec DOM/VM simulés. Chiffres réels et résultats CI consignés dans la PR après exécution. Références consultées le 3 octobre 2026 : https://firebase.google.com/docs/functions/callable et https://firebase.google.com/docs/firestore/manage-data/transactions. Les garanties du SDK ne constituent pas une recette du jeu.', '',
 'Aucune fusion dans main, migration, opération Firebase ni modification des QR/règles/données maîtres. EXPLICIT_V1 reste réservé aux tests. Point de reprise : lot 08a, contrôle serveur des QR de lieux ; puis 08b, interface et QR à remplacer. Ne pas reprendre 01–07, ni enchaîner tous les lots.', ''
].join('\n');
for(const [f,c] of Object.entries({'functions/index.js':source,'public/app.js':app,'public/index.html':html,'tests/runtime.test.mjs':tests,'docs/LOTS_IMPLEMENTATION.md':docs}))fs.writeFileSync(f,c);
console.log('LOT07_INTEGRATED: selected scan processors, explicit chooser and removal of duplicate direct validator');
