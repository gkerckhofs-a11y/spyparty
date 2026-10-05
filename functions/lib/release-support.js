"use strict";
const P = require("./participation");
const AGENCIES = ["SIS", "CIA", "KGB", "SDECE"];

function createReleaseSupport({ db, Timestamp, HttpsError, getMissions, getContactAwards, normalizePlayerMissions, syncAfter }) {
  const fail = message => { throw new HttpsError("failed-precondition", message); };
  function id(value) { if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) throw new HttpsError("invalid-argument", "Identifiant invalide."); return value; }
  function auth(request, organizer = false) {
    if (!request.auth?.uid) throw new HttpsError("unauthenticated", "Authentification requise.");
    if (organizer && request.auth.token?.organizer !== true) throw new HttpsError("permission-denied", "Intervention réservée à l'organisateur.");
    return request.auth.uid;
  }
  async function prepareAccess(request) {
    const uid = auth(request), sid = id(request.data?.sessionId), pid = id(request.data?.playerId);
    const sessionRef = db.collection("sessions").doc(sid);
    return db.runTransaction(async tx => {
      const accessRef = sessionRef.collection("agencyAccess").doc(uid);
      const [runtime, ss, ps, access] = await Promise.all([tx.get(db.collection("runtime").doc("active")), tx.get(sessionRef),
        tx.get(sessionRef.collection("players").doc(pid)), tx.get(accessRef)]);
      if (!runtime.exists || runtime.data().sessionId !== sid || !ss.exists) fail("Cette session n'est plus active.");
      if (!ps.exists || ps.data().uid !== uid) throw new HttpsError("permission-denied", "Ce terminal ne possède pas ce personnage.");
      const p = ps.data();
      if (!AGENCIES.includes(p.agencyId)) fail("Agence inconnue.");
      if (ss.data().participationMode === "EXPLICIT_V1" && P.participationStatus(p) !== "ACTIVE") fail("Ce personnage a quitté la partie.");
      if (!access.exists || access.data().playerId !== pid || access.data().agencyId !== p.agencyId) {
        tx.set(accessRef, { playerId: pid, agencyId: p.agencyId, createdAt: Timestamp.now() });
      }
      // The rules recheck the current player's UID; a stale index on an old
      // phone does not survive recovery, departure or card reassignment.
      return { ok: true, sessionId: sid, playerId: pid, agencyId: p.agencyId };
    });
  }
  async function rescue(request) {
    const uid = auth(request, true), sid = id(request.data?.sessionId), pid = id(request.data?.playerId);
    const mid = request.data?.missionId;
    if (request.data.confirm !== true || !["M01", "M10", "M15", "M11"].includes(mid)) throw new HttpsError("invalid-argument", "Confirmez l'intervention précise.");
    const sessionRef = db.collection("sessions").doc(sid);
    const result = await db.runTransaction(async tx => {
      const [ss, runtime, roster] = await Promise.all([tx.get(sessionRef), tx.get(db.collection("runtime").doc("active")), tx.get(sessionRef.collection("players"))]);
      if (!ss.exists || ss.data().status !== "RUNNING" || ss.data().gameplayRules?.version !== 2 || !runtime.exists || runtime.data().sessionId !== sid) fail("Intervention réservée à une nouvelle partie V2 en cours.");
      const rows = roster.docs.map(d => ({ ...d.data(), id: d.id, ref: d.ref }));
      if (P.summarizeParticipants(rows).needsMigration) fail("Registre de participants incohérent.");
      const player = rows.find(p => p.id === pid);
      if (!player || P.participationStatus(player) !== "ACTIVE") fail("Choisissez un participant actif.");
      const peers = rows.filter(p => p.agencyId === player.agencyId && P.participationStatus(p) === "ACTIVE");
      const auditRef = sessionRef.collection("organizerInterventions").doc(`${mid}-${mid === "M01" ? pid : player.agencyId}`);
      const audit = await tx.get(auditRef);
      if (audit.exists) return { ok: true, alreadyRecorded: true, agencyId: player.agencyId, message: "Cette intervention est déjà enregistrée. Aucun nouveau gain." };
      const now = Timestamp.now();
      if (mid === "M01") {
        if (peers.length !== 1 || normalizePlayerMissions(player).missions.M01?.status !== "ACTIVE") fail("Family Reunion n'est débloquée ainsi que pour un agent réellement seul dans son agence.");
        const planned = await getContactAwards().plan(tx, sessionRef, [{ playerId: pid, missionId: "M01", zeroPointRelease: true,
          reason: "ORGANIZER_ISOLATION_RELEASE", state: { ...player.missions.M01, isolationRelease: true, progressValue: "Dispense organisateur", contacts: player.missions.M01.contacts || [] } }], null);
        for (const p of planned.patches) tx.update(sessionRef.collection("players").doc(p.playerId), p.patch);
        planned.commit();
      } else {
        const ref = sessionRef.collection("agencyMissions").doc(`${mid}-${player.agencyId}`), ms = await tx.get(ref);
        const minimum = mid === "M11" ? 2 : Math.max(1, Number(getMissions()[mid].requiredParticipants || 3));
        if (peers.length >= minimum) fail("L'effectif permet encore cette épreuve. Cette dispense ne s'applique pas.");
        if (!ms.exists || !["ACTIVE", "AVAILABLE"].includes(ms.data().status)) fail("L'épreuve doit être débloquée et non terminée.");
        tx.update(ref, { status: "FAILED", failureReason: "ORGANIZER_UNDERSTAFFED", failedAt: now, pointsAwarded: 0 });
      }
      tx.set(auditRef, { actorUid: uid, missionId: mid, agencyId: player.agencyId, playerId: pid, reason: "INSUFFICIENT_ACTIVE_MEMBERS", activeCount: peers.length, personalPoints: 0, createdAt: now });
      tx.set(sessionRef.collection("events").doc(`ORGANIZER_RESCUE__${mid}__${player.agencyId}`), {
        type: "ORGANIZER_INTERVENTION", missionId: mid, agencyId: player.agencyId, reason: "INSUFFICIENT_ACTIVE_MEMBERS", pointsAwarded: 0, createdAt: now
      });
      return { ok: true, agencyId: player.agencyId, message: mid === "M01" ? "Agent isolé débloqué sans point personnel et sans rencontre inventée." : "Épreuve collective clôturée sans bonus, faute d'effectif. La suite peut reprendre." };
    });
    try { await syncAfter(sid, result.agencyId, pid); } catch (_) { result.followupPending = true; result.message += " Actualisez le suivi des missions."; }
    return result;
  }
  return Object.freeze({ prepareAccess, rescue });
}
module.exports = Object.freeze({ createReleaseSupport });
