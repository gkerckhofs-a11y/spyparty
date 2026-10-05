"use strict";
const participation = require("./participation");
const AGENCIES = ["SIS", "CIA", "KGB", "SDECE"];

// Rules re-check this grant against the live player document on every read.
// It never substitutes for ownership and does not grant access to a dossier.
function createAgencyAccess({ db, Timestamp, HttpsError }) {
  const fail = (code, message) => { throw new HttpsError(code, message); };
  return async function prepareAgencyMissionAccess(request) {
    const uid = request.auth?.uid;
    if (typeof uid !== "string" || !uid || uid.includes("/")) fail("unauthenticated", "Authentification requise.");
    const data = request.data;
    if (!data || Object.keys(data).sort().join(",") !== "playerId,sessionId" ||
        [data.sessionId, data.playerId].some(v => typeof v !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(v))) {
      fail("invalid-argument", "Fiche et session requises pour les missions d'agence.");
    }
    const sessionRef = db.collection("sessions").doc(data.sessionId);
    const playerRef = sessionRef.collection("players").doc(data.playerId);
    const grantRef = sessionRef.collection("agencyAccess").doc(uid);
    return db.runTransaction(async tx => {
      const [sessionSnap, playerSnap, grantSnap] = await Promise.all([
        tx.get(sessionRef), tx.get(playerRef), tx.get(grantRef)
      ]);
      if (!sessionSnap.exists || !["READY", "RUNNING", "PAUSED", "FINISHED"].includes(sessionSnap.data().status)) fail("failed-precondition", "Session indisponible.");
      if (!playerSnap.exists || playerSnap.data().uid !== uid) fail("permission-denied", "Cette fiche n'appartient plus à ce terminal.");
      const session = sessionSnap.data(), player = playerSnap.data();
      if (!AGENCIES.includes(player.agencyId)) fail("failed-precondition", "Agence incohérente.");
      if (Object.hasOwn(session, "participationMode")) {
        let active = false;
        try { active = session.participationMode === "EXPLICIT_V1" && session.participationSchemaVersion === 1 && participation.participationStatus(player) === "ACTIVE"; } catch (_) {}
        if (!active) fail("permission-denied", "Ce personnage n'est pas actif dans cette session.");
      }
      const grant = grantSnap.exists ? grantSnap.data() : null;
      if (!grant || grant.version !== 1 || grant.playerId !== data.playerId || grant.agencyId !== player.agencyId) {
        tx.set(grantRef, { version: 1, playerId: data.playerId, agencyId: player.agencyId, updatedAt: Timestamp.now() });
      }
      return { ok: true, sessionId: data.sessionId, playerId: data.playerId, agencyId: player.agencyId };
    });
  };
}
module.exports = Object.freeze({ createAgencyAccess });
