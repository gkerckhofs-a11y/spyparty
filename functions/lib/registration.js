"use strict";

const participation = require("./participation");
const MODE = "EXPLICIT_V1";

/** Lot 03a is opt-in while flexible cards, mission dependencies and UI are pending. */
function creationFields(data, atMs) {
  if (!Object.hasOwn(data, "participationMode")) return { session: {}, player: {} };
  if (data.participationMode !== MODE) throw new Error("Unsupported participation mode");
  return {
    session: { participationMode: MODE, participationSchemaVersion: 1, registrationOpen: true },
    player: { participation: participation.createParticipation(atMs) }
  };
}

function hasExplicitMode(session) {
  return Object.hasOwn(session, "participationMode");
}

/**
 * Called only by claimAgent after authentication. All authoritative records are
 * re-read in ONE transaction; its callback returns a value without outer mutation.
 * No progression, score, mission assignment, or collective document is rewritten.
 * Authorization errors deliberately reveal no UID or QR token.
 */
async function claimPreparedParticipant({ db, sessionId, playerId, uid, token, Timestamp, HttpsError }) {
  if (typeof uid !== "string" || !uid.trim()) {
    throw new HttpsError("unauthenticated", "Authentification requise.");
  }
  const sessionRef = db.collection("sessions").doc(sessionId);
  const playerRef = sessionRef.collection("players").doc(playerId);
  const agentRef = db.collection("agents").doc(playerId);
  const runtimeRef = db.collection("runtime").doc("active");
  return db.runTransaction(async tx => {
    const [runtimeSnap, sessionSnap, agentSnap, playerSnap] = await Promise.all([
      tx.get(runtimeRef), tx.get(sessionRef), tx.get(agentRef), tx.get(playerRef)
    ]);
    if (!runtimeSnap.exists || runtimeSnap.data().sessionId !== sessionId) {
      throw new HttpsError("failed-precondition", "Cette session n'est plus active.");
    }
    if (!sessionSnap.exists) throw new HttpsError("not-found", "Session introuvable.");
    const session = sessionSnap.data();
    if (session.participationMode !== MODE || session.participationSchemaVersion !== 1) {
      throw new HttpsError("failed-precondition", "Version d'inscription non prise en charge.");
    }
    if (!["READY", "RUNNING", "PAUSED", "FINISHED"].includes(session.status)) {
      throw new HttpsError("failed-precondition", "État de session non pris en charge.");
    }
    if (!agentSnap.exists || agentSnap.data().enabled === false || agentSnap.data().qrToken !== token) {
      throw new HttpsError("permission-denied", "Carte inconnue, désactivée ou remplacée.");
    }
    // Flexible new-card admission is lot 03b. Never borrow another player's slot.
    if (!playerSnap.exists) {
      throw new HttpsError("failed-precondition", "Cette carte n'est pas préparée pour cette session de test.");
    }
    const data = playerSnap.data();
    const agent = agentSnap.data();
    const agencyId = String(agent.agencyId || agent.agency_id || agent.agency || "").trim().toUpperCase();
    if (!["SIS", "CIA", "KGB", "SDECE"].includes(agencyId) ||
        data.agencyId !== agencyId || data.agentKey !== playerId || data.qrToken !== token) {
      throw new HttpsError("failed-precondition", "Identité de session incohérente. Contactez l'organisateur.");
    }
    let status;
    try { status = participation.participationStatus(data); }
    catch (_) { throw new HttpsError("failed-precondition", "État de participation invalide."); }
    if (status === "UNINITIALIZED") {
      throw new HttpsError("failed-precondition", "Participation non initialisée : aucune migration automatique.");
    }
    if (["LEFT", "REMOVED"].includes(status)) {
      throw new HttpsError("failed-precondition", "Ce personnage a quitté la partie. Réintégration par l'organisateur requise.");
    }
    if (data.uid && data.uid !== uid) {
      throw new HttpsError("already-exists", "Cette carte est attribuée à un autre terminal. Contactez l'organisateur.");
    }
    if (status === "ACTIVE") {
      if (data.uid !== uid) {
        throw new HttpsError("failed-precondition", "Récupération de terminal par l'organisateur requise.");
      }
      // Reopening one's own dossier is not a new registration, even when closed.
      return data;
    }
    if (!["READY", "RUNNING"].includes(session.status) || session.registrationOpen !== true) {
      throw new HttpsError("failed-precondition", "Les inscriptions sont fermées ou la partie est en pause.");
    }
    const now = Timestamp.now();
    const next = participation.transitionParticipation(data.participation, "JOIN", now.toMillis());
    const patch = { participation: next, uid, claimedAt: data.claimedAt || now };
    tx.update(playerRef, patch);
    return { ...data, ...patch };
  });
}

module.exports = Object.freeze({ MODE, creationFields, hasExplicitMode, claimPreparedParticipant });
