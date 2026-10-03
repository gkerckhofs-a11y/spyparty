import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const backendPath = path.join(root, 'functions', 'index.js');
const clientPath = path.join(root, 'public', 'app.js');
const masterPath = path.join(root, 'data', 'master.seed.json');

function fail(msg) {
  console.error(`\n❌ BUILD 0.8.2 non appliquée : ${msg}\n`);
  process.exit(1);
}

function countOccurrences(text, needle) {
  return text.split(needle).length - 1;
}

function replaceOnce(text, from, to, label) {
  const count = countOccurrences(text, from);
  if (count !== 1) fail(`${label}: attendu 1 occurrence, trouvé ${count}.`);
  return text.replace(from, to);
}

function replaceRegexOnce(text, regex, to, label) {
  const flags = regex.flags.includes('g') ? regex.flags : regex.flags + 'g';
  const matches = [...text.matchAll(new RegExp(regex.source, flags))];
  if (matches.length !== 1) fail(`${label}: attendu 1 match, trouvé ${matches.length}.`);
  return text.replace(regex, to);
}

for (const file of [backendPath, clientPath]) {
  if (!fs.existsSync(file)) fail(`fichier introuvable : ${file}`);
}

let backend = fs.readFileSync(backendPath, 'utf8');
let client = fs.readFileSync(clientPath, 'utf8');

if (!backend.includes('// === BUILD 0.8 RANDOM ROUTES BEGIN ===') || !backend.includes('// === BUILD 0.8 RANDOM ROUTES END ===')) {
  fail('bloc backend BUILD 0.8 introuvable. Applique d’abord la BUILD 0.8.');
}
if (!client.includes('// === BUILD 0.8 DIRECT QR + ROUTE UI BEGIN ===') || !client.includes('// === BUILD 0.8 DIRECT QR + ROUTE UI END ===')) {
  fail('bloc client BUILD 0.8 introuvable. Applique d’abord la BUILD 0.8.');
}

// -----------------------------------------------------------------------------
// 0.8 -> 0.8.1, si nécessaire. La 0.8.2 est cumulative.
// -----------------------------------------------------------------------------

if (backend.includes('const RANDOM_ROUTE_BUILD_08 = "0.8";')) {
  backend = replaceOnce(
    backend,
    'const RANDOM_ROUTE_BUILD_08 = "0.8";',
    'const RANDOM_ROUTE_BUILD_08 = "0.8.1";',
    'upgrade 0.8.1 version backend'
  );
  backend = replaceOnce(
    backend,
    '  "M03", "M04", "M05", "M06", "M07", "M08", "M09", "M13", "M14", "M15"',
    '  "M03", "M04", "M05", "M06", "M07", "M08", "M09"',
    'upgrade 0.8.1 pool random'
  );
  backend = replaceOnce(
    backend,
    'const RANDOM_ROUTE_FIXED_LAST_08 = "M12";',
    'const RANDOM_ROUTE_FINAL_STATE_081 = Object.freeze({\n  code: "PERSONAL_DOSSIER_CLOSED",\n  title: "Dossier personnel clos.",\n  message: "Votre agence a encore besoin de vous."\n});',
    'upgrade 0.8.1 final personnel'
  );
  backend = replaceOnce(
    backend,
    '      missionRoute: [RANDOM_ROUTE_FIXED_FIRST_08, ...randomOrder, RANDOM_ROUTE_FIXED_LAST_08]',
    '      missionRoute: [RANDOM_ROUTE_FIXED_FIRST_08, ...randomOrder]',
    'upgrade 0.8.1 route sans M12'
  );
  backend = replaceOnce(
    backend,
    '    normalizedMission === RANDOM_ROUTE_FIXED_FIRST_08 ||\n    normalizedMission === RANDOM_ROUTE_FIXED_LAST_08',
    '    normalizedMission === RANDOM_ROUTE_FIXED_FIRST_08',
    'upgrade 0.8.1 garde-fou final'
  );
  backend = replaceOnce(
    backend,
    '    fixedLastMission08: RANDOM_ROUTE_FIXED_LAST_08,',
    '    personalFinalState081: RANDOM_ROUTE_FINAL_STATE_081,',
    'upgrade 0.8.1 settings final'
  );
  backend = replaceOnce(
    backend,
    '    route\n  };',
    '    route,\n    finalState: RANDOM_ROUTE_FINAL_STATE_081\n  };',
    'upgrade 0.8.1 API final state'
  );
}

