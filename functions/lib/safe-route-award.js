"use strict";
const P = require("./participation");
const Scoring = require("./scoring");
const ID = "M05";

/** Safe Route only. No callable: the selected, verified scan invokes scan().
 * Every step compares the current server index in its own transaction. The
 * final step, both scores, receipt and event commit together. Replay never
 * advances a route and cannot create a payment through the generic helper.
 */
function createSafeRouteAward({ db, Timestamp, HttpsError, getMission, normalizePlayerMissions, withMissionCompletion }) {
  const fail = message => { throw new HttpsError("failed-precondition", message); };
  function id(value) {
    if (typeof value !== "string" || !value || value !== value.trim() || value.length > 128 || value.includes("/") || [".", ".."].includes(value)) {
      throw new HttpsError("invalid-argument", "Identité Safe Route invalide.");
    }
  }
  function number(value) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) fail("Score Safe Route invalide. Aucun total réinitialisé.");
    return value;
  }
  function add(before, amount) {
    const after = number(before) + number(amount); number(after);
    if (amount > 0 && after <= before) fail("Précision du score insuffisante.");
    return after;
  }
  function validRoute(route) {
    return Array.isArray(route) && route.length > 0 && route.length <= 120 && route.every(location => typeof location === "string" && /^D\d{2}$/.test(location));
  }
  function validateReceipt(r, sessionId, playerId, agencyId) {
    if (r.schemaVersion !== 1 || r.missionId !== ID || r.sessionId !== sessionId || r.playerId !== playerId || r.agencyId !== agencyId ||
        r.kind !== "PERSONAL" || ![Scoring.SCORE_POLICY_VERSION, "classic-v3-frozen-roster"].includes(r.policyVersion) || !validRoute(r.route) || r.locationId !== r.route[r.route.length - 1] ||
        !Number.isSafeInteger(r.agencyParticipantsAtAward) || r.agencyParticipantsAtAward < 1 || r.agencyParticipantsAtAward > 120) fail("Reçu Safe Route incohérent.");
    let calculation;
    try { calculation = Scoring.calculatePersonalAward({ points: r.rawPoints, activeAgencyParticipants: r.agencyParticipantsAtAward, policyVersion: r.policyVersion }); }
    catch (_) { fail("Calcul du reçu Safe Route invalide."); }
    for (const field of ["personalPoints", "agencyPoints", "referenceAgencySize"]) if (r[field] !== calculation[field]) fail("Reçu Safe Route modifié. Aucun deuxième gain.");
  }
  async function run({ sessionId, playerId, actorUid, locationId }, replayOnly) {
    id(sessionId); id(playerId);
    const sessionRef = db.collection("sessions").doc(sessionId), playerRef = sessionRef.collection("players").doc(playerId);
    const receiptRef = sessionRef.collection("personalAwards").doc(`M05-${playerId}`);
    const eventRef = sessionRef.collection("events").doc(`PRORATA_M05__${playerId}`);
    const configured = getMission();
    const mission = { ...configured, route: Array.isArray(configured?.route) ? [...configured.route] : configured?.route };
    return db.runTransaction(async tx => {
      const ss = await tx.get(sessionRef);
      if (!ss.exists || !Object.hasOwn(ss.data(), "participationMode")) return { handled: false };
      const session = ss.data();
      if (session.participationMode !== "EXPLICIT_V1" || session.participationSchemaVersion !== 1) fail("Mode de participation Safe Route inconnu.");
      const [runtime, ps, receiptSnap, eventSnap] = await Promise.all([
        tx.get(db.collection("runtime").doc("active")), tx.get(playerRef), tx.get(receiptRef), tx.get(eventRef)
      ]);
      if (!runtime.exists || runtime.data().sessionId !== sessionId || session.status !== "RUNNING") fail("Cette partie n'est plus en cours. Aucun relais validé.");
      if (!ps.exists) fail("Personnage introuvable. Aucune fiche recréée.");
      const player = ps.data();
      if (typeof actorUid !== "string" || !actorUid || player.uid !== actorUid) throw new HttpsError("permission-denied", "Ce terminal n'est plus autorisé pour ce personnage.");
      try { if (P.participationStatus(player) !== "ACTIVE") throw new Error("inactive"); }
      catch (_) { fail("Ce personnage ne participe plus à Safe Route."); }
      if (!["SIS", "CIA", "KGB", "SDECE"].includes(player.agencyId)) fail("Agence Safe Route invalide.");
      const raw = player.missions?.M05 || {};
      if (["FAILED", "ABANDONED", "DISABLED"].includes(raw.status)) fail("Safe Route a été terminée sans réussite.");
      // The shared normalizer coerces strings and clamps negative indexes.
      // Validate the recorded value first; do not silently repair bad progress.
      const index = Object.hasOwn(raw, "progressIndex") ? raw.progressIndex : 0;
      if (!Number.isSafeInteger(index) || index < 0) fail("Progression Safe Route invalide. Aucun relais remis à zéro.");
      const normalized = normalizePlayerMissions(player), state = normalized.missions.M05 || {};
      if (receiptSnap.exists) {
        const receipt = receiptSnap.data(); validateReceipt(receipt, sessionId, playerId, player.agencyId);
        if (raw.status !== "COMPLETE" || state.status !== "COMPLETE" || raw.progressIndex !== receipt.route.length) fail("Un gain Safe Route existe avec une progression incohérente. Aucun nouveau paiement.");
        return { handled: true, complete: true, completed: false, alreadyComplete: true, currentIndex: receipt.route.length,
          required: receipt.route.length, points: receipt.personalPoints, agencyPoints: receipt.agencyPoints, award: receipt };
      }
      if (eventSnap.exists) fail("Événement Safe Route sans reçu. Aucun gain reconstruit.");
      if (state.status === "COMPLETE") {
        if (raw.status !== "COMPLETE") fail("Progression Safe Route incohérente. Aucune réussite supposée.");
        return { handled: true, complete: true, completed: false, alreadyComplete: true, historicalCompletion: true,
          currentIndex: index, required: index, points: 0 };
      }
      if (replayOnly) fail("Safe Route doit être terminée par ses scans dans l'ordre. Le helper ne crée pas de visite.");
      if (mission.enabled === false || mission.scope !== "PERSONAL" || mission.type !== "SEQUENCE" || state.status !== "ACTIVE" || normalized.activeMissionIds[0] !== ID) fail("Safe Route n'est pas votre mission personnelle active.");
      if (!validRoute(mission.route)) fail("Parcours Safe Route invalide. Aucun itinéraire inventé.");
      if (typeof locationId !== "string" || !/^D\d{2}$/.test(locationId)) throw new HttpsError("invalid-argument", "Lieu Safe Route invalide.");
      if (index >= mission.route.length) fail("Progression Safe Route invalide. Aucun relais sauté ou remis à zéro.");
      const expected = mission.route[index];
      if (locationId !== expected) return { handled: true, complete: false, wrongOrder: true, currentIndex: index, required: mission.route.length, expected };
      const now = Timestamp.now(), nextIndex = index + 1;
      if (nextIndex < mission.route.length) {
        const attempts = state.attempts ?? 0;
        if (!Number.isSafeInteger(attempts) || attempts < 0 || attempts >= Number.MAX_SAFE_INTEGER) fail("Compteur de relais invalide.");
        tx.update(playerRef, { missions: { ...normalized.missions, M05: { ...state, progressIndex: nextIndex,
          progressValue: `${nextIndex}/${mission.route.length}`, lastLocation: locationId, attempts: attempts + 1 } } });
        tx.set(sessionRef.collection("events").doc(`SAFE_ROUTE_STEP__${playerId}__${nextIndex}`), {
          type: "SAFE_ROUTE_STEP", missionId: ID, playerId, agencyId: player.agencyId, locationId, step: nextIndex, required: mission.route.length, createdAt: now
        });
        return { handled: true, complete: false, currentIndex: nextIndex, required: mission.route.length, nextLocation: mission.route[nextIndex] };
      }
      const scoreRef = sessionRef.collection("scores").doc(player.agencyId);
      const [scoreSnap, roster] = await Promise.all([tx.get(scoreRef), session.classicV3 ? {docs:[ps]} : tx.get(sessionRef.collection("players").where("agencyId", "==", player.agencyId))]);
      if (!scoreSnap.exists) fail("Score d'agence manquant. Aucun total inventé.");
      const score = scoreSnap.data();
      if (score.agencyId !== undefined && score.agencyId !== player.agencyId) fail("Identité du score incohérente.");
      const rows = roster.docs.map(doc => ({ ...doc.data(), id: doc.id })); let award;
      try {
        if (rows.length > 120 || !rows.some(row => row.id === playerId)) throw new Error("invalid roster");
        award = Scoring.calculatePersonalAward({ points: mission.pointsAgent, activeAgencyParticipants: Scoring.awardParticipantCount(session, rows, player.agencyId) });
      } catch (_) { fail("Effectif ou gain Safe Route invalide. Aucun calcul depuis les téléphones ou paramètres du joueur."); }
      const personalAfter = add(player.score, award.personalPoints), agencyAfter = add(score.score, award.agencyPoints);
      const contributionsAfter = add(score.personalPoints, award.agencyPoints);
      const next = withMissionCompletion({ ...player, ...normalized }, ID, { progressIndex: nextIndex,
        progressValue: `${nextIndex}/${mission.route.length}`, lastLocation: locationId, completedAt: now,
        pointsAwarded: award.personalPoints, agencyPointsAwarded: award.agencyPoints,
        scorePolicyVersion: award.policyVersion, awardReceiptId: receiptRef.id });
      const receipt = { schemaVersion: 1, sessionId, playerId, agencyId: player.agencyId, missionId: ID, ...award,
        locationId, route: [...mission.route], createdAt: now, participationRevision: player.participation.revision,
        registrationRevision: Number.isSafeInteger(session.registrationRevision) ? session.registrationRevision : null,
        personalScoreBefore: player.score, personalScoreAfter: personalAfter, agencyScoreBefore: score.score, agencyScoreAfter: agencyAfter };
      tx.update(playerRef, { missions: next.missions, completedMissionIds: next.completedMissionIds, activeMissionIds: next.activeMissionIds, score: personalAfter });
      tx.update(scoreRef, { score: agencyAfter, personalPoints: contributionsAfter, updatedAt: now });
      tx.set(receiptRef, receipt);
      tx.set(eventRef, { type: "MISSION_COMPLETE", missionId: ID, playerId, agencyId: player.agencyId, agentCode: player.agentCode,
        pointsAgent: award.personalPoints, agencyPoints: award.agencyPoints, agencyParticipantsAtAward: award.agencyParticipantsAtAward,
        referenceAgencySize: award.referenceAgencySize, scorePolicyVersion: award.policyVersion, receiptId: receiptRef.id, createdAt: now });
      return { handled: true, complete: true, completed: true, currentIndex: nextIndex, required: mission.route.length,
        points: award.personalPoints, agencyPoints: award.agencyPoints, award: receipt };
    });
  }
  return Object.freeze({ scan: args => run(args, false), replay: args => run(args, true) });
}
module.exports = Object.freeze({ createSafeRouteAward });
