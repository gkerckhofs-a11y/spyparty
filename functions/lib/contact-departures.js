"use strict";
const P = require("./participation");
const Scoring = require("./scoring");
const AGENCIES = ["SIS", "CIA", "KGB", "SDECE"];
const terminal = status => ["COMPLETE", "FAILED", "ABANDONED", "DISABLED"].includes(status);
const key = value => String(value ?? "").trim().toUpperCase();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const active = player => P.participationStatus(player) === "ACTIVE";

// A lowered requirement never grows again when a late colleague joins.
function storedFamilyRequirement(player, configured) {
  const base = Math.max(1, Number(configured || 2));
  const saved = player.participation?.schemaVersion === 1
    ? player.missions?.M01?.effectiveRequiredContacts : null;
  return Number.isSafeInteger(saved) && saved >= 1 ? Math.min(base, saved) : base;
}
function familyGoal(player, rows, configured) {
  const confirmed = new Set((player.missions?.M01?.contacts || []).map(key).filter(Boolean));
  const possible = new Set(confirmed);
  let peers = 0;
  for (const other of rows) {
    if (other.id !== player.id && other.agencyId === player.agencyId && active(other)) {
      peers++; possible.add(key(other.agentCode));
    }
  }
  const required = Math.min(storedFamilyRequirement(player, configured), Math.max(1, possible.size));
  return { required, confirmed: confirmed.size,
    availability: peers === 0 && confirmed.size < required ? "WAITING_FOR_COLLEAGUE" : "READY" };
}
function shouldSync(before, after) {
  return !!after?.participation && before?.participation?.status !== after.participation.status;
}

