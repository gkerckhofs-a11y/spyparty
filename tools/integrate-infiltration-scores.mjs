import fs from 'node:fs';
import crypto from 'node:crypto';
const read=f=>fs.readFileSync(f,'utf8');
function verify(text,expected){const b=Buffer.from(text);if(crypto.createHash('sha1').update(Buffer.from(`blob ${b.length}\0`)).update(b).digest('hex')!==expected)throw new Error('Base changed: refusing blind integration');}
function once(text,from,to){if(text.split(from).length!==2)throw new Error('Expected unique anchor: '+from.slice(0,90));return text.replace(from,to);}
let backend=read('functions/index.js');verify(backend,'568de144d49f2c6d79b2edbc88a999bd17094adc');
backend=once(backend,'async function completePersonalMission(sessionId, playerId, missionId, patch = {}, intelReward = null, actor = {}) {',
`async function completePersonalMission(sessionId, playerId, missionId, patch = {}, intelReward = null, actor = {}) {
  if (missionId === "M14") {
    const previous = await infiltrationAward.replay({ sessionId, playerId, actorUid: actor.uid });
    if (previous.handled) return finishInfiltrationOutcome(previous, sessionId, playerId);
  }`);
const start=backend.indexOf('exports.submitInfiltration = onCall('),end=backend.indexOf('exports.sendOrganizerNotification =',start);
if(start<0||end<=start)throw new Error('Infiltration handler bounds missing');
let handler=backend.slice(start,end);
handler=once(handler,'  await getActiveSession(sessionId, true);',
`  const { session: infiltrationSession } = await getActiveSession(sessionId, true);
  if (Object.hasOwn(infiltrationSession, "participationMode")) {
    const result = await infiltrationAward.submit({ sessionId, playerId, actorUid: request.auth.uid, targetToken });
    const completed = await finishInfiltrationOutcome(result, sessionId, playerId);
    return infiltrationResponse(completed);
  }`);
backend=backend.slice(0,start)+handler+backend.slice(end);
backend+=`

// Infiltration: personal contribution is weighted; actual stolen points are not.
const infiltrationAward = require("./lib/infiltration-award").createInfiltrationAward({
  db, Timestamp, HttpsError, getMission: () => MISSION.M14,
  normalizePlayerMissions, withMissionCompletion, infiltrationIntelFromTarget
});
exports.getAgencyScoreBreakdown = onCall(infiltrationAward.report);
async function finishInfiltrationOutcome(result, sessionId, playerId) {
  if (result.receiptId) {
    try { await ensurePersonalTimedMissionStarted(sessionId, playerId); result.nextMissionPending = false; }
    catch (_) { result.nextMissionPending = true; }
  }
  return result;
}
function infiltrationResponse(result) {
  let message;
  if (result.historicalCompletion) message = "Infiltration était déjà accomplie. Aucun gain recalculé et aucun nouveau transfert.";
  else if (result.alreadyComplete) message = "Infiltration déjà enregistrée. Aucun nouveau gain, transfert ou renseignement ajouté.";
  else message = (result.stolenPoints > 0
      ? \`Infiltration réussie : \${Number(result.stolenPoints.toFixed(2))} points transférés du \${result.targetAgencyId} à votre agence.\`
      : "Infiltration réussie. Aucun point transféré.") +
    \` +\${result.personalPoints} points personnels ; +\${Number(result.agencyPoints.toFixed(2))} points de contribution à votre agence.\`;
  if (result.nextMissionPending) message += " Gain et renseignement enregistrés ; le suivi de la mission suivante reste à vérifier.";
  return { ok: true, ...result, message, nextMissionPending: !!result.nextMissionPending };
}
`;
let app=read('public/app.js');verify(app,'e56b2cf8410e732fdf929b9a5ea656c3428a68d5');
app=once(app,'  organizerUnsubs.push(() => qrOrganizer?.dispose());',
`  organizerUnsubs.push(() => qrOrganizer?.dispose());
  const scoreAudit = SpyScoreAudit.mount({
    host: document.getElementById("cards").parentElement.parentElement,
    call, getSessionId: () => currentOrgSessionId,
    getIdentity: () => ({ projectId: firebaseApp.options.projectId, uid: auth.currentUser?.uid || null })
  });
  organizerUnsubs.push(() => scoreAudit?.dispose());`);
