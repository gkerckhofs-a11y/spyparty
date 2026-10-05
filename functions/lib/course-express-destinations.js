"use strict";
const { randomInt } = require("node:crypto");
const P = require("./participation");
const MODE = "ASSIGNED_TWO_V1";

/** New sessions only. The session stores an eligible named pool; each player
 * draws two distinct destinations once, in the transaction starting M13.
 * Never select a destination from a scan request, regenerate on reconnect,
 * or reset an existing clock/progress to install the new rule. */
function createCourseDestinations({ db, Timestamp, HttpsError, getMission, normalizePlayerMissions,
  gameElapsedMs, timestampMs, nowMs = () => Date.now(), randomIndex = randomInt }) {
  const fail = text => { throw new HttpsError("failed-precondition", text); };
  const own = (value, key) => Object.hasOwn(value, key);
  function namedRows(value) {
    if (!Array.isArray(value) || value.length < 2 || value.length > 100 || new Set(value.map(r => r?.locationId)).size !== value.length ||
        value.some(r => !r || typeof r.locationId !== "string" || !/^D\d{2}$/.test(r.locationId) ||
          typeof r.name !== "string" || !r.name.trim() || r.name.length > 160 || /[\u0000-\u001f\u007f]/.test(r.name))) fail("Catalogue Course Express invalide : deux lieux distincts nommés sont nécessaires.");
    return value.map(r => ({ locationId: r.locationId, name: r.name }));
  }
  function enabled(session) {
    if (!own(session, "courseExpressMode")) return false;
    if (session.courseExpressMode !== MODE || session.participationMode !== "EXPLICIT_V1" || session.participationSchemaVersion !== 1) fail("Mode Course Express incompatible. Aucune ancienne course transformée.");
    return true;
  }
  async function creationFields(participationMode) {
    if (participationMode !== "EXPLICIT_V1") return {};
    const mission = getMission();
    const allowed = mission.allowedLocations ?? [];
    if (!Array.isArray(allowed) || allowed.some(id => typeof id !== "string" || !/^D\d{2}$/.test(id)) || new Set(allowed).size !== allowed.length) fail("Liste des lieux autorisés de Course Express invalide.");
    const snap = await db.collection("locations").get();
    const pool = namedRows(snap.docs.filter(doc => doc.data().enabled !== false && /^D\d{2}$/.test(doc.id) && (!allowed.length || allowed.includes(doc.id)))
      .map(doc => ({ locationId: doc.id, name: doc.data().name })).sort((a, b) => a.locationId.localeCompare(b.locationId)));
    return { courseExpressMode: MODE, courseExpressPool: pool, courseExpressOrdered: mission.ordered === true };
  }
  function read(session, state) {
    if (!enabled(session)) return null;
    const pool = namedRows(session.courseExpressPool);
    const assignment = state.destinationAssignment;
    if (!assignment || assignment.version !== MODE || assignment.requiredScans !== 2 || typeof assignment.ordered !== "boolean" ||
        assignment.ordered !== session.courseExpressOrdered || !Array.isArray(assignment.destinations) || assignment.destinations.length !== 2) fail("Les deux destinations de Course Express ne sont pas encore attribuées. Revenez au terminal ; aucun point libre n'est accepté.");
    const destinations = namedRows(assignment.destinations);
    if (destinations.some(d => !pool.some(p => p.locationId === d.locationId && p.name === d.name))) fail("Destinations Course Express incohérentes. Aucun nouveau tirage automatique.");
    return { destinations, allowed: destinations.map(d => d.locationId), required: 2, ordered: assignment.ordered };
  }
  async function start(sessionId, playerId) {
    const sessionRef = db.collection("sessions").doc(sessionId), playerRef = sessionRef.collection("players").doc(playerId);
    return db.runTransaction(async tx => {
      const ss = await tx.get(sessionRef);
      if (!ss.exists || !enabled(ss.data())) return { handled: false };
      const session = ss.data();
      const [ps, runtime] = await Promise.all([tx.get(playerRef), tx.get(db.collection("runtime").doc("active"))]);
      if (!ps.exists) fail("Personnage Course Express introuvable.");
      const player = ps.data(), normalized = normalizePlayerMissions(player);
      if (normalized.activeMissionIds[0] !== "M13" || normalized.missions.M13?.status !== "ACTIVE") return { handled: true, activation: null };
      const raw = player.missions?.M13 || {};
      if (["COMPLETE", "FAILED", "ABANDONED", "DISABLED"].includes(raw.status)) fail("La course est déjà terminée. Aucune destination réattribuée.");
      if (session.status !== "RUNNING" || !runtime.exists || runtime.data().sessionId !== sessionId) return { handled: true, activation: null };
      if (P.participationStatus(player) !== "ACTIVE") return { handled: true, activation: null };
      const hasAssignment = own(raw, "destinationAssignment");
      if (hasAssignment) read(session, raw);
      const hasClock = raw.startedGameElapsedMs !== undefined && raw.startedGameElapsedMs !== null;
      if (hasAssignment && hasClock) return { handled: true, activation: null };
      if (!hasAssignment && (hasClock || raw.startedAt || (raw.scannedLocations !== undefined && (!Array.isArray(raw.scannedLocations) || raw.scannedLocations.length)))) fail("Course déjà commencée sans destinations. Aucun effacement de progression ni nouveau délai.");
      if (hasAssignment && (raw.startedAt || (raw.scannedLocations || []).length)) fail("Chrono manquant pour une course déjà engagée. Aucun redémarrage automatique.");
      const current = nowMs(), gameStart = timestampMs(session.startedAt), mission = getMission();
      if (!Number.isFinite(current) || !gameStart || gameStart > current || !Number.isFinite(mission.durationMinutes) || mission.durationMinutes < 1) fail("Horloge ou durée Course Express invalide.");
      const now = Timestamp.fromMillis(current);
      let assignment = raw.destinationAssignment;
      if (!hasAssignment) {
        const pool = namedRows(session.courseExpressPool);
        // Exclude a place disabled since this session's creation, without ever
        // rerolling an assignment already shown to a player.
        const activePool = [];
        for (const row of pool) {
          const live = await tx.get(db.collection("locations").doc(row.locationId));
          if (live.exists && live.data().enabled !== false) activePool.push(row);
        }
        if (activePool.length < 2) fail("Moins de deux destinations actives. Aucun chrono lancé.");
        const i = randomIndex(activePool.length);
        if (!Number.isInteger(i) || i < 0 || i >= activePool.length) fail("Tirage Course Express invalide.");
        const first = activePool.splice(i, 1)[0], j = randomIndex(activePool.length);
        if (!Number.isInteger(j) || j < 0 || j >= activePool.length) fail("Tirage Course Express invalide.");
        assignment = { version: MODE, requiredScans: 2, ordered: session.courseExpressOrdered,
          destinations: [first, activePool[j]], assignedAt: now };
      }
      const elapsed = gameElapsedMs(session, current);
      tx.update(playerRef, { missions: { ...(player.missions || {}), M13: {
        ...(normalized.missions.M13 || {}), ...raw, status: "ACTIVE", destinationAssignment: assignment,
        startedAt: now, startedGameElapsedMs: elapsed, durationMinutes: mission.durationMinutes,
        requiredScans: 2, scannedLocations: [], progressValue: "0/2"
      } }, activeMissionIds: normalized.activeMissionIds });
      return { handled: true, activation: { missionId: "M13", startedGameElapsedMs: elapsed, destinations: assignment.destinations } };
    });
  }
  return Object.freeze({ creationFields, enabled, read, start });
}
module.exports = Object.freeze({ createCourseDestinations, MODE });
