"use strict";
const crypto = require("node:crypto");
const P = require("./participation");
const AGENCIES = Object.freeze(["SIS", "CIA", "KGB", "SDECE"]);
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const normalize = s => typeof s === "string" ? s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim().replace(/\s+/g, " ") : "";

// Whole-phrase tolerance only; no substring matching or similarity feedback.
function similarity(a, b) {
  a = normalize(a); b = normalize(b);
  if (!a || !b) return 0;
  const d = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1));
  for (let i = 0; i <= a.length; i++) d[i][0] = i;
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return 1 - d[a.length][b.length] / Math.max(a.length, b.length);
}
function settings(data) {
  if (data === undefined) return null;
  if (!data || typeof data !== "object" || Array.isArray(data) || Object.keys(data).some(k => !["version", "phrasePenalty", "phraseTolerance"].includes(k)) || data.version !== 2) throw new Error("Invalid gameplay settings");
  const penalty = data.phrasePenalty, tolerance = data.phraseTolerance;
  if (!Number.isSafeInteger(penalty) || penalty < 1 || penalty > 1000 || !Number.isSafeInteger(tolerance) || tolerance < 85 || tolerance > 100) throw new Error("Invalid phrase rules");
  return Object.freeze({ version: 2, phrasePenalty: penalty, phraseTolerance: tolerance, phraseCooldownSeconds: 20, courseMode: "ASSIGNED_PAIR", finalMode: "LETTERS" });
}
function configValid(c) {
  if (!c || c.version !== 2 || typeof c.seed !== "string" || !/^[0-9a-f]{64}$/.test(c.seed) || !Array.isArray(c.coursePool) || c.coursePool.length < 2 ||
      c.coursePool.some(p => !/^D\d{2}$/.test(p.id) || typeof p.name !== "string" || !p.name.trim()) || new Set(c.coursePool.map(p => p.id)).size !== c.coursePool.length) throw new Error("Private gameplay configuration invalid");
}
function index(seed, label, bound) {
  // Deterministic rejection sampling: stable across retries, random per session.
  const ceiling = Math.floor(0x100000000 / bound) * bound;
  for (let i = 0; ; i++) { const n = crypto.createHmac("sha256", seed).update(label + ":" + i).digest().readUInt32BE(0); if (n < ceiling) return n % bound; }
}
function assignment(config, playerId) {
  configValid(config);
  const first = index(config.seed, "race-a:" + playerId, config.coursePool.length);
  const rest = config.coursePool.filter((_, i) => i !== first);
  const second = index(config.seed, "race-b:" + playerId, rest.length);
  return { schemaVersion: 1, playerId, targets: [{ ...config.coursePool[first] }, { ...rest[second] }] };
}
function makeLetter(config, playerId, agencyId, position) {
  return { agencyId, position, letter: ALPHABET[index(config.seed, "letter:" + playerId, ALPHABET.length)] };
}
function validAssignment(value, playerId) {
  return !!value && value.schemaVersion === 1 && value.playerId === playerId && Array.isArray(value.targets) && value.targets.length === 2 &&
    new Set(value.targets.map(p => p.id)).size === 2 && value.targets.every(p => /^D\d{2}$/.test(p.id) && typeof p.name === "string" && p.name.trim());
}
function createGameplayV2({ db, Timestamp, HttpsError, getMissions, normalizePlayerMissions, protocolFor }) {
  const fail = text => { throw new HttpsError("failed-precondition", text); };
  function id(value) { if (typeof value !== "string" || !value || value.length > 128 || value.includes("/") || [".", ".."].includes(value)) throw new HttpsError("invalid-argument", "Identifiant de partie invalide."); return value; }
  function numeric(v) { if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > Number.MAX_SAFE_INTEGER) fail("Score incohérent. Aucun total réinitialisé."); return v; }
  function version(session) { if (session.gameplayRules === undefined) return false; if (session.gameplayRules?.version !== 2 || session.participationMode !== "EXPLICIT_V1") fail("Version de règles incompatible."); return true; }
  function active(player) { try { return P.participationStatus(player) === "ACTIVE"; } catch (_) { fail("Participation incohérente."); } }
  function dossierDone(player) {
    const n = normalizePlayerMissions(player);
    // End of the personal route, including failed/abandoned missions, is the
    // existing dossier-closed milestone. Family Reunion remains mandatory.
    return player.missions?.M01?.status === "COMPLETE" && n.activeMissionIds.length === 0;
  }
  function secret(snap) { if (!snap.exists) fail("Configuration privée absente. Aucune clé recréée."); try { configValid(snap.data()); } catch (_) { fail("Configuration privée incohérente."); } return snap.data(); }
  function letterFor(entries, p) { const l = entries?.[p.id]; if (!l || l.agencyId !== p.agencyId || !Number.isSafeInteger(l.position) || l.position < 1 || !ALPHABET.includes(l.letter) || l.letter.length !== 1) fail("Lettre finale manquante ou incohérente. Contactez l'organisateur."); return l; }
  async function owned(tx, request, allowed = ["RUNNING"]) {
    if (!request.auth?.uid) throw new HttpsError("unauthenticated", "Authentification requise.");
    const sessionRef = db.collection("sessions").doc(id(request.data?.sessionId));
    const playerRef = sessionRef.collection("players").doc(id(request.data?.playerId));
    const [runtime, ss, ps] = await Promise.all([tx.get(db.collection("runtime").doc("active")), tx.get(sessionRef), tx.get(playerRef)]);
    if (!ss.exists || !runtime.exists || runtime.data().sessionId !== sessionRef.id || !allowed.includes(ss.data().status)) fail("Cette partie n'autorise pas cette action actuellement.");
    if (!ps.exists || ps.data().uid !== request.auth.uid) throw new HttpsError("permission-denied", "Ce terminal ne possède plus cette carte.");
    if (!version(ss.data())) fail("Cette partie utilise les anciennes règles.");
    const player = { ...ps.data(), id: ps.id };
    if (!active(player) || !AGENCIES.includes(player.agencyId)) fail("Ce personnage n'est pas un participant actif.");
    return { sessionRef, playerRef, session: ss.data(), player };
  }
  async function prepareCreation(data, agencyMap, selected) {
    let rule;
    try { rule = settings(data.gameplayV2); } catch (_) { throw new HttpsError("invalid-argument", "Réglez la pénalité et la tolérance des nouvelles règles."); }
    if (!rule) return null;
    if (data.participationMode !== "EXPLICIT_V1" || !data.newSessionRequest) fail("Les nouvelles règles nécessitent la création explicite d'une nouvelle session.");
    const locations = await db.collection("locations").get();
    const configured = getMissions().M13.allowedLocations || [];
    const pool = locations.docs.filter(d => d.data().enabled !== false && (!configured.length || configured.includes(d.id)))
      .map(d => ({ id: d.id, name: d.data().name })).sort((a, b) => a.id.localeCompare(b.id));
    const config = { version: 2, seed: crypto.randomBytes(32).toString("hex"), coursePool: pool,
      finalReward: numeric(getMissions().M12.pointsAgency), protocols: {} };
    try { configValid(config); } catch (_) { fail("Course Express exige au moins deux lieux actifs nommés."); }
    for (const agencyId of AGENCIES) {
      const p = protocolFor(agencyId, agencyMap[agencyId] || {});
      config.protocols[agencyId] = { approachPhrase: p.approachPhrase, confirmationPhrase: p.confirmationPhrase };
      if (Object.values(config.protocols[agencyId]).some(v => typeof v !== "string" || normalize(v).length < 8 || v.length > 256)) fail("Chaque agence doit avoir deux phrases de reconnaissance complètes (8 à 256 caractères).");
    }
    const entries = {}, counters = Object.fromEntries(AGENCIES.map(a => [a, 0]));
    for (const item of selected) entries[item.agent.id] = makeLetter(config, item.agent.id, item.agencyId, ++counters[item.agencyId]);
    return { rule, config, letters: { version: 1, entries, counters }, playerFields: playerId => ({ courseAssignment: assignment(config, playerId) }) };
  }
  async function prepareAdmission({ tx, sessionRef, session, playerId, player }) {
    if (!version(session)) return { patch: {}, save() {} };
    const [cfg, lettersSnap] = await Promise.all([tx.get(sessionRef.collection("privateGame").doc("config")), tx.get(sessionRef.collection("privateGame").doc("letters"))]);
    const config = secret(cfg);
    if (!lettersSnap.exists || lettersSnap.data().version !== 1) fail("Registre de lettres absent. Aucun remplacement automatique.");
    const letters = lettersSnap.data();
    const expectedAssignment = assignment(config, playerId);
    if (player.courseAssignment && JSON.stringify(player.courseAssignment) !== JSON.stringify(expectedAssignment)) fail("Affectation de Course Express incohérente.");
    let nextLetters = null;
    if (!letters.entries?.[playerId]) {
      const counter = letters.counters?.[player.agencyId];
      if (!Number.isSafeInteger(counter) || counter < 0 || counter >= 1000) fail("Compteur de lettres incohérent.");
      nextLetters = { ...letters, counters: { ...letters.counters, [player.agencyId]: counter + 1 }, entries: {
        ...letters.entries, [playerId]: makeLetter(config, playerId, player.agencyId, counter + 1)
      } };
    } else letterFor(letters.entries, { ...player, id: playerId });
    return { patch: { courseAssignment: expectedAssignment }, save() { if (nextLetters) tx.set(lettersSnap.ref, nextLetters); } };
  }
  async function collect(request) {
    if (typeof request.data?.phrase !== "string" || request.data.phrase.length > 256 || normalize(request.data.phrase).length < 8 || !AGENCIES.includes(request.data.targetAgencyId)) throw new HttpsError("invalid-argument", "Indiquez une agence et une phrase complète.");
    const phrase = request.data.phrase, target = request.data.targetAgencyId;
    return db.runTransaction(async tx => {
      const { sessionRef, player, session } = await owned(tx, request);
      if (target === player.agencyId) fail("Une information sur votre propre agence ne retire aucun point.");
      const rateRef = sessionRef.collection("protocolAttempts").doc(player.id);
      const [cfg, rateSnap] = await Promise.all([tx.get(sessionRef.collection("privateGame").doc("config")), tx.get(rateRef)]);
      const config = secret(cfg), now = Timestamp.now(), nowMs = now.toMillis();
      if (rateSnap.exists && nowMs - rateSnap.data().atMs < 20000) throw new HttpsError("resource-exhausted", "Attendez 20 secondes entre deux transmissions.");
      const threshold = session.gameplayRules.phraseTolerance / 100;
      const matches = Object.entries(config.protocols[target] || {}).filter(([, expected]) => similarity(phrase, expected) + 1e-12 >= threshold);
      if (matches.length !== 1) { tx.set(rateRef, { atMs: nowMs }); return { ok: true, status: "FAIL", message: "Information non authentifiée. Vérifiez la phrase complète auprès de votre source." }; }
      const kind = matches[0][0], receiptRef = sessionRef.collection("protocolCompromises").doc(`${target}-${kind}`);
      const scoreRef = sessionRef.collection("scores").doc(target);
      const [receiptSnap, scoreSnap] = await Promise.all([tx.get(receiptRef), tx.get(scoreRef)]);
      if (receiptSnap.exists) return { ok: true, status: "ALREADY_REPORTED", message: "Cette phrase a déjà compromis cette agence. Aucun deuxième retrait.", deducted: 0 };
      if (!scoreSnap.exists) fail("Score d'agence absent.");
      const score = scoreSnap.data(), total = numeric(score.score), penalty = numeric(session.gameplayRules.phrasePenalty);
      const deducted = Math.min(total, penalty), previous = numeric(score.protocolPenalties ?? 0);
      if (!deducted) return { ok: true, status: "NO_POINTS", message: "Cette agence n'a pas de points à perdre pour le moment.", deducted: 0 };
      tx.set(rateRef, { atMs: nowMs });
      tx.update(scoreRef, { score: total - deducted, protocolPenalties: numeric(previous + deducted), updatedAt: now });
      tx.set(receiptRef, { playerId: player.id, reportingAgencyId: player.agencyId, targetAgencyId: target, kind, deducted, configuredPenalty: penalty, createdAt: now });
      tx.set(sessionRef.collection("events").doc(`PROTOCOL_COMPROMISED__${target}__${kind}`), {
        type: "PROTOCOL_COMPROMISED", targetAgencyId: target, reportingAgencyId: player.agencyId, playerId: player.id, deducted, createdAt: now
      });
      return { ok: true, status: "SUCCESS", deducted, message: `Information authentifiée : ${target} perd ${deducted} points. Aucun point transféré à votre agence.` };
    });
  }
  async function finalRead(tx, sessionRef, agencyId) {
    const [roster, lettersSnap, missionSnap, configSnap, receipt, gate] = await Promise.all([
      tx.get(sessionRef.collection("players").where("agencyId", "==", agencyId)),
      tx.get(sessionRef.collection("privateGame").doc("letters")), tx.get(sessionRef.collection("agencyMissions").doc(`M12-${agencyId}`)),
      tx.get(sessionRef.collection("privateGame").doc("config")), tx.get(sessionRef.collection("finalAwards").doc(agencyId)),
      tx.get(sessionRef.collection("agencyMissions").doc(`M11-${agencyId}`))
    ]);
    const config = secret(configSnap);
    if (!lettersSnap.exists || lettersSnap.data().version !== 1 || !missionSnap.exists) fail("Dossier final incomplet.");
    const players = roster.docs.map(d => ({ ...d.data(), id: d.id, ref: d.ref })).filter(active);
    if (players.length > 120) fail("Effectif final incohérent.");
    const entries = lettersSnap.data().entries;
    const rows = players.map(p => ({ p, l: letterFor(entries, p), done: dossierDone(p) })).sort((a, b) => a.l.position - b.l.position);
    if (new Set(rows.map(r => r.l.position)).size !== rows.length) fail("Positions finales incohérentes.");
    return { rows, config, missionSnap, receipt, gateReady: gate.exists && ["COMPLETE", "FAILED", "DISABLED"].includes(gate.data().status) };
  }
  async function status(request) {
    return db.runTransaction(async tx => {
      const { sessionRef, session, player } = await owned(tx, request, ["READY", "RUNNING", "PAUSED", "FINISHED"]);
      const f = await finalRead(tx, sessionRef, player.agencyId), own = f.rows.find(r => r.p.id === player.id);
      const solved = f.receipt.exists;
      return { ok: true, sessionId: sessionRef.id, playerId: player.id, version: 2,
        phrasePenalty: session.gameplayRules.phrasePenalty, phraseTolerance: session.gameplayRules.phraseTolerance,
        final: { complete: solved, ready: !solved && session.status === "RUNNING" && f.gateReady && f.rows.length > 0 && f.rows.every(r => r.done),
          gateReady: f.gateReady, activeCount: f.rows.length, deliveredCount: f.rows.filter(r => r.done).length,
          positions: f.rows.map(r => r.l.position), rosterRevision: session.registrationRevision,
          myLetter: own?.done && session.status !== "READY" ? { letter: own.l.letter, position: own.l.position } : null,
          points: solved ? f.receipt.data().points : f.config.finalReward } };
    });
  }
  async function syncLetters(sessionId, agencyId) {
    id(sessionId); if (!AGENCIES.includes(agencyId)) return;
    return db.runTransaction(async tx => {
      const sessionRef = db.collection("sessions").doc(sessionId);
      const [ss, runtime] = await Promise.all([tx.get(sessionRef), tx.get(db.collection("runtime").doc("active"))]);
      if (!ss.exists || !version(ss.data()) || ss.data().status !== "RUNNING" || !runtime.exists || runtime.data().sessionId !== sessionId) return;
      const f = await finalRead(tx, sessionRef, agencyId);
      if (f.receipt.exists) return;
      const ready = f.rows.filter(r => r.done), snapshots = await Promise.all(ready.map(r => tx.get(r.p.ref.collection("notifications").doc("M12_LETTER"))));
      ready.forEach((r, i) => { if (!snapshots[i].exists) tx.set(snapshots[i].ref, {
        type: "M12_LETTER", missionId: "M12", title: "VOTRE LETTRE FINALE", category: "MISSION", priority: "IMPORTANT", read: false,
        message: `Dossier personnel clos. Votre lettre : ${r.l.letter} · position ${r.l.position}. Réunissez les lettres des participants encore actifs, dans l'ordre des positions affichées dans Checkmate.`,
        letter: r.l.letter, position: r.l.position, createdAt: Timestamp.now()
      }); });
    });
  }
  async function checkmate(request) {
    if (typeof request.data?.password !== "string" || request.data.password.length > 256 || !/^[A-Z\s-]+$/i.test(request.data.password.trim())) throw new HttpsError("invalid-argument", "Transmettez le mot de passe composé de vos lettres.");
    const password = request.data.password.toUpperCase().replace(/[\s-]/g, "");
    return db.runTransaction(async tx => {
      const { sessionRef, session, player } = await owned(tx, request);
      const f = await finalRead(tx, sessionRef, player.agencyId);
      if (f.receipt.exists) return { ok: true, status: "SUCCESS", alreadyComplete: true, points: f.receipt.data().points, message: "Checkmate déjà accompli. Aucun deuxième bonus." };
      if (f.missionSnap.data().status === "COMPLETE") fail("Mission finale déjà marquée réussie sans reçu. Aucune récompense ajoutée.");
      if (request.data.rosterRevision !== session.registrationRevision) fail("L'effectif a changé. Actualisez les positions avant de recomposer le mot de passe.");
      if (!f.gateReady || !f.rows.length || !f.rows.every(r => r.done)) fail("Chaque participant actif doit clôturer son dossier et la chaîne collective doit être terminée.");
      const rateRef = sessionRef.collection("finalAttempts").doc(player.agencyId);
      const scoreRef = sessionRef.collection("scores").doc(player.agencyId);
      const [rate, scoreSnap] = await Promise.all([tx.get(rateRef), tx.get(scoreRef)]);
      const now = Timestamp.now();
      if (rate.exists && now.toMillis() - rate.data().atMs < 3000) throw new HttpsError("resource-exhausted", "Attendez quelques secondes avant une nouvelle transmission finale.");
      const expected = f.rows.map(r => r.l.letter).join("");
      if (password !== expected) { tx.set(rateRef, { atMs: now.toMillis() }); return { ok: true, status: "FAIL", message: "Mot de passe incorrect. Vérifiez les lettres et l'ordre des positions, sans inclure les agents partis." }; }
      if (!scoreSnap.exists) fail("Score final absent.");
      const score = scoreSnap.data(), reward = numeric(f.config.finalReward), total = numeric(numeric(score.score) + reward), bonus = numeric(numeric(score.agencyBonus) + reward);
      tx.update(scoreRef, { score: total, agencyBonus: bonus, updatedAt: now });
      tx.update(f.missionSnap.ref, { status: "COMPLETE", finalMode: "LETTERS", progressValue: `${f.rows.length}/${f.rows.length}`, pointsAwarded: reward, completedAt: now });
      tx.set(sessionRef.collection("finalAwards").doc(player.agencyId), { version: 2, agencyId: player.agencyId, points: reward,
        participants: f.rows.map(r => r.p.id), positions: f.rows.map(r => r.l.position), registrationRevision: session.registrationRevision, createdAt: now });
      tx.set(sessionRef.collection("events").doc(`CHECKMATE_LETTERS__${player.agencyId}`), { type: "CHECKMATE_SUBMISSION", missionId: "M12", agencyId: player.agencyId, result: "SUCCESS", pointsAgency: reward, createdAt: now });
      return { ok: true, status: "SUCCESS", points: reward, message: `CHECKMATE accompli : +${reward} points agence. Mot de passe reconstitué !` };
    });
  }
  return Object.freeze({ prepareCreation, prepareAdmission, collect, status, syncLetters, checkmate, dossierDone });
}
module.exports = Object.freeze({ createGameplayV2, settings, assignment, validAssignment, normalize, similarity });
