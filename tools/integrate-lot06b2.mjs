import fs from 'node:fs';
import crypto from 'node:crypto';
const read=f=>fs.readFileSync(f,'utf8');
function check(s,expected){const b=Buffer.from(s);if(crypto.createHash('sha1').update(Buffer.from(`blob ${b.length}\0`)).update(b).digest('hex')!==expected)throw new Error('Unexpected base; refusing a blind patch');}
function once(s,a,b){if(s.split(a).length!==2)throw new Error('Expected one anchor: '+a.slice(0,90));return s.replace(a,b);}
let source=read('functions/index.js');check(source,'87d74340023d1bf0980891decdbbd1a2073f28b0');
source=once(source,'const registration = require("./lib/registration");',
 'const registration = require("./lib/registration");\nconst intelSupport = require("./lib/intel-availability");');
const start=source.indexOf('exports.submitIntelMission = onCall('),end=source.indexOf('exports.submitCheckmate =',start);
if(start<0||end<=start)throw new Error('Missing intel submission bounds');
let submit=source.slice(start,end);
submit=once(submit,'  await getActiveSession(sessionId, true);','  await getActiveSession(sessionId, true);\n  await syncIntelAvailability(sessionId);');
source=source.slice(0,start)+submit+source.slice(end);
source=once(source,'  reconcileContacts: sessionId => syncContactDepartureDependencies(sessionId)',
 '  reconcileContacts: sessionId => syncContactDepartureDependencies(sessionId),\n  reconcileIntel: sessionId => syncIntelAvailability(sessionId)');
source+=`

// Lot 06b2: preserve M08/M09 objectives; repair only their available holders.
const intelAvailability = intelSupport.createIntelAvailability({
  db, Timestamp, HttpsError, getMissions: () => MISSION, normalizePlayerMissions, normalizeAnswer
});
async function syncIntelAvailability(sessionId) {
  await refreshMissionConfig();
  return intelAvailability.sync(sessionId);
}
exports.syncIntelAvailabilityOnPlayer = onDocumentWritten({
  document: "sessions/{sessionId}/players/{playerId}", region: "europe-west1"
}, async event => {
  const before = event.data?.before?.exists ? event.data.before.data() : null;
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  if (intelSupport.shouldSync(before, after)) await syncIntelAvailability(event.params.sessionId);
});
exports.syncIntelAvailabilityOnSession = onDocumentWritten({
  document: "sessions/{sessionId}", region: "europe-west1"
}, async event => {
  const before = event.data?.before?.exists ? event.data.before.data() : null;
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  if (after?.participationMode === "EXPLICIT_V1" && after.status === "RUNNING" && before?.status !== "RUNNING") {
    await syncIntelAvailability(event.params.sessionId);
  }
});
`;
let departures=read('functions/lib/departures.js');check(departures,'4020931a790b39bbf3f447c5744a76aa8c27d9b1');
departures=once(departures,'reconcileContacts = async () => {} }) {',
 'reconcileContacts = async () => {}, reconcileIntel = async () => {} }) {');
departures=once(departures,'...(includeContacts ? [reconcileContacts(sessionId)] : [])',
 '...(includeContacts ? [reconcileContacts(sessionId), reconcileIntel(sessionId)] : [])');
departures=once(departures,'    try { await reconcileContacts(sessionId); } catch (_) { return [...new Set([...pending, ...AGENCIES])]; }',
 `    const globalResults = await Promise.allSettled([reconcileContacts(sessionId), reconcileIntel(sessionId)]);
    if (globalResults.some(result => result.status === "rejected")) return [...new Set([...pending, ...AGENCIES])];`);
let app=read('public/app.js');check(app,'2923b7133b0244f183b7088d21d0f924edb69eb0');
app=once(app,'    const holderCount = Number(objective && objective.holderCount || 0);',
 '    const holderCount = Number(objective && objective.holderCount || 0);\n    const waitingForHolder = objective?.availability === "WAITING_FOR_HOLDER";');
app=once(app,'        <strong>${esc(hint)}</strong>',`        <strong>\${esc(hint)}</strong>
        \${waitingForHolder ? '<p class="muted compact-text">Aucun autre détenteur disponible pour le moment. Le Centre réévaluera la situation lors des inscriptions. Contactez l’organisateur ou abandonnez sans points. Si vous connaissez déjà le renseignement, vous pouvez toujours le transmettre.</p>' : ""}`);
let ui=read('public/departures.js');
if(!ui.includes('Full Cell / Flash Transmission / contacts'))throw new Error('Missing reconciliation warning');
ui=ui.replaceAll('Full Cell / Flash Transmission / contacts','Full Cell / Flash Transmission / contacts / renseignements');
let tests=read('tests/runtime.test.mjs');
tests=once(tests,"import { registerContactDepartureCases } from './contact-departure-cases.mjs';",
 "import { registerContactDepartureCases } from './contact-departure-cases.mjs';\nimport { registerIntelAvailabilityCases } from './intel-availability-cases.mjs';");
