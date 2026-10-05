import fs from 'node:fs';
import crypto from 'node:crypto';
const read = f => fs.readFileSync(f, 'utf8');
function once(text, from, to) { if (text.split(from).length !== 2) throw new Error('Expected one anchor: ' + from.slice(0,100)); return text.replace(from,to); }
function verified(text, expected) { const b=Buffer.from(text); if(crypto.createHash('sha1').update(Buffer.from(`blob ${b.length}\0`)).update(b).digest('hex')!==expected)throw new Error('Base changed, refusing blind integration'); }
let server=read('functions/index.js'); verified(server,'71fbdb0cae376743199257ba60d48f7f4a841533');
server=once(server,'async function ensurePersonalTimedMissionStarted(sessionId, playerId) {',
 `async function ensurePersonalTimedMissionStarted(sessionId, playerId) {
  // Assigned destinations and their first timer are persisted in one transaction.
  if (await courseExpressDestinations.activate(sessionId, playerId)) return null;`);
server=once(server,'    const required = Math.max(1, Number(mission.requiredScans || 2));\n    missions[missionId] = {',
 `    if (missionId === "M13" && row.destinationMode === "ASSIGNED_PAIR_V1") {
      missions[missionId] = {
        ...row, scannedLocations: scans, requiredScans: 2,
        durationMinutes: row.durationMinutes ?? Math.max(1, Number(mission.durationMinutes || 5)),
        progressValue: \`\\${Math.min(scans.length, 2)}/2\`
      };
      continue;
    }
    const required = Math.max(1, Number(mission.requiredScans || 2));
    missions[missionId] = {`);
server=once(server,'  Object.assign(registrationFields.session, await locationProof.creationFields(request.data || {}));',
 `  Object.assign(registrationFields.session, await locationProof.creationFields(request.data || {}));
  Object.assign(registrationFields.session, await courseExpressDestinations.creationFields(registrationFields.session, request.data || {}));`);
const first=server.indexOf('  if (race && race.handled) {'), last=server.indexOf('  const triangulation =',first);
if(first<0||last<=first)throw new Error('Missing race response bounds');
let result=server.slice(first,last);
result=once(result,'    const raceMission = MISSION[race.missionId];',
 `    const raceMission = MISSION[race.missionId];
    const assignedReminder = Array.isArray(race.destinations)
      ? "Destinations restantes : " + race.destinations.filter(row => !(race.scans || []).includes(row.locationId))
          .map(row => \`\\${row.name} — \\${row.locationId}\`).join(" ; ") + ". L'ordre est libre."
      : "";`);
result=once(result,'instruction: "Trouvez un autre QR de terrain avant la fin du compte à rebours."','instruction: assignedReminder || "Trouvez un autre QR de terrain avant la fin du compte à rebours."');
result=once(result,'instruction: "Vous devez trouver un point différent."','instruction: assignedReminder || "Vous devez trouver un point différent."');
result=once(result,': `${race.required - race.count} QR distinct${race.required - race.count > 1 ? "s" : ""} encore à trouver.`',
 ': assignedReminder || `${race.required - race.count} QR distinct${race.required - race.count > 1 ? "s" : ""} encore à trouver.`');
server=server.slice(0,first)+result+server.slice(last);
server+=`

// New gameplay phase 1: assigned places, no protocol penalty or new final yet.
const courseExpressDestinations = require("./lib/course-express-destinations").createCourseExpressDestinations({
  db, Timestamp, HttpsError, normalizePlayerMissions, getMission: () => MISSION.M13, gameElapsedMs
});
`;
let award=read('functions/lib/course-express-award.js');
award=once(award,'const ID = "M13";','const ID = "M13";\nconst Destinations = require("./course-express-destinations");');
award=once(award,'      const normalized = normalizePlayerMissions(player), state = normalized.missions.M13 || {};',
 `      let pair = null;
      try {
        const pool = Destinations.policy(session);
        if (pool) pair = Destinations.assignment(raw, pool);
        else if (Object.hasOwn(raw, "destinationMode") || Object.hasOwn(raw, "destinations")) throw new Error("Mixed modes");
        if (pair && scans.some(id => !pair.some(row => row.locationId === id))) throw new Error("Foreign visit");
      } catch (_) { fail("Vos deux destinations Course Express ne sont pas disponibles ou sont incohérentes. Revenez au terminal, puis contactez l'organisateur si nécessaire. Aucun QR de remplacement accepté."); }
      const normalized = normalizePlayerMissions(player), state = normalized.missions.M13 || {};`);
