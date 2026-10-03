"use strict";

const P = require("./participation");
const MODE = "EXPLICIT_V1";
const AGENCIES = ["SIS", "CIA", "KGB", "SDECE"];

// Pure check also used inside gameplay transactions: departure is not a UID test.
function assertActiveIfInitialized(player, HttpsError) {
  if (!Object.hasOwn(player || {}, "participation")) return; // legacy compatibility
  let status;
  try { status = P.participationStatus(player); }
  catch (_) { throw new HttpsError("failed-precondition", "Participation invalide."); }
  if (status !== "ACTIVE") throw new HttpsError("failed-precondition", "Ce personnage ne participe plus aux actions de cette partie.");
}

function createDepartureHandlers({ db, Timestamp, HttpsError, reconcileFullCell, reconcileFlash = async () => {}, reconcileContacts = async () => {}, reconcileIntel = async () => {} }) {
  const fail = (code, message) => { throw new HttpsError(code, message); };
  const id = (value, label) => {
    if (typeof value !== "string" || !value || value.length > 128 || value !== value.trim() ||
        value.includes("/") || value === "." || value === "..") fail("invalid-argument", label + " invalide.");
    return value;
  };
  const authenticate = (request, organizer = false) => {
    if (!request.auth?.uid) fail("unauthenticated", "Authentification requise.");
    if (organizer && request.auth.token?.organizer !== true) fail("permission-denied", "Action réservée à l'organisateur.");
  };
  const sessionData = (runtime, snap, sessionId) => {
    if (!runtime.exists || runtime.data().sessionId !== sessionId || !snap.exists) {
      fail("failed-precondition", "Cette session n'est plus active.");
    }
    const s = snap.data();
    if (s.participationMode !== MODE || s.participationSchemaVersion !== 1) {
      fail("failed-precondition", "Disponible uniquement dans une session de test à participation explicite.");
    }
    return s;
  };
  const rowsFrom = snap => {
    const rows = snap.docs.map(doc => ({ ...doc.data(), id: doc.id }));
    try { if (P.summarizeParticipants(rows).needsMigration) throw new Error("Unknown participation"); }
    catch (_) { fail("failed-precondition", "Effectif non initialisé ou incohérent. Aucune migration automatique."); }
    return rows;
  };

  async function roster(request) {
    authenticate(request, true);
    const sessionId = id(request.data?.sessionId, "Session");
    const sessionRef = db.collection("sessions").doc(sessionId);
    return db.runTransaction(async tx => {
      const [runtime, sessionSnap, rosterSnap] = await Promise.all([
        tx.get(db.collection("runtime").doc("active")), tx.get(sessionRef), tx.get(sessionRef.collection("players"))
      ]);
      const session = sessionData(runtime, sessionSnap, sessionId);
      const rows = rowsFrom(rosterSnap);
      const summary = P.summarizeParticipants(rows);
      return { ok: true, sessionId, status: session.status, activeCount: summary.activeTotal,
        activeDistribution: summary.activeByAgency,
        players: rows.map(row => ({ playerId: row.id, agentCode: row.agentCode, agencyId: row.agencyId,
          status: row.participation.status, revision: row.participation.revision })) };
    });
  }

  async function reconcile(sessionId, agencyId, includeContacts = true) {
    try {
      // Attempt both dependencies even if one fails. Preserve the existing API flag.
      const results = await Promise.allSettled([
        reconcileFullCell(sessionId, agencyId), reconcileFlash(sessionId, agencyId),
        ...(includeContacts ? [reconcileContacts(sessionId), reconcileIntel(sessionId)] : [])
      ]);
      return results.some(result => result.status === "rejected");
    } catch (_) {
      // Participation has already committed. Do not report a failed departure.
      // The player trigger and resume reconciliation can retry the same M02 safely.
      return true;
    }
  }

  async function change(request, command) {
    authenticate(request, command === "REMOVE");
    const input = request.data || {};
    const sessionId = id(input.sessionId, "Session");
    const playerId = id(input.playerId, "Personnage");
    if (input.confirm !== true || !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0 ||
        input.expectedRevision >= Number.MAX_SAFE_INTEGER) fail("invalid-argument", "Confirmation et révision du personnage requises.");
    const sessionRef = db.collection("sessions").doc(sessionId);
    const playerRef = sessionRef.collection("players").doc(playerId);
    const eventRef = sessionRef.collection("participationEvents").doc(`EXIT__${playerId}__${input.expectedRevision + 1}`);
    const result = await db.runTransaction(async tx => {
      const [runtime, sessionSnap, playerSnap, eventSnap] = await Promise.all([
        tx.get(db.collection("runtime").doc("active")), tx.get(sessionRef), tx.get(playerRef), tx.get(eventRef)
      ]);
      const session = sessionData(runtime, sessionSnap, sessionId);
      if (!["READY", "RUNNING", "PAUSED"].includes(session.status)) fail("failed-precondition", "Cette partie ne permet plus de départ.");
      if (!playerSnap.exists) fail("not-found", "Personnage introuvable.");
      const player = playerSnap.data();
      let status;
      try { status = P.participationStatus(player); }
      catch (_) { fail("failed-precondition", "Participation invalide."); }
      if (status === P.UNINITIALIZED) fail("failed-precondition", "Participation non initialisée.");
      const wanted = command === "LEAVE" ? "LEFT" : "REMOVED";
      // A lost-response retry may occur after uid was detached. Only the actor
      // recorded by the committed operation can acknowledge that same operation.
      if (eventSnap.exists) {
        const event = eventSnap.data();
        if (event.actorUid === request.auth.uid && event.command === command &&
            event.playerId === playerId && event.revision === player.participation.revision &&
            player.participation.status === wanted) {
          return { ok: true, alreadyApplied: true, sessionId, playerId, agencyId: player.agencyId,
            status: wanted, revision: player.participation.revision };
        }
        fail("failed-precondition", "Cette demande est obsolète. Actualisez la liste.");
      }
      if (command === "LEAVE" && player.uid !== request.auth.uid) fail("permission-denied", "Vous ne pouvez quitter que votre propre personnage.");
      if (player.participation.revision !== input.expectedRevision) fail("failed-precondition", "Le personnage a changé. Actualisez avant de confirmer.");
      if (status === wanted) return { ok: true, alreadyApplied: true, sessionId, playerId,
        agencyId: player.agencyId, status, revision: player.participation.revision };
      if (command === "LEAVE" && status !== "ACTIVE") fail("failed-precondition", "Seul un participant actif peut démissionner.");
      if (!Number.isSafeInteger(session.registrationRevision) || session.registrationRevision < 0 ||
          session.registrationRevision >= Number.MAX_SAFE_INTEGER) fail("failed-precondition", "Révision d'effectif invalide.");
      const rows = rowsFrom(await tx.get(sessionRef.collection("players")));
      const now = Timestamp.now();
      const next = P.transitionParticipation(player.participation, command, now.toMillis());
      const summary = P.summarizeParticipants(rows.map(row => row.id === playerId ? { ...row, participation: next } : row));
      // No mission, score, acquired intel or first registration date is reset.
      tx.update(playerRef, { participation: next, uid: null, terminalRevokedAt: now });
      tx.update(sessionRef, { registrationRevision: session.registrationRevision + 1,
        activeParticipantCount: summary.activeTotal, activeDistribution: summary.activeByAgency });
      tx.set(eventRef, { type: "PARTICIPANT_EXIT", command, playerId, agencyId: player.agencyId,
        actorUid: request.auth.uid, formerUid: player.uid || null, previousStatus: status, status: next.status,
        revision: next.revision, registrationRevision: session.registrationRevision + 1, createdAt: now });
      return { ok: true, alreadyApplied: false, sessionId, playerId, agencyId: player.agencyId,
        status: next.status, revision: next.revision };
    });
    return { ...result, reconciliationPending: await reconcile(sessionId, result.agencyId) };
  }

  /** Entry guard for all player callables with sessionId/playerId. */
  async function guard(request) {
    const sessionId = id(request.data?.sessionId, "Session");
    const sessionSnap = await db.collection("sessions").doc(sessionId).get();
    if (!sessionSnap.exists || !Object.hasOwn(sessionSnap.data(), "participationMode")) return;
    authenticate(request);
    const session = sessionSnap.data();
    if (session.participationMode !== MODE || session.participationSchemaVersion !== 1) fail("failed-precondition", "Version de participation inconnue.");
    const playerId = id(request.data?.playerId, "Personnage");
    const snap = await sessionSnap.ref.collection("players").doc(playerId).get();
    if (!snap.exists || snap.data().uid !== request.auth.uid) fail("permission-denied", "Ce terminal n'est plus autorisé pour ce personnage.");
    if (!Object.hasOwn(snap.data(), "participation")) fail("failed-precondition", "Participation non initialisée.");
    assertActiveIfInitialized(snap.data(), HttpsError);
  }

  async function afterResume(sessionId) {
    const sessionSnap = await db.collection("sessions").doc(sessionId).get();
    if (!sessionSnap.exists || sessionSnap.data().participationMode !== MODE) return [];
    const pending = [];
    for (const agencyId of AGENCIES) if (await reconcile(sessionId, agencyId, false)) pending.push(agencyId);
    const globalResults = await Promise.allSettled([reconcileContacts(sessionId), reconcileIntel(sessionId)]);
    if (globalResults.some(result => result.status === "rejected")) return [...new Set([...pending, ...AGENCIES])];
    return pending;
  }

  return Object.freeze({ roster, leave: request => change(request, "LEAVE"),
    remove: request => change(request, "REMOVE"), guard, afterResume });
}
module.exports = Object.freeze({ createDepartureHandlers, assertActiveIfInitialized });