tests=once(tests,"'./lib/contact-departures'].includes(name)","'./lib/contact-departures','./lib/intel-availability'].includes(name)");
tests=once(tests,'syncContactDepartureDependencies})','syncContactDepartureDependencies,syncIntelAvailability})');
tests+='\nregisterIntelAvailabilityCases({ test, assert, load, plain });\n';
const docs=read('docs/LOTS_IMPLEMENTATION.md')+[
 '', '', '## Lot 06b2 — disponibilité des renseignements M08 / M09', '',
 'Périmètre EXPLICIT_V1 et réseaux adaptatifs The Courier / Loose Lips. Les réponses privées et indices attribués ne changent jamais au départ de leur détenteur. Les objectifs en cours ou à venir de participants ACTIVE sont considérés ; les missions COMPLETE/FAILED/ABANDONED/DISABLED et les cartes non inscrites ne créent pas de nouvelle obligation.', '',
 'Si aucun autre détenteur actif ne permet de poursuivre, le même renseignement est confié à un autre participant actif, distinct des chercheurs et ne possédant pas cet objectif privé. Il est ajouté à confidentialIntel (source M08_NETWORK/M09_NETWORK) et annoncé dans une notification individuelle. Il ne remplace aucun renseignement déjà détenu et ne devient pas un gain de mission. Les joueurs reçoivent uniquement un indice et le nombre de détenteurs autres qu’eux-mêmes, jamais leur identité ni la réponse. Une copie déjà présente évite les nouvelles distributions. Les répétitions conservent les notifications lues ; si le remplaçant part, une réémission distincte est possible.', '',
 'Les départs, arrivées ou changements de statut M08/M09, le top départ/reprise, ainsi que la soumission de réponse réévaluent les détenteurs. Un UID absent ou changé ne modifie pas la participation. La redistribution ne se produit pas avant le top départ, pendant la pause, après clôture ou dans une session archivée. Après reprise, les réconciliations contacts et renseignements sont toutes deux tentées même si l’autre échoue. Le journal de réémission reste sous admin/intelReissueLedger ; aucune réponse dans un événement public.', '',
 'Aucun changement des missions, chronos, scores, documents privateIntelObjectives, renseignements acquis comme récompenses ni des états Checkmate par ce réconciliateur. Les tableaux historiques intelNetwork issus de la création restent historiques ; ils ne sont pas recalculés dans ce lot. Le comptage affiché dans la mission est actualisé dans intelObjectives du joueur. Ce n’est pas un traitement des indices de récompense I101/I102/Checkmate ni du LEGACY initial.', '',
 '**Limite affichée :** si aucun participant ne peut recevoir la réponse sans résoudre son propre objectif (notamment un joueur seul, ou tous les joueurs restants cherchant la même réponse), afficher WAITING_FOR_HOLDER, ne pas inventer une victoire. Une arrivée peut rétablir un porteur. Abandon sans points inchangé. Le champ de réponse reste utilisable : une réponse déjà apprise avant le départ du détenteur reste valide. Les anciennes copies ou connaissances humaines ne sont pas supprimées à distance.', '',
 'Une transaction bornée à 120 fiches relit runtime, session, registre, objectifs privés et journal avant toute écriture. Elle prépare au plus 120 mises à jour de fiches, 240 notifications et un journal (plafond explicite 400 écritures). Les états incohérents font échouer la réconciliation sans mutation partielle ; aucune migration implicite. La contention et le coût de cette lecture globale restent à mesurer sur émulateur / charge réelle. Les tests simulés ne constituent pas une preuve de concurrence réelle.', '',
 'Vérifications : vrais handlers et callbacks avec Firestore simulé, véritable rendu des missions sous VM. Les résultats exacts sont consignés dans la PR après lecture de CI. Les risques des requêtes déjà en vol du handler historique submitIntelMission et son ancienne récompense restent à tester en concurrence ; ce lot ne refond pas son atomicité ni le prorata.', '',
 'Références Firebase consultées le 3 octobre 2026 : https://firebase.google.com/docs/firestore/manage-data/transactions (lectures avant écritures, transactions répétées) et https://firebase.google.com/docs/functions/firestore-events (livraison potentiellement répétée et désordonnée). Ces sources décrivent le service, pas la validation de notre jeu.', '',
 'Aucun déploiement, fusion, migration, changement de QR, règle Firestore ou données maîtres. EXPLICIT_V1 reste réservé aux tests. Prochaine passe bornée : lot 07, respecter la mission choisie lors du scan ; ne pas reprendre les lots 01–06b2. Conserver les limites M01 isolé, paires annulées, indices finaux acquis, droits inter-agences, manque d’effectif avant M11 et double activation dans la recette globale.', ''
].join('\n');
for(const [file,content] of Object.entries({'functions/index.js':source,'functions/lib/departures.js':departures,
 'public/app.js':app,'public/departures.js':ui,'tests/runtime.test.mjs':tests,'docs/LOTS_IMPLEMENTATION.md':docs}))fs.writeFileSync(file,content);
console.log('LOT06B2_INTEGRATED: unchanged answers, holder repair hooks, explicit waiting and tests');
