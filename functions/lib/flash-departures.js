"use strict";
const P = require("./participation");
const MODE = "EXPLICIT_V1";
const AGENCIES = ["SIS", "CIA", "KGB", "SDECE"];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const explicit = s => s?.participationMode === MODE && s.participationSchemaVersion === 1;
const active = p => P.participationStatus(p) === "ACTIVE";
const sort = values => [...values].sort();

function activationPlayers(session, rows) {
  if (!Object.hasOwn(session, "participationMode")) return null;
  if (!explicit(session) || P.summarizeParticipants(rows).needsMigration) throw new Error("Invalid explicit Flash roster");
  return rows.filter(active);
}
function shouldSync(before, after) {
  return !!after?.participation && !!after.agencyId &&
    (before?.participation?.status !== after.participation.status ||
      before?.flashM11?.scanned !== after.flashM11?.scanned);
}

/** Recheck ownership and participation in the scan/answer transaction itself. */
async function assertActor({ tx, sessionRef, playerId, player, HttpsError }) {
  const sessionSnap = await tx.get(sessionRef);
  if (!sessionSnap.exists || !Object.hasOwn(sessionSnap.data(), "participationMode")) return;
  const snap = await tx.get(sessionRef.collection("players").doc(playerId));
  if (!explicit(sessionSnap.data()) || sessionSnap.data().status !== "RUNNING" || !snap.exists ||
      !active(snap.data()) || !player.uid || snap.data().uid !== player.uid) {
    throw new HttpsError("failed-precondition", "Ce terminal ne peut plus agir dans Flash Transmission.");
  }
}

/**
 * Only the frozen M11 assignments are obligations. Preserve every expected code,
 * initial assignment, validation and timer. Supplemental codes use PRIVATE
 * notifications; they never overwrite a holder's original flashM11 delivery.
 * All reads precede writes; a retried callback has no external side effects.
 */
