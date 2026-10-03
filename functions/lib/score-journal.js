"use strict";
const P = require("./participation");
const Score = require("./scoring");
const VERSION = 2;
const PERSONAL = new Set(["M01", "M05", "M07", "M08", "M09", "M13", "M14"]);

// New sessions only. Earlier experimental games are never retroactively repriced.
function enabled(session) { return session?.participationMode === "EXPLICIT_V1" && session.scoreIntegrationVersion === VERSION; }
function createScoreJournal({ db, Timestamp, HttpsError }) {
  const fail = message => { throw new HttpsError("failed-precondition", message); };
  function validNumber(value, signed = false) {
    if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER || (!signed && value < 0)) fail("Montant de score incohérent. Aucun total réinitialisé.");
    return value;
  }
  function add(before, amount) {
    validNumber(before); validNumber(amount);
    const sum = before + amount; validNumber(sum);
    if (amount > 0 && sum <= before) fail("Précision du score insuffisante.");
    return sum;
  }
  async function context(tx, sessionRef) {
    const session = await tx.get(sessionRef);
    if (!session.exists || !enabled(session.data())) return null;
    const runtime = await tx.get(db.collection("runtime").doc("active"));
    if (!runtime.exists || runtime.data().sessionId !== sessionRef.id || session.data().status !== "RUNNING") fail("La partie n'est plus en cours. Aucun gain attribué.");
    return session.data();
  }
  async function preparePersonal(tx, sessionRef, { playerId, player, missionId, points }) {
    // M04 intentionally never uses this normalization: user decision.
    if (!PERSONAL.has(missionId)) return null;
    const session = await context(tx, sessionRef); if (!session) return null;
    const playerRef = sessionRef.collection("players").doc(playerId);
    const receiptRef = sessionRef.collection("personalAwards").doc(`${missionId}-${playerId}`);
    const [fresh, receipt, roster] = await Promise.all([
      tx.get(playerRef), tx.get(receiptRef), tx.get(sessionRef.collection("players").where("agencyId", "==", player.agencyId))
    ]);
    if (!fresh.exists || fresh.data().agencyId !== player.agencyId || fresh.data().participation?.status !== "ACTIVE") fail("Le participant n'est plus admissible à ce gain.");
    if (receipt.exists) fail("Ce gain est déjà enregistré. Aucun deuxième versement.");
    let award;
    try {
      const rows = roster.docs.map(doc => ({ ...doc.data(), id: doc.id }));
      if (rows.length > 120 || !rows.some(row => row.id === playerId)) throw new Error("invalid roster");
      award = Score.calculatePersonalAward({ points, activeAgencyParticipants: P.countActiveParticipants(rows, player.agencyId) });
    } catch (_) { fail("Effectif ou montant invalide. Aucun calcul depuis les téléphones."); }
    validNumber(award.personalPoints); validNumber(award.agencyPoints);
    const now = Timestamp.now();
    const record = { schemaVersion: 1, ...award, sessionId: sessionRef.id, missionId, playerId,
      agencyId: player.agencyId, createdAt: now, registrationRevision: session.registrationRevision ?? null,
      participationRevision: fresh.data().participation.revision };
    return {
      ...award, receiptId: receiptRef.id,
      stateFields: { pointsAwarded: award.personalPoints, agencyPointsAwarded: award.agencyPoints,
        scorePolicyVersion: award.policyVersion, awardReceiptId: receiptRef.id },
      commit(extra = {}) {
        tx.set(receiptRef, { ...record, ...extra });
        tx.set(sessionRef.collection("events").doc(`PRORATA_${missionId}__${playerId}`), {
          type: "MISSION_COMPLETE", missionId, playerId, agencyId: player.agencyId,
          agentCode: player.agentCode || playerId, pointsAgent: award.personalPoints,
          agencyPoints: award.agencyPoints, agencyParticipantsAtAward: award.agencyParticipantsAtAward,
          scorePolicyVersion: award.policyVersion, receiptId: receiptRef.id, createdAt: now
        });
      }
    };
  }
  async function prepareCollective(tx, sessionRef, agencyId, missionId, points) {
    const session = await context(tx, sessionRef); if (!session) return null;
    const ref = sessionRef.collection("agencyAwards").doc(`${missionId}-${agencyId}`);
    const [receipt, roster] = await Promise.all([tx.get(ref), tx.get(sessionRef.collection("players").where("agencyId", "==", agencyId))]);
    if (receipt.exists) fail("Bonus déjà enregistré. Aucun deuxième versement.");
    let count, award;
    try {
      count = P.countActiveParticipants(roster.docs.map(d => ({ ...d.data(), id: d.id })), agencyId);
      if (!count) throw new Error("empty agency");
      award = Score.calculateCollectiveAward({ points });
    } catch (_) { fail("Agence vide, effectif ou bonus invalide."); }
    validNumber(award.agencyPoints);
    return { ...award, commit() { tx.set(ref, { schemaVersion: 1, sessionId: sessionRef.id, missionId, agencyId,
      ...award, agencyParticipantsAtAward: count, createdAt: Timestamp.now() }); } };
  }
  function transfer(tx, sessionRef, playerId, sourceAgencyId, targetAgencyId, points) {
    validNumber(points);
    tx.set(sessionRef.collection("scoreTransfers").doc(`M14-${playerId}`), {
      type: "TRANSFER", missionId: "M14", playerId, sourceAgencyId, targetAgencyId,
      incoming: points, outgoing: -points, netCreated: 0, createdAt: Timestamp.now()
    });
  }
  return Object.freeze({ preparePersonal, prepareCollective, context, transfer, add, validNumber });
}
module.exports = Object.freeze({ VERSION, enabled, createScoreJournal });
