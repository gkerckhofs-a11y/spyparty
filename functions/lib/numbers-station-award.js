"use strict";
const P = require("./participation");
const Scoring = require("./scoring");
const ID = "M06";
const AGENCIES = ["SIS", "CIA", "KGB", "SDECE"];

/** Numbers Station only, in EXPLICIT_V1. Not a callable or a scan replacement.
 * The recorded visit, answer, ownership, active roster and award are rechecked
 * together. M03, the pure calculator and the other mission paths are unchanged.
 */
function createNumbersStationAward({ db, Timestamp, HttpsError, getMission, normalizePlayerMissions, withMissionCompletion, normalizeAnswer }) {
  const fail = message => { throw new HttpsError("failed-precondition", message); };
  function identifier(value) {
    if (typeof value !== "string" || !value || value !== value.trim() || value.length > 128 || value.includes("/") || [".", ".."].includes(value)) {
      throw new HttpsError("invalid-argument", "Identité de réponse invalide.");
    }
  }
  function number(value) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) fail("Score ou gain invalide. Aucun total réinitialisé.");
    return value;
  }
  function add(before, amount) {
    const after = number(before) + number(amount); number(after);
    if (amount > 0 && after <= before) fail("Précision de score insuffisante.");
    return after;
  }
  function rewardSnapshot(value) {
    if (value === undefined || value === null) return null;
    if (!value || typeof value !== "object" || Array.isArray(value) || typeof value.id !== "string" || !value.id.trim() ||
        typeof value.value !== "string" || !value.value.trim()) fail("Renseignement de récompense M06 incohérent.");
    const reward = { id: value.id, value: value.value };
    for (const key of ["name", "category", "visibility"]) {
      if (value[key] !== undefined) {
        if (typeof value[key] !== "string") fail("Renseignement de récompense M06 invalide.");
        reward[key] = value[key];
      }
    }
    return reward;
  }
  function checkReceipt(r, sessionId, playerId, agencyId) {
    if (r.schemaVersion !== 1 || r.missionId !== ID || r.sessionId !== sessionId || r.playerId !== playerId || r.agencyId !== agencyId ||
        ![Scoring.SCORE_POLICY_VERSION, "classic-v3-frozen-roster"].includes(r.policyVersion) || r.kind !== "PERSONAL" ||
        !Number.isSafeInteger(r.agencyParticipantsAtAward) || r.agencyParticipantsAtAward < 1 || r.agencyParticipantsAtAward > 120) fail("Reçu Numbers Station incohérent.");
    let expected;
    try { expected = Scoring.calculatePersonalAward({ points: r.rawPoints, activeAgencyParticipants: r.agencyParticipantsAtAward, policyVersion: r.policyVersion }); }
    catch (_) { fail("Calcul du reçu Numbers Station invalide."); }
    for (const field of ["personalPoints", "agencyPoints", "referenceAgencySize"]) if (r[field] !== expected[field]) fail("Reçu Numbers Station modifié. Aucun second gain.");
    rewardSnapshot(r.intelReward);
  }
  async function submit({ sessionId, playerId, actorUid, answer }) {
    identifier(sessionId); identifier(playerId);
    const sessionRef = db.collection("sessions").doc(sessionId), playerRef = sessionRef.collection("players").doc(playerId);
    const receiptRef = sessionRef.collection("personalAwards").doc(`${ID}-${playerId}`);
    const eventRef = sessionRef.collection("events").doc(`PRORATA_M06__${playerId}`);
    const configured = getMission();
    const mission = { ...configured, intelReward: configured?.intelReward ? { ...configured.intelReward } : configured?.intelReward };
    return db.runTransaction(async tx => {
      const ss = await tx.get(sessionRef);
      if (!ss.exists || !Object.hasOwn(ss.data(), "participationMode")) return { handled: false };
      const session = ss.data();
      if (session.participationMode !== "EXPLICIT_V1" || session.participationSchemaVersion !== 1) fail("Mode de participation inconnu pour Numbers Station.");
      const [runtime, ps, receiptSnap, eventSnap] = await Promise.all([
        tx.get(db.collection("runtime").doc("active")), tx.get(playerRef), tx.get(receiptRef), tx.get(eventRef)
      ]);
      if (!runtime.exists || runtime.data().sessionId !== sessionId || session.status !== "RUNNING") fail("Cette partie n'est plus en cours. Aucun gain attribué.");
      if (!ps.exists) fail("Personnage introuvable. Aucune fiche recréée.");
      const player = ps.data();
      if (typeof actorUid !== "string" || !actorUid || player.uid !== actorUid) throw new HttpsError("permission-denied", "Ce terminal n'est plus autorisé pour ce personnage.");
      try { if (P.participationStatus(player) !== "ACTIVE") throw new Error("inactive"); }
      catch (_) { fail("Ce personnage ne participe plus aux gains de la partie."); }
      if (!AGENCIES.includes(player.agencyId)) fail("Agence de Numbers Station invalide.");
      const rawState = player.missions?.M06 || {};
      if (["FAILED", "ABANDONED", "DISABLED"].includes(rawState.status)) fail("Numbers Station a été terminée sans réussite.");
      const normalized = normalizePlayerMissions(player), state = normalized.missions.M06 || {};
      if (receiptSnap.exists) {
        const receipt = receiptSnap.data(); checkReceipt(receipt, sessionId, playerId, player.agencyId);
        if (rawState.status !== "COMPLETE" || state.status !== "COMPLETE") fail("Un gain M06 existe déjà avec un état de mission incohérent. Aucun deuxième paiement.");
        return { handled: true, status: "SUCCESS", completed: false, alreadyComplete: true, points: receipt.personalPoints,
          agencyPoints: receipt.agencyPoints, locationId: receipt.locationId, intelReward: receipt.intelReward || null, award: receipt };
      }
      if (eventSnap.exists) fail("Un événement M06 existe sans son reçu. Aucun gain reconstruit.");
      if (state.status === "COMPLETE") {
        if (rawState.status !== "COMPLETE") fail("État Numbers Station incohérent. Aucune réussite supposée.");
        return { handled: true, status: "SUCCESS", completed: false, alreadyComplete: true, historicalCompletion: true,
          points: 0, locationId: rawState.lastLocation || mission.locationId, intelReward: null };
      }
      if (mission.scope !== "PERSONAL" || mission.enabled === false || state.status !== "ACTIVE" || normalized.activeMissionIds[0] !== ID) fail("Numbers Station n'est pas votre mission personnelle active.");
      if (typeof mission.locationId !== "string" || !mission.locationId || state.lastLocation !== mission.locationId) fail("Rejoignez d'abord la station et scannez son QR. Aucun gain accordé sur une simple réponse.");
      if (typeof answer !== "string" || !answer.trim() || answer.length > 256) throw new HttpsError("invalid-argument", "Réponse Numbers Station invalide.");
      const input = answer.trim();
      let expected = mission.answer, answerSource = "CONFIGURED";
      if (mission.adaptiveIntel !== false) {
        const privateSnap = await tx.get(sessionRef.collection("privateIntelObjectives").doc(playerId));
        const objective = privateSnap.exists ? privateSnap.data().M06 : undefined;
        if (objective !== undefined && objective !== null) {
          if (typeof objective.answer !== "string" || !objective.answer.trim()) fail("Objectif privé Numbers Station invalide.");
          expected = objective.answer; answerSource = "PRIVATE";
        }
      }
      if (typeof expected !== "string" || !normalizeAnswer(expected)) fail("Réponse serveur de Numbers Station non configurée.");
      const attempts = state.attempts ?? 0;
      if (!Number.isSafeInteger(attempts) || attempts < 0 || attempts >= Number.MAX_SAFE_INTEGER) fail("Historique des tentatives M06 invalide.");
      const now = Timestamp.now();
      if (normalizeAnswer(input) !== normalizeAnswer(expected)) {
        tx.update(playerRef, { missions: { ...normalized.missions, M06: { ...state, attempts: attempts + 1, lastInput: input } } });
        tx.set(sessionRef.collection("events").doc(`M06_ANSWER_REJECTED__${playerId}__${attempts + 1}`), {
          type: "MISSION_ANSWER", missionId: ID, playerId, agencyId: player.agencyId, result: "FAIL", createdAt: now
        });
        return { handled: true, status: "FAIL", completed: false, locationId: mission.locationId };
      }
      const scoreRef = sessionRef.collection("scores").doc(player.agencyId);
      const [scoreSnap, roster] = await Promise.all([
        tx.get(scoreRef), session.classicV3 ? {docs:[ps]} : tx.get(sessionRef.collection("players").where("agencyId", "==", player.agencyId))
      ]);
      if (!scoreSnap.exists) fail("Score d'agence manquant. Aucun total inventé.");
      const score = scoreSnap.data();
      if (score.agencyId !== undefined && score.agencyId !== player.agencyId) fail("Identité du score incohérente.");
      const rows = roster.docs.map(doc => ({ ...doc.data(), id: doc.id }));
      let award;
      try {
        if (rows.length > 120 || !rows.some(row => row.id === playerId)) throw new Error("invalid roster");
        award = Scoring.calculatePersonalAward({ points: mission.pointsAgent, activeAgencyParticipants: Scoring.awardParticipantCount(session, rows, player.agencyId) });
      } catch (_) { fail("Effectif ou gain M06 invalide. Aucun calcul à partir des téléphones ou des caches."); }
      const personalAfter = add(player.score, award.personalPoints), agencyAfter = add(score.score, award.agencyPoints);
      const contributionAfter = add(score.personalPoints, award.agencyPoints);
      if (player.acquiredIntel !== undefined && !Array.isArray(player.acquiredIntel)) fail("Dossier des renseignements acquis invalide.");
      const acquired = [...(player.acquiredIntel || [])], reward = rewardSnapshot(mission.intelReward);
      let intelGranted = false;
      if (reward) {
        const existing = acquired.filter(row => row?.id === reward.id);
        if (existing.length > 1 || (existing.length === 1 && existing[0].value !== reward.value)) fail("Ce renseignement acquis possède déjà un contenu incompatible. Aucune correction automatique.");
        if (!existing.length) { acquired.push({ ...reward, sourceMission: ID, acquiredAt: now }); intelGranted = true; }
      }
      const complete = withMissionCompletion({ ...player, ...normalized }, ID, {
        progressValue: "2/2", lastInput: input, lastLocation: mission.locationId, completedAt: now,
        pointsAwarded: award.personalPoints, agencyPointsAwarded: award.agencyPoints,
        scorePolicyVersion: award.policyVersion, awardReceiptId: receiptRef.id
      });
      const receipt = { schemaVersion: 1, sessionId, playerId, agencyId: player.agencyId, missionId: ID, ...award,
        locationId: mission.locationId, answerSource, intelReward: reward, intelGranted, createdAt: now,
        participationRevision: player.participation.revision,
        registrationRevision: Number.isSafeInteger(session.registrationRevision) ? session.registrationRevision : null,
        personalScoreBefore: player.score, personalScoreAfter: personalAfter, agencyScoreBefore: score.score, agencyScoreAfter: agencyAfter };
      tx.update(playerRef, { missions: complete.missions, completedMissionIds: complete.completedMissionIds,
        activeMissionIds: complete.activeMissionIds, score: personalAfter, acquiredIntel: acquired });
      tx.update(scoreRef, { score: agencyAfter, personalPoints: contributionAfter, updatedAt: now });
      tx.set(receiptRef, receipt);
      tx.set(eventRef, { type: "MISSION_COMPLETE", missionId: ID, playerId, agencyId: player.agencyId, agentCode: player.agentCode,
        pointsAgent: award.personalPoints, agencyPoints: award.agencyPoints, agencyParticipantsAtAward: award.agencyParticipantsAtAward,
        referenceAgencySize: award.referenceAgencySize, scorePolicyVersion: award.policyVersion, receiptId: receiptRef.id, createdAt: now });
      return { handled: true, status: "SUCCESS", completed: true, points: award.personalPoints, agencyPoints: award.agencyPoints,
        locationId: mission.locationId, intelReward: reward, award: receipt };
    });
  }
  return Object.freeze({ submit });
}
module.exports = Object.freeze({ createNumbersStationAward });
