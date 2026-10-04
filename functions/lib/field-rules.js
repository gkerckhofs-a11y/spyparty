"use strict";
const crypto = require("node:crypto");
const P = require("./participation");
const VERSION = "FIELD_V2";
const AGENCIES = ["SIS", "CIA", "KGB", "SDECE"];
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function folded(value) {
  return typeof value === "string" ? value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "") : "";
}
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i-1][j] + 1, d[i][j-1] + 1, d[i-1][j-1] + (a[i-1] === b[j-1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i-1] === b[j-2] && a[i-2] === b[j-1]) d[i][j] = Math.min(d[i][j], d[i-2][j-2] + 1);
  }
  return d[a.length][b.length];
}
function phraseMatches(actual, expected) {
  if (typeof actual !== "string" || typeof expected !== "string" || actual.length > 240 || expected.length > 240) return false;
  const a = folded(actual), b = folded(expected);
  if (!a || !b) return false;
  // Case, accents, spaces and punctuation are free; typo budget is explicit.
  const tolerance = Math.min(3, Math.floor(b.length * 0.10));
  return Math.abs(a.length - b.length) <= tolerance && editDistance(a, b) <= tolerance;
}
function creationFields(data = {}) {
  if (data.fieldRulesVersion === undefined) return {};
  if (data.fieldRulesVersion !== VERSION || data.participationMode !== "EXPLICIT_V1") throw new TypeError("Nouvelles règles incompatibles avec le mode choisi.");
  const penalty = data.collectedIntelPenalty ?? 30;
  if (!Number.isSafeInteger(penalty) || penalty < 0 || penalty > 1000) throw new TypeError("Pénalité comprise entre 0 et 1000 points requise.");
  return { fieldRulesVersion: VERSION, collectedIntelPenalty: penalty };
}
function assignedRaceMission(mission, session, player) {
  if (session.fieldRulesVersion !== VERSION) return mission;
  const targets = player.missions?.M13?.assignedLocations;
  if (!Array.isArray(targets) || targets.length !== 2 || targets.some(t => !t || !/^D\d{2}$/.test(t.id) || typeof t.name !== "string" || !t.name.trim()) || targets[0].id === targets[1].id) {
    throw new Error("Les deux postes de Course Express ne sont pas encore attribués. Actualisez le terminal.");
  }
  return { ...mission, requiredScans: 2, ordered: false, allowedLocations: targets.map(t => t.id) };
}
function createFieldRules({ db, Timestamp, HttpsError, getMission, normalizePlayerMissions }) {
  const fail = (message, code = "failed-precondition") => { throw new HttpsError(code, message); };
  const identifier = v => { if (typeof v !== "string" || !v || v.length > 128 || v.trim() !== v || v.includes("/") || [".", ".."].includes(v)) fail("Identité de partie invalide.", "invalid-argument"); return v; };
  const agency = v => { if (!AGENCIES.includes(v)) fail("Agence invalide.", "invalid-argument"); return v; };
  const num = v => { if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > Number.MAX_SAFE_INTEGER) fail("Score invalide. Aucun total réinitialisé."); return v; };
  function enabled(session) {
    if (session.fieldRulesVersion === undefined) return false;
    if (session.fieldRulesVersion !== VERSION || session.participationMode !== "EXPLICIT_V1" || session.participationSchemaVersion !== 1) fail("Version des règles inconnue.");
    return true;
  }
  function active(player) { try { return P.participationStatus(player) === "ACTIVE"; } catch (_) { fail("Registre de participation incohérent."); } }
  function done(player) { return normalizePlayerMissions(player).activeMissionIds.length === 0; }
  async function owner(tx, request, running = true) {
    if (!request.auth?.uid) fail("Authentification requise.", "unauthenticated");
    const sid = identifier(request.data?.sessionId), pid = identifier(request.data?.playerId);
    const ref = db.collection("sessions").doc(sid), pRef = ref.collection("players").doc(pid);
    const [ss, runtime, ps] = await Promise.all([tx.get(ref), tx.get(db.collection("runtime").doc("active")), tx.get(pRef)]);
    if (!ss.exists) fail("Session introuvable.");
    if (!enabled(ss.data())) return { handled: false };
    if (!runtime.exists || runtime.data().sessionId !== sid || !["READY", "RUNNING", "PAUSED", "FINISHED"].includes(ss.data().status) || (running && ss.data().status !== "RUNNING")) fail("Cette partie n'est pas en cours.");
    if (!ps.exists || ps.data().uid !== request.auth.uid) fail("Ce terminal ne correspond plus à ce personnage.", "permission-denied");
    if (!active(ps.data())) fail("Ce personnage a quitté la partie.");
    return { handled: true, sid, pid, ref, pRef, player: ps.data(), session: ss.data() };
  }
  function privateConfig(agencyMap, recognitionProtocolFor, finalReward) {
    const protocols = {};
    for (const id of AGENCIES) {
      const p = recognitionProtocolFor(id, agencyMap[id] || {});
      if (![p.approachPhrase, p.confirmationPhrase].every(s => typeof s === "string" && s.trim() && s.length <= 240)) fail("Deux phrases de reconnaissance sont requises pour chaque agence.");
      protocols[id] = { approachPhrase: p.approachPhrase, confirmationPhrase: p.confirmationPhrase };
    }
    return { schemaVersion: 1, protocols, finalReward: num(finalReward) };
  }
  async function ensureRace(sessionId, playerId) {
    const ref = db.collection("sessions").doc(identifier(sessionId)), pRef = ref.collection("players").doc(identifier(playerId));
    return db.runTransaction(async tx => {
      const [ss, ps] = await Promise.all([tx.get(ref), tx.get(pRef)]);
      if (!ss.exists || !enabled(ss.data()) || !ps.exists || ss.data().status !== "RUNNING" || !active(ps.data())) return false;
      const p = ps.data(), n = normalizePlayerMissions(p);
      if (n.activeMissionIds[0] !== "M13") return false;
      const state = p.missions?.M13 || {};
      if (state.assignedLocations) { assignedRaceMission(getMission("M13"), ss.data(), p); return true; }
      if (state.scannedLocations?.length) fail("Course déjà commencée sans affectation. Intervention organisateur requise.");
      const snap = await tx.get(db.collection("locations"));
      const configured = getMission("M13").allowedLocations;
      const pool = snap.docs.map(d => ({ ...d.data(), id: d.id })).filter(l => l.enabled !== false && /^D\d{2}$/.test(l.id) && typeof l.name === "string" && l.name.trim() && (!configured?.length || configured.includes(l.id)));
      if (pool.length < 2) fail("Deux lieux actifs sont nécessaires pour Course Express.");
      const first = pool.splice(crypto.randomInt(pool.length), 1)[0], second = pool[crypto.randomInt(pool.length)];
      tx.update(pRef, { missions: { ...p.missions, M13: { ...state, requiredScans: 2,
        assignedLocations: [first, second].map(l => ({ id: l.id, name: l.name })), assignedAt: Timestamp.now() } } });
      return true;
    });
  }
  async function collect(request) {
    return db.runTransaction(async tx => {
      const c = await owner(tx, request); if (!c.handled) fail("Cette partie n'utilise pas la collecte de protocoles.");
      const target = agency(request.data?.targetAgencyId), source = agency(c.player.agencyId);
      if (source === target) fail("Choisissez une agence adverse.", "invalid-argument");
      const approach = request.data?.approachPhrase, response = request.data?.confirmationPhrase;
      if (![approach, response].every(v => typeof v === "string" && v.trim() && v.length <= 240)) fail("Encodez les deux phrases collectées.", "invalid-argument");
      const receiptRef = c.ref.collection("collectedProtocols").doc(`${source}__${target}`);
      const attemptRef = c.ref.collection("fieldAttempts").doc(`protocol_${source}__${target}`);
      const scoreRef = c.ref.collection("scores").doc(target);
      const [receipt, attempts, config, score, targets] = await Promise.all([tx.get(receiptRef), tx.get(attemptRef),
        tx.get(c.ref.collection("admin").doc("fieldRules")), tx.get(scoreRef), tx.get(c.ref.collection("players").where("agencyId", "==", target))]);
      if (receipt.exists) return { ok: true, status: "ALREADY_COLLECTED", penalty: 0, message: "Votre agence a déjà transmis ce protocole. Aucune nouvelle pénalité." };
      if (!config.exists || config.data().schemaVersion !== 1 || !config.data().protocols?.[target]) fail("Protocole serveur non configuré.");
      if (!targets.docs.some(d => active(d.data()))) fail("Cette agence n'a aucun participant actif.");
      const now = Timestamp.now(), ms = now.toMillis(), previous = attempts.exists ? attempts.data() : {};
      const inWindow = Number.isFinite(previous.windowStartedMs) && ms - previous.windowStartedMs < 600000;
      if ((Number.isFinite(previous.lastAttemptMs) && ms - previous.lastAttemptMs < 20000) || (inWindow && previous.count >= 8)) fail("Laissez le Centre vérifier vos sources avant une nouvelle tentative.", "resource-exhausted");
      const expected = config.data().protocols[target];
      const correct = phraseMatches(approach, expected.approachPhrase) && phraseMatches(response, expected.confirmationPhrase);
      tx.set(attemptRef, { windowStartedMs: inWindow ? previous.windowStartedMs : ms, count: inWindow ? (previous.count || 0) + 1 : 1, lastAttemptMs: ms });
      if (!correct) return { ok: true, status: "FAIL", message: "Protocole non authentifié. Vérifiez vos deux phrases auprès de vos sources." };
      if (!score.exists) fail("Score adverse manquant.");
      const penalty = c.session.collectedIntelPenalty;
      if (!Number.isSafeInteger(penalty) || penalty < 0 || penalty > 1000) fail("Pénalité de partie invalide.");
      const before = num(score.data().score), applied = Math.min(before, penalty);
      tx.update(scoreRef, { score: before - applied, collectedIntelLosses: num(score.data().collectedIntelLosses ?? 0) + applied, updatedAt: now });
      tx.set(receiptRef, { sourceAgencyId: source, targetAgencyId: target, playerId: c.pid, requestedPenalty: penalty, appliedPenalty: applied, createdAt: now });
      tx.set(c.ref.collection("events").doc(`PROTOCOL_COLLECTED__${source}__${target}`), { type: "PROTOCOL_COLLECTED", agencyId: source, targetAgencyId: target, pointsLost: applied, createdAt: now });
      return { ok: true, status: "SUCCESS", penalty: applied, message: `Protocole authentifié. L'agence ${target} perd ${applied} points.` };
    });
  }
  function allocation(plan, players) {
    const ids = players.map(p => p.id).sort(), current = new Set(ids), owners = [...plan.owners];
    const load = Object.fromEntries(ids.map(id => [id, owners.filter(v => v === id).length]));
    for (let i = 0; i < owners.length; i++) if (!current.has(owners[i])) {
      const next = ids.slice().sort((a,b) => load[a] - load[b] || a.localeCompare(b))[0];
      owners[i] = next || ""; if (next) load[next]++;
    }
    const pieces = {};
    ids.forEach((id, rank) => {
      const slots = owners.map((owner, i) => owner === id ? i : -1).filter(i => i >= 0);
      // A late arrival receives a duplicate slot, never changes the password.
      if (!slots.length) slots.push(rank % plan.password.length);
      pieces[id] = slots.map(i => ({ position: i + 1, letter: plan.password[i] }));
    });
    return { owners, pieces };
  }
  async function syncFinal(sessionId, agencyId) {
    const ref = db.collection("sessions").doc(identifier(sessionId)); agency(agencyId);
    return db.runTransaction(async tx => {
      const ss = await tx.get(ref);
      if (!ss.exists || !enabled(ss.data())) return { handled: false };
      if (ss.data().status !== "RUNNING") return { handled: true };
      const planRef = ref.collection("privateFinals").doc(agencyId), publicRef = ref.collection("fieldFinalPublic").doc(agencyId);
      const [runtime, roster, oldPlan, publicSnap] = await Promise.all([tx.get(db.collection("runtime").doc("active")),
        tx.get(ref.collection("players").where("agencyId", "==", agencyId)), tx.get(planRef), tx.get(publicRef)]);
      if (!runtime.exists || runtime.data().sessionId !== sessionId) return { handled: true };
      if (publicSnap.exists && publicSnap.data().status === "COMPLETE") return { handled: true, state: publicSnap.data() };
      const all = roster.docs.map(d => ({ ...d.data(), id: d.id, ref: d.ref })), players = all.filter(active).sort((a,b) => a.id.localeCompare(b.id));
      if (players.length > 120) fail("Effectif final invalide.");
      let plan = oldPlan.exists ? oldPlan.data() : null;
      if (plan && (plan.schemaVersion !== 1 || typeof plan.password !== "string" || !/^[A-Z]{1,120}$/.test(plan.password) || !Array.isArray(plan.owners) || plan.owners.length !== plan.password.length)) fail("Dossier final privé incohérent. Aucun mot de passe remplacé.");
      if (!plan && players.length) {
        plan = { schemaVersion: 1, password: players.map(() => ALPHABET[crypto.randomInt(ALPHABET.length)]).join(""), owners: players.map(p => p.id), createdAt: Timestamp.now() };
      }
      const distributed = plan ? allocation(plan, players) : { owners: [], pieces: {} };
      const finished = players.filter(done).length;
      const state = { agencyId, missionId: "M12", mode: "LETTER_ASSEMBLY", status: players.length && finished === players.length ? "ACTIVE" : "COLLECTING",
        participantCount: players.length, finishedCount: finished, letterCount: plan?.password.length || 0, progressValue: `${finished}/${players.length}`, pointsAwarded: 0 };
      if (plan && (!oldPlan.exists || !same(plan.owners, distributed.owners))) tx.set(planRef, { ...plan, owners: distributed.owners });
      for (const p of all) {
        const letters = active(p) && done(p) ? distributed.pieces[p.id] || [] : [];
        if (!same(p.finalPieces || [], letters)) {
          tx.update(p.ref, { finalPieces: letters });
          if (letters.length) tx.set(p.ref.collection("notifications").doc("CHECKMATE_LETTERS"), { type: "CHECKMATE_LETTERS", missionId: "M12", title: "VOTRE LETTRE FINALE",
            message: letters.map(l => `${l.position} : ${l.letter}`).join(" · ") + ". Retrouvez votre agence et assemblez les lettres dans l'ordre des numéros.", read: false, createdAt: Timestamp.now() });
        }
      }
      if (!publicSnap.exists || !same(publicSnap.data(), state)) tx.set(publicRef, state);
      return { handled: true, state };
    });
  }
  async function status(request) {
    const c = await db.runTransaction(async tx => {
      const c = await owner(tx, request, false); if (!c.handled) return c;
      if (c.player.missions?.M13?.assignedLocations) assignedRaceMission(getMission("M13"), c.session, c.player);
      const member = c.ref.collection("memberships").doc(request.auth.uid);
      const old = await tx.get(member), value = { playerId: c.pid, agencyId: c.player.agencyId };
      if (!old.exists || !same(old.data(), value)) tx.set(member, value);
      return c;
    });
    if (!c.handled) return { ok: true, enabled: false };
    await ensureRace(c.sid, c.pid);
    const final = await syncFinal(c.sid, c.player.agencyId);
    const refreshed = await c.pRef.get();
    return { ok: true, enabled: true, version: VERSION, penalty: c.session.collectedIntelPenalty, finalState: final.state || null,
      pieces: refreshed.exists ? refreshed.data().finalPieces || [] : [] };
  }
  async function finalSubmission(request) {
    const context = await db.runTransaction(tx => owner(tx, request));
    if (!context.handled) return { handled: false };
    await syncFinal(context.sid, context.player.agencyId);
    return db.runTransaction(async tx => {
      const c = await owner(tx, request); if (!c.handled) fail("La version de partie a changé.");
      const aid = agency(c.player.agencyId), pRef = c.ref.collection("privateFinals").doc(aid);
      const outRef = c.ref.collection("fieldFinalPublic").doc(aid), receiptRef = c.ref.collection("fieldAwards").doc(`FINAL_${aid}`), scoreRef = c.ref.collection("scores").doc(aid);
      const [planSnap, output, receipt, score, cfg, roster] = await Promise.all([tx.get(pRef), tx.get(outRef), tx.get(receiptRef), tx.get(scoreRef),
        tx.get(c.ref.collection("admin").doc("fieldRules")), tx.get(c.ref.collection("players").where("agencyId", "==", aid))]);
      if (receipt.exists) {
        if (!output.exists || output.data().status !== "COMPLETE") fail("Récompense finale déjà enregistrée avec un état incohérent.");
        return { handled: true, ok: true, status: "SUCCESS", alreadyComplete: true, message: "Checkmate est déjà accompli. Aucun deuxième bonus." };
      }
      const players = roster.docs.map(d => ({ ...d.data(), id: d.id })).filter(active);
      if (!players.length || players.some(p => !done(p))) fail("Chaque participant actif doit terminer son parcours avant la transmission finale.");
      if (!planSnap.exists || !cfg.exists || !score.exists || !output.exists || output.data().status !== "ACTIVE") fail("Le dossier final se synchronise. Actualisez le terminal.");
      const plan = planSnap.data(), distribution = allocation(plan, players);
      if (!same(plan.owners, distribution.owners) || players.some(p => !same(p.finalPieces, distribution.pieces[p.id]))) fail("L'effectif a changé. Récupérez les lettres actualisées avant de transmettre.");
      const raw = request.data?.password;
      if (typeof raw !== "string" || raw.length > 256 || !/^[A-Z\s-]+$/i.test(raw)) fail("Encodez le mot de passe reconstitué.", "invalid-argument");
      const now = Timestamp.now(), ms = now.toMillis();
      if (Number.isFinite(plan.lastAttemptMs) && ms - plan.lastAttemptMs < 10000) fail("Transmission en cours. Patientez avant de réessayer.", "resource-exhausted");
      if (folded(raw) !== plan.password) {
        tx.update(pRef, { lastAttemptMs: ms, attempts: (plan.attempts || 0) + 1 });
        return { handled: true, ok: true, status: "FAIL", message: "Mot de passe incorrect. Vérifiez l'ordre des lettres et les numéros." };
      }
      const reward = num(cfg.data().finalReward), before = num(score.data().score), bonus = num(score.data().agencyBonus);
      num(before + reward); num(bonus + reward);
      tx.update(scoreRef, { score: before + reward, agencyBonus: bonus + reward, updatedAt: now });
      tx.update(outRef, { status: "COMPLETE", pointsAwarded: reward, completedAt: now });
      tx.set(receiptRef, { agencyId: aid, points: reward, participantCount: players.length, createdAt: now });
      tx.set(c.ref.collection("events").doc(`FIELD_FINAL_COMPLETE__${aid}`), { type: "FIELD_FINAL_COMPLETE", agencyId: aid, missionId: "M12", pointsAgency: reward, createdAt: now });
      return { handled: true, ok: true, status: "SUCCESS", message: `CHECKMATE accompli : +${reward} points agence.`, points: reward };
    });
  }
  return Object.freeze({ enabled, privateConfig, ensureRace, collect, syncFinal, status, finalSubmission });
}
module.exports = Object.freeze({ VERSION, creationFields, phraseMatches, assignedRaceMission, createFieldRules });
