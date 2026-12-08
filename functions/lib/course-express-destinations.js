"use strict";
const { randomInt } = require("node:crypto");
const P = require("./participation");
const MODE = "ASSIGNED_PAIR_V1";
function invalid() { throw new Error("Configuration des deux destinations Course Express invalide."); }
function rows(value, pair = false) {
  if (!Array.isArray(value) || value.length < 2 || value.length > 100 || (pair && value.length !== 2)) invalid();
  const result = value.map(row => {
    if (!row || typeof row.locationId !== "string" || !/^D\d{2}$/.test(row.locationId) ||
        typeof row.name !== "string" || !row.name.trim() || row.name.length > 160 || /[\u0000-\u001f\u007f]/.test(row.name)) invalid();
    return { locationId: row.locationId, name: row.name };
  });
  if (new Set(result.map(r => r.locationId)).size !== result.length) invalid();
  return result;
}
function policy(session) {
  if (!Object.hasOwn(session, "courseExpressMode") && !Object.hasOwn(session, "courseExpressPool")) return null;
  if (session.courseExpressMode !== MODE || session.participationMode !== "EXPLICIT_V1" || session.participationSchemaVersion !== 1) invalid();
  return rows(session.courseExpressPool);
}
function assignment(state, pool) {
  if (state.destinationMode !== MODE) invalid();
  const pair = rows(state.destinations, true);
  if (!pair.every(r => pool.some(p => p.locationId === r.locationId && p.name === r.name))) invalid();
  return pair;
}
function choose(pool) {
  const remaining = rows(pool);
  const first = remaining.splice(randomInt(remaining.length), 1)[0];
  return [first, remaining[randomInt(remaining.length)]];
}
function createCourseExpressDestinations({ db, Timestamp, HttpsError, normalizePlayerMissions, getMission, gameElapsedMs }) {
  const fail = text => { throw new HttpsError("failed-precondition", text); };
  async function creationFields(sessionFields, request) {
    if (request.courseExpressMode === undefined) return {};
    if (request.courseExpressMode !== MODE || sessionFields.participationMode !== "EXPLICIT_V1" || sessionFields.participationSchemaVersion !== 1) fail("Les deux destinations nécessitent le mode inscriptions souples.");
    const mission = getMission();
    const allowed = mission.allowedLocations ?? [];
    if (!Array.isArray(allowed) || allowed.some(id => typeof id !== "string" || !/^D\d{2}$/.test(id))) fail("Liste des lieux de Course Express invalide.");
    const catalogue = await db.collection("locations").get();
    let pool;
    try {
      pool = rows(catalogue.docs.filter(doc => doc.data().enabled !== false && (!allowed.length || allowed.includes(doc.id)))
        .map(doc => ({ locationId: doc.id, name: doc.data().name }))).sort((a,b) => a.locationId.localeCompare(b.locationId));
    } catch (_) { fail("Course Express exige au moins deux lieux actifs nommés. Aucune nouvelle partie créée."); }
    return { courseExpressMode: MODE, courseExpressPool: pool };
  }
  // Called by the existing activation helper, including after a late arrival or
  // card recovery. Assignment and initial clock are committed together once.
  async function activate(sessionId, playerId) {
    const ref = db.collection("sessions").doc(sessionId), playerRef = ref.collection("players").doc(playerId);
    return db.runTransaction(async tx => {
      const [ss, ps] = await Promise.all([tx.get(ref), tx.get(playerRef)]);
      if (!ss.exists) return false;
      const session = ss.data(); let pool;
      try { pool = policy(session); } catch (_) { fail("Mode Course Express incomplet. Contactez l'organisateur."); }
      if (!pool) return false;
      if (!ps.exists) return true;
      const player = ps.data(), normalized = normalizePlayerMissions(player), raw = player.missions?.M13 || {};
      const mission = getMission();
      if (normalized.activeMissionIds[0] !== "M13" || mission.enabled === false || normalized.missions.M13?.status !== "ACTIVE") return true;
      if (session.status !== "RUNNING") return true;
      const runtime = await tx.get(db.collection("runtime").doc("active"));
      if (!runtime.exists || runtime.data().sessionId !== sessionId) return true;
      try { if (P.participationStatus(player) !== "ACTIVE") return true; }
      catch (_) { fail("Participation Course Express invalide."); }
      const scans = raw.scannedLocations ?? [];
      if (!Array.isArray(scans) || scans.some(id => typeof id !== "string")) fail("Progression Course Express invalide.");
      let pair;
      if (raw.destinationMode !== undefined || raw.destinations !== undefined) {
        try { pair = assignment(raw, pool); } catch (_) { fail("Destinations enregistrées incohérentes. Aucun nouveau tirage."); }
      } else {
        if (scans.length || raw.startedAt || (raw.startedGameElapsedMs !== undefined && raw.startedGameElapsedMs !== null)) fail("Course déjà engagée sans destinations. Aucune conversion en cours de mission.");
        const live = await tx.get(db.collection("locations"));
        const enabled = new Set(live.docs.filter(doc => doc.data().enabled !== false).map(doc => doc.id));
        const eligible = pool.filter(row => enabled.has(row.locationId));
        if (eligible.length < 2) fail("Deux lieux de Course Express ne sont pas disponibles. Le chrono n'a pas démarré.");
        pair = choose(eligible);
      }
      if (raw.startedGameElapsedMs !== undefined && raw.startedGameElapsedMs !== null) return true;
      if (scans.length) fail("Chrono manquant malgré une progression. Aucun délai redonné.");
      const duration = mission.durationMinutes ?? 5;
      if (typeof duration !== "number" || !Number.isFinite(duration) || duration < 1 || duration > 1440) fail("Durée Course Express invalide.");
      const now = Timestamp.now(), elapsed = gameElapsedMs(session, now.toMillis());
      tx.update(playerRef, { missions: { ...(player.missions || {}), M13: {
        ...normalized.missions.M13, ...raw, status: "ACTIVE", destinationMode: MODE, destinations: pair,
        startedAt: session.classicV3 ? null : now, startedGameElapsedMs: session.classicV3 ? null : elapsed, durationMinutes: duration, requiredScans: 2,
        scannedLocations: [], progressValue: "0/2"
      } } });
      return true;
    });
  }
  return Object.freeze({ creationFields, activate });
}
module.exports = Object.freeze({ MODE, policy, assignment, choose, createCourseExpressDestinations });
