"use strict";
const P = require("./participation");
function createParticipantAdmin({ db, Timestamp, HttpsError, withPersonalMissionExit, reconcile }) {
  const fail = (code, message) => { throw new HttpsError(code, message); };
  async function act(request) {
    if (!request.auth?.uid) fail("unauthenticated", "Authentification requise.");
    if (request.auth.token?.organizer !== true) fail("permission-denied", "Action réservée à l'organisateur.");
    const { sessionId, playerId, action, expectedRevision, confirm } = request.data || {};
    if (![sessionId, playerId].every(v => typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v)) ||
        !["REINSTATE", "WAIVE_ISOLATED_M01"].includes(action) || confirm !== true || !Number.isSafeInteger(expectedRevision)) fail("invalid-argument", "Confirmation de gestion incomplète.");
    const ref = db.collection("sessions").doc(sessionId), pRef = ref.collection("players").doc(playerId);
    const eventRef = ref.collection("participationEvents").doc(`${action}__${playerId}__${expectedRevision}`);
    const result = await db.runTransaction(async tx => {
      const [runtime, ss, ps, event, roster] = await Promise.all([
        tx.get(db.collection("runtime").doc("active")), tx.get(ref), tx.get(pRef), tx.get(eventRef), tx.get(ref.collection("players"))
      ]);
      if (!runtime.exists || runtime.data().sessionId !== sessionId || !ss.exists || ss.data().participationMode !== "EXPLICIT_V1" ||
          !["READY", "RUNNING", "PAUSED"].includes(ss.data().status) || !ps.exists) fail("failed-precondition", "Session de test ou personnage indisponible.");
      const p = ps.data();
      if (event.exists) {
        if (event.data().actorUid !== request.auth.uid) fail("permission-denied", "Demande déjà utilisée.");
        return { ok: true, alreadyApplied: true, sessionId, playerId, action };
      }
      if (p.participation?.revision !== expectedRevision) fail("failed-precondition", "La participation a changé. Actualisez la liste.");
      const rows = roster.docs.map(d => ({ ...d.data(), id: d.id }));
      let summary;
      try { summary = P.summarizeParticipants(rows); if (summary.needsMigration) throw new Error("unknown"); }
      catch (_) { fail("failed-precondition", "Registre de participation incohérent."); }
      const now = Timestamp.now();
      if (action === "REINSTATE") {
        if (!["LEFT", "REMOVED"].includes(p.participation.status)) fail("failed-precondition", "Ce personnage n'est pas parti.");
        if (summary.activeTotal >= ss.data().participantCapacity) fail("resource-exhausted", "Capacité maximale atteinte.");
        const participation = P.transitionParticipation(p.participation, "REINSTATE", now.toMillis());
        tx.update(pRef, { participation, uid: null });
        tx.update(ref, { activeParticipantCount: summary.activeTotal + 1,
          activeDistribution: { ...summary.activeByAgency, [p.agencyId]: summary.activeByAgency[p.agencyId] + 1 },
          registrationRevision: ss.data().registrationRevision + 1 });
      } else {
        if (p.participation.status !== "ACTIVE" || p.missions?.M01?.status !== "ACTIVE" ||
            rows.some(row => row.id !== playerId && row.agencyId === p.agencyId && row.participation.status === "ACTIVE")) {
          fail("failed-precondition", "La dispense est réservée à un participant isolé dont Family Reunion est encore active.");
        }
        const next = withPersonalMissionExit(p, "M01", "ABANDONED", {
          familyWaived: true, waiverReason: "ISOLATED_PARTICIPANT", pointsAwarded: 0, endedAt: now
        });
        tx.update(pRef, { missions: next.missions, completedMissionIds: next.completedMissionIds, activeMissionIds: next.activeMissionIds });
      }
      tx.set(eventRef, { type: action, playerId, actorUid: request.auth.uid, createdAt: now, expectedRevision });
      return { ok: true, alreadyApplied: false, sessionId, playerId, action };
    });
    let reconciliationPending = false;
    try { await reconcile(sessionId, playerId); } catch (_) { reconciliationPending = true; }
    return { ...result, reconciliationPending, recoveryRequired: action === "REINSTATE" };
  }
  return Object.freeze({ act });
}
module.exports = Object.freeze({ createParticipantAdmin });
