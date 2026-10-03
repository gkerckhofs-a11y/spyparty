"use strict";

// Lot 05a. Only EXPLICIT_V1 sessions; no migration or user departure API here.
const participation = require("./participation");
const MODE = "EXPLICIT_V1";
const ROSTER_VERSION = 1;
const AGENCIES = ["SIS", "CIA", "KGB", "SDECE"];
const sorted = values => [...values].sort();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const completedM01 = player => player?.missions?.M01?.status === "COMPLETE" ||
  (Array.isArray(player?.completedMissionIds) && player.completedMissionIds.includes("M01"));

function explicit(session) {
  return session?.participationMode === MODE && session.participationSchemaVersion === 1;
}

function rowsFrom(snapshot, HttpsError) {
  const rows = snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id }));
  try {
    if (participation.summarizeParticipants(rows).needsMigration) throw new Error("Missing state");
  } catch (_) {
    throw new HttpsError("failed-precondition", "Effectif Full Cell non initialisé ou incohérent.");
  }
  return rows;
}

function validateIds(ids, HttpsError) {
  if (!Array.isArray(ids) || ids.some(id => typeof id !== "string" || !id || id.includes("/")) ||
      new Set(ids).size !== ids.length) {
    throw new HttpsError("failed-precondition", "Liste des participants Full Cell invalide.");
  }
  return ids;
}

/** Called INSIDE startSession's transaction, before that transaction writes. */
async function prepareAtStart({ tx, sessionRef, session, now, HttpsError }) {
  if (!Object.hasOwn(session, "participationMode")) return;
  if (!explicit(session) || session.status !== "READY") {
    throw new HttpsError("failed-precondition", "Mode Full Cell non pris en charge pour le départ.");
  }
  const refs = AGENCIES.map(id => sessionRef.collection("agencyMissions").doc(`M02-${id}`));
  const snapshots = await Promise.all([tx.get(sessionRef.collection("players")), ...refs.map(ref => tx.get(ref))]);
  const rows = rowsFrom(snapshots[0], HttpsError);
  // Calculate ALL patches before queuing any write; never reset a completed M02.
  const plans = refs.map((ref, index) => {
    const snap = snapshots[index + 1];
    if (!snap.exists) throw new HttpsError("failed-precondition", "État Full Cell manquant.");
    const state = snap.data();
    if (state.status === "COMPLETE") return null;
    if (state.status !== "ACTIVE" || Number(state.pointsAwarded || 0) !== 0) {
      throw new HttpsError("failed-precondition", "État Full Cell incompatible avec le départ.");
    }
    const players = rows.filter(row => row.agencyId === AGENCIES[index] && participation.isActiveParticipant(row));
    const ids = sorted(players.map(row => row.id));
    const validated = sorted(players.filter(completedM01).map(row => row.id));
    return { ref, patch: { rosterVersion: ROSTER_VERSION, rosterPlayerIds: ids,
      rosterPending: ids.length === 0, rosterLockedAt: ids.length ? now : null,
      validatedPlayerIds: validated, completedCount: validated.length,
      totalAgents: ids.length, progressValue: `${validated.length}/${ids.length}` } };
  });
  for (const plan of plans) if (plan) tx.update(plan.ref, plan.patch);
}

/** Terminal/network changes alone never trigger a Full Cell recalculation. */
function shouldSyncPlayer(before, after) {
  if (!after?.agencyId || !Object.hasOwn(after, "participation")) return false;
  return before?.participation?.status !== after.participation?.status ||
    completedM01(before) !== completedM01(after);
}

/**
 * All reads precede writes. Completion, score, award receipt and notification
 * event are committed together. No active counter or client UID determines size.
 * Firestore retries and trigger delivery still need emulator/concurrency tests.
 */