function createContactSupport({ db, Timestamp, HttpsError, getMissions, normalizePlayerMissions,
  withMissionCompletion, afterCompletion = async () => {} }) {
  const fail = message => { throw new HttpsError("failed-precondition", message); };
  const sessionRefFor = sid => db.collection("sessions").doc(sid);
  async function readSession(tx, sessionRef, requireRunning = false) {
    const [runtime, snap] = await Promise.all([tx.get(db.collection("runtime").doc("active")), tx.get(sessionRef)]);
    if (!snap.exists || !Object.hasOwn(snap.data(), "participationMode")) return null;
    const session = snap.data();
    if (session.participationMode !== "EXPLICIT_V1" || session.participationSchemaVersion !== 1) fail("Mode de participation inconnu.");
    const running = runtime.exists && runtime.data().sessionId === sessionRef.id && session.status === "RUNNING";
    if (requireRunning && !running) fail("La partie n'est plus en cours.");
    return { session, running };
  }
  function roster(snap) {
    const rows = snap.docs.map(doc => ({ ...doc.data(), id: doc.id }));
    if (P.summarizeParticipants(rows).needsMigration) fail("Effectif de contacts non initialisé : aucune migration automatique.");
    return rows;
  }
  function assertPendingOrConfirmed(contact) {
    if (!["PENDING", "CONFIRMED"].includes(contact.status)) fail("Cette demande n'est plus valable. Retrouvez un autre contact.");
  }
  async function familyContext(tx, sessionRef, sourceId, targetId, uid) {
    const context = await readSession(tx, sessionRef, true);
    if (!context) return null;
    const rows = roster(await tx.get(sessionRef.collection("players")));
    const source = rows.find(p => p.id === sourceId), target = rows.find(p => p.id === targetId);
    if (!source || !target || !active(source) || !active(target) || source.uid !== uid) fail("Un des participants n'est plus disponible pour ce contact.");
    const configured = getMissions().M01.requiredContacts;
    return { source: familyGoal(source, rows, configured), target: familyGoal(target, rows, configured) };
  }
  async function foreignConfirmation(tx, sessionRef, contact, playerId, uid) {
    if (!await readSession(tx, sessionRef, true)) return null;
    assertPendingOrConfirmed(contact);
    const ids = contact.participantIds || [];
    if (ids.length !== 2 || new Set(ids).size !== 2 || !ids.includes(playerId) || contact.requestedByPlayerId === playerId) fail("Confirmation de contact invalide.");
    const snaps = await Promise.all(ids.map(id => tx.get(sessionRef.collection("players").doc(id))));
    if (snaps.some(s => !s.exists)) fail("Un des participants n'existe plus.");
    const rows = snaps.map(s => ({ ...s.data(), id: s.id }));
    if (rows.some(p => !active(p))) fail("Ce contact n'est plus disponible.");
    const receiver = rows.find(p => p.id === playerId);
    const requester = rows.find(p => p.id === contact.requestedByPlayerId);
    if (!requester || receiver.uid !== uid || requester.agencyId === receiver.agencyId ||
      key(requester.foreignContactTargetAgencyId) !== receiver.agencyId) fail("Cette demande ne correspond plus à l'agence recherchée.");
    const sourceStatus = normalizePlayerMissions(requester).missions.M07.status;
    if (!["ACTIVE", "COMPLETE"].includes(sourceStatus)) fail("La mission du demandeur n'est plus active.");
    // Confirmation is reciprocal; the M07 reward is not necessarily reciprocal.
    return rows.filter(p => normalizePlayerMissions(p).missions.M07.status === "ACTIVE" &&
      key(p.foreignContactTargetAgencyId) === rows.find(other => other.id !== p.id).agencyId).map(p => p.id);
  }

  async function cancelPending(sessionRef, contactRef) {
    return db.runTransaction(async tx => {
      const context = await readSession(tx, sessionRef);
      if (!context?.running) return false;
      const snap = await tx.get(contactRef);
      if (!snap.exists || snap.data().status !== "PENDING" || !["M01", "M07"].includes(snap.data().sourceMission)) return false;
      const contact = snap.data(), ids = contact.participantIds || [];
      if (ids.length !== 2 || new Set(ids).size !== 2) fail("Demande de contact incohérente.");
      const players = await Promise.all(ids.map(id => tx.get(sessionRef.collection("players").doc(id))));
      if (players.some(p => !p.exists)) fail("Fiche de contact supprimée : intervention de l'organisateur requise.");
      const states = players.map(p => P.participationStatus(p.data()));
      if (states.includes("UNINITIALIZED")) fail("Participation de contact inconnue.");
      if (!states.some(s => ["LEFT", "REMOVED"].includes(s))) return false;
      const notificationRefs = players.map(p => p.ref.collection("notifications").doc(contactRef.id));
      const notes = await Promise.all(notificationRefs.map(ref => tx.get(ref)));
      const now = Timestamp.now();
      tx.update(contactRef, { status: "CANCELLED", cancellationReason: "PARTICIPANT_DEPARTED", cancelledAt: now,
        fromUid: null, toUid: null });
      notes.forEach((note, i) => {
        if (note.exists && note.data().status === "PENDING") tx.update(notificationRefs[i], {
          status: "CANCELLED", cancelledAt: now, message: "Cette demande est annulée : un participant a quitté la partie. Vos contacts déjà validés restent acquis."
        });
      });
      // Private operational journal; no change to completed contacts or gameplay scores.
      tx.set(sessionRef.collection("contactDependencyEvents").doc(`CANCEL__${contactRef.id}`), {
        type: "CONTACT_CANCELLED", contactId: contactRef.id, missionId: contact.sourceMission,
        participantIds: ids, reason: "PARTICIPANT_DEPARTED", createdAt: now
      });
      return true;
    });
  }

  async function updatePlayer(sessionRef, playerId) {
    return db.runTransaction(async tx => {
      const context = await readSession(tx, sessionRef);
      if (!context?.running) return null;
      const rows = roster(await tx.get(sessionRef.collection("players")));
      const player = rows.find(p => p.id === playerId);
      if (!player || !active(player)) return null;
      const missions = getMissions(), normalized = normalizePlayerMissions(player);
      const m01 = normalized.missions.M01, m07 = normalized.missions.M07;
      const ref = sessionRef.collection("players").doc(playerId);
      const patch = {}, writes = [], now = Timestamp.now();
      let completed = false;
      if (missions.M01.enabled !== false && m01.status === "ACTIVE") {
        const goal = familyGoal(player, rows, missions.M01.requiredContacts);
        const state = { ...m01, effectiveRequiredContacts: goal.required, requiredContacts: goal.required,
          progressValue: `${Math.min(goal.confirmed, goal.required)}/${goal.required}`, contactAvailability: goal.availability };
        if (goal.confirmed >= goal.required) {
          const scoreRef = sessionRef.collection("scores").doc(player.agencyId);
          const receiptRef = sessionRef.collection("personalAwards").doc(`M01-${playerId}`);
          const [scoreSnap, receipt] = await Promise.all([tx.get(scoreRef), tx.get(receiptRef)]);
          if (receipt.exists || !scoreSnap.exists) fail("Historique de récompense Family Reunion incohérent.");
          const points = missions.M01.pointsAgent;
          const score = scoreSnap.data();
          const award = context.session.fieldRulesVersion === "FIELD_V2"
            ? Scoring.calculatePersonalAward({ points, activeAgencyParticipants: P.countActiveParticipants(rows, player.agencyId) }) : null;
          const contribution = award ? award.agencyPoints : points;
          const total = (score.score ?? 0) + contribution, personal = (score.personalPoints ?? 0) + contribution, own = (player.score ?? 0) + points;
          if (!Number.isFinite(points) || points < 0 || ![total, personal, own].every(Number.isFinite)) fail("Score de contact invalide.");
          const next = withMissionCompletion({ ...player, missions: { ...normalized.missions, M01: state } }, "M01", {
            ...state, completedAt: now, pointsAwarded: points, completionReason: "AVAILABLE_CONTACTS_RECONCILED",
            ...(award ? { agencyPointsAwarded: award.agencyPoints, scorePolicyVersion: award.policyVersion, awardReceiptId: receiptRef.id } : {})
          });
          Object.assign(patch, next, { score: own }); completed = true;
          writes.push(["update", scoreRef, { score: total, personalPoints: personal, updatedAt: now }]);
          writes.push(["set", receiptRef, { missionId: "M01", playerId, points, completedAt: now, ...(award ? { schemaVersion: 1, agencyId: player.agencyId, ...award, createdAt: now } : {}) }]);
          writes.push(["set", sessionRef.collection("events").doc(`CONTACT_M01_COMPLETE__${playerId}`), {
            type: "MISSION_COMPLETE", missionId: "M01", playerId, agencyId: player.agencyId,
            agentCode: player.agentCode, pointsAgent: points, ...(award ? { agencyPoints: award.agencyPoints, scorePolicyVersion: award.policyVersion, receiptId: receiptRef.id } : {}), createdAt: now
          }]);
        } else if (!same(state, player.missions?.M01)) patch.missions = { ...normalized.missions, M01: state };
      }
      if (missions.M07.enabled !== false && !terminal(m07.status) && AGENCIES.includes(key(player.foreignContactTargetAgencyId))) {
        const choices = AGENCIES.filter(id => id !== player.agencyId && rows.some(p => p.agencyId === id && active(p)));
        let agencyId = key(player.foreignContactTargetAgencyId);
        if (!choices.includes(agencyId) && choices.length) {
          const use = id => rows.filter(p => active(p) && p.agencyId === player.agencyId && p.foreignContactTargetAgencyId === id).length;
          choices.sort((a, b) => use(a) - use(b) || AGENCIES.indexOf(a) - AGENCIES.indexOf(b));
          agencyId = choices[0]; patch.foreignContactTargetAgencyId = agencyId;
          patch.foreignContactAssignmentRevision = (player.foreignContactAssignmentRevision || 0) + 1;
        }
        const availability = choices.length ? "READY" : "WAITING_FOR_FOREIGN_AGENCY";
        if (player.foreignContactAvailability !== availability) patch.foreignContactAvailability = availability;
        if ((patch.foreignContactTargetAgencyId || patch.foreignContactAvailability) && m07.status === "ACTIVE") {
          const revision = patch.foreignContactAssignmentRevision || player.foreignContactAssignmentRevision || 0;
          writes.push(["set", ref.collection("notifications").doc(`CONTACT_M07_TARGET_${revision}_${availability}`), {
            type: "FEED", status: "NEW", category: "MISSION", priority: "IMPORTANT", missionId: "M07", read: false,
            title: "FOREIGN CONTACT — ORDRE ACTUALISÉ", createdAt: now,
            message: choices.length ? `Agence cible : ${agencyId}. Retrouvez un de ses agents. Les authentifications déjà validées restent acquises.`
              : "Aucune agence étrangère n'est actuellement disponible. Attendez une inscription ou abandonnez cette mission sans points."
          }]);
        }
      }
      if (!Object.keys(patch).length) return null;
      for (const [method, dest, data] of writes) tx[method](dest, data);
      tx.update(ref, patch);
      return { playerId, agencyId: player.agencyId, completed };
    });
  }

  async function sync(sessionId) {
    const sessionRef = sessionRefFor(sessionId);
    const initial = await db.runTransaction(tx => readSession(tx, sessionRef));
    if (!initial?.running) return { supported: !!initial, ignored: true };
    const pending = await sessionRef.collection("contacts").where("status", "==", "PENDING").get();
    let cancelled = 0;
    for (const doc of pending.docs) if (await cancelPending(sessionRef, doc.ref)) cancelled++;
    const players = await sessionRef.collection("players").get();
    let changed = 0;
    for (const doc of players.docs) {
      const result = await updatePlayer(sessionRef, doc.id);
      if (result) {
        changed++;
        if (result.completed) await afterCompletion(sessionId, result.playerId, result.agencyId);
      }
    }
    return { supported: true, cancelled, changed };
  }
  return Object.freeze({ sync, familyContext, foreignConfirmation, assertPendingOrConfirmed });
}
module.exports = Object.freeze({ storedFamilyRequirement, familyGoal, shouldSync, createContactSupport });