award=once(award,'        const r = receiptSnap.data(); checkReceipt(r, sessionId, playerId, player.agencyId);',
 `        const r = receiptSnap.data(); checkReceipt(r, sessionId, playerId, player.agencyId);
        if (pair && (r.destinationMode !== Destinations.MODE || JSON.stringify(r.destinations) !== JSON.stringify(pair))) fail("Destinations du reçu incohérentes. Aucun second gain.");`);
award=once(award,'          remainingMs: r.remainingMsAtAward, points: r.personalPoints, agencyPoints: r.agencyPoints, award: r };',
 '          remainingMs: r.remainingMsAtAward, points: r.personalPoints, agencyPoints: r.agencyPoints, award: r, ...(pair ? { destinations: pair } : {}) };');
award=once(award,'      const required = mission.requiredScans ?? 2, allowed = mission.allowedLocations ?? [];',
 '      const required = pair ? 2 : mission.requiredScans ?? 2, allowed = pair ? pair.map(row => row.locationId) : mission.allowedLocations ?? [];\n      const ordered = pair ? false : mission.ordered === true;');
award=once(award,'      if (unstarted && (scans.length || raw.startedAt))',
 '      if (pair && unstarted) fail("Revenez au terminal pour activer vos destinations et leur chrono. Aucun départ sur un QR choisi au hasard.");\n      if (unstarted && (scans.length || raw.startedAt))');
award=once(award,'      const result = { handled: true, missionId: ID, count: scans.length, required, remainingMs };',
 '      const result = { handled: true, missionId: ID, count: scans.length, required, remainingMs, ...(pair ? { destinations: pair, scans } : {}) };');
award=once(award,'else if (mission.ordered === true && allowed.length && allowed[scans.length] !== locationId)',
 'else if (ordered && allowed.length && allowed[scans.length] !== locationId)');
award=once(award,'locationId, scannedLocations: updatedScans, requiredScans: required, allowedLocations: allowed, ordered: mission.ordered === true,',
 'locationId, scannedLocations: updatedScans, requiredScans: required, allowedLocations: allowed, ordered,\n        ...(pair ? { destinationMode: Destinations.MODE, destinations: pair } : {}),');
let creation=read('functions/lib/session-creation.js'); verified(creation,'cccf1ac2ef1a9d4c93b84649bb2061dcfea13f0c');
creation=once(creation,'    const own = name => Object.hasOwn(data, name);',
 `    const own = name => Object.hasOwn(data, name);
    if (own("courseExpressMode") && (meta.mode === "LEGACY" || data.courseExpressMode !== "ASSIGNED_PAIR_V1")) fail("invalid-argument", "Mode Course Express invalide pour cette nouvelle partie.");`);
// Absence stays absent in the hash: preserve already recorded older requests.
creation=once(creation,'      locationQrMode: data.locationQrMode ?? null, locationQrSetId: data.locationQrSetId ?? null });',
 '      locationQrMode: data.locationQrMode ?? null, locationQrSetId: data.locationQrSetId ?? null,\n      ...(own("courseExpressMode") ? { courseExpressMode: data.courseExpressMode } : {}) });');
