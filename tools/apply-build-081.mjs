import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const backendPath = path.join(root, 'functions', 'index.js');
const clientPath = path.join(root, 'public', 'app.js');
const masterPath = path.join(root, 'data', 'master.seed.json');

function fail(msg) {
  console.error(`\n❌ BUILD 0.8.1 non appliqué : ${msg}\n`);
  process.exit(1);
}
function replaceOnce(text, from, to, label) {
  const count = text.split(from).length - 1;
  if (count !== 1) fail(`${label}: attendu 1 occurrence, trouvé ${count}.`);
  return text.replace(from, to);
}
function replaceRegexOnce(text, regex, to, label) {
  const matches = [...text.matchAll(new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : regex.flags + 'g'))];
  if (matches.length !== 1) fail(`${label}: attendu 1 match, trouvé ${matches.length}.`);
  return text.replace(regex, to);
}

for (const file of [backendPath, clientPath]) {
  if (!fs.existsSync(file)) fail(`fichier introuvable : ${file}`);
}

let backend = fs.readFileSync(backendPath, 'utf8');
let client = fs.readFileSync(clientPath, 'utf8');

if (!backend.includes('// === BUILD 0.8 RANDOM ROUTES BEGIN ===') || !backend.includes('// === BUILD 0.8 RANDOM ROUTES END ===')) {
  fail('bloc backend BUILD 0.8 introuvable. Applique d’abord la 0.8.');
}
if (!client.includes('// === BUILD 0.8 DIRECT QR + ROUTE UI BEGIN ===') || !client.includes('// === BUILD 0.8 DIRECT QR + ROUTE UI END ===')) {
  fail('bloc client BUILD 0.8 introuvable. Applique d’abord la 0.8.');
}
if (backend.includes('RANDOM_ROUTE_BUILD_08 = "0.8.1"') && client.includes('SPY_BUILD_08 = "0.8.1"')) {
  console.log('ℹ️ BUILD 0.8.1 déjà présent. Aucun doublon ajouté.');
  process.exit(0);
}

// BACKEND — parcours personnel : M01 fixe, puis missions personnelles ordinaires.
backend = replaceOnce(backend,
  'const RANDOM_ROUTE_BUILD_08 = "0.8";',
  'const RANDOM_ROUTE_BUILD_08 = "0.8.1";',
  'version backend');
backend = replaceOnce(backend,
  '  "M03", "M04", "M05", "M06", "M07", "M08", "M09", "M13", "M14", "M15"',
  '  "M03", "M04", "M05", "M06", "M07", "M08", "M09"',
  'pool random');
backend = replaceOnce(backend,
  'const RANDOM_ROUTE_FIXED_LAST_08 = "M12";',
  'const RANDOM_ROUTE_FINAL_STATE_081 = Object.freeze({\n  code: "PERSONAL_DOSSIER_CLOSED",\n  title: "Dossier personnel clos.",\n  message: "Votre agence a encore besoin de vous."\n});',
  'final personnel');
backend = replaceOnce(backend,
  '      missionRoute: [RANDOM_ROUTE_FIXED_FIRST_08, ...randomOrder, RANDOM_ROUTE_FIXED_LAST_08]',
  '      missionRoute: [RANDOM_ROUTE_FIXED_FIRST_08, ...randomOrder]',
  'route sans M12');
backend = replaceOnce(backend,
  '    normalizedMission === RANDOM_ROUTE_FIXED_FIRST_08 ||\n    normalizedMission === RANDOM_ROUTE_FIXED_LAST_08',
  '    normalizedMission === RANDOM_ROUTE_FIXED_FIRST_08',
  'garde-fou final');
backend = replaceOnce(backend,
  '    fixedLastMission08: RANDOM_ROUTE_FIXED_LAST_08,',
  '    personalFinalState081: RANDOM_ROUTE_FINAL_STATE_081,',
  'settings final');
backend = replaceOnce(backend,
  '    route\n  };',
  '    route,\n    finalState: RANDOM_ROUTE_FINAL_STATE_081\n  };',
  'API route final state');

// CLIENT — 0..7 missions ordinaires, final personnel séparé des missions collectives.
client = replaceOnce(client,
  'const SPY_BUILD_08 = "0.8";',
  'const SPY_BUILD_08 = "0.8.1";',
  'version client');
