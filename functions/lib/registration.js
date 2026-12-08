"use strict";

const participation = require("./participation");
const dossier = require("./registration-dossier");
const MODE = "EXPLICIT_V1";
const AGENCIES = ["SIS", "CIA", "KGB", "SDECE"];

/** Experimental opt-in. Never migrate or activate ordinary sessions implicitly. */
function creationFields(data, atMs, config = {}) {
  if (!Object.hasOwn(data, "participationMode")) return { session: {}, player: {} };
  if (data.participationMode !== MODE) throw new Error("Unsupported participation mode");
  const configuredMax = config.maxPlayers ?? 120;
  if (!Number.isSafeInteger(configuredMax) || configuredMax < 12 || configuredMax > 120) {
    throw new Error("Invalid configured capacity");
  }
  const capacity = data.participantCapacity ?? configuredMax;
  if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > configuredMax) {
    throw new Error("Invalid participant capacity");
  }
  return {
    session: { participationMode: MODE, participationSchemaVersion: 1, registrationOpen: true,
      participantCapacity: capacity, registrationRevision: 0, activeParticipantCount: 0,
      activeDistribution: Object.fromEntries(AGENCIES.map(id => [id, 0])) },
    player: { participation: participation.createParticipation(atMs) }
  };
}

function hasExplicitMode(session) {
  return Object.hasOwn(session, "participationMode");
}

/**
 * Retains the 03a entry-point name for the existing handler. Admission now also
 * accepts unprepared cards. Read all authoritative records before any write.
 * Each admission writes the same session revision: concurrent admission and
 * capacity checks conflict and retry as a single Firestore transaction.
 */
async function claimPreparedParticipant({ db, sessionId, playerId, uid, token, Timestamp, HttpsError,
  normalizePlayerMissions, canonicalAgentCode, prepareGameplay }) {
  if (typeof uid !== "string" || !uid.trim()) {
    throw new HttpsError("unauthenticated", "Authentification requise.");
  }
  const sessionRef = db.collection("sessions").doc(sessionId);
  const playersRef = sessionRef.collection("players");
  const playerRef = playersRef.doc(playerId);
  const agentRef = db.collection("agents").doc(playerId);
  const runtimeRef = db.collection("runtime").doc("active");
  const privateRef = sessionRef.collection("privateIntelObjectives").doc(playerId);
  const joinRef = sessionRef.collection("registrationEvents").doc(`JOIN-${playerId}`);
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
    const agent = agentSnap.data();
    const agencyId = String(agent.agencyId || agent.agency_id || agent.agency || "").trim().toUpperCase();
    if (!AGENCIES.includes(agencyId)) throw new HttpsError("failed-precondition", "Agence inconnue pour cette carte.");
    const data = playerSnap.exists ? playerSnap.data() : null;
    if (data) {
      if (data.agencyId !== agencyId || data.agentKey !== playerId || data.qrToken !== token) {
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
        if (data.uid !== uid) throw new HttpsError("failed-precondition", "Récupération de terminal par l'organisateur requise.");
        return data; // A rescan by the owner stays entirely read-only.
      }
    }
    if (!["READY", "RUNNING"].includes(session.status) || session.registrationOpen !== true) {
      throw new HttpsError("failed-precondition", "Les inscriptions sont fermées ou la partie est en pause.");
    }
    if (!Number.isSafeInteger(session.participantCapacity) || session.participantCapacity < 1 ||
        session.participantCapacity > 120 || !Number.isSafeInteger(session.registrationRevision) ||
        session.registrationRevision < 0 || session.registrationRevision >= Number.MAX_SAFE_INTEGER) {
      throw new HttpsError("failed-precondition", "Capacité d'inscription non initialisée. Préparez une nouvelle session de test.");
    }
    if (session.classicV3 && session.status !== "READY") {
      throw new HttpsError("failed-precondition", "Effectif V3 figé au lancement : aucune admission supplémentaire automatique. Contactez la régie.");
    }
    const [rosterSnap, joinSnap] = await Promise.all([tx.get(playersRef), tx.get(joinRef)]);
    const rows = rosterSnap.docs.map(doc => ({ ...doc.data(), id: doc.id }));
    let summary;
    try {
      summary = participation.summarizeParticipants(rows);
      if (summary.needsMigration) throw new Error("Migration required");
    } catch (_) {
      throw new HttpsError("failed-precondition", "Effectif non initialisé ou incohérent : aucune migration automatique.");
    }
    if (joinSnap.exists) throw new HttpsError("failed-precondition", "Une inscription existe déjà dans l'historique. Contactez l'organisateur.");
    if (rows.some(row => row.id !== playerId && row.uid === uid)) {
      throw new HttpsError("already-exists", "Ce terminal possède déjà une autre carte dans cette partie.");
    }
    if (summary.activeTotal >= session.participantCapacity) {
      throw new HttpsError("resource-exhausted", "La capacité globale de la partie est atteinte.");
    }
    const now = Timestamp.now();
    let fresh = null;
    if (!data) {
      let template;
      try { template = dossier.chooseTemplate(rows, agencyId); }
      catch (_) { throw new HttpsError("failed-precondition", "Aucun modèle de dossier disponible pour cette agence."); }
      const [templatePrivate, ownPrivate] = await Promise.all([
        tx.get(sessionRef.collection("privateIntelObjectives").doc(template.id)), tx.get(privateRef)
      ]);
      if (!templatePrivate.exists || ownPrivate.exists) {
        throw new HttpsError("failed-precondition", "Dossier privé absent ou déjà existant. Contactez l'organisateur.");
      }
      try {
        fresh = dossier.buildFreshDossier({ template, privateTemplate: templatePrivate.data(),
          agent, agencyId, playerId, token, rows, now, normalizePlayerMissions, canonicalAgentCode });
      } catch (_) {
        throw new HttpsError("failed-precondition", "Le dossier de cette carte ne peut pas être initialisé en sécurité.");
      }
    }
    const original = data || fresh.player;
    const gameplay = prepareGameplay ? await prepareGameplay({ tx, sessionRef, session, playerId, player: original }) : { patch: {}, save() {} };
    const state = data ? data.participation : participation.createParticipation(now.toMillis());
    const next = participation.transitionParticipation(state, "JOIN", now.toMillis());
    const patch = { ...gameplay.patch, participation: next, uid, claimedAt: original.claimedAt || now };
    const activeDistribution = { ...summary.activeByAgency, [agencyId]: summary.activeByAgency[agencyId] + 1 };
    gameplay.save();
    // No existing dossier, score or collective document is rewritten.
    if (data) tx.update(playerRef, patch);
    else {
      tx.set(playerRef, { ...original, ...patch });
      tx.set(privateRef, fresh.privateObjectives);
    }
    tx.update(sessionRef, { activeParticipantCount: summary.activeTotal + 1,
      activeDistribution, registrationRevision: session.registrationRevision + 1 });
    tx.set(joinRef, { type: "PARTICIPANT_JOINED", playerId, agencyId,
      source: data ? "PREPARED_CARD" : "SCANNED_CARD", createdAt: now,
      participationRevision: next.revision, registrationRevision: session.registrationRevision + 1 });
    return { ...original, ...patch };
  });
}

module.exports = Object.freeze({ MODE, creationFields, hasExplicitMode, claimPreparedParticipant });
