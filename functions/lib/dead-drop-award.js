"use strict";
const P = require("./participation");
const Scoring = require("./scoring");
const MISSION_ID = "M03";

/** Lot 09a is deliberately limited to Dead Drop in EXPLICIT_V1.
 * The outer scan handler owns QR/proof validation. This is not a callable.
 * The receipt, both scores, mission state and event are one transaction.
 * Neither the count nor the amount is taken from the player's request.
 */
function createDeadDropAward({ db, Timestamp, HttpsError, getMission, normalizePlayerMissions, withMissionCompletion }) {
  const fail = message => { throw new HttpsError("failed-precondition", message); };
  function identifier(value) {
    if (typeof value !== "string" || !value || value.length > 128 || value !== value.trim() || value.includes("/") || [".", ".."].includes(value)) {
      throw new HttpsError("invalid-argument", "Identité de récompense invalide.");
    }
    return value;
  }
  function number(value, label) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) fail(label + " invalide. Aucun score réinitialisé.");
    return value;
  }
  function add(previous, amount, label) {
    const total = number(previous, label) + amount;
    number(total, label);
    if (amount > 0 && total <= previous) fail("Précision du score insuffisante. Intervention organisateur requise.");
    return total;
  }
  function validReceipt(receipt, sessionId, playerId, agencyId) {
    if (receipt.schemaVersion !== 1 || receipt.sessionId !== sessionId || receipt.playerId !== playerId ||
        receipt.agencyId !== agencyId || receipt.missionId !== MISSION_ID ||
        ![Scoring.SCORE_POLICY_VERSION, "classic-v3-frozen-roster"].includes(receipt.policyVersion) || receipt.kind !== "PERSONAL" ||
        !Number.isSafeInteger(receipt.agencyParticipantsAtAward) || receipt.agencyParticipantsAtAward < 1 || receipt.agencyParticipantsAtAward > 120) fail("Historique de récompense M03 incohérent.");
    let expected;
    try { expected = Scoring.calculatePersonalAward({ points: receipt.rawPoints, activeAgencyParticipants: receipt.agencyParticipantsAtAward, policyVersion: receipt.policyVersion }); }
    catch (_) { fail("Historique de calcul M03 invalide."); }
    for (const key of ["personalPoints", "agencyPoints", "referenceAgencySize"]) if (receipt[key] !== expected[key]) fail("Historique de calcul M03 modifié. Aucun second gain.");
  }
  async function complete({ sessionId, playerId, actorUid, locationId }) {
    identifier(sessionId); identifier(playerId);
    const sessionRef = db.collection("sessions").doc(sessionId);
    const playerRef = sessionRef.collection("players").doc(playerId);
    const receiptRef = sessionRef.collection("personalAwards").doc(`${MISSION_ID}-${playerId}`);
    const eventRef = sessionRef.collection("events").doc(`PRORATA_M03__${playerId}`);
    // Freeze configured reward for this invocation, including transaction retries.
    const mission = { ...getMission() };
    return db.runTransaction(async tx => {
      const ss = await tx.get(sessionRef);
      if (!ss.exists || !Object.hasOwn(ss.data(), "participationMode")) return { handled: false };
      const session = ss.data();
      if (session.participationMode !== "EXPLICIT_V1" || session.participationSchemaVersion !== 1) fail("Mode de participation inconnu pour le prorata.");
      const [runtime, ps, receiptSnap, eventSnap] = await Promise.all([
        tx.get(db.collection("runtime").doc("active")), tx.get(playerRef), tx.get(receiptRef), tx.get(eventRef)
      ]);
      if (!runtime.exists || runtime.data().sessionId !== sessionId || session.status !== "RUNNING") fail("Cette partie n'est plus en cours. Aucun gain attribué.");
      if (!ps.exists) fail("Personnage introuvable. Aucune fiche recréée.");
      const player = ps.data();
      if (typeof actorUid !== "string" || !actorUid || player.uid !== actorUid) throw new HttpsError("permission-denied", "Ce terminal n'est plus autorisé pour ce personnage.");
      try { if (P.participationStatus(player) !== "ACTIVE") throw new Error("inactive"); }
      catch (_) { fail("Ce personnage ne participe pas aux gains de cette partie."); }
      if (!["SIS", "CIA", "KGB", "SDECE"].includes(player.agencyId)) fail("Agence invalide.");
      // The historical normalizer can label a failed mission COMPLETE when its
      // id is also in completedMissionIds. Refuse that inconsistent state here;
      // do not invent a historical success or rewrite other missions globally.
      if (["FAILED", "ABANDONED", "DISABLED"].includes(player.missions?.M03?.status)) fail("Dead Drop a été terminée sans réussite. Aucun gain attribué.");
      const normalized = normalizePlayerMissions(player);
      const current = normalized.missions.M03 || {};
      if (receiptSnap.exists) {
        const receipt = receiptSnap.data(); validReceipt(receipt, sessionId, playerId, player.agencyId);
        if (current.status !== "COMPLETE") fail("Ce gain M03 est déjà enregistré, mais l'état de mission a changé. Aucun second gain.");
        return { handled: true, completed: false, alreadyComplete: true, points: receipt.personalPoints,
          agencyPoints: receipt.agencyPoints, agencyId: player.agencyId, agentCode: player.agentCode,
          award: receipt, receiptId: receiptRef.id };
      }
      if (eventSnap.exists) fail("Un événement M03 existe sans son reçu. Aucune réparation automatique du score.");
      if (current.status === "COMPLETE") {
        // A pre-upgrade completion must not be normalized retroactively.
        return { handled: true, completed: false, alreadyComplete: true, historicalCompletion: true,
          points: 0, agencyId: player.agencyId, agentCode: player.agentCode };
      }
      if (mission.scope !== "PERSONAL" || mission.enabled === false || current.status !== "ACTIVE" || normalized.activeMissionIds[0] !== MISSION_ID) fail("Dead Drop n'est plus la mission personnelle active.");
      if (typeof mission.locationId !== "string" || locationId !== mission.locationId) fail("Ce lieu ne valide pas Dead Drop.");
      const scoreRef = sessionRef.collection("scores").doc(player.agencyId);
      const [scoreSnap, rosterSnap] = await Promise.all([
        tx.get(scoreRef), session.classicV3 ? {docs:[ps]} : tx.get(sessionRef.collection("players").where("agencyId", "==", player.agencyId))
      ]);
      if (!scoreSnap.exists) fail("Score d'agence absent. Aucun total inventé.");
      const score = scoreSnap.data();
      if (score.agencyId !== undefined && score.agencyId !== player.agencyId) fail("Identité du score d'agence incohérente.");
      const rows = rosterSnap.docs.map(doc => ({ ...doc.data(), id: doc.id }));
      let activeCount, calculation;
      try {
        if (rows.length > 120 || !rows.some(row => row.id === playerId)) throw new Error("invalid roster");
        activeCount = Scoring.awardParticipantCount(session, rows, player.agencyId);
        calculation = Scoring.calculatePersonalAward({ points: mission.pointsAgent, activeAgencyParticipants: activeCount });
      } catch (_) { fail("Effectif ou montant M03 invalide. Aucune déduction depuis les téléphones et aucune migration automatique."); }
      number(calculation.personalPoints, "Gain personnel"); number(calculation.agencyPoints, "Contribution d'agence");
      const personalAfter = add(player.score, calculation.personalPoints, "Score personnel");
      const agencyAfter = add(score.score, calculation.agencyPoints, "Score d'agence");
      const contributionAfter = add(score.personalPoints, calculation.agencyPoints, "Contributions personnelles à l'agence");
      // Do not rewrite bonuses/theft/other agency fields; their current paths are unchanged.
      const now = Timestamp.now();
      const completed = withMissionCompletion({ ...player, ...normalized }, MISSION_ID, {
        progressValue: "1/1", lastLocation: locationId, completedAt: now,
        pointsAwarded: calculation.personalPoints, agencyPointsAwarded: calculation.agencyPoints,
        scorePolicyVersion: calculation.policyVersion, awardReceiptId: receiptRef.id
      });
      const receipt = { schemaVersion: 1, sessionId, playerId, agencyId: player.agencyId, missionId: MISSION_ID,
        ...calculation, locationId, createdAt: now, participationRevision: player.participation.revision,
        registrationRevision: Number.isSafeInteger(session.registrationRevision) ? session.registrationRevision : null,
        personalScoreBefore: player.score, personalScoreAfter: personalAfter,
        agencyScoreBefore: score.score, agencyScoreAfter: agencyAfter };
      tx.update(playerRef, { missions: completed.missions, completedMissionIds: completed.completedMissionIds,
        activeMissionIds: completed.activeMissionIds, score: personalAfter });
      tx.update(scoreRef, { score: agencyAfter, personalPoints: contributionAfter, updatedAt: now });
      tx.set(receiptRef, receipt);
      tx.set(eventRef, { type: "MISSION_COMPLETE", missionId: MISSION_ID, playerId, agencyId: player.agencyId,
        agentCode: player.agentCode, pointsAgent: calculation.personalPoints,
        agencyPoints: calculation.agencyPoints, agencyParticipantsAtAward: activeCount,
        referenceAgencySize: calculation.referenceAgencySize, scorePolicyVersion: calculation.policyVersion,
        receiptId: receiptRef.id, createdAt: now });
      return { handled: true, completed: true, points: calculation.personalPoints, agencyPoints: calculation.agencyPoints,
        agencyId: player.agencyId, agentCode: player.agentCode, award: receipt, receiptId: receiptRef.id };
    });
  }
  return Object.freeze({ complete });
}
module.exports = Object.freeze({ createDeadDropAward });