client = client.replace('M13: "Course Express",\n    M14: "Triangulation",\n    M15: "Infiltration"',
                        'M13: "Mission adaptative",\n    M14: "Mission adaptative",\n    M15: "Mission adaptative"');
client = replaceOnce(client,
  '<p>${Number(routeData.randomMissionCount || 0)} mission(s) personnelle(s) aléatoire(s), entre l\'ouverture et le final.</p>\n    <ol>${routeData.route.map(id => `<li><strong>${id}</strong> — ${missionLabel08_(id)}</li>`).join("")}</ol>',
  '<p>M01 est toujours l\'ouverture, puis ${Number(routeData.randomMissionCount || 0)} mission(s) personnelle(s) aléatoire(s).</p>\n    <ol>${routeData.route.map(id => `<li><strong>${id}</strong> — ${missionLabel08_(id)}</li>`).join("")}</ol>\n    <div class="r08-final"><strong>${routeData.finalState?.title || "Dossier personnel clos."}</strong><br>${routeData.finalState?.message || "Votre agence a encore besoin de vous."}</div>',
  'panneau parcours');
client = client.replace(/Missions personnelles aléatoires par joueur \(0 à 10\)/g,
                        'Missions personnelles aléatoires par joueur (0 à 7)');
client = client.replace(/max="10" value="6"/g, 'max="7" value="6"');
client = client.replace('M01 reste l’ouverture, M12 Operation Checkmate reste le final. Les missions collectives ne sont jamais tirées au sort.',
                        'M01 reste toujours la première mission. Les missions collectives restent hors du tirage. Le dossier personnel se termine par « Dossier personnel clos. Votre agence a encore besoin de vous. »');
client = client.replace(/Math\.min\(10,/g, 'Math.min(7,');

// Style du statut final dans le panneau de parcours.
client = replaceOnce(client,
  '#spyRoute08Panel .r08-eyebrow{font-size:11px;text-transform:uppercase;letter-spacing:.12em;opacity:.7}',
  '#spyRoute08Panel .r08-eyebrow{font-size:11px;text-transform:uppercase;letter-spacing:.12em;opacity:.7}\n    #spyRoute08Panel .r08-final{margin-top:14px;padding:12px;border:1px solid rgba(255,255,255,.14);border-radius:12px;background:rgba(255,255,255,.06)}',
  'style final');

// M01 = 3 collègues dans le master local quand le schéma permet de l'identifier.
let masterUpdated = false;
if (fs.existsSync(masterPath)) {
  const data = JSON.parse(fs.readFileSync(masterPath, 'utf8'));
  const missions = Array.isArray(data.missions) ? data.missions : Array.isArray(data.MISSIONS) ? data.MISSIONS : [];
  const m01 = missions.find(m => String(m.missionId ?? m.mission_id ?? m.id ?? '').trim().toUpperCase() === 'M01');
  if (m01) {
    const targetKeys = ['target1', 'target_1', 'requiredContacts', 'required_contacts'];
    const existing = targetKeys.filter(k => Object.prototype.hasOwnProperty.call(m01, k));
    if (existing.length) {
      existing.forEach(k => { m01[k] = 3; });
      const instructionKeys = ['playerInstruction', 'player_instruction', 'instruction'];
      instructionKeys.filter(k => Object.prototype.hasOwnProperty.call(m01, k)).forEach(k => {
        m01[k] = 'Retrouvez 3 collègues de votre agence.';
      });
      fs.writeFileSync(masterPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
      masterUpdated = true;
    }
  }
}

fs.writeFileSync(backendPath, backend, 'utf8');
fs.writeFileSync(clientPath, client, 'utf8');

console.log('✅ BUILD 0.8.1 appliqué aux sources locales.');
console.log('   - M01 reste toujours la première mission');
console.log('   - pool random : M03–M09 uniquement');
console.log('   - M13–M15 restent hors du tirage aléatoire');
console.log('   - M12 reste collective et hors du parcours personnel');
console.log('   - état final personnel : « Dossier personnel clos. Votre agence a encore besoin de vous. »');
console.log(`   - master M01 à 3 collègues : ${masterUpdated ? 'mis à jour' : 'non modifié automatiquement (schéma non reconnu)'}`);
console.log('   - QR terrain Firebase conservés : https://spy-party-b48ad.web.app/?loc=TOKEN_LIEU');