if (client.includes('const SPY_BUILD_08 = "0.8";')) {
  client = replaceOnce(
    client,
    'const SPY_BUILD_08 = "0.8";',
    'const SPY_BUILD_08 = "0.8.1";',
    'upgrade 0.8.1 version client'
  );

  client = client.replace(
    'M13: "Course Express",\n    M14: "Triangulation",\n    M15: "Infiltration"',
    'M13: "Mission adaptative",\n    M14: "Mission adaptative",\n    M15: "Mission adaptative"'
  );

  client = replaceOnce(
    client,
    '<p>${Number(routeData.randomMissionCount || 0)} mission(s) personnelle(s) aléatoire(s), entre l\'ouverture et le final.</p>\n    <ol>${routeData.route.map(id => `<li><strong>${id}</strong> — ${missionLabel08_(id)}</li>`).join("")}</ol>',
    '<p>M01 est toujours l\'ouverture, puis ${Number(routeData.randomMissionCount || 0)} mission(s) personnelle(s) aléatoire(s).</p>\n    <ol>${routeData.route.map(id => `<li><strong>${id}</strong> — ${missionLabel08_(id)}</li>`).join("")}</ol>\n    <div class="r08-final"><strong>${routeData.finalState?.title || "Dossier personnel clos."}</strong><br>${routeData.finalState?.message || "Votre agence a encore besoin de vous."}</div>',
    'upgrade 0.8.1 panneau parcours'
  );

  client = client.replace(/Missions personnelles aléatoires par joueur \(0 à 10\)/g,
                          'Missions personnelles aléatoires par joueur (0 à 7)');
  client = client.replace(/max="10" value="6"/g, 'max="7" value="6"');
  client = client.replace(
    'M01 reste l’ouverture, M12 Operation Checkmate reste le final. Les missions collectives ne sont jamais tirées au sort.',
    'M01 reste toujours la première mission. Les missions collectives restent hors du tirage. Le dossier personnel se termine par « Dossier personnel clos. Votre agence a encore besoin de vous. »'
  );
  client = client.replace(/Math\.min\(10,/g, 'Math.min(7,');

  client = replaceOnce(
    client,
    '#spyRoute08Panel .r08-eyebrow{font-size:11px;text-transform:uppercase;letter-spacing:.12em;opacity:.7}',
    '#spyRoute08Panel .r08-eyebrow{font-size:11px;text-transform:uppercase;letter-spacing:.12em;opacity:.7}\n    #spyRoute08Panel .r08-final{margin-top:14px;padding:12px;border:1px solid rgba(255,255,255,.14);border-radius:12px;background:rgba(255,255,255,.06)}',
    'upgrade 0.8.1 style final'
  );
}

// -----------------------------------------------------------------------------
// M01 = 3 collègues dans le master local lorsque le schéma est reconnaissable.
// -----------------------------------------------------------------------------
let masterUpdated = false;
if (fs.existsSync(masterPath)) {
  try {
    const data = JSON.parse(fs.readFileSync(masterPath, 'utf8'));
    const missions = Array.isArray(data.missions) ? data.missions : Array.isArray(data.MISSIONS) ? data.MISSIONS : [];
    const m01 = missions.find(m => String(m.missionId ?? m.mission_id ?? m.id ?? '').trim().toUpperCase() === 'M01');
    if (m01) {
      const targetKeys = ['target1', 'target_1', 'requiredContacts', 'required_contacts'];
      const existing = targetKeys.filter(k => Object.prototype.hasOwnProperty.call(m01, k));
      if (existing.length) {
        existing.forEach(k => { m01[k] = 3; });
        const instructionKeys = ['playerInstruction', 'player_instruction', 'instruction'];
        instructionKeys
          .filter(k => Object.prototype.hasOwnProperty.call(m01, k))
          .forEach(k => { m01[k] = 'Retrouvez 3 collègues de votre agence.'; });
        fs.writeFileSync(masterPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
        masterUpdated = true;
      }
    }
  } catch (error) {
    fail(`master.seed.json illisible : ${error.message}`);
  }
}

// -----------------------------------------------------------------------------
// 0.8.1 -> 0.8.2 : répartition équilibrée PAR ÉTAPE (carré latin décalé).
// -----------------------------------------------------------------------------
if (backend.includes('const RANDOM_ROUTE_BUILD_08 = "0.8.2";') && client.includes('const SPY_BUILD_08 = "0.8.2";')) {
  console.log('ℹ️ BUILD 0.8.2 déjà présente. Aucun doublon ajouté.');
  console.log(`   - master M01 à 3 collègues : ${masterUpdated ? 'mis à jour' : 'non modifié automatiquement (schéma non reconnu ou déjà géré ailleurs)'}`);
  process.exit(0);
}

if (!backend.includes('const RANDOM_ROUTE_BUILD_08 = "0.8.1";')) {
  fail('version backend attendue 0.8.1 introuvable après la phase cumulative.');
}
if (!client.includes('const SPY_BUILD_08 = "0.8.1";')) {
  fail('version client attendue 0.8.1 introuvable après la phase cumulative.');
}

backend = replaceOnce(
  backend,
  'const RANDOM_ROUTE_BUILD_08 = "0.8.1";',
  'const RANDOM_ROUTE_BUILD_08 = "0.8.2";',
  'version backend 0.8.2'
);

const balancedFunction082 = `function buildBalancedMissionRoutes08_(players, requestedCount, sessionId) {
  const randomMissionCount = clampRandomMissionCount08_(requestedCount);
  const poolSize = RANDOM_ROUTE_POOL_08.length;
  const usage = Object.fromEntries(RANDOM_ROUTE_POOL_08.map(id => [id, 0]));
  const slotUsage = Array.from(
    { length: randomMissionCount },
    () => Object.fromEntries(RANDOM_ROUTE_POOL_08.map(id => [id, 0]))
  );

  const orderedPlayers = players
    .slice()
    .sort((a, b) => {
      const ak = \`${'${String(a.agencyId || "")}:${String(a.agentCode || a.id || "")}'}\`;
      const bk = \`${'${String(b.agencyId || "")}:${String(b.agentCode || b.id || "")}'}\`;
      return ak.localeCompare(bk, undefined, { numeric: true });
    });

  // 0.8.2 : on ne remplit plus les parcours joueur par joueur.
  // On construit une matrice "agents x étapes" : chaque colonne est répartie
  // équitablement entre M03–M09. Tant qu'il y a <= 7 agents, deux agents
  // n'ont donc jamais la même mission au même rang.
  const missionRandom = mulberry3208_(hashString08_(\`${'${sessionId}|missions|route082'}\`));
  const playerRandom = mulberry3208_(hashString08_(\`${'${sessionId}|players|route082'}\`));
  const missionOrder = shuffle08_(RANDOM_ROUTE_POOL_08, missionRandom);
  const playerOrder = shuffle08_(orderedPlayers, playerRandom);

  // 7 est premier : tout pas de 1 à 6 visite les 7 missions sans doublon.
  const step = poolSize > 1
    ? 1 + Math.floor(missionRandom() * (poolSize - 1))
    : 1;

  const rankById = new Map();
  playerOrder.forEach((player, rank) => rankById.set(player.id, rank));

  const routes = orderedPlayers.map((player, fallbackIndex) => {
    const rank = rankById.has(player.id) ? rankById.get(player.id) : fallbackIndex;
    const randomOrder = [];

    for (let slot = 0; slot < randomMissionCount; slot += 1) {
      const missionIndex = (rank + slot * step) % poolSize;
      const pick = missionOrder[missionIndex];
      randomOrder.push(pick);
      usage[pick] += 1;
      slotUsage[slot][pick] += 1;
    }

    return {
      id: player.id,
      ref: player.ref,
      agentCode: player.agentCode || player.id,
      agencyId: player.agencyId || "",
      randomMissionIds: randomOrder,
      missionRoute: [RANDOM_ROUTE_FIXED_FIRST_08, ...randomOrder]
    };
  });

  return { routes, usage, slotUsage, randomMissionCount, missionOrder, step };
}`;

backend = backend.replace(
  /\/\*\*[\s\S]*?Répartition pseudo-aléatoire équilibrée[\s\S]*?\*\//,
  `/**
 * BUILD 0.8.2 — répartition équilibrée PAR ÉTAPE.
 * Chaque rang du parcours répartit M03–M09 de façon uniforme entre les agents.
 * Un même agent ne reçoit pas deux fois la même mission dans son parcours.
 */`
);

backend = replaceRegexOnce(
  backend,
  /function buildBalancedMissionRoutes08_\(players, requestedCount, sessionId\) \{[\s\S]*?\n\}\n\nfunction tokenCandidates08_/,
  `${balancedFunction082}\n\nfunction tokenCandidates08_`,
  'moteur de répartition 0.8.2'
);

backend = replaceOnce(
  backend,
  '    missionDistribution08: plan.usage,\n    routesAssignedAt08: FieldValue.serverTimestamp()',
  '    missionDistribution08: plan.usage,\n    missionSlotDistribution082: plan.slotUsage,\n    routeStep082: plan.step,\n    routesAssignedAt08: FieldValue.serverTimestamp()',
  'diagnostic par étape'
);

backend = replaceOnce(
  backend,
  '    missionCounts: plan.usage,\n    routes: plan.routes.map(route => ({',
  '    missionCounts: plan.usage,\n    slotMissionCounts: plan.slotUsage,\n    routeStep: plan.step,\n    routes: plan.routes.map(route => ({',
  'retour organisateur par étape'
);

client = replaceOnce(
  client,
  'const SPY_BUILD_08 = "0.8.1";',
  'const SPY_BUILD_08 = "0.8.2";',
  'version client 0.8.2'
);

client = replaceOnce(
  client,
  '<p>M01 est toujours l\'ouverture, puis ${Number(routeData.randomMissionCount || 0)} mission(s) personnelle(s) aléatoire(s).</p>',
  '<p>M01 est toujours l\'ouverture. Les étapes suivantes sont réparties entre les agents pour éviter qu\'ils reçoivent la même mission au même rang.</p>',
  'texte panneau 0.8.2'
);

client = client.replace(
  'M01 reste toujours la première mission. Les missions collectives restent hors du tirage. Le dossier personnel se termine par « Dossier personnel clos. Votre agence a encore besoin de vous. »',
  'M01 reste toujours la première mission. Les missions personnelles sont réparties par étape pour disperser les agents. Les missions collectives restent hors du tirage. Le dossier personnel se termine par « Dossier personnel clos. Votre agence a encore besoin de vous. »'
);

client = client.replace('[BUILD 0.8] Parcours indisponible', '[BUILD 0.8.2] Parcours indisponible');

fs.writeFileSync(backendPath, backend, 'utf8');
fs.writeFileSync(clientPath, client, 'utf8');

console.log('✅ BUILD 0.8.2 appliquée aux sources locales.');
console.log('   - cumul 0.8.1 : M01 premier / M03–M09 random / final personnel séparé');
console.log('   - répartition PAR ÉTAPE avec décalage latin déterministe');
console.log('   - <= 7 agents : missions distinctes au même rang');
console.log('   - > 7 agents : répartition de chaque rang équilibrée à ±1');
console.log('   - aucun doublon dans le parcours personnel d’un même agent');
console.log(`   - master M01 à 3 collègues : ${masterUpdated ? 'mis à jour' : 'non modifié automatiquement (schéma non reconnu ou déjà géré ailleurs)'}`);
console.log('   - anciens QR : utiliser legacy-appscript/LEGACY_QR_REDIRECT.gs dans le déploiement Apps Script existant');
