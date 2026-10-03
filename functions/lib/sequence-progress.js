"use strict";
const { enabled } = require("./score-journal");
function createSequenceProgress({ db, Timestamp, HttpsError, getMission, normalizePlayerMissions, withMissionCompletion, journal }) {
  async function scan({ sessionId, playerId, locationId, actorUid }) {
    const ref = db.collection("sessions").doc(sessionId), pRef = ref.collection("players").doc(playerId);
    const mission = { ...getMission(), route: [...(getMission().route || [])] };
    return db.runTransaction(async tx => {
      const ss = await tx.get(ref); if (!ss.exists || !enabled(ss.data())) return null;
      const [runtime, ps] = await Promise.all([tx.get(db.collection("runtime").doc("active")), tx.get(pRef)]);
      if (!runtime.exists || runtime.data().sessionId !== sessionId || ss.data().status !== "RUNNING" ||
          !ps.exists || ps.data().uid !== actorUid || ps.data().participation?.status !== "ACTIVE") throw new HttpsError("permission-denied", "Scan de parcours non autorisé.");
      const p = ps.data(), norm = normalizePlayerMissions(p), state = norm.missions.M05;
      if (norm.activeMissionIds[0] !== "M05" || state.status !== "ACTIVE" || mission.enabled === false) throw new HttpsError("failed-precondition", "Ce parcours n'est plus actif.");
      const index = state.progressIndex ?? 0;
      if (!Number.isSafeInteger(index) || index < 0 || index >= mission.route.length) throw new HttpsError("failed-precondition", "Progression du parcours incohérente.");
      if (locationId !== mission.route[index]) return { handled: true, complete: false, wrongOrder: true, currentIndex: index, expected: mission.route[index] };
      const nextIndex = index + 1, complete = nextIndex === mission.route.length, now = Timestamp.now();
      const statePatch = { ...state, lastLocation: locationId, progressIndex: nextIndex,
        progressValue: `${nextIndex}/${mission.route.length}`, attempts: Number(state.attempts || 0) + 1 };
      let award = null, scoreRef, score;
      if (complete) {
        scoreRef = ref.collection("scores").doc(p.agencyId); const scoreSnap = await tx.get(scoreRef);
        if (!scoreSnap.exists) throw new HttpsError("failed-precondition", "Score d'agence absent.");
        score = scoreSnap.data(); award = await journal.preparePersonal(tx, ref, { playerId, player: p, missionId: "M05", points: mission.pointsAgent });
        Object.assign(statePatch, award.stateFields, { completedAt: now });
      }
      if (complete) {
        const next = withMissionCompletion(p, "M05", statePatch);
        tx.update(pRef, { missions: next.missions, activeMissionIds: next.activeMissionIds, completedMissionIds: next.completedMissionIds,
          score: journal.add(p.score, award.personalPoints) });
        tx.update(scoreRef, { score: journal.add(score.score, award.agencyPoints),
          personalPoints: journal.add(score.personalPoints, award.agencyPoints), updatedAt: now });
        award.commit();
      } else tx.update(pRef, { missions: { ...norm.missions, M05: statePatch } });
      return { handled: true, complete, currentIndex: nextIndex, nextLocation: mission.route[nextIndex] || null,
        points: award?.personalPoints || 0, agencyPoints: award?.agencyPoints || 0 };
    });
  }
  return Object.freeze({ scan });
}
module.exports = Object.freeze({ createSequenceProgress });
