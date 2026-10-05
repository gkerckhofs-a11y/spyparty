"use strict";
const P = require("./participation");
const Scoring = require("./scoring");

/** Shared award planner for M01/M07. Call before queuing any transaction write.
 * The contact handler proves reciprocity/ownership; this planner re-reads the
 * roster and receipt, and preserves each recorded mission detail except status.
 */
function createContactAwards({ db, Timestamp, HttpsError, getMissions, normalizePlayerMissions, withMissionCompletion }) {
  const fail = message => { throw new HttpsError("failed-precondition", message); };
  function number(v) { if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > Number.MAX_SAFE_INTEGER) fail("Score de contact incohérent. Aucun total réinitialisé."); return v; }
  function add(a, b) { const out = number(a) + number(b); number(out); if (b > 0 && out <= a) fail("Précision du score insuffisante."); return out; }
  function preserve(player, next, mid) {
    const missions = { ...next.missions };
    for (const [id, old] of Object.entries(player.missions || {})) if (id !== mid && missions[id]) missions[id] = { ...missions[id], ...old, status: missions[id].status };
    return missions;
  }
  function explicit(session) { if (!Object.hasOwn(session, "participationMode")) return false;
    if (session.participationMode !== "EXPLICIT_V1" || session.participationSchemaVersion !== 1) fail("Mode de contacts inconnu."); return true; }
  async function plan(tx, sessionRef, candidates, contactId) {
    const [ss, runtime, roster] = await Promise.all([tx.get(sessionRef), tx.get(db.collection("runtime").doc("active")), tx.get(sessionRef.collection("players"))]);
    if (!ss.exists || !explicit(ss.data()) || !runtime.exists || runtime.data().sessionId !== sessionRef.id || ss.data().status !== "RUNNING") fail("Cette partie n'autorise plus les gains de contacts.");
    const rows = roster.docs.map(d => ({ ...d.data(), id: d.id })), session = ss.data();
    try { if (P.summarizeParticipants(rows).needsMigration) throw new Error("uninitialized"); } catch (_) { fail("Registre de participants incomplet."); }
    const unique = new Set(candidates.map(c => c.playerId + ":" + c.missionId));
    if (unique.size !== candidates.length || candidates.some(c => !["M01", "M07"].includes(c.missionId))) fail("Plan de gains de contacts incohérent.");
    const winners = candidates.map(c => {
      const p = rows.find(r => r.id === c.playerId);
      if (!p || P.participationStatus(p) !== "ACTIVE") fail("Un participant n'est plus disponible pour le gain.");
      const raw = p.missions?.[c.missionId] || {}, state = normalizePlayerMissions(p).missions[c.missionId];
      if (["FAILED", "ABANDONED", "DISABLED"].includes(raw.status)) fail("Mission de contact terminée sans réussite.");
      if (!state || state.status !== "ACTIVE") fail("La mission de contact n'est plus active.");
      const mission = getMissions()[c.missionId];
      if (!mission || mission.enabled === false || mission.scope !== "PERSONAL") fail("Mission de contact désactivée.");
      return { ...c, player: p, mission, receiptRef: sessionRef.collection("personalAwards").doc(`${c.missionId}-${p.id}`),
        eventRef: sessionRef.collection("events").doc(`PRORATA_${c.missionId}__${p.id}`) };
    });
    const agencies = [...new Set(winners.map(c => c.player.agencyId))];
    const scoreRefs = agencies.map(a => sessionRef.collection("scores").doc(a));
    const [scores, receipts, events] = await Promise.all([
      Promise.all(scoreRefs.map(r => tx.get(r))), Promise.all(winners.map(c => tx.get(c.receiptRef))), Promise.all(winners.map(c => tx.get(c.eventRef)))
    ]);
    const totals = new Map(scores.map((s, i) => {
      if (!s.exists || (s.data().agencyId !== undefined && s.data().agencyId !== agencies[i])) fail("Score d'agence manquant ou incohérent.");
      return [agencies[i], { ref: scoreRefs[i], score: number(s.data().score), personalPoints: number(s.data().personalPoints) }];
    }));
    const now = Timestamp.now(), patches = [], writes = [], awarded = [];
    winners.forEach((c, i) => {
      if (receipts[i].exists || events[i].exists || c.player.missions[c.missionId].awardReceiptId) fail("Ce contact possède déjà une récompense ou un historique incohérent. Aucun deuxième paiement.");
      const amount = c.zeroPointRelease === true ? 0 : c.mission.pointsAgent;
      let award;
      try { award = Scoring.calculatePersonalAward({ points: amount, activeAgencyParticipants: P.countActiveParticipants(rows, c.player.agencyId) }); }
      catch (_) { fail("Effectif ou gain de contact invalide."); }
      const t = totals.get(c.player.agencyId), before = t.score;
      t.score = add(t.score, award.agencyPoints); t.personalPoints = add(t.personalPoints, award.agencyPoints);
      const own = add(c.player.score, award.personalPoints);
      const state = { ...c.state, completedAt: now, pointsAwarded: award.personalPoints, agencyPointsAwarded: award.agencyPoints,
        scorePolicyVersion: award.policyVersion, awardReceiptId: c.receiptRef.id, completionReason: c.reason || "RECIPROCAL_CONTACT" };
      const next = withMissionCompletion({ ...c.player, missions: { ...c.player.missions, [c.missionId]: state } }, c.missionId, state);
      patches.push({ playerId: c.player.id, patch: { missions: preserve(c.player, next, c.missionId),
        completedMissionIds: next.completedMissionIds, activeMissionIds: next.activeMissionIds, score: own } });
      writes.push([c.receiptRef, { schemaVersion: 1, sessionId: sessionRef.id, missionId: c.missionId, playerId: c.player.id,
        agencyId: c.player.agencyId, ...award, contactId: contactId || null, completionReason: state.completionReason,
        registrationRevision: session.registrationRevision ?? null, personalScoreBefore: c.player.score, personalScoreAfter: own,
        agencyScoreBefore: before, agencyScoreAfter: t.score, createdAt: now }]);
      writes.push([c.eventRef, { type: "MISSION_COMPLETE", missionId: c.missionId, playerId: c.player.id, agencyId: c.player.agencyId,
        agentCode: c.player.agentCode, pointsAgent: award.personalPoints, agencyPoints: award.agencyPoints,
        agencyParticipantsAtAward: award.agencyParticipantsAtAward, receiptId: c.receiptRef.id, createdAt: now }]);
      awarded.push({ playerId: c.player.id, agencyId: c.player.agencyId, missionId: c.missionId, points: award.personalPoints, agencyPoints: award.agencyPoints });
    });
    return { patches, awarded, commit() {
      for (const t of totals.values()) tx.update(t.ref, { score: t.score, personalPoints: t.personalPoints, updatedAt: now });
      for (const [ref, data] of writes) tx.set(ref, data);
    } };
  }
  async function replay({ sessionId, playerId, missionId, actorUid }) {
    if (!["M01", "M07"].includes(missionId)) fail("Mission de contact inconnue.");
    const sessionRef = db.collection("sessions").doc(sessionId);
    return db.runTransaction(async tx => {
      const ss = await tx.get(sessionRef);
      if (!ss.exists || !explicit(ss.data())) return { handled: false };
      const [runtime, ps, rs] = await Promise.all([tx.get(db.collection("runtime").doc("active")), tx.get(sessionRef.collection("players").doc(playerId)),
        tx.get(sessionRef.collection("personalAwards").doc(`${missionId}-${playerId}`))]);
      if (!runtime.exists || runtime.data().sessionId !== sessionId || ss.data().status !== "RUNNING") fail("Cette partie n'est plus en cours.");
      if (!actorUid) fail("Le helper exige le contexte du propriétaire et une rencontre déjà validée.");
      if (!ps.exists || ps.data().uid !== actorUid) throw new HttpsError("permission-denied", "Ce terminal ne possède plus cette carte.");
      if (P.participationStatus(ps.data()) !== "ACTIVE") fail("Ce personnage n'est plus actif.");
      if (ps.data().missions?.[missionId]?.status !== "COMPLETE") fail("Le gain de contact exige une authentification réciproque. Le helper n'invente pas une rencontre.");
      if (!rs.exists || rs.data().schemaVersion !== 1) return { handled: true, completed: false, alreadyComplete: true, historicalCompletion: true, points: 0 };
      const r = rs.data(); let expected;
      try { expected = Scoring.calculatePersonalAward({ points: r.rawPoints, activeAgencyParticipants: r.agencyParticipantsAtAward }); } catch (_) { fail("Reçu de contact invalide."); }
      if (r.missionId !== missionId || r.playerId !== playerId || r.agencyId !== ps.data().agencyId || r.agencyPoints !== expected.agencyPoints || r.personalPoints !== expected.personalPoints) fail("Reçu de contact incohérent.");
      return { handled: true, completed: false, alreadyComplete: true, points: r.personalPoints, agencyPoints: r.agencyPoints };
    });
  }
  return Object.freeze({ plan, replay, preserve });
}
module.exports = Object.freeze({ createContactAwards });
