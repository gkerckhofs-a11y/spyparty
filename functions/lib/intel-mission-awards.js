"use strict";
const Participation = require("./participation");
const Scoring = require("./scoring");
const IDS = Object.freeze(["M08", "M09"]);

/** Shared M08/M09 reward path. No callable, QR requirement, invented intel or
 * migration. Private answers are read in the same transaction as the award.
 * Explicit participation only; legacy callers retain their existing path.
 */
function createIntelMissionAwards({ db, Timestamp, HttpsError, getMission, normalizePlayerMissions, withMissionCompletion, normalizeAnswer }) {
  const fail = message => { throw new HttpsError("failed-precondition", message); };
  function identifier(value) {
    if (typeof value !== "string" || !value || value !== value.trim() || value.length > 128 || value.includes("/") || [".", ".."].includes(value)) {
      throw new HttpsError("invalid-argument", "Identité de transmission invalide.");
    }
  }
  function number(value) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) fail("Score ou gain de renseignement invalide. Aucun total réinitialisé.");
    return value;
  }
  function add(before, amount) {
    const after = number(before) + number(amount); number(after);
    if (amount > 0 && after <= before) fail("Précision de score insuffisante.");
    return after;
  }
  function checkReceipt(receipt, sessionId, playerId, missionId, agencyId) {
    if (receipt.schemaVersion !== 1 || receipt.sessionId !== sessionId || receipt.playerId !== playerId || receipt.missionId !== missionId ||
        receipt.agencyId !== agencyId || receipt.kind !== "PERSONAL" || ![Scoring.SCORE_POLICY_VERSION, "classic-v3-frozen-roster"].includes(receipt.policyVersion) ||
        !Number.isSafeInteger(receipt.agencyParticipantsAtAward) || receipt.agencyParticipantsAtAward < 1 || receipt.agencyParticipantsAtAward > 120) fail("Reçu de renseignement incohérent. Aucun second versement.");
    let calculated;
    try { calculated = Scoring.calculatePersonalAward({ points: receipt.rawPoints, activeAgencyParticipants: receipt.agencyParticipantsAtAward, policyVersion: receipt.policyVersion }); }
    catch (_) { fail("Calcul du reçu de renseignement invalide."); }
    for (const key of ["personalPoints", "agencyPoints", "referenceAgencySize"]) if (receipt[key] !== calculated[key]) fail("Reçu de renseignement modifié. Aucun gain recalculé.");
    number(receipt.personalPoints); number(receipt.agencyPoints);
  }
  function resolveAnswer(privateData, player, missionId, mission) {
    if (Object.hasOwn(privateData, missionId)) {
      const objective = privateData[missionId];
      if (!objective || typeof objective !== "object" || Array.isArray(objective) || typeof objective.answer !== "string" ||
          !objective.answer.trim() || objective.answer.length > 256 || !normalizeAnswer(objective.answer)) fail("Objectif privé de renseignement invalide. Contactez l'organisateur.");
      // Preserve existing precedence even if adaptive configuration changed.
      return { expected: normalizeAnswer(objective.answer), source: "PRIVATE" };
    }
    if (mission.adaptiveIntel !== false || Object.hasOwn(player.intelObjectives || {}, missionId)) {
      fail("Objectif privé de renseignement manquant. Aucune réponse de remplacement inventée.");
    }
    if (typeof mission.answer !== "string" || !normalizeAnswer(mission.answer)) fail("Réponse serveur non configurée pour cette mission.");
    return { expected: normalizeAnswer(mission.answer), source: "CONFIGURED" };
  }
  function preserveOtherDetails(player, next, missionId) {
    const missions = { ...next.missions };
    for (const [id, old] of Object.entries(player.missions || {})) {
      if (id !== missionId && old && typeof old === "object" && !Array.isArray(old) && missions[id]) {
        // Shared normalization can overwrite a previous QR_RACE clock from
        // today's configuration. Preserve stored details; only advance status.
        // Keep the exact stored details of past missions, not new defaults
        // supplied by today's normalizer. Only a pending mission may advance.
        missions[id] = { ...old, status: ["COMPLETE", "FAILED", "ABANDONED", "DISABLED"].includes(old.status)
          ? old.status : missions[id].status };
      }
    }
    return missions;
  }
  async function submit({ sessionId, playerId, missionId, actorUid, answer }) {
    identifier(sessionId); identifier(playerId);
    if (!IDS.includes(missionId)) throw new HttpsError("invalid-argument", "Mission de renseignement invalide.");
    const mission = { ...getMission(missionId) };
    const sessionRef = db.collection("sessions").doc(sessionId);
    const playerRef = sessionRef.collection("players").doc(playerId);
    const receiptRef = sessionRef.collection("personalAwards").doc(`${missionId}-${playerId}`);
    const eventRef = sessionRef.collection("events").doc(`PRORATA_${missionId}__${playerId}`);
    return db.runTransaction(async tx => {
      const ss = await tx.get(sessionRef);
      if (!ss.exists || !Object.hasOwn(ss.data(), "participationMode")) return { handled: false };
      const session = ss.data();
      if (session.participationMode !== "EXPLICIT_V1" || session.participationSchemaVersion !== 1) fail("Mode de participation inconnu pour les renseignements.");
      const [runtime, ps, receiptSnap, eventSnap] = await Promise.all([
        tx.get(db.collection("runtime").doc("active")), tx.get(playerRef), tx.get(receiptRef), tx.get(eventRef)
      ]);
      if (!runtime.exists || runtime.data().sessionId !== sessionId || session.status !== "RUNNING") fail("Cette partie n'est plus en cours. Aucun renseignement validé.");
      if (!ps.exists) fail("Personnage introuvable. Aucune fiche recréée.");
      const player = ps.data();
      if (typeof actorUid !== "string" || !actorUid || player.uid !== actorUid) throw new HttpsError("permission-denied", "Ce terminal n'est plus autorisé pour ce personnage.");
      try { if (Participation.participationStatus(player) !== "ACTIVE") throw new Error("inactive"); }
      catch (_) { fail("Ce personnage ne participe plus à la partie."); }
      if (!["SIS", "CIA", "KGB", "SDECE"].includes(player.agencyId)) fail("Agence de renseignement invalide.");
      const raw = player.missions?.[missionId] || {};
      if (["FAILED", "ABANDONED", "DISABLED"].includes(raw.status)) fail("Cette mission a été terminée sans réussite.");
      const normalized = normalizePlayerMissions(player), state = normalized.missions[missionId] || {};
      if (receiptSnap.exists) {
        const receipt = receiptSnap.data(); checkReceipt(receipt, sessionId, playerId, missionId, player.agencyId);
        if (raw.status !== "COMPLETE" || state.status !== "COMPLETE" || raw.awardReceiptId !== receiptRef.id ||
            !eventSnap.exists || eventSnap.data().receiptId !== receiptRef.id) fail("Ce gain est enregistré avec un état incohérent. Aucun deuxième paiement.");
        return { handled: true, status: "SUCCESS", completed: false, alreadyComplete: true, missionId,
          points: receipt.personalPoints, agencyPoints: receipt.agencyPoints, award: receipt };
      }
      if (eventSnap.exists || raw.awardReceiptId) fail("Historique de gain incomplet. Aucune reconstruction automatique.");
      if (state.status === "COMPLETE") {
        if (raw.status !== "COMPLETE") fail("État de mission incohérent. Aucune réussite supposée.");
        return { handled: true, status: "SUCCESS", completed: false, alreadyComplete: true, historicalCompletion: true, missionId, points: 0 };
      }
      if (mission.scope !== "PERSONAL" || mission.type !== "INTEL_SUBMIT" || mission.enabled === false || state.status !== "ACTIVE" || normalized.activeMissionIds[0] !== missionId) fail("Ce renseignement ne correspond pas à votre mission personnelle en cours.");
      if (typeof answer !== "string" || !answer.trim() || answer.length > 256 || !normalizeAnswer(answer)) throw new HttpsError("invalid-argument", "Renseignement transmis invalide.");
      const input = answer.trim();
      const objectives = await tx.get(sessionRef.collection("privateIntelObjectives").doc(playerId));
      const expected = resolveAnswer(objectives.exists ? objectives.data() : {}, player, missionId, mission);
      const attempts = Object.hasOwn(raw, "attempts") ? raw.attempts : 0;
      if (!Number.isSafeInteger(attempts) || attempts < 0 || attempts >= Number.MAX_SAFE_INTEGER) fail("Historique des tentatives de renseignement invalide.");
      const now = Timestamp.now();
      if (normalizeAnswer(input) !== expected.expected) {
        tx.update(playerRef, { missions: { ...(player.missions || {}), [missionId]: { ...raw, attempts: attempts + 1, lastInput: input } } });
        tx.set(sessionRef.collection("events").doc(`INTEL_REJECTED_${missionId}__${playerId}__${attempts + 1}`), {
          type: "INTEL_SUBMISSION", missionId, playerId, agencyId: player.agencyId, result: "FAIL", createdAt: now
        });
        return { handled: true, status: "FAIL", completed: false, missionId };
      }
      const scoreRef = sessionRef.collection("scores").doc(player.agencyId);
      const [scoreSnap, roster] = await Promise.all([tx.get(scoreRef), session.classicV3 ? {docs:[ps]} : tx.get(sessionRef.collection("players").where("agencyId", "==", player.agencyId))]);
      if (!scoreSnap.exists) fail("Score d'agence manquant. Aucun total inventé.");
      const score = scoreSnap.data();
      if (score.agencyId !== undefined && score.agencyId !== player.agencyId) fail("Identité du score d'agence incohérente.");
      const rows = roster.docs.map(doc => ({ ...doc.data(), id: doc.id })); let award;
      try {
        if (rows.length > 120 || !rows.some(p => p.id === playerId)) throw new Error("invalid roster");
        award = Scoring.calculatePersonalAward({ points: mission.pointsAgent, activeAgencyParticipants: Scoring.awardParticipantCount(session, rows, player.agencyId) });
      } catch (_) { fail("Effectif ou gain de renseignement invalide. Aucun calcul à partir des téléphones ou des paramètres du joueur."); }
      const personalAfter = add(player.score, award.personalPoints), agencyAfter = add(score.score, award.agencyPoints);
      const contributionAfter = add(score.personalPoints, award.agencyPoints);
      const next = withMissionCompletion(player, missionId, { progressValue: "1/1", lastInput: input, completedAt: now,
        pointsAwarded: award.personalPoints, agencyPointsAwarded: award.agencyPoints, scorePolicyVersion: award.policyVersion, awardReceiptId: receiptRef.id });
      const receipt = { schemaVersion: 1, sessionId, playerId, missionId, agencyId: player.agencyId, ...award,
        answerSource: expected.source, createdAt: now, participationRevision: player.participation.revision,
        registrationRevision: Number.isSafeInteger(session.registrationRevision) ? session.registrationRevision : null,
        personalScoreBefore: player.score, personalScoreAfter: personalAfter, agencyScoreBefore: score.score, agencyScoreAfter: agencyAfter };
      tx.update(playerRef, { missions: preserveOtherDetails(player, next, missionId),
        completedMissionIds: next.completedMissionIds, activeMissionIds: next.activeMissionIds, score: personalAfter });
      tx.update(scoreRef, { score: agencyAfter, personalPoints: contributionAfter, updatedAt: now });
      tx.set(receiptRef, receipt);
      tx.set(eventRef, { type: "MISSION_COMPLETE", missionId, playerId, agencyId: player.agencyId, agentCode: player.agentCode,
        pointsAgent: award.personalPoints, agencyPoints: award.agencyPoints, agencyParticipantsAtAward: award.agencyParticipantsAtAward,
        referenceAgencySize: award.referenceAgencySize, scorePolicyVersion: award.policyVersion, receiptId: receiptRef.id, createdAt: now });
      return { handled: true, status: "SUCCESS", completed: true, missionId, points: award.personalPoints, agencyPoints: award.agencyPoints, award: receipt };
    });
  }
  return Object.freeze({ submit });
}
module.exports = Object.freeze({ createIntelMissionAwards, IDS });
