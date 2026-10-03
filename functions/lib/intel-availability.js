"use strict";
const crypto = require("node:crypto");
const P = require("./participation");
const NETWORKS = Object.freeze({
  M08: { source: "M08_NETWORK", category: "COURIER_PASSWORD", label: "MOT DE PASSE INTERCEPTÉ" },
  M09: { source: "M09_NETWORK", category: "OPERATION_CODE", label: "NOM D'OPÉRATION INTERCEPTÉ" }
});
const terminal = s => ["COMPLETE", "FAILED", "ABANDONED", "DISABLED"].includes(s);
const text = v => typeof v === "string" ? v.trim() : "";
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const digest = v => crypto.createHash("sha256").update(v).digest("hex");

function shouldSync(before, after) {
  if (!after?.participation) return false;
  if (before?.participation?.status !== after.participation.status) return true;
  return Object.keys(NETWORKS).some(id => before?.missions?.[id]?.status !== after.missions?.[id]?.status);
}

/**
 * One bounded transaction for the session (up to 120 character documents).
 * Never rewrites private objectives, scores, missions, timers or old knowledge.
 * The current roster and private objectives are read BEFORE any writes, so a
 * concurrent departure or admission forces Firestore to retry the plan.
 */
function createIntelAvailability({ db, Timestamp, HttpsError, getMissions, normalizePlayerMissions, normalizeAnswer }) {
  const fail = message => { throw new HttpsError("failed-precondition", message); };
  async function sync(sessionId) {
    const sessionRef = db.collection("sessions").doc(sessionId);
    return db.runTransaction(async tx => {
      const [runtimeSnap, sessionSnap] = await Promise.all([
        tx.get(db.collection("runtime").doc("active")), tx.get(sessionRef)
      ]);
      if (!sessionSnap.exists || !Object.hasOwn(sessionSnap.data(), "participationMode")) return { supported: false };
      const session = sessionSnap.data();
      if (session.participationMode !== "EXPLICIT_V1" || session.participationSchemaVersion !== 1) fail("Mode de participation des renseignements inconnu.");
      if (!runtimeSnap.exists || runtimeSnap.data().sessionId !== sessionId || session.status !== "RUNNING") {
        return { supported: true, deferred: true, reissued: 0 };
      }
      const ledgerRef = sessionRef.collection("admin").doc("intelReissueLedger");
      const [rosterSnap, objectivesSnap, ledgerSnap] = await Promise.all([
        tx.get(sessionRef.collection("players")), tx.get(sessionRef.collection("privateIntelObjectives")), tx.get(ledgerRef)
      ]);
      const rows = rosterSnap.docs.map(doc => ({ ...doc.data(), id: doc.id }));
      if (rows.length > 120) fail("Effectif hors capacité pour la réconciliation des renseignements.");
      try { if (P.summarizeParticipants(rows).needsMigration) throw new Error("Uninitialized"); }
      catch (_) { fail("Effectif des renseignements non initialisé ou incohérent. Aucune migration automatique."); }
      const active = rows.filter(p => P.participationStatus(p) === "ACTIVE").sort((a, b) => a.id.localeCompare(b.id));
      const objectives = new Map(objectivesSnap.docs.map(doc => [doc.id, doc.data()]));
      const originalById = new Map(rows.map(p => [p.id, p]));
      const knowledge = new Map(active.map(p => {
        if (p.confidentialIntel !== undefined && !Array.isArray(p.confidentialIntel)) fail("Dossier de renseignements invalide.");
        return [p.id, [...(p.confidentialIntel || [])]];
      }));
      const currentMissions = getMissions();
      const groups = new Map();
      for (const player of active) {
        const normalized = normalizePlayerMissions(player);
        for (const [missionId, network] of Object.entries(NETWORKS)) {
          const mission = currentMissions[missionId];
          if (!mission || mission.enabled === false || mission.adaptiveIntel === false || terminal(normalized.missions[missionId]?.status)) continue;
          const objective = objectives.get(player.id)?.[missionId];
          const answer = text(objective?.answer);
          if (!answer) {
            if (player.intelObjectives?.[missionId]) fail("Objectif privé manquant : aucune réponse de remplacement inventée.");
            continue; // Explicit sessions may still contain a non-adaptive legacy mission.
          }
          const normalizedAnswer = normalizeAnswer(answer);
          if (!normalizedAnswer) fail("Objectif de renseignement invalide.");
          const key = `${missionId}:${normalizedAnswer}`;
          if (!groups.has(key)) groups.set(key, { key, missionId, network, answer, normalizedAnswer, seekers: [] });
          groups.get(key).seekers.push(player.id);
        }
      }
      const ledger = ledgerSnap.exists ? ledgerSnap.data() : { schemaVersion: 1, entries: {} };
      if (ledger.schemaVersion !== 1 || !ledger.entries || typeof ledger.entries !== "object" || Array.isArray(ledger.entries)) fail("Historique de redistribution invalide.");
      const entries = { ...ledger.entries };
      const notes = [];
      let reissued = 0, waiting = 0;
      const publicUpdates = new Map();
      const now = Timestamp.now();
      function holders(group) {
        return active.filter(p => knowledge.get(p.id).some(i => i?.source === group.network.source &&
          normalizeAnswer(text(i.value)) === group.normalizedAnswer));
      }
      for (const group of [...groups.values()].sort((a, b) => a.key.localeCompare(b.key))) {
        let known = holders(group);
        // A holder who is also a seeker is not sufficient for their own mission.
        const uncovered = () => group.seekers.some(id => !known.some(p => p.id !== id));
        if (uncovered()) {
          const candidates = active.filter(p => !group.seekers.includes(p.id) && objectives.has(p.id) &&
            normalizeAnswer(text(objectives.get(p.id)?.[group.missionId]?.answer)) !== group.normalizedAnswer &&
            !known.some(holder => holder.id === p.id));
          candidates.sort((a, b) => knowledge.get(a.id).length - knowledge.get(b.id).length || a.id.localeCompare(b.id));
          if (candidates.length) {
            const carrier = candidates[0];
            const hash = digest(group.key);
            const previous = entries[hash];
            if (previous && (!Number.isSafeInteger(previous.revision) || previous.revision < 1 || previous.revision >= Number.MAX_SAFE_INTEGER)) fail("Révision de redistribution invalide.");
            const revision = (previous?.revision || 0) + 1;
            knowledge.get(carrier.id).push({ id: `${group.missionId}-RELAY-${hash}`, label: group.network.label,
              category: group.network.category, source: group.network.source, value: group.answer,
              reissued: true, receivedAt: now });
            entries[hash] = { missionId: group.missionId, holderPlayerId: carrier.id, revision, reissuedAt: now };
            notes.push({ playerId: carrier.id, id: `INTEL_RELAY_${hash}_${revision}`, payload: {
              type: "FEED", status: "NEW", category: "MISSION", priority: "IMPORTANT", missionId: group.missionId,
              title: "RENSEIGNEMENT À REMETTRE EN CIRCULATION", read: false, createdAt: now,
              message: `Le Centre vous confie un renseignement supplémentaire. ${group.network.label} : ${group.answer}. D'autres agents en ont besoin : échangez discrètement. Il reste disponible dans vos renseignements.`
            } });
            reissued++; known = holders(group);
          }
        }
        for (const playerId of group.seekers) {
          const player = originalById.get(playerId);
          const objective = objectives.get(playerId)[group.missionId];
          const previous = player.intelObjectives?.[group.missionId] || {};
          const holderCount = known.filter(p => p.id !== playerId).length;
          if (holderCount === 0) waiting++;
          const publicObjective = { hint: previous.hint || objective.hint || "Renseignement à identifier auprès des autres agents.",
            targetType: previous.targetType || objective.targetType || group.network.category,
            holderCount, availability: holderCount ? "READY" : "WAITING_FOR_HOLDER" };
          if (!same(previous, publicObjective)) {
            if (!publicUpdates.has(playerId)) publicUpdates.set(playerId, { ...(player.intelObjectives || {}) });
            publicUpdates.get(playerId)[group.missionId] = publicObjective;
          }
        }
      }
      // Up to 120 dossier updates + 240 private messages + one ledger. Bound it
      // explicitly; do not split a partly committed redistribution into batches.
      const patches = [];
      for (const player of active) {
        const patch = {};
        if (!same(knowledge.get(player.id), player.confidentialIntel || [])) patch.confidentialIntel = knowledge.get(player.id);
        if (publicUpdates.has(player.id)) patch.intelObjectives = publicUpdates.get(player.id);
        if (Object.keys(patch).length) patches.push({ playerId: player.id, patch });
      }
      if (patches.length + notes.length + (reissued ? 1 : 0) > 400) fail("Réconciliation trop volumineuse : intervention organisateur requise.");
      for (const { playerId, patch } of patches) tx.update(sessionRef.collection("players").doc(playerId), patch);
      for (const note of notes) tx.set(sessionRef.collection("players").doc(note.playerId).collection("notifications").doc(note.id), note.payload);
      if (reissued) tx.set(ledgerRef, { ...ledger, entries });
      // No answers or holder identities in the result or a public event stream.
      return { supported: true, reissued, waiting, changedPlayers: patches.length };
    });
  }
  return Object.freeze({ sync });
}
module.exports = Object.freeze({ createIntelAvailability, shouldSync });
