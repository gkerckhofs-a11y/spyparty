"use strict";
const P = require("./participation");
function createSessionAccess({ db, HttpsError }) {
  const fail = (code, message) => { throw new HttpsError(code, message); };
  function id(value) {
    if (typeof value !== "string" || !value || value.length > 128 || value.includes("/") || value.trim() !== value) fail("invalid-argument", "Identité de session invalide.");
    return value;
  }
  async function open(request) {
    if (!request.auth?.uid) fail("unauthenticated", "Authentification requise.");
    const sessionId = id(request.data?.sessionId), playerId = id(request.data?.playerId), uid = request.auth.uid;
    const ref = db.collection("sessions").doc(sessionId);
    return db.runTransaction(async tx => {
      const [runtime, session, player, existing] = await Promise.all([
        tx.get(db.collection("runtime").doc("active")), tx.get(ref),
        tx.get(ref.collection("players").doc(playerId)), tx.get(ref.collection("members").doc(uid))
      ]);
      if (!runtime.exists || runtime.data().sessionId !== sessionId || !session.exists || !player.exists || player.data().uid !== uid) fail("permission-denied", "Ce terminal n'est plus autorisé pour ce personnage.");
      if (session.data().participationMode === "EXPLICIT_V1") {
        try { if (P.participationStatus(player.data()) !== "ACTIVE") throw new Error("inactive"); }
        catch (_) { fail("permission-denied", "Ce personnage ne participe plus à la partie."); }
      }
      const agencyId = player.data().agencyId;
      if (!["SIS", "CIA", "KGB", "SDECE"].includes(agencyId)) fail("failed-precondition", "Agence incohérente.");
      if (!existing.exists || existing.data().playerId !== playerId || existing.data().agencyId !== agencyId) {
        tx.set(ref.collection("members").doc(uid), { playerId, agencyId });
      }
      return { ok: true, sessionId, playerId };
    });
  }
  return Object.freeze({ open });
}
module.exports = Object.freeze({ createSessionAccess });