creation=once(creation,'          if (!paths.has(sessionRef.path) || !paths.has(runtimeRef.path))',
 `          if (request.data.courseExpressMode !== undefined) {
            const planned = writes.find(row => row.ref.path === sessionRef.path)?.data;
            if (planned?.courseExpressMode !== "ASSIGNED_PAIR_V1" || !Array.isArray(planned.courseExpressPool)) fail("failed-precondition", "Destinations de session absentes.");
            const locations = await tx.get(db.collection("locations"));
            const names = new Map(locations.docs.filter(doc => doc.data().enabled !== false).map(doc => [doc.id, doc.data().name]));
            if (planned.courseExpressPool.length < 2 || planned.courseExpressPool.some(row => names.get(row.locationId) !== row.name)) fail("failed-precondition", "Les lieux ont changé pendant la préparation. Actualisez sans créer une partie partielle.");
          }
          if (!paths.has(sessionRef.path) || !paths.has(runtimeRef.path))`);
creation=once(creation,'            mode: context.meta.mode, locationQrSetId: request.data.locationQrSetId || null',
 '            mode: context.meta.mode, locationQrSetId: request.data.locationQrSetId || null,\n            ...(request.data.courseExpressMode !== undefined ? { courseExpressMode: request.data.courseExpressMode } : {})');
let app=read('public/app.js');
app=once(app,'    const required = Math.max(1, Number(meta.requiredScans || 2));',
 `    const assigned = missionId === "M13" && (state?.destinationMode === "ASSIGNED_PAIR_V1" || currentSession?.courseExpressMode === "ASSIGNED_PAIR_V1");
    const required = assigned ? 2 : Math.max(1, Number(meta.requiredScans || 2));`);
app=once(app,'      ${scannerButton("SCANNER UN QR DE TERRAIN", missionId)}',
 `      \\${assigned ? SpyCourseDestinations.render(state) : ""}
      \\${!assigned || SpyCourseDestinations.valid(state) ? scannerButton(assigned ? "SCANNER L’UN DE MES DEUX LIEUX" : "SCANNER UN QR DE TERRAIN", missionId) : ""}`);
app=once(app,'        <p class="mission-brief">${esc(meta.instruction || "")}</p>',
 `        <p class="mission-brief">\\${esc(missionId === "M13" && (state.destinationMode === "ASSIGNED_PAIR_V1" || currentSession?.courseExpressMode === "ASSIGNED_PAIR_V1") ? SpyCourseDestinations.brief(state, currentSession) : meta.instruction || "")}</p>`);
let html=read('public/index.html');
html=once(html,'  <script src="/app.js"></script>', '  <script src="/course-express-destinations.js"></script>\n  <script src="/app.js"></script>');
let client=read('public/session-creation.js'); verified(client,'0197114deb02e5b9463c0307f4f050d205be2f33');
client=once(client,'{ participationMode: "EXPLICIT_V1", participantCapacity: max }',
 '{ participationMode: "EXPLICIT_V1", participantCapacity: max, courseExpressMode: "ASSIGNED_PAIR_V1" }');
client=once(client,'Aucun mode d\'une partie existante ne sera modifié.',
 'Course Express en mode de test : deux destinations précises attribuées aléatoirement par agent, dans un ordre libre. Aucun mode d\'une partie existante ne sera modifié.');
client=once(client,'result.creation.locationQrSetId !== (request.locationQrSetId || null) || result.playerCount !== request.playerCount',
 'result.creation.locationQrSetId !== (request.locationQrSetId || null) || result.playerCount !== request.playerCount ||\n            (request.courseExpressMode !== undefined && result.creation.courseExpressMode !== request.courseExpressMode)');
let tests=read('tests/runtime.test.mjs'); verified(tests,'4be5a72b8c19662a20f4d56fbca4e8c686e0181d');
tests=once(tests,"import { registerInfiltrationAwardCases } from './infiltration-award-cases.mjs';",
 "import { registerInfiltrationAwardCases } from './infiltration-award-cases.mjs';\nimport { registerCourseDestinationCases } from './course-destinations-cases.mjs';");
