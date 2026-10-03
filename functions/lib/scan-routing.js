"use strict";
const P = require("./participation");
const { createLocationProof } = require("./location-proof");
const PERSONAL = Object.freeze(["M03", "M04", "M05", "M06", "M13"]);
const COLLECTIVE = Object.freeze(["M10", "M15", "M11"]);
const SCANNABLE = Object.freeze([...PERSONAL, ...COLLECTIVE]);

function createScanRouting({ db, HttpsError, getMissions, normalizePlayerMissions }) {
  const fail = (code, text) => { throw new HttpsError(code, text); };
  const locationProof = createLocationProof({ db, HttpsError });
  function identifier(value, label) {
    if (typeof value !== "string" || !value.trim() || value.length > 128 || value.includes("/") || [".", ".."].includes(value)) {
      fail("invalid-argument", label + " invalide.");
    }
    return value.trim();
  }
  async function read(request) {
    if (!request.auth?.uid) fail("unauthenticated", "Authentification requise.");
    const sessionId = identifier(request.data?.sessionId, "Session");
    const playerId = identifier(request.data?.playerId, "Personnage");
    const sessionRef = db.collection("sessions").doc(sessionId);
    // A consistent read-only snapshot: proof, ownership and mission eligibility.
    // No scan, countdown, agency synchronization or LOCATION_SCAN event here.
    return db.runTransaction(async tx => {
      const [runtime, ss, ps] = await Promise.all([
        tx.get(db.collection("runtime").doc("active")), tx.get(sessionRef),
        tx.get(sessionRef.collection("players").doc(playerId))
      ]);
      if (!runtime.exists || runtime.data().sessionId !== sessionId || !ss.exists || ss.data().status !== "RUNNING") {
        fail("failed-precondition", "Cette partie n'est pas en cours. Aucun scan n'a été validé.");
      }
      if (!ps.exists || ps.data().uid !== request.auth.uid) fail("permission-denied", "Ce terminal n'est plus autorisé pour ce personnage.");
      const session = ss.data(), player = ps.data();
      if (Object.hasOwn(session, "participationMode")) {
        if (session.participationMode !== "EXPLICIT_V1" || session.participationSchemaVersion !== 1) fail("failed-precondition", "Mode de participation inconnu.");
        try { if (P.participationStatus(player) !== "ACTIVE") throw new Error("Not active"); }
        catch (_) { fail("failed-precondition", "Ce personnage ne participe plus aux actions de la partie."); }
      }
      const { locationId, location } = await locationProof.resolveInTransaction(tx, session, request.data);
      const snapshots = await Promise.all(COLLECTIVE.map(id => tx.get(sessionRef.collection("agencyMissions").doc(`${id}-${player.agencyId}`))));
      const agency = Object.fromEntries(snapshots.map((snap, i) => [COLLECTIVE[i], snap.exists ? snap.data() : {}]));
      const missions = getMissions(), normalized = normalizePlayerMissions(player), choices = [];
      for (const id of SCANNABLE) {
        const mission = missions[id];
        if (!mission || mission.enabled === false) continue;
        let eligible = false;
        if (PERSONAL.includes(id)) {
          eligible = mission.scope === "PERSONAL" && normalized.activeMissionIds[0] === id && normalized.missions[id]?.status === "ACTIVE";
        } else if (mission.scope === "AGENCY") {
          const state = agency[id];
          eligible = (id === "M11" ? state.status === "ACTIVE" : ["AVAILABLE", "ACTIVE"].includes(state.status));
          if (id === "M11") eligible = eligible && !!state.assignments?.[playerId] && state.assignments[playerId].excused !== true;
          if (id === "M10" && state.status === "ACTIVE" && Array.isArray(state.requiredPlayerIds) && state.requiredPlayerIds.length) {
            eligible = eligible && state.requiredPlayerIds.includes(playerId);
          }
        }
        if (eligible) choices.push({ missionId: id, name: mission.name || id, scope: mission.scope });
      }
      return { sessionId, playerId, locationId, location, session, player, agency, choices };
    });
  }
  function selectedMission(snapshot, request) {
    const raw = request.data?.missionId;
    // Only older sessions may use the historical priority chain without a choice.
    if (raw === undefined || raw === null || raw === "") {
      if (!Object.hasOwn(snapshot.session, "participationMode")) return null;
      fail("failed-precondition", "Choisissez la mission à laquelle appliquer ce QR. Aucun scan n'a été validé.");
    }
    if (typeof raw !== "string" || !SCANNABLE.includes(raw)) fail("invalid-argument", "Cette mission ne se valide pas par un QR de lieu.");
    if (!snapshot.choices.some(c => c.missionId === raw)) fail("failed-precondition", "Cette mission n'est plus disponible pour vous. Revenez au terminal avant de scanner.");
    const mission = getMissions()[raw], { locationId, playerId, agency } = snapshot;
    if (["M03", "M06", "M10"].includes(raw) && locationId !== mission.locationId) fail("failed-precondition", "Ce QR ne correspond pas au lieu demandé par la mission choisie.");
    if (raw === "M04" && !["D03", "D10"].includes(locationId)) fail("failed-precondition", "Ce QR n'est pas un poste de la mission Eyes Only.");
    if (raw === "M11" && locationId !== agency.M11.assignments[playerId].locationId) fail("failed-precondition", "Ce QR n'est pas votre poste assigné pour Flash Transmission.");
    return raw;
  }
  async function prepare(request) {
    const snapshot = await read(request);
    return { missionId: selectedMission(snapshot, request), locationId: snapshot.locationId, location: snapshot.location };
  }
  async function resolve(request) { return (await prepare(request)).missionId; }
  async function choices(request) {
    const result = await read(request);
    return { ok: true, sessionId: result.sessionId, playerId: result.playerId, locationId: result.locationId, choices: result.choices };
  }
  return Object.freeze({ prepare, resolve, choices });
}
module.exports = Object.freeze({ createScanRouting, SCANNABLE });
