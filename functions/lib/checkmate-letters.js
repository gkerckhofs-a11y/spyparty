"use strict";
const crypto = require("node:crypto");
const P = require("./participation");
const Totals = require("./score-totals");
const AGENCIES = Totals.AGENCIES;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const POLICIES = ["TREATED", "SUCCESS_ONLY"];

function settings(value) {
  if (value === undefined) return null;
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).sort().join(",") !== "completionPolicy,version" ||
      value.version !== 1 || !POLICIES.includes(value.completionPolicy)) throw new TypeError("Réglage Checkmate invalide.");
  return { version: 1, completionPolicy: value.completionPolicy };
}
function letter(seed, playerId, agencyId, position) {
  const ceiling = Math.floor(0x100000000 / ALPHABET.length) * ALPHABET.length;
  for (let attempt = 0; ; attempt++) {
    const n = crypto.createHmac("sha256", seed).update(`checkmate:${agencyId}:${playerId}:${attempt}`).digest().readUInt32BE(0);
    if (n < ceiling) return { agencyId, position, letter: ALPHABET[n % ALPHABET.length] };
  }
}

// Separate from Course Express and collected information. Private references
// never enter a readable session/agency document. No change to existing games.
function createCheckmateLetters({ db, Timestamp, HttpsError, getMissions, nowMs = () => Date.now() }) {
  const fail = (message, code = "failed-precondition") => { throw new HttpsError(code, message); };
  function id(value) { if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) fail("Identifiant invalide.", "invalid-argument"); return value; }
  function mode(session) {
    if (session.checkmateLetters === undefined) return false;
    try { settings(session.checkmateLetters); } catch (_) { fail("Réglage Checkmate incohérent."); }
    if (session.participationMode !== "EXPLICIT_V1" || session.participationSchemaVersion !== 1) fail("Mode de participation incompatible.");
    return true;
  }
  function active(player) {
    try { return P.participationStatus(player) === "ACTIVE"; }
    catch (_) { fail("Participation incohérente."); }
  }
  function config(snapshot, session) {
    const c = snapshot.exists ? snapshot.data() : null;
    if (!c || c.version !== 1 || !/^[0-9a-f]{64}$/.test(c.seed) || !Totals.bounded(c.points) || c.points < 0 ||
        c.completionPolicy !== session.checkmateLetters.completionPolicy || !Array.isArray(c.personalMissionIds) ||
        !c.personalMissionIds.includes("M01") || c.personalMissionIds.length > 20 ||
        new Set(c.personalMissionIds).size !== c.personalMissionIds.length || c.personalMissionIds.some(v => !/^M\d{2}$/.test(v))) {
      fail("Configuration privée du final absente ou incohérente. Aucune lettre recréée.");
    }
    return c;
  }
  function registry(snapshot) {
    const r = snapshot.exists ? snapshot.data() : null;
    if (!r || r.version !== 1 || !r.entries || !r.counters || Object.keys(r.entries).length > 120 ||
        AGENCIES.some(a => !Number.isSafeInteger(r.counters[a]) || r.counters[a] < 0 || r.counters[a] > 120)) fail("Registre privé des lettres incohérent.");
    return r;
  }
  function entry(entries, player, c) {
    const l = entries[player.id];
    if (!l || l.agencyId !== player.agencyId || !Number.isSafeInteger(l.position) || l.position < 1 || l.position > 120 ||
        typeof l.letter !== "string" || l.letter.length !== 1 || !ALPHABET.includes(l.letter) ||
        letter(c.seed, player.id, player.agencyId, l.position).letter !== l.letter) fail("Lettre finale manquante ou incohérente.");
    return l;
  }
  function dossierDone(player, c) {
    if (player.missions?.M01?.status !== "COMPLETE") return false;
    const terminal = c.completionPolicy === "SUCCESS_ONLY" ? ["COMPLETE"] : ["COMPLETE", "FAILED", "ABANDONED"];
    return c.personalMissionIds.every(mid => terminal.includes(player.missions?.[mid]?.status));
  }
  function receipt(snapshot, mission, agencyId, points) {
    if (!snapshot.exists) {
      if (mission.status === "COMPLETE") fail("Final déjà réussi sans reçu. Aucun bonus reconstruit.");
      return null;
    }
    const r = snapshot.data();
    if (r.version !== 1 || r.agencyId !== agencyId || r.points !== points || mission.status !== "COMPLETE" || mission.finalMode !== "LETTERS_V1") fail("Historique du bonus final incohérent.");
    return r;
  }
  function prepareCreation(data, selected) {
    let rule;
    try { rule = settings(data.checkmateLetters); } catch (_) { fail("Choisissez explicitement la règle de clôture Checkmate.", "invalid-argument"); }
    if (!rule) return null;
    if (data.participationMode !== "EXPLICIT_V1" || !data.newSessionRequest) fail("Le final par lettres nécessite une nouvelle partie explicite.");
    const missions = getMissions(), personalMissionIds = Object.keys(missions).filter(mid => missions[mid].scope === "PERSONAL" && missions[mid].enabled !== false);
    if (!personalMissionIds.includes("M01") || !missions.M12 || missions.M12.enabled === false || !Totals.bounded(missions.M12.pointsAgency) || missions.M12.pointsAgency < 0) fail("Family Reunion et Checkmate doivent être activés avec une récompense valide.");
    const c = { version: 1, seed: crypto.randomBytes(32).toString("hex"), points: missions.M12.pointsAgency,
      completionPolicy: rule.completionPolicy, personalMissionIds };
    const r = { version: 1, entries: {}, counters: Object.fromEntries(AGENCIES.map(a => [a, 0])) };
    if (!Array.isArray(selected) || selected.length > 120) fail("Effectif de préparation invalide.");
    for (const item of selected) {
      const pid = id(item.agent.id), agencyId = item.agencyId;
      if (!AGENCIES.includes(agencyId) || r.entries[pid]) fail("Distribution des lettres incohérente.");
      r.entries[pid] = letter(c.seed, pid, agencyId, ++r.counters[agencyId]);
    }
    return { rule, config: c, registry: r };
  }
  async function prepareAdmission({ tx, sessionRef, session, playerId, player }) {
    if (!mode(session)) return { patch: {}, save() {} };
    const [cs, rs] = await Promise.all([tx.get(sessionRef.collection("admin").doc("checkmateConfig")), tx.get(sessionRef.collection("admin").doc("checkmateLetters"))]);
    const c = config(cs, session), r = registry(rs), p = { ...player, id: playerId };
    if (!AGENCIES.includes(p.agencyId)) fail("Agence de la lettre inconnue.");
    if (r.entries[playerId]) { entry(r.entries, p, c); return { patch: {}, save() {} }; }
    if (Object.keys(r.entries).length >= 120 || r.counters[p.agencyId] >= 120) fail("Capacité du registre des lettres atteinte.");
    const position = r.counters[p.agencyId] + 1;
    const next = { ...r, counters: { ...r.counters, [p.agencyId]: position },
      entries: { ...r.entries, [playerId]: letter(c.seed, playerId, p.agencyId, position) } };
    return { patch: {}, save() { tx.set(rs.ref, next); } };
  }
  async function owned(tx, request, allowed) {
    if (!request.auth?.uid) fail("Authentification requise.", "unauthenticated");
    const ref = db.collection("sessions").doc(id(request.data?.sessionId)), pid = id(request.data?.playerId);
    const [ss, runtime, ps] = await Promise.all([tx.get(ref), tx.get(db.collection("runtime").doc("active")), tx.get(ref.collection("players").doc(pid))]);
    if (!ss.exists || !runtime.exists || runtime.data().sessionId !== ref.id || runtime.data().status !== ss.data().status || !allowed.includes(ss.data().status)) fail("Cette partie n'autorise pas cette action actuellement.");
    if (!mode(ss.data())) fail("Cette partie conserve le final historique.");
    if (!ps.exists || ps.data().uid !== request.auth.uid) fail("Ce terminal ne possède plus cette carte.", "permission-denied");
    const p = { ...ps.data(), id: ps.id, ref: ps.ref };
    if (!active(p) || !AGENCIES.includes(p.agencyId)) fail("Ce personnage n'est plus actif.");
    if (!Number.isSafeInteger(ss.data().registrationRevision) || ss.data().registrationRevision < 0) fail("Révision des inscriptions incohérente.");
    return { ref, session: ss.data(), player: p };
  }
  async function readFinal(tx, ref, session, agencyId) {
    const [cs, rs, roster, ms, award, gate] = await Promise.all([
      tx.get(ref.collection("admin").doc("checkmateConfig")), tx.get(ref.collection("admin").doc("checkmateLetters")),
      tx.get(ref.collection("players").where("agencyId", "==", agencyId).limit(121)),
      tx.get(ref.collection("agencyMissions").doc(`M12-${agencyId}`)), tx.get(ref.collection("checkmateAwards").doc(agencyId)),
      tx.get(ref.collection("agencyMissions").doc(`M11-${agencyId}`))]);
    const c = config(cs, session), r = registry(rs);
    if (!ms.exists || roster.size > 120 || !["LOCKED", "AVAILABLE", "ACTIVE", "COMPLETE"].includes(ms.data().status)) fail("État de Checkmate indisponible ou incohérent.");
    const rows = roster.docs.map(d => ({ ...d.data(), id: d.id, ref: d.ref })).filter(active)
      .map(p => ({ p, l: entry(r.entries, p, c), done: dossierDone(p, c) })).sort((a, b) => a.l.position - b.l.position);
    if (new Set(rows.map(r => r.l.position)).size !== rows.length) fail("Positions finales dupliquées.");
    const previous = receipt(award, ms.data(), agencyId, c.points);
    return { c, rows, missionRef: ms.ref, previous, gateReady: gate.exists && ["COMPLETE", "FAILED", "DISABLED"].includes(gate.data().status) };
  }
  async function status(request) {
    return db.runTransaction(async tx => {
      const { ref, session, player } = await owned(tx, request, ["READY", "RUNNING", "PAUSED", "FINISHED"]);
      const f = await readFinal(tx, ref, session, player.agencyId), own = f.rows.find(r => r.p.id === player.id);
      return { ok: true, version: 1, sessionId: ref.id, playerId: player.id, completionPolicy: f.c.completionPolicy,
        final: { complete: !!f.previous, ready: !f.previous && session.status === "RUNNING" && f.gateReady && f.rows.length > 0 && f.rows.every(r => r.done),
          gateReady: f.gateReady, activeCount: f.rows.length, deliveredCount: f.rows.filter(r => r.done).length,
          positions: f.rows.map(r => r.l.position), rosterRevision: session.registrationRevision, points: f.c.points,
          myLetter: own?.done && session.status !== "READY" ? { letter: own.l.letter, position: own.l.position } : null } };
    });
  }
  async function syncLetters(sessionId, agencyId) {
    if (!AGENCIES.includes(agencyId)) return;
    return db.runTransaction(async tx => {
      const ref = db.collection("sessions").doc(id(sessionId));
      const [ss, runtime] = await Promise.all([tx.get(ref), tx.get(db.collection("runtime").doc("active"))]);
      if (!ss.exists || !mode(ss.data()) || ss.data().status !== "RUNNING" || !runtime.exists || runtime.data().sessionId !== sessionId || runtime.data().status !== "RUNNING") return;
      const f = await readFinal(tx, ref, ss.data(), agencyId);
      const ready = f.rows.filter(r => r.done);
      const notices = await Promise.all(ready.map(r => tx.get(r.p.ref.collection("notifications").doc("M12_LETTER"))));
      ready.forEach((r, i) => { if (!notices[i].exists) tx.set(notices[i].ref, {
        type: "M12_LETTER", missionId: "M12", category: "MISSION", priority: "IMPORTANT", title: "VOTRE LETTRE CHECKMATE", read: false,
        message: `Votre lettre : ${r.l.letter} · position ${r.l.position}. Réunissez les lettres des agents encore actifs dans l'ordre des positions affichées.`,
        letter: r.l.letter, position: r.l.position, createdAt: Timestamp.now()
      }); });
    });
  }
  async function checkmate(request) {
    const input = request.data;
    if (!input || Object.keys(input).sort().join(",") !== "password,playerId,rosterRevision,sessionId" ||
        typeof input.password !== "string" || input.password.length > 256 || !/^[A-Z\s-]+$/i.test(input.password.trim()) ||
        !Number.isSafeInteger(input.rosterRevision)) fail("Transmettez les lettres et la révision de l'effectif.", "invalid-argument");
    const password = input.password.toUpperCase().replace(/[\s-]/g, "");
    return db.runTransaction(async tx => {
      const { ref, session, player } = await owned(tx, request, ["RUNNING"]);
      const f = await readFinal(tx, ref, session, player.agencyId);
      if (f.previous) return { ok: true, status: "SUCCESS", alreadyComplete: true, points: f.previous.points, message: "Checkmate déjà accompli. Aucun deuxième bonus." };
      if (input.rosterRevision !== session.registrationRevision) fail("L'effectif a changé. Actualisez les positions avant de transmettre.");
      if (!f.gateReady || !f.rows.length || !f.rows.every(r => r.done)) fail("Les dossiers personnels et la chaîne collective doivent être terminés.");
      const rateRef = ref.collection("checkmateAttempts").doc(player.agencyId), scoreRef = ref.collection("scores").doc(player.agencyId);
      const eventRef = ref.collection("events").doc(`CHECKMATE_LETTERS__${player.agencyId}`);
      const [rate, scoreSnap, event] = await Promise.all([tx.get(rateRef), tx.get(scoreRef), tx.get(eventRef)]);
      const time = nowMs();
      if (!Number.isSafeInteger(time) || time < 0) fail("Horloge indisponible.");
      if (event.exists) fail("Bonus final déjà journalisé. Aucune reconstruction automatique.");
      if (rate.exists && (!Number.isSafeInteger(rate.data().atMs) || time - rate.data().atMs < 3000)) fail("Patientez avant une nouvelle transmission finale.", "resource-exhausted");
      if (password !== f.rows.map(r => r.l.letter).join("")) {
        tx.set(rateRef, { atMs: time });
        return { ok: true, status: "FAIL", message: "Mot de passe incorrect. Vérifiez les lettres et l'ordre des positions actuelles." };
      }
      const score = scoreSnap.exists ? scoreSnap.data() : null;
      let after;
      try { Totals.assertScore(score, player.agencyId); after = { score: Totals.add(score.score, f.c.points), agencyBonus: Totals.add(score.agencyBonus, f.c.points) }; Totals.assertScore({ ...score, ...after }, player.agencyId); }
      catch (_) { fail("Total d'agence incohérent. Aucun bonus ni réparation automatique."); }
      const now = Timestamp.fromMillis(time);
      tx.update(scoreRef, { ...after, updatedAt: now });
      tx.update(f.missionRef, { status: "COMPLETE", finalMode: "LETTERS_V1", progressValue: `${f.rows.length}/${f.rows.length}`, pointsAwarded: f.c.points, completedAt: now });
      tx.set(ref.collection("checkmateAwards").doc(player.agencyId), { version: 1, agencyId: player.agencyId, points: f.c.points,
        participants: f.rows.map(r => r.p.id), positions: f.rows.map(r => r.l.position), registrationRevision: session.registrationRevision, createdAt: now });
      tx.set(eventRef, { type: "CHECKMATE_SUBMISSION", missionId: "M12", agencyId: player.agencyId, result: "SUCCESS", pointsAgency: f.c.points, createdAt: now });
      return { ok: true, status: "SUCCESS", points: f.c.points, message: `CHECKMATE accompli : +${f.c.points} points agence. Mot de passe reconstitué !` };
    });
  }
  return Object.freeze({ prepareCreation, prepareAdmission, status, syncLetters, checkmate, dossierDone });
}
module.exports = Object.freeze({ createCheckmateLetters, settings, letter });