async function sync({ db, sessionId, agencyId, mission, Timestamp, HttpsError }) {
  if (!AGENCIES.includes(agencyId)) throw new HttpsError("invalid-argument", "Agence inconnue.");
  if (mission.enabled === false) return null;
  const sessionRef = db.collection("sessions").doc(sessionId);
  const missionRef = sessionRef.collection("agencyMissions").doc(`M02-${agencyId}`);
  const scoreRef = sessionRef.collection("scores").doc(agencyId);
  const awardRef = sessionRef.collection("agencyAwards").doc(`M02-${agencyId}`);
  const eventRef = sessionRef.collection("events").doc(`FULL_CELL_V1__${agencyId}`);
  return db.runTransaction(async tx => {
    const [runtimeSnap, sessionSnap, missionSnap, scoreSnap, awardSnap] = await Promise.all([
      tx.get(db.collection("runtime").doc("active")), tx.get(sessionRef), tx.get(missionRef),
      tx.get(scoreRef), tx.get(awardRef)
    ]);
    if (!runtimeSnap.exists || runtimeSnap.data().sessionId !== sessionId || !sessionSnap.exists) {
      return { ignored: true, reason: "INACTIVE_SESSION" };
    }
    const session = sessionSnap.data();
    if (!explicit(session)) throw new HttpsError("failed-precondition", "Mode Full Cell non pris en charge.");
    if (session.status !== "RUNNING") return { ignored: true, reason: "NOT_RUNNING" };
    if (!missionSnap.exists) throw new HttpsError("failed-precondition", "État Full Cell manquant.");
    const state = missionSnap.data();
    // Terminal result is immutable: no reopening, re-award or retroactive repair.
    if (state.status === "COMPLETE") return { complete: true, alreadyComplete: true,
      completedCount: state.completedCount, total: state.totalAgents, awarded: false };
    if (state.status !== "ACTIVE" || state.rosterVersion !== ROSTER_VERSION ||
        typeof state.rosterPending !== "boolean" || Number(state.pointsAwarded || 0) !== 0 || awardSnap.exists) {
      throw new HttpsError("failed-precondition", "Full Cell doit être initialisée au top départ. Aucune migration automatique.");
    }
    let ids = validateIds(state.rosterPlayerIds, HttpsError);
    const validatedBefore = validateIds(state.validatedPlayerIds, HttpsError);
    if (validatedBefore.some(id => !ids.includes(id)) || (state.rosterPending && ids.length)) {
      throw new HttpsError("failed-precondition", "Historique Full Cell incohérent.");
    }
    const rosterSnap = await tx.get(sessionRef.collection("players").where("agencyId", "==", agencyId));
    const rows = rowsFrom(rosterSnap, HttpsError);
    const byId = new Map(rows.map(row => [row.id, row]));
    const now = Timestamp.now();
    let rosterPending = state.rosterPending;
    // No one at the top depart: wait, then freeze the first nonempty roster.
    // No free bonus for an empty agency, no anonymous placeholder participant.
    if (rosterPending) {
      ids = sorted(rows.filter(participation.isActiveParticipant).map(row => row.id));
      if (!ids.length) return { complete: false, completedCount: 0, total: 0, awarded: false };
      rosterPending = false;
    }
    if (ids.some(id => !byId.has(id))) {
      throw new HttpsError("failed-precondition", "Une fiche Full Cell a disparu : utilisez un retrait explicite, pas une suppression.");
    }
    const cohort = ids.map(id => byId.get(id));
    if (cohort.some(row => row.participation.status === "NOT_JOINED")) {
      throw new HttpsError("failed-precondition", "Un participant Full Cell est redevenu non inscrit.");
    }
    const validated = sorted(new Set([...validatedBefore, ...cohort.filter(completedM01).map(row => row.id)]));
    const required = cohort.filter(participation.isActiveParticipant);
    const total = required.length;
    const completedCount = required.filter(row => validated.includes(row.id)).length;
    const complete = total > 0 && completedCount === total;
    const patch = { rosterPlayerIds: ids, rosterPending,
      rosterLockedAt: state.rosterLockedAt || now, validatedPlayerIds: validated,
      totalAgents: total, completedCount, progressValue: `${completedCount}/${total}` };
    const result = { complete, completedCount, total, awarded: false };
    if (complete) {
      const points = mission.pointsAgency;
      if (!Number.isFinite(points) || points < 0 || !scoreSnap.exists) {
        throw new HttpsError("failed-precondition", "Bonus ou score Full Cell invalide.");
      }
      const score = scoreSnap.data();
      const beforeScore = score.score ?? 0;
      const beforeBonus = score.agencyBonus ?? 0;
      if (![beforeScore, beforeBonus, beforeScore + points, beforeBonus + points].every(Number.isFinite)) {
        throw new HttpsError("failed-precondition", "Score d'agence invalide.");
      }
      Object.assign(patch, { status: "COMPLETE", completedAt: now, pointsAwarded: points });
      tx.update(scoreRef, { score: beforeScore + points, agencyBonus: beforeBonus + points, updatedAt: now });
      tx.set(awardRef, { missionId: "M02", agencyId, points, completedAt: now,
        rosterVersion: ROSTER_VERSION, requiredPlayerIds: sorted(required.map(row => row.id)), validatedPlayerIds: validated });
      tx.set(eventRef, { type: "AGENCY_MISSION_SYNC", missionId: "M02", agencyId,
        progressValue: patch.progressValue, createdAt: now });
      result.awarded = true;
    }
    if (complete || Object.keys(patch).some(key => !same(state[key], patch[key]))) {
      tx.update(missionRef, patch);
    }
    return result;
  });
}

module.exports = Object.freeze({ ROSTER_VERSION, prepareAtStart, shouldSyncPlayer, sync });
