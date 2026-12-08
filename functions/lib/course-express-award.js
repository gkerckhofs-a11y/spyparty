"use strict";
const P = require("./participation");
const Scoring = require("./scoring");
const ID = "M13";
const Destinations = require("./course-express-destinations");

/** Only EXPLICIT_V1 Course Express. The scan router verifies the QR upstream.
 * Reads precede writes. Clock and membership are re-read on transaction retry.
 * No client count/time/amount is accepted, no current timer is restarted, and
 * the generic completion helper may retrieve a receipt but never invent scans.
 */
function createCourseExpressAward({ db, Timestamp, HttpsError, getMission, normalizePlayerMissions,
  withMissionCompletion, withPersonalMissionExit, gameElapsedMs, timestampMs, nowMs }) {
  const fail = message => { throw new HttpsError("failed-precondition", message); };
  function identifier(v) {
    if (typeof v !== "string" || !v || v !== v.trim() || v.length > 128 || v.includes("/") || [".", ".."].includes(v)) {
      throw new HttpsError("invalid-argument", "Identité Course Express invalide.");
    }
  }
  function number(v) {
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > Number.MAX_SAFE_INTEGER) fail("Valeur numérique Course Express invalide. Aucun total réinitialisé.");
    return v;
  }
  function add(before, amount) {
    const after = number(before) + number(amount); number(after);
    if (amount > 0 && after <= before) fail("Précision de score insuffisante.");
    return after;
  }
  function locations(value) {
    return Array.isArray(value) && value.length <= 100 && value.every(id => typeof id === "string" && /^D\d{2}$/.test(id)) && new Set(value).size === value.length;
  }
  function checkReceipt(r, sessionId, playerId, agencyId) {
    if (r.schemaVersion !== 1 || r.missionId !== ID || r.sessionId !== sessionId || r.playerId !== playerId || r.agencyId !== agencyId ||
        r.kind !== "PERSONAL" || ![Scoring.SCORE_POLICY_VERSION, "classic-v3-frozen-roster"].includes(r.policyVersion) || !locations(r.scannedLocations) ||
        !Number.isSafeInteger(r.requiredScans) || r.requiredScans < 1 || r.scannedLocations.length !== r.requiredScans ||
        r.locationId !== r.scannedLocations.at(-1) || !Number.isSafeInteger(r.agencyParticipantsAtAward) ||
        r.agencyParticipantsAtAward < 1 || r.agencyParticipantsAtAward > 120) fail("Reçu Course Express incohérent.");
    let computed;
    try { computed = Scoring.calculatePersonalAward({ points: r.rawPoints, activeAgencyParticipants: r.agencyParticipantsAtAward, policyVersion: r.policyVersion }); }
    catch (_) { fail("Calcul du reçu Course Express invalide."); }
    for (const field of ["personalPoints", "agencyPoints", "referenceAgencySize"]) if (r[field] !== computed[field]) fail("Reçu Course Express modifié. Aucun deuxième gain.");
    number(r.remainingMsAtAward); number(r.startedGameElapsedMs); number(r.durationMinutes);
    if (r.remainingMsAtAward <= 0 || r.durationMinutes < 1 || r.remainingMsAtAward > r.durationMinutes * 60000) fail("Chrono du reçu Course Express incohérent.");
  }
  async function run({ sessionId, playerId, actorUid, locationId, expectedMissionId = "M13" }, replayOnly) {
    identifier(sessionId); identifier(playerId);
    const sessionRef = db.collection("sessions").doc(sessionId), playerRef = sessionRef.collection("players").doc(playerId);
    const receiptRef = sessionRef.collection("personalAwards").doc(`M13-${playerId}`);
    const awardEvent = sessionRef.collection("events").doc(`PRORATA_M13__${playerId}`);
    const failedEvent = sessionRef.collection("events").doc(`COURSE_EXPRESS_FAILED__${playerId}`);
    const configured = getMission();
    const mission = { ...configured, allowedLocations: Array.isArray(configured?.allowedLocations) ? [...configured.allowedLocations] : configured?.allowedLocations };
    return db.runTransaction(async tx => {
      const ss = await tx.get(sessionRef);
      if (!ss.exists || !Object.hasOwn(ss.data(), "participationMode")) return { handled: false };
      const session = ss.data();
      if (session.participationMode !== "EXPLICIT_V1" || session.participationSchemaVersion !== 1) fail("Mode de participation Course Express inconnu.");
      const [runtime, ps, receiptSnap, awardedSnap, failedSnap] = await Promise.all([
        tx.get(db.collection("runtime").doc("active")), tx.get(playerRef), tx.get(receiptRef), tx.get(awardEvent), tx.get(failedEvent)
      ]);
      if (!runtime.exists || runtime.data().sessionId !== sessionId || session.status !== "RUNNING") fail("Cette partie n'est plus en cours. Aucun point de course validé.");
      if (!ps.exists) fail("Personnage introuvable. Aucune fiche recréée.");
      const player = ps.data();
      if (typeof actorUid !== "string" || !actorUid || player.uid !== actorUid) throw new HttpsError("permission-denied", "Ce terminal n'est plus autorisé pour ce personnage.");
      try { if (P.participationStatus(player) !== "ACTIVE") throw new Error("inactive"); }
      catch (_) { fail("Ce personnage ne participe plus à Course Express."); }
      if (!["SIS", "CIA", "KGB", "SDECE"].includes(player.agencyId)) fail("Agence Course Express invalide.");
      if (expectedMissionId !== "M13") fail("La mission choisie ne correspond pas à Course Express.");
      const raw = player.missions?.M13 || {};
      const scans = Object.hasOwn(raw, "scannedLocations") ? raw.scannedLocations : [];
      if (!locations(scans)) fail("Historique des points de course invalide. Aucun doublon supprimé ou point inventé.");
      let pair = null;
      try {
        const pool = Destinations.policy(session);
        if (pool) pair = Destinations.assignment(raw, pool);
        else if (Object.hasOwn(raw, "destinationMode") || Object.hasOwn(raw, "destinations")) throw new Error("Mixed modes");
        if (pair && scans.some(id => !pair.some(row => row.locationId === id))) throw new Error("Foreign visit");
      } catch (_) { fail("Vos deux destinations Course Express ne sont pas disponibles ou sont incohérentes. Revenez au terminal, puis contactez l'organisateur si nécessaire. Aucun QR de remplacement accepté."); }
      const normalized = normalizePlayerMissions(player), state = normalized.missions.M13 || {};
      if (receiptSnap.exists) {
        const r = receiptSnap.data(); checkReceipt(r, sessionId, playerId, player.agencyId);
        if (pair && (r.destinationMode !== Destinations.MODE || JSON.stringify(r.destinations) !== JSON.stringify(pair))) fail("Destinations du reçu incohérentes. Aucun second gain.");
        if (raw.status !== "COMPLETE" || state.status !== "COMPLETE" || JSON.stringify(scans) !== JSON.stringify(r.scannedLocations) || failedSnap.exists) fail("Un reçu M13 existe avec un état de mission incohérent. Aucun deuxième paiement.");
        return { handled: true, missionId: ID, complete: true, completed: false, alreadyComplete: true,
          count: r.requiredScans, required: r.requiredScans, scans: r.scannedLocations,
          remainingMs: r.remainingMsAtAward, points: r.personalPoints, agencyPoints: r.agencyPoints, award: r, ...(pair ? { destinations: pair } : {}) };
      }
      if (awardedSnap.exists) fail("Événement de réussite M13 sans reçu. Aucun gain reconstruit.");
      if (raw.status === "FAILED" && raw.failureReason === "COUNTDOWN_EXPIRED") {
        return { handled: true, missionId: ID, expired: true, alreadyExpired: true, remainingMs: 0,
          nextMissionId: normalized.activeMissionIds[0] || "" };
      }
      if (["FAILED", "ABANDONED", "DISABLED"].includes(raw.status) || failedSnap.exists) fail("Course Express a déjà été terminée sans réussite.");
      if (state.status === "COMPLETE") {
        if (raw.status !== "COMPLETE") fail("État Course Express incohérent. Aucune réussite supposée.");
        return { handled: true, missionId: ID, complete: true, completed: false, alreadyComplete: true, historicalCompletion: true,
          count: scans.length, required: scans.length, scans, points: 0, remainingMs: 0 };
      }
      if (replayOnly) fail("Course Express doit être terminée par ses QR avant la fin du chrono. Le helper ne crée pas de scans.");
      if (mission.enabled === false || mission.type !== "QR_RACE" || mission.scope !== "PERSONAL" || state.status !== "ACTIVE" || normalized.activeMissionIds[0] !== ID) fail("Course Express n'est plus la mission personnelle active.");
      if (typeof locationId !== "string" || !/^D\d{2}$/.test(locationId)) throw new HttpsError("invalid-argument", "Lieu de course invalide.");
      const required = pair ? 2 : mission.requiredScans ?? 2, allowed = pair ? pair.map(row => row.locationId) : mission.allowedLocations ?? [];
      const ordered = pair ? false : mission.ordered === true;
      if (!Number.isSafeInteger(required) || required < 1 || required > 100 || !locations(allowed) ||
          (allowed.length && required > allowed.length) || scans.length >= required) fail("Paramètres ou progression Course Express incohérents.");
      const currentTime = number(nowMs()), gameStart = timestampMs(session.startedAt);
      if (!Number.isFinite(gameStart) || gameStart <= 0 || gameStart > currentTime) fail("Horloge de partie invalide. Aucun chrono redémarré.");
      number(session.totalPausedMs ?? 0);
      const elapsed = number(gameElapsedMs(session, currentTime));
      const unstarted = raw.startedGameElapsedMs === undefined || raw.startedGameElapsedMs === null;
      if (pair && unstarted && !session.classicV3) fail("Revenez au terminal pour activer vos destinations et leur chrono. Aucun départ sur un QR choisi au hasard.");
      if (unstarted && (scans.length || raw.startedAt)) fail("Chrono Course Express absent malgré une progression existante. Aucun redémarrage automatique.");
      const durationMinutes = unstarted ? (mission.durationMinutes ?? 5) : (raw.durationMinutes ?? mission.durationMinutes ?? 5);
      number(durationMinutes);
      if (durationMinutes < 1 || durationMinutes > Number.MAX_SAFE_INTEGER / 60000) fail("Durée Course Express invalide.");
      const started = unstarted ? elapsed : number(raw.startedGameElapsedMs);
      if (started > elapsed) fail("Départ du chrono incompatible avec l'horloge de partie.");
      const now = Timestamp.fromMillis(currentTime);
      // Shared normalization overwrites QR_RACE duration from configuration.
      // Restore this race's actual clock on every write and after terminal helpers.
      const clockFields = { startedGameElapsedMs: started, durationMinutes,
        ...(unstarted ? { startedAt: now } : Object.hasOwn(raw, "startedAt") ? { startedAt: raw.startedAt } : {}) };
      const clockState = { ...state, ...clockFields, requiredScans: required };
      const remainingMs = Math.max(0, durationMinutes * 60000 - (elapsed - started));
      // Deadline first: a duplicate or otherwise correct final QR cannot revive
      // an expired race. No score read/write is necessary for this terminal exit.
      if (remainingMs === 0) {
        const next = withPersonalMissionExit({ ...player, ...normalized }, ID, "FAILED", {
          failedAt: now, failureReason: "COUNTDOWN_EXPIRED", remainingMs: 0, pointsAwarded: 0, agencyPointsAwarded: 0
        });
        tx.update(playerRef, { missions: { ...next.missions, M13: { ...next.missions.M13, ...clockFields } }, completedMissionIds: next.completedMissionIds, activeMissionIds: next.activeMissionIds });
        tx.set(failedEvent, { type: "MISSION_FAILED", missionId: ID, playerId, agencyId: player.agencyId,
          reason: "COUNTDOWN_EXPIRED", createdAt: now });
        return { handled: true, missionId: ID, expired: true, newlyExpired: true, remainingMs: 0, nextMissionId: next.activeMissionIds[0] || "" };
      }
      const result = { handled: true, missionId: ID, count: scans.length, required, remainingMs, ...(pair ? { destinations: pair, scans } : {}) };
      let refusal = null;
      if (allowed.length && !allowed.includes(locationId)) refusal = { ...result, rejected: true, reason: "NOT_ALLOWED" };
      else if (scans.includes(locationId)) refusal = { ...result, duplicate: true };
      else if (ordered && allowed.length && allowed[scans.length] !== locationId) refusal = { ...result, wrongOrder: true, expected: allowed[scans.length] };
      if (refusal) {
        // Preserve the existing start-on-entry fallback even for a wrong first
        // point; an already running clock and visits are never rewritten here.
        if (unstarted && !session.classicV3) tx.update(playerRef, { missions: { ...normalized.missions, M13: clockState } });
        return refusal;
      }
      const updatedScans = [...scans, locationId];
      if (updatedScans.length < required) {
        tx.update(playerRef, { missions: { ...normalized.missions, M13: { ...clockState,
          scannedLocations: updatedScans, progressValue: `${updatedScans.length}/${required}`, lastLocation: locationId } } });
        tx.set(sessionRef.collection("events").doc(`COURSE_EXPRESS_SCAN__${playerId}__${locationId}`), {
          type: "QR_RACE_SCAN", missionId: ID, playerId, agencyId: player.agencyId, locationId, progress: `${updatedScans.length}/${required}`, createdAt: now
        });
        return { ...result, complete: false, count: updatedScans.length, scans: updatedScans };
      }
      const scoreRef = sessionRef.collection("scores").doc(player.agencyId);
      const [scoreSnap, roster] = await Promise.all([tx.get(scoreRef), session.classicV3 ? {docs:[ps]} : tx.get(sessionRef.collection("players").where("agencyId", "==", player.agencyId))]);
      if (!scoreSnap.exists) fail("Score d'agence manquant. Aucun total inventé.");
      const score = scoreSnap.data();
      if (score.agencyId !== undefined && score.agencyId !== player.agencyId) fail("Identité du score d'agence incohérente.");
      const rows = roster.docs.map(doc => ({ ...doc.data(), id: doc.id })); let award;
      try {
        if (rows.length > 120 || !rows.some(p => p.id === playerId)) throw new Error("invalid roster");
        award = Scoring.calculatePersonalAward({ points: mission.pointsAgent, activeAgencyParticipants: Scoring.awardParticipantCount(session, rows, player.agencyId) });
      } catch (_) { fail("Effectif ou gain M13 invalide. Aucun calcul depuis les téléphones ou paramètres client."); }
      const ownAfter = add(player.score, award.personalPoints), agencyAfter = add(score.score, award.agencyPoints);
      const contributionAfter = add(score.personalPoints, award.agencyPoints);
      const next = withMissionCompletion({ ...player, ...normalized, missions: { ...normalized.missions, M13: clockState } }, ID, {
        scannedLocations: updatedScans, progressValue: `${required}/${required}`, lastLocation: locationId, completedAt: now,
        pointsAwarded: award.personalPoints, agencyPointsAwarded: award.agencyPoints, scorePolicyVersion: award.policyVersion, awardReceiptId: receiptRef.id
      });
      const receipt = { schemaVersion: 1, sessionId, playerId, agencyId: player.agencyId, missionId: ID, ...award,
        locationId, scannedLocations: updatedScans, requiredScans: required, allowedLocations: allowed, ordered,
        ...(pair ? { destinationMode: Destinations.MODE, destinations: pair } : {}),
        startedAt: clockState.startedAt || null, startedGameElapsedMs: started, durationMinutes, remainingMsAtAward: remainingMs,
        createdAt: now, participationRevision: player.participation.revision,
        registrationRevision: Number.isSafeInteger(session.registrationRevision) ? session.registrationRevision : null,
        personalScoreBefore: player.score, personalScoreAfter: ownAfter, agencyScoreBefore: score.score, agencyScoreAfter: agencyAfter };
      tx.update(playerRef, { missions: { ...next.missions, M13: { ...next.missions.M13, ...clockFields } }, completedMissionIds: next.completedMissionIds, activeMissionIds: next.activeMissionIds, score: ownAfter });
      tx.update(scoreRef, { score: agencyAfter, personalPoints: contributionAfter, updatedAt: now });
      tx.set(receiptRef, receipt);
      tx.set(awardEvent, { type: "MISSION_COMPLETE", missionId: ID, playerId, agencyId: player.agencyId, agentCode: player.agentCode,
        pointsAgent: award.personalPoints, agencyPoints: award.agencyPoints, agencyParticipantsAtAward: award.agencyParticipantsAtAward,
        scorePolicyVersion: award.policyVersion, referenceAgencySize: award.referenceAgencySize, receiptId: receiptRef.id, mechanic: "QR_RACE", createdAt: now });
      return { ...result, complete: true, completed: true, count: required, scans: updatedScans, points: award.personalPoints, agencyPoints: award.agencyPoints, award: receipt };
    });
  }
  return Object.freeze({ scan: args => run(args, false), replay: args => run(args, true) });
}
module.exports = Object.freeze({ createCourseExpressAward });