async function sync({ db, sessionId, agencyId, mission, checkmateEnabled, Timestamp, HttpsError, gameElapsedMs }) {
  const fail = message => { throw new HttpsError("failed-precondition", message); };
  if (!AGENCIES.includes(agencyId)) fail("Agence Flash inconnue.");
  const sessionRef = db.collection("sessions").doc(sessionId);
  const missionRef = sessionRef.collection("agencyMissions").doc(`M11-${agencyId}`);
  const secretRef = sessionRef.collection("admin").doc(`flashM11_${agencyId}`);
  const checkmateRef = sessionRef.collection("agencyMissions").doc(`M12-${agencyId}`);
  const scoreRef = sessionRef.collection("scores").doc(agencyId);
  const awardRef = sessionRef.collection("agencyAwards").doc(`M11-${agencyId}`);
  return db.runTransaction(async tx => {
    const [runtimeSnap, sessionSnap, missionSnap] = await Promise.all([
      tx.get(db.collection("runtime").doc("active")), tx.get(sessionRef), tx.get(missionRef)
    ]);
    if (!sessionSnap.exists || !Object.hasOwn(sessionSnap.data(), "participationMode")) return { supported: false };
    const session = sessionSnap.data();
    if (!explicit(session)) fail("Mode de participation Flash inconnu.");
    const state = missionSnap.exists ? missionSnap.data() : {};
    const result = { supported: true, expired: state.status === "FAILED", newlyExpired: false,
      status: state.status || "LOCKED", remainingMs: 0,
      validatedCount: state.validatedCount || 0, required: state.requiredParticipants || 0 };
    if (!runtimeSnap.exists || runtimeSnap.data().sessionId !== sessionId ||
        !["RUNNING", "PAUSED"].includes(session.status)) return { ...result, ignored: true };
    if (state.status !== "ACTIVE" || mission.enabled === false) return result;
    const duration = state.durationMinutes;
    if (state.mode !== "CODE_EXCHANGE_V2" || !Number.isFinite(duration) || duration <= 0 ||
        !Number.isFinite(state.startedGameElapsedMs) || state.startedGameElapsedMs < 0) fail("État Flash incomplet : aucune réinitialisation automatique.");
    const now = Timestamp.now();
    result.remainingMs = Math.max(0, duration * 60000 - Math.max(0, gameElapsedMs(session, now.toMillis()) - state.startedGameElapsedMs));
    if (session.status === "PAUSED") return { ...result, deferred: true };
    const [secretSnap, rosterSnap, checkmateSnap, scoreSnap, awardSnap] = await Promise.all([
      tx.get(secretRef), tx.get(sessionRef.collection("players").where("agencyId", "==", agencyId)),
      tx.get(checkmateRef), tx.get(scoreRef), tx.get(awardRef)
    ]);
    if (!secretSnap.exists) fail("Distribution secrète Flash introuvable.");
    const rows = rosterSnap.docs.map(doc => ({ ...doc.data(), id: doc.id }));
    try { if (P.summarizeParticipants(rows).needsMigration) throw new Error("Missing participation"); }
    catch (_) { fail("Effectif Flash non initialisé ou incohérent."); }
    const byId = new Map(rows.map(p => [p.id, p]));
    const secret = secretSnap.data();
    const originalIds = secret.participantIds;
    const original = state.assignments;
    if (!Array.isArray(originalIds) || new Set(originalIds).size !== originalIds.length || !original ||
        originalIds.length !== Object.keys(original).length || originalIds.some(id => !byId.has(id) || !original[id])) {
      fail("Une fiche ou une affectation Flash manque. Utilisez le retrait, pas la suppression.");
    }
    const assignments = Object.fromEntries(Object.entries(original).map(([id, a]) => [id, { ...a }]));
    for (const id of originalIds) {
      const status = P.participationStatus(byId.get(id));
      if (status === "NOT_JOINED") fail("Une carte non inscrite figure dans les obligations Flash.");
      if (["LEFT", "REMOVED"].includes(status) && !assignments[id].excused) {
        Object.assign(assignments[id], { excused: true, excusedAt: now, excusedReason: status });
      }
    }
    const requiredIds = sort(originalIds.filter(id => !assignments[id].excused && active(byId.get(id))));
    const required = requiredIds.length;
    const validatedCount = requiredIds.filter(id => assignments[id].validated === true).length;
    const scannedCount = requiredIds.filter(id => assignments[id].scanned === true).length;
    const failure = result.remainingMs === 0 ? "COUNTDOWN_EXPIRED" : required < 2 ? "INSUFFICIENT_ACTIVE_PARTICIPANTS" : "";
    const complete = !failure && validatedCount === required;
    const patch = { assignments, requiredParticipants: required, validatedCount, scannedCount, progressValue: `${validatedCount}/${required}` };
    const pendingWrites = [];
    if (failure || complete) {
      const status = complete ? "COMPLETE" : "FAILED";
      const points = state.cells ? Number(state.pointsAwarded || 0) : complete ? mission.pointsAgency : 0;
      if (!Number.isFinite(points) || points < 0 || awardSnap.exists) fail("Récompense Flash incohérente ou déjà enregistrée.");
      if (complete && !state.cells) {
        if (!scoreSnap.exists) fail("Score Flash manquant.");
        const score = scoreSnap.data();
        const total = (score.score ?? 0) + points, bonus = (score.agencyBonus ?? 0) + points;
        if (![total, bonus].every(Number.isFinite)) fail("Score Flash invalide.");
        pendingWrites.push(["update", scoreRef, { score: total, agencyBonus: bonus, updatedAt: now }]);
        pendingWrites.push(["set", awardRef, { missionId: "M11", agencyId, points, completedAt: now, requiredPlayerIds: requiredIds }]);
      }
      Object.assign(patch, { status, pointsAwarded: points, updatedAt: now,
        ...(complete ? { completedAt: now } : { failedAt: now, failureReason: failure }) });
      const cm = checkmateSnap.exists ? checkmateSnap.data() : {};
      if (checkmateEnabled && !["ACTIVE", "COMPLETE"].includes(cm.status)) pendingWrites.push(["set", checkmateRef,
        { ...cm, missionId: "M12", agencyId, status: "ACTIVE", startedAt: cm.startedAt || now, progressValue: cm.progressValue || "0/4", updatedAt: now }]);
      // Checkmate must retain its time clue even when M11 cannot continue.
      const reward = mission.intelReward;
      if (reward && typeof reward.value === "string" && reward.value.trim()) {
        const payload = { id: reward.id || "I102", name: reward.name || "Flash Transmission", category: reward.category || "TIME",
          value: reward.value.trim(), visibility: reward.visibility || "AGENCY", sourceMission: "M11" };
        for (const row of rows.filter(active)) {
          const acquired = Array.isArray(row.acquiredIntel) ? row.acquiredIntel : [];
          if (!acquired.some(i => i && i.id === payload.id)) pendingWrites.push(["update", sessionRef.collection("players").doc(row.id), { acquiredIntel: [...acquired, payload] }]);
        }
      }
      pendingWrites.push(["set", sessionRef.collection("events").doc(`FLASH_TERMINAL_V1__${agencyId}`),
        { type: complete ? "AGENCY_MISSION_COMPLETE" : "AGENCY_MISSION_FAILED", missionId: "M11", agencyId,
          pointsAgency: points, reason: failure, progressValue: patch.progressValue, createdAt: now }]);
      for (const [method, ref, data] of pendingWrites) tx[method](ref, data);
      tx.update(missionRef, patch);
      return { ...result, status, expired: !!failure, newlyExpired: !!failure, complete, required, validatedCount, reason: failure };
    }
    const codes = secret.ownCodesByPlayer || {};
    const deliveries = secret.deliveriesByPlayer || {};
    const reroutes = { ...(secret.reroutesByRecipient || {}) };
    const load = Object.fromEntries(requiredIds.map(id => [id, 0]));
    const pendingRecipients = requiredIds.filter(id => !assignments[id].validated);
    const originalHolder = recipient => originalIds.filter(id => deliveries[id]?.recipientPlayerId === recipient);
    for (const recipient of pendingRecipients) {
      const owners = originalHolder(recipient);
      if (!codes[recipient] || owners.length !== 1 || deliveries[owners[0]].code !== codes[recipient]) fail("Distribution Flash incohérente.");
      const holder = reroutes[recipient]?.holderPlayerId || owners[0];
      if (requiredIds.includes(holder) && holder !== recipient) load[holder]++;
    }
    for (const recipient of pendingRecipients) {
      const owner = originalHolder(recipient)[0];
      let relay = reroutes[recipient];
      if (!relay && requiredIds.includes(owner)) continue;
      if (relay && (relay.code !== codes[recipient] || !Number.isSafeInteger(relay.revision) || relay.revision < 1)) fail("Historique de retransmission invalide.");
      if (!relay || !requiredIds.includes(relay.holderPlayerId) || relay.holderPlayerId === recipient) {
        const candidates = requiredIds.filter(id => id !== recipient).sort((a, b) =>
          Number(assignments[b].scanned === true) - Number(assignments[a].scanned === true) || load[a] - load[b] || a.localeCompare(b));
        const holderPlayerId = candidates[0];
        if (!holderPlayerId) fail("Aucun porteur distinct disponible.");
        relay = { holderPlayerId, recipientPlayerId: recipient, recipientAgentCode: assignments[recipient].agentCode || byId.get(recipient).agentCode,
          code: codes[recipient], originalHolderPlayerId: owner, revision: (relay?.revision || 0) + 1, delivered: false, assignedAt: now };
        reroutes[recipient] = relay; load[holderPlayerId]++;
      }
      if (!relay.delivered && assignments[relay.holderPlayerId].scanned === true) {
        const notificationRef = sessionRef.collection("players").doc(relay.holderPlayerId).collection("notifications")
          .doc(`M11_RELAY_${agencyId}_${recipient}_${relay.revision}`);
        pendingWrites.push(["set", notificationRef, { type: "M11_CODE", category: "MISSION", priority: "URGENT", status: "NEW",
          title: "FLASH À RETRANSMETTRE", missionId: "M11", code: relay.code, recipientAgentCode: relay.recipientAgentCode,
          message: `Un porteur a quitté la partie. Code ${relay.code} — à transmettre à l'Agent ${relay.recipientAgentCode}. Cette transmission s'ajoute aux codes déjà reçus.`,
          read: false, createdAt: now }]);
        reroutes[recipient] = { ...relay, delivered: true, deliveredAt: now };
      }
    }
    if (!same(reroutes, secret.reroutesByRecipient || {})) pendingWrites.push(["update", secretRef, { reroutesByRecipient: reroutes }]);
    if (Object.keys(patch).some(k => !same(patch[k], state[k]))) pendingWrites.push(["update", missionRef, { ...patch, updatedAt: now }]);
    for (const [method, ref, data] of pendingWrites) tx[method](ref, data);
    return { ...result, required, validatedCount, changed: pendingWrites.length > 0 };
  });
}
module.exports = Object.freeze({ activationPlayers, shouldSync, assertActor, sync });
