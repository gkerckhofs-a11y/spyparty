import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const functionsPath = path.join(root, 'functions', 'index.js');
const appPath = path.join(root, 'public', 'app.js');
const toolDir = path.dirname(new URL(import.meta.url).pathname);
const backendSnippetPath = path.join(toolDir, 'build08-backend-snippet.js');
const clientSnippetPath = path.join(toolDir, 'build08-client-snippet.js');

function fail(message) {
  console.error(`\n❌ BUILD 0.8 non appliqué : ${message}\n`);
  process.exit(1);
}

for (const file of [functionsPath, appPath, backendSnippetPath, clientSnippetPath]) {
  if (!fs.existsSync(file)) fail(`fichier introuvable : ${file}`);
}

let backend = fs.readFileSync(functionsPath, 'utf8');
let client = fs.readFileSync(appPath, 'utf8');
const backendSnippet = fs.readFileSync(backendSnippetPath, 'utf8');
const clientSnippet = fs.readFileSync(clientSnippetPath, 'utf8');

if (backend.includes('BUILD 0.8 RANDOM ROUTES BEGIN') || client.includes('BUILD 0.8 DIRECT QR + ROUTE UI BEGIN')) {
  console.log('ℹ️ BUILD 0.8 semble déjà présent. Aucun doublon ajouté.');
  process.exit(0);
}

const requiredBackendAnchors = [
  'exports.createSession = onCall(async request => {',
  'exports.acceptMission = onCall(async request => {',
  'exports.scanLocation = onCall(async request => {',
  'requireOrganizer',
  'requireAuth',
  'normalizeToken',
  'FieldValue'
];
for (const anchor of requiredBackendAnchors) {
  if (!backend.includes(anchor)) {
    fail(`ancre backend absente : ${anchor}. Le patch refuse de deviner la structure du moteur.`);
  }
}

if (!client.includes('createSession') || !client.includes('SPY_AGENT_TOKEN') || !client.includes('call(')) {
  fail('les ancres attendues du client Firebase ne sont pas présentes. Le patch refuse de modifier public/app.js à l’aveugle.');
}

// 1) Protection serveur : une mission personnelle non attribuée ne peut pas être acceptée.
const acceptStart = backend.indexOf('exports.acceptMission = onCall(async request => {');
if (acceptStart < 0) fail('acceptMission introuvable.');
const acceptWindowEnd = Math.min(backend.length, acceptStart + 2200);
const acceptWindow = backend.slice(acceptStart, acceptWindowEnd);
const authInWindow = acceptWindow.indexOf('requireAuth(request);');
if (authInWindow < 0) {
  fail('requireAuth(request) introuvable au début de acceptMission.');
}
const authAbsoluteEnd = acceptStart + authInWindow + 'requireAuth(request);'.length;
const routeGuard = `\n\n  // BUILD 0.8 — filtre le parcours personnel sans toucher aux missions collectives.\n  const missionId08 = normalizeMission08_(request.data && request.data.missionId);\n  const token08 = normalizeToken(request.data && request.data.token);\n  await assertMissionRoute08_(request, token08, missionId08);`;
backend = backend.slice(0, authAbsoluteEnd) + routeGuard + backend.slice(authAbsoluteEnd);

// 2) Ajout du moteur de répartition + callables 0.8.
backend += backendSnippet;

// 3) Champ organisateur : 0 à 10 missions aléatoires personnelles.
const countInputRegex = /(<input[^>]*\bid=["']count["'][^>]*>)/;
if (!countInputRegex.test(client)) {
  fail('champ organisateur id="count" introuvable.');
}
const randomField = `$1\n            <div id="randomRouteSettings08" style="margin-top:12px">\n              <label for="randomMissionCount08" class="muted" style="display:block;margin-bottom:6px">Missions personnelles aléatoires par joueur (0 à 10)</label>\n              <input id="randomMissionCount08" class="input" type="number" min="0" max="10" value="6">\n              <p class="muted" style="margin:6px 0 0">M01 reste l’ouverture, M12 Operation Checkmate reste le final. Les missions collectives ne sont jamais tirées au sort.</p>\n            </div>`;
client = client.replace(countInputRegex, randomField);

// 4) Après création de session, le serveur génère immédiatement les parcours.
const createCallRegex = /(\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*await\s+call\(["']createSession["']\)\(\{[\s\S]{0,1200}?\}\);)/;
const createMatch = client.match(createCallRegex);
if (!createMatch) {
  fail('appel await call("createSession")({...}) introuvable dans le dashboard.');
}
const routeAssignment = `${createMatch[1]}\n\n      const randomMissionCount08 = Math.max(0, Math.min(10, Math.floor(Number(document.getElementById("randomMissionCount08").value) || 0)));\n      const routePlan08 = await call("assignRandomMissionRoutes08")({ randomMissionCount: randomMissionCount08 });\n      window.__SPY_ORG_ROUTE_PLAN_08 = routePlan08 && routePlan08.data ? routePlan08.data : null;`;
client = client.replace(createCallRegex, routeAssignment);

// 5) Gestion directe des QR ?loc=... + panneau "Mon parcours".
client += clientSnippet;

fs.writeFileSync(functionsPath, backend, 'utf8');
fs.writeFileSync(appPath, client, 'utf8');

console.log('✅ BUILD 0.8 appliqué aux sources locales.');
console.log('   - routes personnelles équilibrées M03–M09 + M13–M15');
console.log('   - M01 fixe en ouverture / M12 Operation Checkmate fixe en final');
console.log('   - M02/M10/M11/M12 exclues du tirage');
console.log('   - paramètre organisateur 0–10');
console.log('   - QR terrain : https://spy-party-b48ad.web.app/?loc=TOKEN_LIEU');