app=once(app,'      sessionCreationPanel?.observeRuntime(null);\n      departureOrganizer?.contextChanged();',
 '      sessionCreationPanel?.observeRuntime(null);\n      departureOrganizer?.contextChanged();\n      scoreAudit?.contextChanged();');
app=once(app,'    attachOrganizerSession(runtime.sessionId);\n    departureOrganizer?.contextChanged();',
 '    attachOrganizerSession(runtime.sessionId);\n    departureOrganizer?.contextChanged();\n    scoreAudit?.contextChanged();');
let html=read('public/index.html');verify(html,'90f2f07e6ec6bbe96b06d987a2682f6d4332945f');
html=once(html,'  <script src="/app.js"></script>','  <script src="/score-audit.js"></script>\n  <script src="/app.js"></script>');
let tests=read('tests/runtime.test.mjs');
tests=once(tests,"import { registerContactMissionAwardCases } from './contact-mission-award-cases.mjs';",
 "import { registerContactMissionAwardCases } from './contact-mission-award-cases.mjs';\nimport { registerInfiltrationAwardCases } from './infiltration-award-cases.mjs';");
tests=once(tests,"'./lib/contact-mission-awards'].includes(name)","'./lib/contact-mission-awards','./lib/infiltration-award'].includes(name)");
tests+='\nregisterInfiltrationAwardCases({ test, assert, load, plain });\n';
const docs=read('docs/LOTS_IMPLEMENTATION.md')+[
 '', '', '## Bloc Infiltration / M14 et cohérence des totaux — 5 octobre 2026', '',
 'La voie EXPLICIT_V1 de submitInfiltration passe par infiltration-award.js. Le QR de carte cible demeure opaque et sensible à la casse ; le master de cartes est lu dans la transaction, avec refus si plusieurs identités portent la même clé. La session, le propriétaire, les deux participations et leurs agences sont relus. La cible n’a pas besoin d’un UID connecté si elle est explicitement ACTIVE. Pas de nouvelle carte, clé, identité ou notification de règle inventée. La voie historique reste conservée pour les anciennes sessions.', '',
 'Gain de mission : points personnels bruts et contribution agence au prorata de l’effectif ACTIVE de l’agence source. Vol : montant configuré pointsAgency plafonné au score disponible de la cible, puis transféré tel quel. Aucun coefficient sur le vol et aucun prélèvement sur la fiche individuelle de la cible. Les deux agences perdent/gagnent exactement le même transfert ; seule la récompense de mission ajoute de nouveaux points agence.', '',
 'Score d’agence : score = personalPoints + agencyBonus. personalPoints signifie contributions des missions personnelles, pas somme brute des fiches. agencyBonus conserve ici le modèle existant : bonus collectifs plus solde net des transferts. Il peut donc être négatif sans que le total soit négatif. score-totals.js vérifie types, valeurs bornées et cohérence avec une tolérance numérique flottante ; aucune donnée manquante n’est remplacée par zéro et aucun historique n’est recalculé. Incohérence : transaction refusée, diagnostic organisateur disponible.', '',
 'Une transaction enregistre mission réussie, fiche/indice de l’attaquant, deux totaux d’agence, reçu personalAwards/M14-joueur, premier marqueur de compromission et événement INFILTRATION_SUCCESS déterministe. Le reçu conserve effectif, montants, soldes avant/après et renseignement attribué. Les dossiers/points personnels de la cible, autres agences, contacts et détails de chrono des autres missions ne sont pas modifiés. Le même renseignement existant est conservé ; contenu contradictoire ou protocole totalement absent = refus plutôt qu’un indice fictif.', '',
 'La règle uniqueTargetPerAgency est conservée : une même cible ne peut être exploitée par deux membres de la même agence si elle est activée. Désactivée explicitement, plusieurs membres peuvent chacun réussir leur M14 ; chaque gain possède son propre reçu et le premier marqueur reste intact. Une demande identique déjà réussie retrouve son résultat, sans nouveau vol ni renseignement, même si la cible quitte ensuite la partie. Une autre cible ne remplace pas le reçu. Le helper générique ne crée jamais une nouvelle infiltration à partir d’un patch reçu.', '',
 'Le nouvel événement est écrit avec les scores, sans valeur de protocole/QR dans son contenu. Il conserve le type et les champs attendus du routeur de notifications existant ; cette passe ne modifie pas la diffusion de ses alertes. Le démarrage du prochain chrono reste un suivi après commit : avertissement distinct en cas d’échec, pas de second transfert au retry. Les valeurs de configuration sont capturées pour un appel, non verrouillées sur toute la partie.', '',
 'Rubrique organisateur « Contrôle des totaux d’agence » : lecture à la demande de getAgencyScoreBreakdown, réservée au rôle organisateur. Présente les quatre agences, leur total, contributions personnelles, bonus/transferts nets et écarts. Aucun bouton de réparation, pas de lecture continue, aucun secret de joueur transmis. Instantané transactionnel ; un changement de partie/compte invalide la réponse affichée. Ce contrôle est ARITHMÉTIQUE, pas un audit de légitimité de tous les gains ni une reconstruction exhaustive des reçus.', '',
 'Tests groupés des vrais handlers Infiltration et diagnostic, calcul pur et interface du panneau : transferts plafonnés/fractionnaires/nuls, cible sans terminal, unicité, retours réseau, QR sensible à la casse/ambigu, conservation d’indices et de chrono, scores contradictoires, rollback et callbacks rejoués après changement de solde/effectif/pause. Les tests du bloc contacts et des missions précédentes restent exécutés. Résultats réels dans la PR après lecture de CI. Firebase, événements concurrents et DOM sont simulés : aucun téléphone, navigateur physique, émulateur ou test de charge réel.', '',
 'Références primaires consultées le 5 octobre 2026 : Firebase Transactions and batched writes https://firebase.google.com/docs/firestore/manage-data/transactions ; Cloud Firestore triggers https://firebase.google.com/docs/functions/firestore-events. Lectures avant écritures et callback transactionnel répétable ; les événements peuvent être redélivrés. Ces contrats ne constituent pas la recette de l’application. Le journal à identifiant déterministe évite de recréer le même événement lors d’un retry applicatif.', '',
 'Aucun déploiement, migration, appel Firebase réel, donnée réelle modifiée, règle Firestore élargie ou fusion dans main. **M04 reste sans prorata.** Toutes les autres missions personnelles existantes ont maintenant leur gain raccordé, mais l’application entière n’est pas finalisée : bonus collectifs et chaîne M11, permissions inter-agences, reprise des paires annulées, cas M01 isolé, indices finaux et recette transversale restent à vérifier. Les anciennes sessions ne sont pas converties.', '',
 'Prochain bloc : contrôle transversal des parcours et de la chaîne collective, avec revue des droits et des points de reprise réellement ouverts ; ne pas repartir sur une série de réécritures de chaque mission. Conserver les reçus existants et l’exception M04. Une incohérence signalée dans les totaux ne donne pas l’autorisation de réparer des scores réels automatiquement.', ''
].join('\n');
const audit=read('docs/AUDIT_2026-10-03.md')+'\n\n## Suivi — Infiltration et cohérence des scores (5 octobre 2026)\n\nM14 en EXPLICIT_V1 réunit validation du QR cible et des participants, gain personnel, contribution pondérée, transfert conservatif, renseignement et reçu. Le bonus net signé est conservé ; une incohérence des totaux bloque le nouveau transfert sans correction automatique. Panneau organisateur en lecture seule pour les quatre totaux. Aucun nouveau secret dans les événements. Les tests utilisent les vrais handlers, mais Firestore/DOM et conflits sont simulés, pas une campagne sur émulateur ou appareil. Préservation des autres chronos locale au nouveau module, pas réécriture des normalisateurs globaux ; prochain chrono/notifications hors transaction de gain. M04 reste brute, anciennes données non migrées. Les résultats exacts sont consignés dans la PR et les sujets restants dans LOTS_IMPLEMENTATION.md. Aucun déploiement, règle ou production modifiée.\n';
for(const [f,c] of Object.entries({'functions/index.js':backend,'public/app.js':app,'public/index.html':html,'tests/runtime.test.mjs':tests,'docs/LOTS_IMPLEMENTATION.md':docs,'docs/AUDIT_2026-10-03.md':audit}))fs.writeFileSync(f,c);
console.log('INFILTRATION_BLOCK_INTEGRATED: conserved gameplay transfers, private receipt and read-only score diagnostic');
