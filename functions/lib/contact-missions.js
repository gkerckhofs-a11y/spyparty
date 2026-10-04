"use strict";
const P = require("./participation");
const Score = require("./scoring");
const Support = require("./contact-departures");
const AGENCIES = ["SIS", "CIA", "KGB", "SDECE"];
function createContactMissions({ db, Timestamp, HttpsError, getMission, normalizePlayerMissions, withMissionCompletion, withPersonalMissionExit, agentCodeAliases }) {
  const fail = (message, code = "failed-precondition") => { throw new HttpsError(code, message); };
  const id = v => { if (typeof v !== "string" || !v || v.trim() !== v || v.length > 340 || v.includes("/") || [".",".."].includes(v)) fail("Identité de contact invalide.", "invalid-argument"); return v; };
  function active(p) { try { return P.participationStatus(p) === "ACTIVE"; } catch (_) { fail("Registre de contacts incohérent."); } }
  function number(v) { if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > Number.MAX_SAFE_INTEGER) fail("Score de contact invalide."); return v; }
  function plus(v, n) { const r = number(v) + number(n); number(r); if (n > 0 && r <= v) fail("Précision du score insuffisante."); return r; }
  async function context(tx, request) {
    if (!request.auth?.uid) fail("Authentification requise.", "unauthenticated");
    const sid = id(request.data?.sessionId), pid = id(request.data?.playerId), ref = db.collection("sessions").doc(sid);
    const [session, runtime] = await Promise.all([tx.get(ref), tx.get(db.collection("runtime").doc("active"))]);
    if (!session.exists || session.data().fieldRulesVersion === undefined) return null;
    if (session.data().fieldRulesVersion !== "FIELD_V2" || session.data().participationMode !== "EXPLICIT_V1" || session.data().participationSchemaVersion !== 1) fail("Version de contacts inconnue.");
    if (!runtime.exists || runtime.data().sessionId !== sid || session.data().status !== "RUNNING") fail("Cette partie n'est pas en cours.");
    const roster = await tx.get(ref.collection("players"));
    const rows = roster.docs.map(d => ({ ...d.data(), id: d.id, ref: d.ref }));
    if (rows.length > 120) fail("Effectif de contacts trop important.");
    try { if (P.summarizeParticipants(rows).needsMigration) fail("Participation non initialisée."); } catch (_) { fail("Effectif de contacts incohérent."); }
    const actor = rows.find(p => p.id === pid);
    if (!actor || actor.uid !== request.auth.uid) fail("Cette carte appartient à un autre terminal.", "permission-denied");
    if (!active(actor) || !AGENCIES.includes(actor.agencyId)) fail("Ce personnage n'est plus actif.");
    return { sid, pid, ref, actor, rows, session: session.data() };
  }
  function playerPatch(player, missionId, state, completed) {
    if (!completed) return { missions: { ...player.missions, [missionId]: state } };
    const n = withMissionCompletion(player, missionId, state), missions = { ...n.missions };
    for (const [key, old] of Object.entries(player.missions || {})) if (key !== missionId && missions[key]) missions[key] = { ...missions[key], ...old, status: missions[key].status };
    return { missions, completedMissionIds: n.completedMissionIds, activeMissionIds: n.activeMissionIds };
  }
  async function handle(request, operation) {
    const missionId = operation === "FAMILY" ? "M01" : "M07";
    if (!["FAMILY", "FOREIGN_REQUEST", "FOREIGN_CONFIRM"].includes(operation)) fail("Opération inconnue.");
    const mission = { ...getMission(missionId) };
    return db.runTransaction(async tx => {
      const c = await context(tx, request); if (!c) return { handled: false };
      if (mission.enabled === false) fail("Cette mission est désactivée.");
      let contactRef, contactSnap, other;
      if (operation === "FOREIGN_CONFIRM") {
        contactRef = c.ref.collection("contacts").doc(id(request.data?.contactId)); contactSnap = await tx.get(contactRef);
        if (!contactSnap.exists) fail("Cette demande n'existe plus.");
        const contact = contactSnap.data();
        if (contact.sourceMission !== "M07" || !Array.isArray(contact.participantIds) || contact.participantIds.length !== 2 ||
            new Set(contact.participantIds).size !== 2 || !contact.participantIds.includes(c.pid) || contact.requestedByPlayerId === c.pid) fail("La confirmation doit venir du destinataire de la demande.");
        other = c.rows.find(p => p.id === contact.participantIds.find(v => v !== c.pid));
      } else {
        const rawCode = request.data?.targetCode;
        if (typeof rawCode !== "string" || !rawCode.trim() || rawCode.length > 100) fail("Matricule de contact invalide.", "invalid-argument");
        const aliases = agentCodeAliases(rawCode), matches = c.rows.filter(p => aliases.includes(p.agentCode));
        if (matches.length !== 1) fail("Ce matricule ne correspond pas à une carte unique dans cette partie.", "not-found");
        other = matches[0];
        const pair = [c.pid, other.id].sort(); contactRef = c.ref.collection("contacts").doc(`${missionId}__${pair.join("__")}`);
        contactSnap = await tx.get(contactRef);
      }
      if (!other || other.id === c.pid || !active(other) || !AGENCIES.includes(other.agencyId)) fail("Ce contact n'est plus disponible.");
      const sameAgency = other.agencyId === c.actor.agencyId;
      if ((missionId === "M01" && !sameAgency) || (missionId === "M07" && sameAgency)) fail(missionId === "M01" ? "Family Reunion exige un collègue de votre agence." : "Foreign Contact exige une agence étrangère.");
      const participants = [c.actor, other], pairIds = participants.map(p => p.id).sort();
      const state = p => normalizePlayerMissions(p).missions[missionId] || {};
      const eligible = p => state(p).status === "ACTIVE" && normalizePlayerMissions(p).activeMissionIds[0] === missionId;
      if (operation === "FOREIGN_REQUEST" && (!eligible(c.actor) || c.actor.foreignContactTargetAgencyId !== other.agencyId)) fail("Ce contact ne correspond pas à l'agence recherchée par votre mission active.");
      if (missionId === "M01" && !participants.some(eligible) && (!contactSnap.exists || contactSnap.data().status !== "CONFIRMED")) fail("Aucun des deux agents n'attend cette rencontre pour Family Reunion.");
      const contact = contactSnap.exists ? contactSnap.data() : null;
      if (contact && (contact.sourceMission !== missionId || JSON.stringify(contact.participantIds?.slice().sort()) !== JSON.stringify(pairIds))) fail("Historique de rencontre incohérent.");
      if (operation === "FOREIGN_CONFIRM" && (!contact || !["PENDING", "CONFIRMED"].includes(contact.status))) fail("Cette demande a été annulée. Demandez une nouvelle authentification.");
      if (contact && !["PENDING", "CONFIRMED", "CANCELLED"].includes(contact.status)) fail("État de contact inconnu.");
      const now = Timestamp.now();
      if (!contact || contact.status === "CANCELLED") {
        // Reopen a cancelled pair only as a NEW request by active participants.
        // Preserve a monotonically increasing generation, never restore a stale confirmation.
        const generation = (contact?.generation || 0) + 1;
        tx.set(contactRef, { sourceMission: missionId, status: "PENDING", participantIds: pairIds,
          requestedByPlayerId: c.pid, targetPlayerId: other.id, agencyId: sameAgency ? c.actor.agencyId : null,
          agencies: participants.map(p => p.agencyId), fromUid: c.actor.uid, toUid: other.uid || null,
          playerCodes: Object.fromEntries(participants.map(p => [p.id, p.agentCode])), generation, createdAt: now, confirmedAt: null });
        tx.set(other.ref.collection("notifications").doc(contactRef.id), { type: missionId + "_REQUEST", status: "PENDING", contactId: contactRef.id,
          generation, fromPlayerId: c.pid, fromCode: c.actor.agentCode, fromAgency: c.actor.agencyId, read: false,
          message: `Agent ${c.actor.agentCode} demande une authentification réciproque.`, createdAt: now });
        return { handled: true, ok: true, status: "PENDING", contactId: contactRef.id, message: `Demande envoyée. L'Agent ${other.agentCode} doit confirmer la rencontre.`, completed: [] };
      }
      if (contact.status === "PENDING" && (contact.requestedByPlayerId === c.pid || operation === "FOREIGN_REQUEST")) {
        return { handled: true, ok: true, status: "PENDING", contactId: contactRef.id, message: contact.requestedByPlayerId === c.pid
          ? "La demande est déjà envoyée ; attendez la confirmation." : "Une demande vous attend dans les alertes. Confirmez depuis votre terminal.", completed: [] };
      }
      if (missionId === "M07" && contact.status === "PENDING") {
        const requester = participants.find(p => p.id === contact.requestedByPlayerId);
        if (!requester || !eligible(requester) || requester.foreignContactTargetAgencyId !== c.actor.agencyId) fail("L'objectif du demandeur a changé. Retrouvez le contact demandé.");
      }
      const plans = [];
      for (const p of participants) {
        if (!eligible(p)) continue; // A colleague may help without receiving another reward.
        const otherPlayer = participants.find(q => q.id !== p.id), old = state(p);
        let patch, complete;
        if (missionId === "M01") {
          const goal = Support.familyGoal(p, c.rows, mission.requiredContacts);
          const contacts = [...new Set([...(old.contacts || []), otherPlayer.agentCode])];
          complete = contacts.length >= goal.required;
          patch = { ...old, contacts, effectiveRequiredContacts: goal.required, requiredContacts: goal.required,
            progressValue: `${Math.min(contacts.length, goal.required)}/${goal.required}`, contactAvailability: "READY" };
        } else {
          if (p.foreignContactTargetAgencyId !== otherPlayer.agencyId) continue;
          complete = true; patch = { ...old, progressValue: "1/1", lastInput: otherPlayer.agentCode };
        }
        const receiptRef = c.ref.collection("personalAwards").doc(`${missionId}-${p.id}`);
        const receipt = await tx.get(receiptRef);
        if (receipt.exists || old.awardReceiptId) fail("Cette rencontre possède déjà un gain avec un état incohérent. Aucun second versement.");
        plans.push({ p, patch, complete, receiptRef });
      }
      const scoreRows = new Map();
      for (const aid of [...new Set(plans.filter(v => v.complete).map(v => v.p.agencyId))]) {
        const ref = c.ref.collection("scores").doc(aid), snap = await tx.get(ref);
        if (!snap.exists) fail("Score d'agence manquant.");
        scoreRows.set(aid, { ref, score: snap.data().score, personalPoints: snap.data().personalPoints });
      }
      const completed = [];
      for (const plan of plans) {
        let award = null;
        if (plan.complete) {
          try { award = Score.calculatePersonalAward({ points: mission.pointsAgent, activeAgencyParticipants: P.countActiveParticipants(c.rows, plan.p.agencyId) }); }
          catch (_) { fail("Effectif ou gain de contact invalide."); }
          plan.patch = { ...plan.patch, completedAt: now, pointsAwarded: award.personalPoints,
            agencyPointsAwarded: award.agencyPoints, scorePolicyVersion: award.policyVersion, awardReceiptId: plan.receiptRef.id };
        }
        const patch = playerPatch(plan.p, missionId, plan.patch, plan.complete);
        if (award) {
          patch.score = plus(plan.p.score, award.personalPoints);
          const score = scoreRows.get(plan.p.agencyId); score.score = plus(score.score, award.agencyPoints); score.personalPoints = plus(score.personalPoints, award.agencyPoints);
          tx.set(plan.receiptRef, { schemaVersion: 1, missionId, playerId: plan.p.id, agencyId: plan.p.agencyId,
            ...award, contactId: contactRef.id, createdAt: now, participationRevision: plan.p.participation.revision });
          tx.set(c.ref.collection("events").doc(`CONTACT_${missionId}_COMPLETE__${plan.p.id}`), { type: "MISSION_COMPLETE", missionId,
            playerId: plan.p.id, agencyId: plan.p.agencyId, agentCode: plan.p.agentCode, pointsAgent: award.personalPoints, agencyPoints: award.agencyPoints,
            receiptId: plan.receiptRef.id, scorePolicyVersion: award.policyVersion, createdAt: now });
          completed.push({ playerId: plan.p.id, agencyId: plan.p.agencyId });
        }
        tx.update(plan.p.ref, patch);
      }
      for (const score of scoreRows.values()) tx.update(score.ref, { score: score.score, personalPoints: score.personalPoints, updatedAt: now });
      if (contact.status !== "CONFIRMED") {
        tx.update(contactRef, { status: "CONFIRMED", confirmedAt: now, toUid: c.actor.uid });
        for (const p of participants) tx.set(p.ref.collection("notifications").doc(contactRef.id), {
          type: "FEED", status: "CONFIRMED", category: "MISSION", missionId, title: "RENCONTRE AUTHENTIFIÉE",
          message: `Contact confirmé avec l'Agent ${participants.find(q => q.id !== p.id).agentCode}.`, read: false, confirmedAt: now, createdAt: now
        }, { merge: true });
        tx.set(c.ref.collection("events").doc(`CONTACT_CONFIRMED__${contactRef.id}`), { type: "CONTACT_CONFIRMED", missionId, contactId: contactRef.id, createdAt: now });
      }
      return { handled: true, ok: true, status: "CONFIRMED", contactId: contactRef.id,
        message: `Contact authentifié avec l'Agent ${other.agentCode}.`, completed };
    });
  }
  async function replay(request, missionId) {
    return db.runTransaction(async tx => {
      const c = await context(tx, request); if (!c) return { handled: false };
      if (!["M01", "M07"].includes(missionId)) fail("Mission de contact inconnue.");
      const receipt = await tx.get(c.ref.collection("personalAwards").doc(`${missionId}-${c.pid}`));
      if (c.actor.missions?.[missionId]?.status !== "COMPLETE") fail("Cette mission se valide par une rencontre confirmée, pas par une progression fournie.");
      return { handled: true, completed: false, alreadyComplete: true,
        ...(receipt.exists ? { points: receipt.data().personalPoints ?? receipt.data().points, agencyPoints: receipt.data().agencyPoints } : {}) };
    });
  }
  async function waiveIsolated(request) {
    if (request.auth?.token?.organizer !== true) fail("Accès organisateur requis.", "permission-denied");
    const sid = id(request.data?.sessionId), pid = id(request.data?.playerId), reason = request.data?.reason;
    if (typeof reason !== "string" || reason.trim().length < 8 || reason.length > 240) fail("Indiquez la raison de cette dispense.", "invalid-argument");
    const ref = db.collection("sessions").doc(sid);
    return db.runTransaction(async tx => {
      const [ss, runtime, roster] = await Promise.all([tx.get(ref), tx.get(db.collection("runtime").doc("active")), tx.get(ref.collection("players"))]);
      if (!ss.exists || ss.data().fieldRulesVersion !== "FIELD_V2" || ss.data().status !== "RUNNING" || !runtime.exists || runtime.data().sessionId !== sid) fail("Aucune nouvelle partie en cours.");
      const rows = roster.docs.map(d => ({ ...d.data(), id: d.id, ref: d.ref })), player = rows.find(p => p.id === pid);
      if (!player || !active(player) || rows.some(p => p.id !== pid && p.agencyId === player.agencyId && active(p))) fail("La dispense est réservée à un agent sans collègue actif.");
      const n = normalizePlayerMissions(player);
      if (player.missions?.M01?.completionReason === "ORGANIZER_ISOLATED_WAIVER") return { ok: true, alreadyApplied: true };
      if (n.activeMissionIds[0] !== "M01") fail("Family Reunion n'est pas la mission active.");
      const next = withPersonalMissionExit(player, "M01", "ABANDONED", { completionReason: "ORGANIZER_ISOLATED_WAIVER", pointsAwarded: 0 });
      tx.update(player.ref, { missions: next.missions, completedMissionIds: next.completedMissionIds, activeMissionIds: next.activeMissionIds });
      tx.set(ref.collection("organizerInterventions").doc(`M01_ISOLATED__${pid}`), { playerId: pid, missionId: "M01", actorUid: request.auth.uid, reason: reason.trim(), points: 0, createdAt: Timestamp.now() });
      return { ok: true, playerId: pid, nextMissionId: next.activeMissionIds[0] || "", message: "Agent débloqué sans rencontre fictive et sans point pour M01." };
    });
  }
  return Object.freeze({ handle, replay, waiveIsolated });
}
module.exports = Object.freeze({ createContactMissions });
