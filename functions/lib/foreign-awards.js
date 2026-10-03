"use strict";
const { enabled } = require("./score-journal");
function createForeignAwards({ db, Timestamp, HttpsError, journal, normalizePlayerMissions, withMissionCompletion, getMission }) {
  const fail = message => { throw new HttpsError("failed-precondition", message); };
  async function confirm({ sessionId, playerId, contactId, uid, requireConfirmed = false }) {
    const ref = db.collection("sessions").doc(sessionId), cRef = ref.collection("contacts").doc(contactId);
    const mission = { ...getMission() };
    return db.runTransaction(async tx => {
      const ss = await tx.get(ref); if (!ss.exists || !enabled(ss.data())) return null;
      await journal.context(tx, ref);
      const cs = await tx.get(cRef); if (!cs.exists) fail("Cette demande n'existe plus.");
      const c = cs.data(), ids = c.participantIds || [];
      if (c.sourceMission !== "M07" || ids.length !== 2 || new Set(ids).size !== 2 || !ids.includes(playerId) ||
          !["PENDING", "CONFIRMED"].includes(c.status) || (requireConfirmed && c.status !== "CONFIRMED") ||
          (c.status === "PENDING" && c.requestedByPlayerId === playerId)) fail("Cette confirmation n'est pas admissible.");
      const snapshots = await Promise.all(ids.map(id => tx.get(ref.collection("players").doc(id))));
      if (snapshots.some(s => !s.exists)) fail("Un participant n'existe plus.");
      const players = snapshots.map(s => ({ ...s.data(), id: s.id }));
      if (players.some(p => p.participation?.status !== "ACTIVE") || players.find(p => p.id === playerId).uid !== uid) {
        throw new HttpsError("permission-denied", "Ce contact ou ce terminal n'est plus actif.");
      }
      if (c.participationRevisions && players.some(p => c.participationRevisions[p.id] !== p.participation.revision)) fail("Cette demande appartient à une ancienne participation.");
      const requester = players.find(p => p.id === c.requestedByPlayerId), receiver = players.find(p => p.id !== c.requestedByPlayerId);
      if (!requester || requester.agencyId === receiver.agencyId || requester.foreignContactTargetAgencyId !== receiver.agencyId) fail("Le contact ne correspond plus à l'agence recherchée.");
      const plans = [];
      for (const p of players) {
        const norm = normalizePlayerMissions(p), other = players.find(row => row.id !== p.id);
        if (norm.missions.M07?.status !== "ACTIVE" || norm.activeMissionIds[0] !== "M07" || p.foreignContactTargetAgencyId !== other.agencyId || mission.enabled === false) continue;
        const scoreRef = ref.collection("scores").doc(p.agencyId), scoreSnap = await tx.get(scoreRef);
        if (!scoreSnap.exists) fail("Score d'agence absent.");
        const award = await journal.preparePersonal(tx, ref, { playerId: p.id, player: p, missionId: "M07", points: mission.pointsAgent });
        const next = withMissionCompletion(p, "M07", { progressValue: "1/1", lastInput: other.agentCode,
          confirmedContactId: contactId, ...award.stateFields });
        plans.push({ p, scoreRef, score: scoreSnap.data(), award, next });
      }
      const now = Timestamp.now();
      if (c.status !== "CONFIRMED") {
        tx.update(cRef, { status: "CONFIRMED", confirmedAt: now, fromUid: requester.uid || null, toUid: receiver.uid || null });
        tx.set(ref.collection("players").doc(playerId).collection("notifications").doc(contactId), { status: "CONFIRMED", confirmedAt: now }, { merge: true });
      }
      for (const { p, scoreRef, score, award, next } of plans) {
        tx.update(ref.collection("players").doc(p.id), { missions: next.missions, completedMissionIds: next.completedMissionIds,
          activeMissionIds: next.activeMissionIds, score: journal.add(p.score, award.personalPoints) });
        tx.update(scoreRef, { score: journal.add(score.score, award.agencyPoints),
          personalPoints: journal.add(score.personalPoints, award.agencyPoints), updatedAt: now });
        award.commit({ confirmedContactId: contactId });
      }
      return { ok: true, status: "CONFIRMED", message: "Contact étranger authentifié.", completedPlayerIds: plans.map(p => p.p.id) };
    });
  }
  return Object.freeze({ confirm });
}
module.exports = Object.freeze({ createForeignAwards });