tests=once(tests,"'./lib/infiltration-award'].includes(name)","'./lib/infiltration-award','./lib/course-express-destinations'].includes(name)");
tests+='\nregisterCourseDestinationCases({ test, assert, load, plain });\n';
let cases=read('tests/course-destinations-cases.mjs');cases=once(cases,"'REJOIN',4","'REINSTATE',4");
let uiTests=read('tests/session-creation-ui.test.mjs');
uiTests=once(uiTests,'creation:{mode:data.newSessionRequest.mode,locationQrSetId:data.locationQrSetId||null}',
 'creation:{mode:data.newSessionRequest.mode,locationQrSetId:data.locationQrSetId||null,courseExpressMode:data.courseExpressMode}');
const marker="creation:{mode:'SECURE',locationQrSetId:'test-set'}";
if(uiTests.split(marker).length!==4)throw new Error('Expected three manual successful session responses');
uiTests=uiTests.replaceAll(marker,"creation:{mode:'SECURE',locationQrSetId:'test-set',courseExpressMode:'ASSIGNED_PAIR_V1'}");
uiTests=once(uiTests,"assert.equal(r.data.participationMode,mode==='LEGACY'?undefined:'EXPLICIT_V1');", "assert.equal(r.data.courseExpressMode,mode==='LEGACY'?undefined:'ASSIGNED_PAIR_V1');assert.equal(r.data.participationMode,mode==='LEGACY'?undefined:'EXPLICIT_V1');");
const docs=read('docs/LOTS_IMPLEMENTATION.md')+[
 '', '', '## Nouvelles règles — demande du 5 octobre 2026, livraison par phases', '',
 'Priorité donnée par l’utilisateur avant la finalisation transversale : (1) Course Express doit désigner deux points précis attribués aléatoirement ; (2) rubrique Info collectée pour encoder des phrases secrètes adverses avec tolérance et leur faire perdre des points ; (3) remplacer Checkmate par une lettre remise à chaque agent en fin de missions personnelles, permettant à l’agence de reconstituer le mot de passe et sa récompense finale. Ces nouvelles règles remplacent les travaux prévus sur l’ancien final ; M04 reste sans prorata.', '',
 '**Phase 1 livrée dans le code : Course Express à deux destinations.** Le formulaire des nouvelles sessions EXPLICIT/SECURE transmet courseExpressMode=ASSIGNED_PAIR_V1. Le serveur fige le catalogue nommé admissible à la création et le revérifie avant publication. Le mode historique et les requêtes anciennes sans champ restent inchangés : aucune migration d’une course en cours. La capacité/identité de requête et les protections contre double création sont conservées ; le nouveau mode fait partie de l’empreinte seulement lorsqu’il est demandé, sans casser les anciens reçus.', '',
 'Quand M13 devient active dans une session RUNNING, le serveur tire deux lieux distincts parmi les lieux admissibles encore actifs. Le tirage et le départ du chrono sont stockés ensemble dans la fiche. Les deux destinations restent identiques après rechargement, récupération de carte ou réintégration autorisée ; pas de nouveau tirage pour améliorer sa course. Un retardataire aura son propre tirage à l’activation. Les joueurs peuvent partager la même paire par hasard : aucune exclusivité ou répartition parfaite n’est promise.', '',
 'Interface : les deux noms exacts et leurs identifiants sont affichés, chacun avec son état à rejoindre/validé. Ordre libre pour cette nouvelle règle (distinct de Safe Route). Le rappel de scan nomme les destinations restantes. Tous les autres QR sont refusés pour M13 même s’ils existent dans le parc. Sans paire valide, l’interface n’offre pas un scan au hasard et le serveur refuse ; moins de deux lieux disponibles bloque l’activation sans lancer son chrono. Ni les noms des lieux ni les QR physiques ne sont modifiés.', '',
 'Prorata, compte à rebours, pauses, protection QR et reçu du gain M13 sont conservés. Le nouveau mode impose exactement deux scans admissibles, indépendamment des anciens paramètres requiredScans/ordered/allowedLocations après création. Le reçu garde une copie des deux destinations. Le normalisateur conserve les champs de durée/paire du nouveau mode, et les autres missions restent inchangées. Le catalogue de session n’est pas un secret ; les tokens de QR n’y figurent pas.', '',
 'Limites : activation au moment où le serveur constate M13 active via le helper existant, pas nécessairement à l’instant où le téléphone affiche l’écran. Une destination retirée du terrain/désactivée après attribution ne fait pas tirer une remplaçante automatiquement ; intervention organisateur nécessaire, plutôt que modifier la règle ou redonner du temps. Hors pool nommé de session, aucun tirage improvisé. Les tests rejouent des callbacks mais ne prouvent pas une concurrence réelle Firebase. Écriture et lecture UI testées sous doubles ; pas de téléphone, émulateur ou installation Firebase réelle dans cette passe.', '',
 '**Phase 2 à développer ensuite : Info collectée.** Comparaison serveur des phrases adverses (accents/casse/ponctuation et tolérance paramétrable), pénalité d’agence sans transfert implicite, sans répétitions exploitables. Montant, seuil, nombre d’essais et granularité des phrases à confirmer. Fermer la lecture directe des protocoles adverses avant tout usage réel de la pénalité ; ne jamais envoyer les réponses secrètes dans une liste de validation client. Ce bloc n’est pas codé par la phase 1.', '',
 '**Phase 3 à développer : Checkmate collectif à lettres.** Pas de nouveau final actif dans cette passe. Prévoir longueur du mot de passe, attribution des lettres aux effectifs variables, fin réussie vs abandon des missions, arrivées/départs, validation unique et récompense finale. Le mot complet et les lettres non gagnées doivent rester privés jusqu’aux conditions voulues. Le schéma fixe à quatre indices du Checkmate historique ne doit pas être réintroduit comme solution finale.', '',
 'Références API vérifiées le 5 octobre 2026 : Node.js crypto.randomInt (tirage uniforme sans remise via deux index), https://nodejs.org/api/crypto.html ; Firebase transactions, https://firebase.google.com/docs/firestore/manage-data/transactions (lectures avant écritures, callback rejouable, publication atomique). Références de service, pas preuves de recette sur appareils.', '',
 'Aucun déploiement, fusion dans main, migration, création de partie réelle, règle Firestore, données maîtres ou QR réels modifiés. Point de reprise : terminer cette phase 1 avec les contrôles ciblés et la régression globale, puis seulement phase 2. Résultats réellement lus à consigner dans la PR. Ne pas relancer les précédents micro-lots ou le prorata M04.', ''
].join('\n');
const audit=read('docs/AUDIT_2026-10-03.md')+'\n\n## Nouvelle règle phase 1 — deux destinations fixes pour Course Express\n\nDemande du 5 octobre 2026 : remplacer les scans libres de M13 par deux lieux nommés attribués aléatoirement. Implémentation limitée aux nouvelles sessions du formulaire de test : pool figé à la création, paire/chrono assignés une seule fois, affichage et enforcement serveur. Anciennes sessions et autres missions conservées. Une paire indisponible après attribution ne fait pas l’objet d’un nouveau tirage silencieux. Les protocoles adverses et le final à lettres demandés en parallèle restent les phases 2 et 3, non implémentées ici. La sécurité des règles inter-agences et la recette sur appareils restent ouvertes. Les chiffres de CI seront inscrits dans la PR après exécution ; aucune opération Firebase réelle ou déploiement.\n';
for(const [file,content] of Object.entries({'functions/index.js':server,'functions/lib/course-express-award.js':award,'functions/lib/session-creation.js':creation,
 'public/app.js':app,'public/index.html':html,'public/session-creation.js':client,'tests/runtime.test.mjs':tests,
 'tests/course-destinations-cases.mjs':cases,'tests/session-creation-ui.test.mjs':uiTests,
 'docs/LOTS_IMPLEMENTATION.md':docs,'docs/AUDIT_2026-10-03.md':audit}))fs.writeFileSync(file,content);
console.log('ASSIGNED_COURSE_INTEGRATED: named fixed pair, original reward, no protocol penalty or new Checkmate activated');
