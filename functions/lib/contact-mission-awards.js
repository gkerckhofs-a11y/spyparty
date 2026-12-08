"use strict";
const P = require("./participation");
const Score = require("./scoring");
const { familyGoal } = require("./contact-departures");
const AGENCIES = ["SIS", "CIA", "KGB", "SDECE"];
const IDS = ["M01", "M07"];

// Confirmation, eligible rewards, receipts and notifications share a transaction.
// plan() only prepares reads/writes; dependency reconciliation uses the same plan.
// No callable, no migration, no fabricated encounters from a generic helper.
function createContactMissionAwards({ db, Timestamp, HttpsError, getMissions, normalizePlayerMissions, withMissionCompletion, canonicalAgentCode }) {
  const fail = text => { throw new HttpsError("failed-precondition", text); };
  function id(v) {
    if (typeof v !== "string" || !v || v !== v.trim() || v.length > 256 || v.includes("/") || [".", ".."].includes(v)) {
      throw new HttpsError("invalid-argument", "Identité de contact invalide.");
    }
    return v;
  }
  function numeric(v) {
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > Number.MAX_SAFE_INTEGER) fail("Score de contact invalide. Aucun total réinitialisé.");
    return v;
  }
  function add(before, amount) {
    const result = numeric(before) + numeric(amount); numeric(result);
    if (amount > 0 && result <= before) fail("Précision du score de contact insuffisante.");
    return result;
  }
  function active(p) {
    try { if (!p || P.participationStatus(p) !== "ACTIVE") throw new Error("inactive"); }
    catch (_) { fail("Un des participants n'est plus disponible pour cette rencontre."); }
    if (!AGENCIES.includes(p.agencyId)) fail("Agence de contact invalide.");
  }
  const targetAgency = p => String(p.foreignContactTargetAgencyId || "").trim().toUpperCase();
  function state(p, mid) {
    const raw = p.missions?.[mid] || {};
    const normalized = normalizePlayerMissions(p);
    const current = normalized.missions[mid] || {};
    if (["FAILED", "ABANDONED", "DISABLED"].includes(raw.status)) return { raw, current, active: false, finished: false };
    if (current.status === "COMPLETE" && raw.status !== "COMPLETE") fail("Historique de mission de contact incohérent.");
    return { raw, current, active: current.status === "ACTIVE" && normalized.activeMissionIds[0] === mid, finished: raw.status === "COMPLETE" };
  }
  function preserved(p, next, mid) {
    const missions = { ...next.missions };
    for (const [key, old] of Object.entries(p.missions || {})) if (key !== mid && old && typeof old === "object" && missions[key]) {
      missions[key] = { ...missions[key], ...old, status: missions[key].status };
    }
    return { missions, completedMissionIds: next.completedMissionIds, activeMissionIds: next.activeMissionIds };
  }
  async function context(tx, sessionRef, playerId, uid) {
    const [runtime, ss] = await Promise.all([tx.get(db.collection("runtime").doc("active")), tx.get(sessionRef)]);
    if (!ss.exists || ss.data().participationMode !== "EXPLICIT_V1" || ss.data().participationSchemaVersion !== 1) fail("Session de contacts indisponible ou mode inconnu.");
    if (!runtime.exists || runtime.data().sessionId !== sessionRef.id || ss.data().status !== "RUNNING") fail("Cette partie n'est plus en cours. Aucun contact validé.");
    const snap = await tx.get(sessionRef.collection("players"));
    const rows = snap.docs.map(d => ({ ...d.data(), id: d.id }));
    if (rows.length > 120 || P.summarizeParticipants(rows).needsMigration) fail("Effectif de contacts incomplet. Aucune migration automatique.");
    const player = rows.find(p => p.id === playerId); active(player);
    if (typeof uid !== "string" || !uid || player.uid !== uid) throw new HttpsError("permission-denied", "Ce terminal ne possède pas cette carte.");
    return { session: ss.data(), rows, player };
  }
  function checkReceipt(r, sessionId, p, mid) {
    if (r.schemaVersion !== 1 || r.sessionId !== sessionId || r.playerId !== p.id || r.agencyId !== p.agencyId || r.missionId !== mid ||
        r.kind !== "PERSONAL" || ![Score.SCORE_POLICY_VERSION, "classic-v3-frozen-roster"].includes(r.policyVersion) || !Number.isSafeInteger(r.agencyParticipantsAtAward) ||
        r.agencyParticipantsAtAward < 1 || r.agencyParticipantsAtAward > 120) fail("Reçu de contact incohérent. Aucun deuxième versement.");
    let expected;
    try { expected = Score.calculatePersonalAward({ points: r.rawPoints, activeAgencyParticipants: r.agencyParticipantsAtAward, policyVersion: r.policyVersion }); }
    catch (_) { fail("Calcul du reçu de contact invalide."); }
    for (const key of ["personalPoints", "agencyPoints", "referenceAgencySize"]) if (r[key] !== expected[key]) fail("Montant du reçu de contact incohérent.");
  }
  // All reads finish before returned writes are applied. Two M01 rewards can
  // share one score document without overwriting each other's contribution.
  async function plan({ tx, sessionRef, session, rows, claims }) {
    const prepared = [], writes = [], awards = [], now = Timestamp.now();
    for (const claim of claims) {
      const p = rows.find(row => row.id === claim.playerId); active(p);
      const mid = claim.missionId; if (!IDS.includes(mid)) fail("Mission de contact inconnue.");
      const st = state(p, mid), receiptRef = sessionRef.collection("personalAwards").doc(`${mid}-${p.id}`);
      const eventRef = sessionRef.collection("events").doc(`PRORATA_${mid}__${p.id}`);
      const [receiptSnap, eventSnap] = await Promise.all([tx.get(receiptRef), tx.get(eventRef)]);
      if (receiptSnap.exists) {
        const receipt = receiptSnap.data();
        if (!st.finished) fail("Ce contact possède déjà un gain enregistré. Aucune mission réactivée ne sera payée de nouveau.");
        // Historical M01 reconciliation receipts are preserved, not upgraded.
        if (receipt.schemaVersion === undefined && mid === "M01" && receipt.missionId === mid && receipt.playerId === p.id && Number.isFinite(receipt.points)) {
          prepared.push({ p, claim, st }); continue;
        }
        checkReceipt(receipt, sessionRef.id, p, mid);
        if (!eventSnap.exists || eventSnap.data().receiptId !== receiptRef.id) fail("Événement du gain de contact manquant.");
        prepared.push({ p, claim, st }); continue;
      }
      if (eventSnap.exists || st.raw.awardReceiptId) fail("Historique de paiement de contact incomplet.");
      if (st.finished || !claim.complete) { prepared.push({ p, claim, st }); continue; }
      if (!st.active) fail("La mission de contact n'est plus active. Aucun gain attribué.");
      const m = getMissions()[mid];
      if (!m || m.enabled === false || m.scope !== "PERSONAL") fail("Mission de contact désactivée.");
      let calculation;
      try { calculation = Score.calculatePersonalAward({ points: m.pointsAgent, activeAgencyParticipants: P.countActiveParticipants(rows, p.agencyId) }); }
      catch (_) { fail("Effectif ou gain de contact invalide."); }
      numeric(calculation.agencyPoints); numeric(calculation.personalPoints);
      prepared.push({ p, claim, st, calculation, receiptRef, eventRef });
    }
    const agencies = [...new Set(prepared.filter(x => x.calculation).map(x => x.p.agencyId))];
    const scores = new Map();
    for (const agencyId of agencies) {
      const ref = sessionRef.collection("scores").doc(agencyId), snap = await tx.get(ref);
      if (!snap.exists || (snap.data().agencyId !== undefined && snap.data().agencyId !== agencyId)) fail("Score d'agence absent ou incohérent. Aucun total inventé.");
      scores.set(agencyId, { ref, value: snap.data() });
    }
    for (const { p, claim, st, calculation, receiptRef, eventRef } of prepared) {
      let patch = claim.patch ? { missions: { ...p.missions, [claim.missionId]: { ...st.raw, ...claim.patch } } } : null;
      if (calculation) {
        const score = scores.get(p.agencyId), before = score.value.score;
        const ownAfter = add(p.score, calculation.personalPoints);
        score.value = { ...score.value, score: add(before, calculation.agencyPoints), personalPoints: add(score.value.personalPoints, calculation.agencyPoints) };
        const next = withMissionCompletion(p, claim.missionId, { ...claim.patch, completedAt: now,
          pointsAwarded: calculation.personalPoints, agencyPointsAwarded: calculation.agencyPoints,
          awardReceiptId: receiptRef.id, scorePolicyVersion: calculation.policyVersion });
        patch = { ...preserved(p, next, claim.missionId), score: ownAfter };
        const receipt = { schemaVersion: 1, sessionId: sessionRef.id, playerId: p.id, agencyId: p.agencyId, missionId: claim.missionId,
          ...calculation, contactId: claim.contactId || null, completionReason: claim.reason || "RECIPROCAL_CONTACT",
          confirmedContacts: claim.missionId === "M01" ? [...claim.patch.contacts] : [], createdAt: now,
          requiredContacts: claim.missionId === "M01" ? claim.patch.requiredContacts : 1,
          participationRevision: p.participation.revision, registrationRevision: session.registrationRevision ?? null,
          personalScoreBefore: p.score, personalScoreAfter: ownAfter, agencyScoreBefore: before, agencyScoreAfter: score.value.score };
        writes.push(["set", receiptRef, receipt]);
        writes.push(["set", eventRef, { type: "MISSION_COMPLETE", missionId: claim.missionId, playerId: p.id, agencyId: p.agencyId,
          agentCode: p.agentCode, pointsAgent: calculation.personalPoints, agencyPoints: calculation.agencyPoints,
          agencyParticipantsAtAward: calculation.agencyParticipantsAtAward, scorePolicyVersion: calculation.policyVersion,
          receiptId: receiptRef.id, createdAt: now }]);
        awards.push({ playerId: p.id, agencyId: p.agencyId, missionId: claim.missionId,
          points: calculation.personalPoints, agencyPoints: calculation.agencyPoints });
      }
      if (patch) writes.push(["update", sessionRef.collection("players").doc(p.id), patch]);
    }
    for (const { ref, value } of scores.values()) writes.push(["update", ref, { score: value.score, personalPoints: value.personalPoints, updatedAt: now }]);
    return { writes, awards };
  }
  function pair(contact, mid, ids) {
    if (contact.sourceMission !== mid || !Array.isArray(contact.participantIds) || contact.participantIds.length !== 2 ||
        [...contact.participantIds].sort().join("|") !== [...ids].sort().join("|") || !ids.includes(contact.requestedByPlayerId) ||
        contact.targetPlayerId !== ids.find(x => x !== contact.requestedByPlayerId)) fail("Demande de contact incohérente.");
    if (!["PENDING", "CONFIRMED"].includes(contact.status)) fail("Cette demande a été annulée. Elle ne peut pas être confirmée ni réactivée silencieusement.");
  }
  function liveMission(p, mid) {
    const st = state(p, mid), m = getMissions()[mid];
    if (!m || m.enabled === false || (!st.active && !st.finished)) fail("La mission de ce contact n'est plus disponible.");
    return st;
  }
  function knownCodes(p) {
    const codes = p.missions?.M01?.contacts ?? [];
    if (!Array.isArray(codes) || codes.some(c => typeof c !== "string" || !c.trim())) fail("Liste de rencontres Family Reunion invalide.");
    return [...codes];
  }
  async function transact({ sessionId, playerId, actorUid, targetPlayerId, contactId }, mid, confirmOnly) {
    id(sessionId); id(playerId);
    if (targetPlayerId) id(targetPlayerId); if (contactId) id(contactId);
    const sessionRef = db.collection("sessions").doc(sessionId);
    return db.runTransaction(async tx => {
      const ctx = await context(tx, sessionRef, playerId, actorUid), source = ctx.player;
      let ref, snap, ids;
      if (confirmOnly) {
        ref = sessionRef.collection("contacts").doc(contactId); snap = await tx.get(ref);
        if (!snap.exists) fail("Cette demande n'existe plus.");
        const c = snap.data(); ids = c.participantIds;
        if (!Array.isArray(ids) || ids.length !== 2 || new Set(ids).size !== 2 || !ids.includes(playerId) || c.requestedByPlayerId === playerId) {
          throw new HttpsError("permission-denied", "La confirmation doit venir du destinataire de cette demande.");
        }
        targetPlayerId = ids.find(x => x !== playerId);
      } else {
        if (!targetPlayerId || targetPlayerId === playerId) throw new HttpsError("invalid-argument", "Vous ne pouvez pas vous authentifier vous-même.");
        ids = [playerId, targetPlayerId].sort();
        ref = sessionRef.collection("contacts").doc(`${mid}__${ids.join("__")}`); snap = await tx.get(ref);
      }
      const target = ctx.rows.find(p => p.id === targetPlayerId); active(target);
      if ((mid === "M01") !== (source.agencyId === target.agencyId)) fail(mid === "M01" ? "Family Reunion exige votre propre agence." : "Foreign Contact exige une autre agence.");
      const contact = snap.exists ? snap.data() : null;
      if (contact) pair(contact, mid, ids);
      const requester = confirmOnly ? target : source, receiver = confirmOnly ? source : target;
      liveMission(requester, mid);
      if (mid === "M01") liveMission(receiver, mid);
      if (mid === "M07" && targetAgency(requester) !== receiver.agencyId) fail("Cette demande ne correspond plus à l'agence recherchée.");
      const now = Timestamp.now(), players = [source, target];
      if (!contact) {
        if (!state(source, mid).active) fail("Votre mission est déjà accomplie. Aucune nouvelle demande nécessaire.");
        tx.set(ref, { sourceMission: mid, status: "PENDING", participantIds: ids, requestedByPlayerId: playerId, targetPlayerId,
          fromUid: source.uid || null, toUid: target.uid || null,
          ...(mid === "M01" ? { agencyId: source.agencyId } : { agencies: players.map(p => p.agencyId) }),
          playerCodes: { [playerId]: source.agentCode, [targetPlayerId]: target.agentCode }, createdAt: now, confirmedAt: null });
        tx.set(sessionRef.collection("players").doc(targetPlayerId).collection("notifications").doc(ref.id), {
          type: mid + "_REQUEST", status: "PENDING", contactId: ref.id, fromPlayerId: playerId, fromCode: source.agentCode,
          ...(mid === "M07" ? { fromAgency: source.agencyId } : {}),
          message: mid === "M01" ? `Agent ${source.agentCode} attend votre authentification réciproque.`
            : `Agent ${source.agentCode} (${source.agencyId}) demande une authentification Foreign Contact.`, createdAt: now
        });
        return { ok: true, status: "PENDING", contactId: ref.id, awards: [],
          message: mid === "M01" ? `Demande enregistrée. L'Agent ${target.agentCode} doit entrer votre code ${source.agentCode}.`
            : `Demande envoyée. L'Agent ${target.agentCode} doit la confirmer dans ses alertes.` };
      }
      if (contact.status === "PENDING" && (!confirmOnly && (mid === "M07" || contact.requestedByPlayerId === playerId))) {
        return { ok: true, status: "PENDING", contactId: ref.id, awards: [], message: "Demande déjà enregistrée. La confirmation de l'autre agent est nécessaire." };
      }
      if (mid === "M01" && contact.status === "CONFIRMED") {
        return { ok: true, status: "CONFIRMED", alreadyConfirmed: true, contactId: ref.id, agencyId: source.agencyId,
          awards: [], completedPlayerIds: players.filter(p => state(p, mid).finished).map(p => p.id), message: "Ce contact est déjà authentifié. Aucune nouvelle récompense." };
      }
      let claims;
      if (mid === "M01") {
        claims = players.map(p => {
          const other = players.find(x => x.id !== p.id), st = state(p, mid), contacts = knownCodes(p);
          const alias = c => canonicalAgentCode(p.agencyId, c);
          if (!contacts.some(c => alias(c) === alias(other.agentCode))) contacts.push(other.agentCode);
          const goal = familyGoal(p, ctx.rows, getMissions().M01.requiredContacts);
          return { playerId: p.id, missionId: mid, complete: st.active && contacts.length >= goal.required, contactId: ref.id,
            patch: { contacts, requiredContacts: goal.required, effectiveRequiredContacts: goal.required,
              contactAvailability: "READY", progressValue: `${Math.min(contacts.length, goal.required)}/${goal.required}` } };
        });
      } else {
        claims = players.filter(p => state(p, mid).finished || (state(p, mid).active && targetAgency(p) === players.find(x => x.id !== p.id).agencyId))
          .map(p => ({ playerId: p.id, missionId: mid, complete: !state(p, mid).finished, contactId: ref.id,
            patch: state(p, mid).finished ? null : { progressValue: "1/1", lastInput: players.find(x => x.id !== p.id).agentCode } }));
      }
      const planned = await plan({ tx, sessionRef, session: ctx.session, rows: ctx.rows, claims });
      for (const [method, dest, data] of planned.writes) tx[method](dest, data);
      if (contact.status !== "CONFIRMED") {
        tx.update(ref, { status: "CONFIRMED", confirmedAt: now, toUid: source.uid || null });
        tx.set(sessionRef.collection("players").doc(contact.targetPlayerId).collection("notifications").doc(ref.id), { status: "CONFIRMED", confirmedAt: now }, { merge: true });
        tx.set(sessionRef.collection("events").doc(`CONTACT_CONFIRMED__${ref.id}`), {
          type: mid === "M01" ? "CONTACT_CONFIRMED" : "FOREIGN_CONTACT_CONFIRMED", missionId: mid, playerId,
          targetPlayerId, contactId: ref.id, agencyId: source.agencyId, createdAt: now
        });
      }
      return { ok: true, status: "CONFIRMED", alreadyConfirmed: contact.status === "CONFIRMED", contactId: ref.id,
        agencyId: source.agencyId, awards: planned.awards, completedPlayerIds: players.filter(p => state(p, mid).finished).map(p => p.id),
        sourceCompleted: planned.awards.some(a => a.playerId === playerId), targetCompleted: planned.awards.some(a => a.playerId === targetPlayerId),
        message: mid === "M01" ? `Contact confirmé avec l'Agent ${target.agentCode}.` : "Contact étranger authentifié." };
    });
  }
  async function replay({ sessionId, playerId, missionId, actorUid }) {
    id(sessionId); id(playerId); if (!IDS.includes(missionId)) fail("Mission de contact inconnue.");
    const sessionRef = db.collection("sessions").doc(sessionId);
    return db.runTransaction(async tx => {
      const ctx = await context(tx, sessionRef, playerId, actorUid), st = state(ctx.player, missionId);
      if (!st.finished) fail("Cette mission doit être validée par une rencontre réciproque, pas par le helper générique.");
      await plan({ tx, sessionRef, session: ctx.session, rows: ctx.rows, claims: [{ playerId, missionId, complete: false, patch: null }] });
      return { handled: true, alreadyComplete: true, completed: false };
    });
  }
  return Object.freeze({ plan, replay,
    family: input => transact(input, "M01", false), requestForeign: input => transact(input, "M07", false),
    confirmForeign: input => transact(input, "M07", true) });
}
module.exports = Object.freeze({ createContactMissionAwards });
