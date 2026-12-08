"use strict";
const P = require("./participation");
const Scoring = require("./scoring");
const Totals = require("./score-totals");
const ID = "M14";

/** Game Infiltration only, EXPLICIT_V1. No payment API, production migration,
 * replacement of QR identities or automatic repair of historical totals.
 */
function createInfiltrationAward({ db, Timestamp, HttpsError, getMission, normalizePlayerMissions, withMissionCompletion, infiltrationIntelFromTarget }) {
  const fail = message => { throw new HttpsError("failed-precondition", message); };
  function identifier(value) {
    if (typeof value !== "string" || !value || value !== value.trim() || value.length > 128 || value.includes("/") || [".", ".."].includes(value)) {
      throw new HttpsError("invalid-argument", "Identité de partie ou de personnage invalide.");
    }
  }
  function active(player) {
    try { if (P.participationStatus(player) !== "ACTIVE") throw new Error("inactive"); }
    catch (_) { fail("Un des personnages ne participe plus à la partie."); }
    if (!Totals.AGENCIES.includes(player.agencyId)) fail("Agence de personnage invalide.");
  }
  function reward(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) fail("Renseignement d'infiltration invalide.");
    for (const key of ["id", "name", "category", "value", "visibility"]) if (typeof value[key] !== "string" || !value[key].trim()) fail("Renseignement d'infiltration incomplet.");
    return Object.fromEntries(["id", "name", "category", "value", "visibility"].map(key => [key, value[key]]));
  }
  function checkedReceipt(r, source, sessionId, playerId) {
    if (r.schemaVersion !== 1 || r.sessionId !== sessionId || r.playerId !== playerId || r.missionId !== ID ||
        r.agencyId !== source.agencyId || !Totals.AGENCIES.includes(r.targetAgencyId) || r.targetAgencyId === r.agencyId ||
        typeof r.targetPlayerId !== "string" || r.targetPlayerId === playerId || r.kind !== "PERSONAL" ||
        ![Scoring.SCORE_POLICY_VERSION, "classic-v3-frozen-roster"].includes(r.policyVersion) || !Number.isSafeInteger(r.agencyParticipantsAtAward) ||
        r.agencyParticipantsAtAward < 1 || r.agencyParticipantsAtAward > 120) fail("Reçu Infiltration incohérent. Aucun deuxième gain.");
    try {
      const a = Scoring.calculatePersonalAward({ points: r.rawPoints, activeAgencyParticipants: r.agencyParticipantsAtAward, policyVersion: r.policyVersion });
      for (const key of ["personalPoints", "agencyPoints", "referenceAgencySize"]) if (r[key] !== a[key]) throw new Error("award mismatch");
      const t = Totals.transfer({ source: r.sourceBefore, target: r.targetBefore, sourceAgencyId: r.agencyId,
        targetAgencyId: r.targetAgencyId, agencyContribution: r.agencyPoints, requestedSteal: r.requestedSteal });
      if (t.stolenPoints !== r.stolenPoints) throw new Error("transfer mismatch");
      for (const key of ["score", "personalPoints", "agencyBonus"]) {
        if (!Totals.close(t.sourceAfter[key], r.sourceAfter?.[key]) || !Totals.close(t.targetAfter[key], r.targetAfter?.[key])) throw new Error("totals mismatch");
      }
      if (r.personalScoreBefore < 0 || !Totals.close(Totals.add(r.personalScoreBefore, r.personalPoints), r.personalScoreAfter)) throw new Error("personal mismatch");
    } catch (_) { fail("Historique du transfert Infiltration modifié. Aucun nouveau versement."); }
    reward(r.intelReward);
  }
  function output(r, alreadyComplete = false) {
    return { handled: true, completed: !alreadyComplete, alreadyComplete, status: "SUCCESS",
      sourceAgencyId: r.agencyId, sourceAgentCode: r.sourceAgentCode, targetAgencyId: r.targetAgencyId,
      targetAgentCode: r.targetAgentCode, intelReward: r.intelReward,
      personalPoints: r.personalPoints, agencyPoints: r.agencyPoints,
      stolenPoints: r.stolenPoints, requestedSteal: r.requestedSteal, receiptId: `M14-${r.playerId}` };
  }
  function preserveMissions(player, next) {
    const missions = { ...next.missions };
    for (const [id, state] of Object.entries(player.missions || {})) if (id !== ID && state && typeof state === "object" && !Array.isArray(state) && missions[id]) {
      // Historical terminal records are not new mission templates. Preserve
      // their exact fields rather than filling absent progress with defaults.
      missions[id] = ["COMPLETE", "FAILED", "ABANDONED", "DISABLED"].includes(state.status)
        ? { ...state }
        : { ...missions[id], ...state, status: missions[id].status };
    }
    return missions;
  }
  async function run({ sessionId, playerId, actorUid, targetToken }, replayOnly) {
    identifier(sessionId); identifier(playerId);
    if (!replayOnly && (typeof targetToken !== "string" || !targetToken || targetToken.length > 2048)) throw new HttpsError("invalid-argument", "Carte cible manquante ou invalide.");
    const mission = { ...getMission() };
    const sessionRef = db.collection("sessions").doc(sessionId), sourceRef = sessionRef.collection("players").doc(playerId);
    const receiptRef = sessionRef.collection("personalAwards").doc(`M14-${playerId}`);
    const eventRef = sessionRef.collection("events").doc(`PRORATA_M14__${playerId}`);
    return db.runTransaction(async tx => {
      const ss = await tx.get(sessionRef);
      if (!ss.exists) fail("Partie introuvable. Aucun historique recréé.");
      if (!Object.hasOwn(ss.data(), "participationMode")) return { handled: false };
      const session = ss.data();
      if (session.participationMode !== "EXPLICIT_V1" || session.participationSchemaVersion !== 1) fail("Mode de participation Infiltration inconnu.");
      const [runtime, ps, receiptSnap, eventSnap] = await Promise.all([
        tx.get(db.collection("runtime").doc("active")), tx.get(sourceRef), tx.get(receiptRef), tx.get(eventRef)
      ]);
      if (!runtime.exists || runtime.data().sessionId !== sessionId || session.status !== "RUNNING") fail("La partie n'est plus en cours. Aucun transfert effectué.");
      if (!ps.exists) fail("Personnage introuvable. Aucune fiche recréée.");
      const source = ps.data();
      if (typeof actorUid !== "string" || !actorUid || source.uid !== actorUid) throw new HttpsError("permission-denied", "Ce terminal n'est plus autorisé pour ce personnage.");
      active(source);
      let targetPlayerId;
      if (!replayOnly) {
        const agents = await tx.get(db.collection("agents").where("qrToken", "==", targetToken).limit(2));
        if (agents.empty) throw new HttpsError("not-found", "Carte agent inconnue.");
        if (agents.size !== 1) fail("Carte cible ambiguë. Contactez l'organisateur.");
        targetPlayerId = agents.docs[0].id;
        if (targetPlayerId === playerId) throw new HttpsError("invalid-argument", "Vous ne pouvez pas infiltrer votre propre carte.");
      }
      const raw = source.missions?.M14 || {};
      if (["FAILED", "ABANDONED", "DISABLED"].includes(raw.status)) fail("Infiltration a été terminée sans réussite.");
      const normalized = normalizePlayerMissions(source), state = normalized.missions.M14 || {};
      if (receiptSnap.exists) {
        const r = receiptSnap.data(); checkedReceipt(r, source, sessionId, playerId);
        if (raw.status !== "COMPLETE" || state.status !== "COMPLETE" || raw.awardReceiptId !== receiptRef.id ||
            raw.compromisedPlayerId !== r.targetPlayerId || (!replayOnly && targetPlayerId !== r.targetPlayerId) ||
            !eventSnap.exists || eventSnap.data().receiptId !== receiptRef.id) fail("Cette réussite est déjà enregistrée avec un état incohérent. Aucun second transfert.");
        // Ownership still required, but the victim can have left since the
        // legitimate success. Replay returns stored intel, not new victim data.
        return output(r, true);
      }
      if (eventSnap.exists || raw.awardReceiptId) fail("Historique Infiltration incomplet. Aucune réparation automatique.");
      if (state.status === "COMPLETE") {
        if (raw.status !== "COMPLETE") fail("État Infiltration incohérent. Aucune réussite supposée.");
        return { handled: true, completed: false, alreadyComplete: true, historicalCompletion: true, status: "SUCCESS",
          intelReward: null, personalPoints: 0, agencyPoints: 0, stolenPoints: 0 };
      }
      if (replayOnly) fail("Infiltration exige la carte d'une cible. Le helper ne fabrique pas de rencontre.");
      if (mission.enabled === false || mission.scope !== "PERSONAL" || mission.type !== "INFILTRATION" || state.status !== "ACTIVE" || normalized.activeMissionIds[0] !== ID) fail("Infiltration n'est pas votre mission personnelle en cours.");
      const targetRef = sessionRef.collection("players").doc(targetPlayerId);
      // Agency key uses the reread source, never a stale outer read/client field.
      const markerRef = sessionRef.collection("infiltrations").doc(`M14__${targetPlayerId}__BY__${source.agencyId}`);
      const [targetSnap, marker] = await Promise.all([tx.get(targetRef), tx.get(markerRef)]);
      if (!targetSnap.exists) fail("La cible n'est pas inscrite dans cette partie.");
      const target = targetSnap.data(); active(target);
      if (source.agencyId === target.agencyId) fail("Cette carte appartient à votre propre agence. Trouvez un agent étranger.");
      if (marker.exists) {
        const m = marker.data();
        if (m.missionId !== ID || m.sourceAgencyId !== source.agencyId || m.targetPlayerId !== targetPlayerId) fail("Historique de cible incohérent.");
        if (mission.uniqueTargetPerAgency !== false) throw new HttpsError("already-exists", "Cette identité a déjà été compromise par votre agence. Trouvez une autre cible.");
        if (m.sourcePlayerId === playerId) fail("Cette ancienne infiltration a déjà été réalisée. Aucun deuxième gain.");
      }
      const scoreRef = sessionRef.collection("scores").doc(source.agencyId), targetScoreRef = sessionRef.collection("scores").doc(target.agencyId);
      const [scoreSnap, targetScoreSnap, roster] = await Promise.all([
        tx.get(scoreRef), tx.get(targetScoreRef), tx.get(sessionRef.collection("players").where("agencyId", "==", source.agencyId).limit(121))
      ]);
      if (!scoreSnap.exists || !targetScoreSnap.exists) fail("Score d'agence manquant. Aucun total inventé.");
      let award, transfer;
      try {
        const rows = roster.docs.map(doc => ({ ...doc.data(), id: doc.id }));
        if (rows.length > 120 || !rows.some(p => p.id === playerId)) throw new Error("invalid roster");
        award = Scoring.calculatePersonalAward({ points: mission.pointsAgent, activeAgencyParticipants: P.countActiveParticipants(rows, source.agencyId) });
        transfer = Totals.transfer({ source: scoreSnap.data(), target: targetScoreSnap.data(), sourceAgencyId: source.agencyId,
          targetAgencyId: target.agencyId, agencyContribution: award.agencyPoints, requestedSteal: mission.pointsAgency });
      } catch (_) { fail("Effectif, montant ou totaux d'agence incohérents. Aucun transfert : vérifiez le contrôle des scores organisateur."); }
      if (!Totals.bounded(source.score) || source.score < 0) fail("Score personnel invalide.");
      let ownAfter;
      try { ownAfter = Totals.add(source.score, award.personalPoints); }
      catch (_) { fail("Gain personnel hors capacité numérique."); }
      const protocol = target.recognitionProtocol;
      if (!protocol || !["approachPhrase", "confirmationPhrase", "gesture"].some(key => typeof protocol[key] === "string" && protocol[key].trim())) fail("Protocole de la cible indisponible. Aucun renseignement inventé ni transfert partiel.");
      const intelReward = reward(infiltrationIntelFromTarget(target, mission, source.agencyId));
      if (source.acquiredIntel !== undefined && !Array.isArray(source.acquiredIntel)) fail("Dossier de renseignements acquis invalide.");
      const acquired = [...(source.acquiredIntel || [])], prior = acquired.filter(i => i?.id === intelReward.id);
      if (prior.length > 1 || (prior.length && prior[0].value !== intelReward.value)) fail("Renseignement acquis contradictoire. Aucun indice remplacé.");
      const now = Timestamp.now();
      if (!prior.length) acquired.push({ ...intelReward, sourceMission: ID, acquiredAt: now });
      const next = withMissionCompletion(source, ID, { progressValue: "1/1", compromisedPlayerId: targetPlayerId,
        compromisedAgentCode: target.agentCode, compromisedAgencyId: target.agencyId, completedAt: now,
        pointsAwarded: award.personalPoints, agencyPointsAwarded: award.agencyPoints, stolenPoints: transfer.stolenPoints,
        scorePolicyVersion: award.policyVersion, awardReceiptId: receiptRef.id });
      const totalsOnly = data => Object.fromEntries(["score", "personalPoints", "agencyBonus"].map(key => [key, data[key]]));
      const r = { schemaVersion: 1, sessionId, playerId, missionId: ID, agencyId: source.agencyId, ...award,
        sourceAgentCode: source.agentCode, targetPlayerId, targetAgencyId: target.agencyId, targetAgentCode: target.agentCode,
        requestedSteal: mission.pointsAgency, stolenPoints: transfer.stolenPoints, intelReward, intelGranted: prior.length === 0,
        uniqueTargetPerAgency: mission.uniqueTargetPerAgency !== false, createdAt: now,
        participationRevision: source.participation.revision, targetParticipationRevision: target.participation.revision,
        personalScoreBefore: source.score, personalScoreAfter: ownAfter,
        sourceBefore: totalsOnly(scoreSnap.data()), sourceAfter: transfer.sourceAfter,
        targetBefore: totalsOnly(targetScoreSnap.data()), targetAfter: transfer.targetAfter };
      tx.update(sourceRef, { missions: preserveMissions(source, next), completedMissionIds: next.completedMissionIds,
        activeMissionIds: next.activeMissionIds, acquiredIntel: acquired, score: ownAfter });
      tx.update(scoreRef, { ...transfer.sourceAfter, updatedAt: now });
      tx.update(targetScoreRef, { ...transfer.targetAfter, updatedAt: now });
      tx.set(receiptRef, r);
      if (!marker.exists) tx.set(markerRef, { missionId: ID, sourceAgencyId: source.agencyId, sourcePlayerId: playerId,
        sourceAgentCode: source.agentCode, targetAgencyId: target.agencyId, targetPlayerId, targetAgentCode: target.agentCode,
        compromisedAt: now, intelCategory: intelReward.category, intelValue: intelReward.value,
        stolenPoints: transfer.stolenPoints, requestedSteal: mission.pointsAgency, receiptId: receiptRef.id });
      tx.set(eventRef, { type: "INFILTRATION_SUCCESS", missionId: ID, playerId, targetPlayerId,
        agencyId: source.agencyId, agentCode: source.agentCode, targetAgencyId: target.agencyId,
        pointsAgent: award.personalPoints, agencyPoints: award.agencyPoints, pointsAgency: transfer.stolenPoints,
        stolenPoints: transfer.stolenPoints, targetPointsDelta: -transfer.stolenPoints,
        agencyParticipantsAtAward: award.agencyParticipantsAtAward, scorePolicyVersion: award.policyVersion,
        receiptId: receiptRef.id, createdAt: now });
      return output(r);
    });
  }
  async function report(request) {
    if (!request.auth?.uid) throw new HttpsError("unauthenticated", "Authentification requise.");
    if (request.auth.token?.organizer !== true) throw new HttpsError("permission-denied", "Contrôle réservé à l'organisateur.");
    const sessionId = request.data?.sessionId; identifier(sessionId);
    const ref = db.collection("sessions").doc(sessionId);
    return db.runTransaction(async tx => {
      const session = await tx.get(ref);
      if (!session.exists) throw new HttpsError("not-found", "Partie introuvable.");
      const scores = await Promise.all(Totals.AGENCIES.map(agency => tx.get(ref.collection("scores").doc(agency))));
      const rows = scores.map((snap, i) => Totals.inspect(snap.exists ? snap.data() : null, Totals.AGENCIES[i]));
      return { ok: true, sessionId, rows, allConsistent: rows.every(row => row.consistent), readOnly: true };
    });
  }
  return Object.freeze({ submit: input => run(input, false), replay: input => run(input, true), report });
}
module.exports = Object.freeze({ createInfiltrationAward });
