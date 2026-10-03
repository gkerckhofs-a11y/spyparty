"use strict";

// A session's existing starting assignments are reusable templates, NOT slots.
// Only the explicit fields below may be reused. Never spread a player document:
// it may contain scores, completed missions, acquired intel or M11 deliveries.
const AGENCIES = ["SIS", "CIA", "KGB", "SDECE"];
const NETWORKS = {
  M08: { source: "M08_NETWORK", category: "COURIER_PASSWORD" },
  M09: { source: "M09_NETWORK", category: "OPERATION_CODE" }
};
const text = value => typeof value === "string" ? value.trim() : "";
const copy = value => JSON.parse(JSON.stringify(value));
const normalized = value => text(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, " ").trim().toUpperCase();

function chooseTemplate(rows, agencyId) {
  // Prefer a registered colleague, then a prepared colleague. Only initial
  // assignment data is read even when the chosen colleague has progressed.
  const candidates = rows.filter(row => row.agencyId === agencyId &&
    ["ACTIVE", "NOT_JOINED"].includes(row.participation?.status));
  candidates.sort((a, b) => Number(b.participation.status === "ACTIVE") -
    Number(a.participation.status === "ACTIVE") || a.id.localeCompare(b.id));
  if (!candidates.length) throw new Error("No session assignment template for this agency");
  return candidates[0];
}

function buildFreshDossier({ template, privateTemplate, agent, agencyId, playerId, token,
  rows, now, normalizePlayerMissions, canonicalAgentCode }) {
  if (typeof normalizePlayerMissions !== "function" || typeof canonicalAgentCode !== "function") {
    throw new Error("Backend dossier helpers are required");
  }
  if (!AGENCIES.includes(agencyId) || template.agencyId !== agencyId) throw new Error("Invalid agency template");
  const route = template.missionRoute08;
  if (!Array.isArray(route) || route[0] !== "M01" || route.some(id => !/^M\d{2}$/.test(id)) ||
      new Set(route).size !== route.length) throw new Error("Invalid session route template");
  const held = (template.confidentialIntel || []).filter(row =>
    ["LEGACY", "M08_NETWORK", "M09_NETWORK"].includes(row.source)).map(row => ({
      id: text(row.id), label: text(row.label), category: text(row.category),
      value: text(row.value), source: row.source
    }));
  const privateObjectives = { playerId, createdAt: now };
  const intelObjectives = {};
  for (const [id, network] of Object.entries(NETWORKS)) {
    const objective = privateTemplate[id];
    if (!objective) {
      if (template.intelObjectives?.[id] || held.some(row => row.source === network.source)) {
        throw new Error("Missing private intel objective");
      }
      privateObjectives[id] = null;
      continue;
    }
    const ownSecrets = held.filter(row => row.source === network.source).map(row => normalized(row.value));
    const answer = text(objective.answer);
    if (!answer || ownSecrets.includes(normalized(answer))) throw new Error("Invalid or self-resolving intel objective");
    const holderCount = rows.filter(row => row.participation?.status === "ACTIVE" &&
      (row.confidentialIntel || []).some(intel => intel.source === network.source &&
        normalized(intel.value) === normalized(answer))).length;
    // Only hints are visible to the new player; answers stay in the private doc.
    const publicObjective = { hint: text(objective.hint), holderCount, targetType: network.category };
    intelObjectives[id] = publicObjective;
    privateObjectives[id] = { ...publicObjective, answer };
  }
  const activeForeign = AGENCIES.filter(id => id !== agencyId && rows.some(row =>
    row.agencyId === id && row.participation?.status === "ACTIVE"));
  const targetCandidates = activeForeign.length ? activeForeign : AGENCIES.filter(id => id !== agencyId);
  const targetUse = id => rows.filter(row => row.agencyId === agencyId &&
    row.participation?.status === "ACTIVE" && row.foreignContactTargetAgencyId === id).length;
  targetCandidates.sort((a, b) => targetUse(a) - targetUse(b) || AGENCIES.indexOf(a) - AGENCIES.indexOf(b));
  const base = {
    routeVersion: text(template.routeVersion),
    randomMissionCount08: route.length - 1,
    randomMissionIds08: route.slice(1), missionRoute08: route.slice(),
    completedMissionIds: [], activeMissionIds: ["M01"],
    missions: { M01: { status: "ACTIVE", contacts: [], startedAt: null, completedAt: null } }
  };
  const missionState = normalizePlayerMissions(base);
  if (missionState.activeMissionIds[0] !== "M01" || missionState.completedMissionIds.length) {
    throw new Error("First personal mission cannot be initialized");
  }
  const protocol = template.recognitionProtocol || {};
  const player = {
    ...base,
    agentKey: playerId, agencyId,
    agentCode: canonicalAgentCode(agencyId, agent.agentCode || agent.agent_code || playerId),
    qrToken: token, uid: null, claimedAt: null,
    agencyName: text(template.agencyName) || agencyId,
    agencyColor: text(template.agencyColor), agencyLogoUrl: text(template.agencyLogoUrl),
    agencyBackgroundUrl: text(template.agencyBackgroundUrl),
    recognitionProtocol: { approachPhrase: text(protocol.approachPhrase),
      confirmationPhrase: text(protocol.confirmationPhrase), gesture: text(protocol.gesture) },
    foreignContactTargetAgencyId: targetCandidates[0],
    routeAssignedAt08: now,
    secretIntelId: text(template.secretIntelId), secretIntelValue: text(template.secretIntelValue),
    secretIntelCategory: text(template.secretIntelCategory) || "INTEL",
    confidentialIntel: held, intelObjectives,
    score: 0, state: "READY", acquiredIntel: [], createdAt: now,
    missions: copy(missionState.missions),
    completedMissionIds: [], activeMissionIds: ["M01"],
    registrationSource: "SCANNED_CARD"
  };
  return { player, privateObjectives };
}

module.exports = Object.freeze({ chooseTemplate, buildFreshDossier });
