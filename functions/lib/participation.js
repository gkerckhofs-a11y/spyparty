"use strict";

/**
 * Lot 02: pure participation model, NOT yet wired into the live game.
 * Store this record under player.participation, separately from player.uid.
 * Callers must authenticate, authorize and persist transitions transactionally.
 * No network status, heartbeat, terminal UID or client-supplied clock is trusted.
 */
const SCHEMA_VERSION = 1;
const AGENCIES = Object.freeze(["SIS", "CIA", "KGB", "SDECE"]);
const STATUSES = Object.freeze(["NOT_JOINED", "ACTIVE", "LEFT", "REMOVED"]);
const UNINITIALIZED = "UNINITIALIZED";
const STATE_KEYS = [
  "schemaVersion", "status", "firstJoinedAtMs", "changedAtMs", "endedAtMs", "revision"
];

function record(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${label} must be an object`);
  }
}

function integer(value, label) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a nonnegative safe integer`);
  }
}

function validateParticipation(state) {
  record(state, "participation");
  if (state.schemaVersion !== SCHEMA_VERSION || !STATUSES.includes(state.status)) {
    throw new Error("Unsupported participation schema or status");
  }
  if (Object.keys(state).length !== STATE_KEYS.length ||
      STATE_KEYS.some(key => !Object.hasOwn(state, key))) {
    throw new Error("Unexpected participation fields");
  }
  integer(state.changedAtMs, "changedAtMs");
  integer(state.revision, "revision");
  for (const key of ["firstJoinedAtMs", "endedAtMs"]) {
    if (state[key] !== null) {
      integer(state[key], key);
      if (state[key] > state.changedAtMs) throw new Error(`${key} is in the future`);
    }
  }
  if (state.status === "NOT_JOINED" &&
      (state.firstJoinedAtMs !== null || state.endedAtMs !== null || state.revision !== 0)) {
    throw new Error("NOT_JOINED cannot contain participation history");
  }
  if (["ACTIVE", "LEFT"].includes(state.status) && state.firstJoinedAtMs === null) {
    throw new Error("A participant must have a first join time");
  }
  if (state.status !== "NOT_JOINED" && state.revision === 0) {
    throw new Error("A transition must have a positive revision");
  }
  const ended = ["LEFT", "REMOVED"].includes(state.status);
  if ((ended && state.endedAtMs !== state.changedAtMs) ||
      (!ended && state.endedAtMs !== null)) {
    throw new Error("Inconsistent participation end time");
  }
  return state;
}

function createParticipation(atMs) {
  integer(atMs, "atMs");
  return Object.freeze({
    schemaVersion: SCHEMA_VERSION,
    status: "NOT_JOINED",
    firstJoinedAtMs: null,
    changedAtMs: atMs,
    endedAtMs: null,
    revision: 0
  });
}

/** Missing old records are unknown, never inferred from uid or claimedAt. */
function participationStatus(player) {
  record(player, "player");
  if (!Object.hasOwn(player, "participation")) return UNINITIALIZED;
  return validateParticipation(player.participation).status;
}

function isActiveParticipant(player) {
  return participationStatus(player) === "ACTIVE";
}

/**
 * JOIN: first validated registration. LEAVE: voluntary departure.
 * REMOVE / REINSTATE: organizer-only commands (authorization belongs to caller).
 * Repeated same-state commands are no-ops. A QR rescan cannot undo a departure.
 * Revision is a guard for future transactions, not a transaction by itself.
 */
function transitionParticipation(state, command, atMs) {
  validateParticipation(state);
  integer(atMs, "atMs");
  if (atMs < state.changedAtMs) throw new Error("Participation time cannot go backwards");
  let next;
  switch (command) {
    case "JOIN":
      if (!["NOT_JOINED", "ACTIVE"].includes(state.status)) {
        throw new Error("A departed participant requires organizer reinstatement");
      }
      next = "ACTIVE";
      break;
    case "LEAVE":
      if (!["ACTIVE", "LEFT"].includes(state.status)) {
        throw new Error("Only an active participant can leave");
      }
      next = "LEFT";
      break;
    case "REMOVE":
      next = "REMOVED";
      break;
    case "REINSTATE":
      if (state.status === "NOT_JOINED") throw new Error("Use JOIN for first registration");
      next = "ACTIVE";
      break;
    default:
      throw new Error("Unsupported participation command");
  }
  if (next === state.status) return Object.freeze({ ...state });
  const result = {
    schemaVersion: SCHEMA_VERSION,
    status: next,
    firstJoinedAtMs: next === "ACTIVE" ? (state.firstJoinedAtMs ?? atMs) : state.firstJoinedAtMs,
    changedAtMs: atMs,
    endedAtMs: ["LEFT", "REMOVED"].includes(next) ? atMs : null,
    revision: state.revision + 1
  };
  validateParticipation(result);
  return Object.freeze(result);
}

/** Rows use the session document id, not the displayed agentCode or a UID. */
function summarizeParticipants(players) {
  if (!Array.isArray(players)) throw new TypeError("players must be an array");
  const seen = new Set();
  const activeByAgency = Object.fromEntries(AGENCIES.map(id => [id, 0]));
  const countsByStatus = Object.fromEntries([...STATUSES, UNINITIALIZED].map(s => [s, 0]));
  for (const player of players) {
    record(player, "player");
    if (typeof player.id !== "string" || !player.id.trim() || player.id !== player.id.trim()) {
      throw new Error("A stable session player id is required");
    }
    if (seen.has(player.id)) throw new Error("Duplicate session player id");
    seen.add(player.id);
    if (!AGENCIES.includes(player.agencyId)) throw new Error("Unknown agency");
    const status = participationStatus(player);
    countsByStatus[status] += 1;
    if (status === "ACTIVE") activeByAgency[player.agencyId] += 1;
  }
  return Object.freeze({
    activeTotal: Object.values(activeByAgency).reduce((a, b) => a + b, 0),
    activeByAgency: Object.freeze(activeByAgency),
    countsByStatus: Object.freeze(countsByStatus),
    needsMigration: countsByStatus[UNINITIALIZED] > 0
  });
}

/** Refuse an ambiguous old/mixed roster instead of undercounting for scoring. */
function countActiveParticipants(players, agencyId) {
  if (agencyId !== undefined && !AGENCIES.includes(agencyId)) throw new Error("Unknown agency");
  const summary = summarizeParticipants(players);
  if (summary.needsMigration) throw new Error("Explicit participation migration required");
  return agencyId === undefined ? summary.activeTotal : summary.activeByAgency[agencyId];
}

module.exports = Object.freeze({
  SCHEMA_VERSION, STATUSES, UNINITIALIZED,
  createParticipation, validateParticipation, participationStatus,
  isActiveParticipant, transitionParticipation, summarizeParticipants, countActiveParticipants
});
