"use strict";
const crypto = require("node:crypto");
const Participation = require("./participation");
const Totals = require("./score-totals");
const AGENCIES = Totals.AGENCIES;
const KINDS = ["approachPhrase", "confirmationPhrase"];
const VERSION = 1;

// Formatting differences are free. Typo tolerance is explicit, capped at three
// edits, and disabled for short phrases. No semantic guess or partial hint.
function normalizePhrase(value) {
  if (typeof value !== "string" || value.length > 256) throw new TypeError("Phrase invalide.");
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toUpperCase()
    .replaceAll("Œ", "OE").replaceAll("Æ", "AE").replace(/[^A-Z0-9]+/g, " ").trim();
}
function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
function matches(input, expected, tolerancePercent) {
  if (input === expected) return true;
  if (expected.length < 20 || input.length < 20) return false;
  // Digits are substantive, not spelling. Do not accept a different code/time.
  if (JSON.stringify(input.match(/\d+/g)) !== JSON.stringify(expected.match(/\d+/g))) return false;
  const limit = Math.min(3, Math.floor(expected.length * tolerancePercent / 100));
  return limit > 0 && Math.abs(input.length - expected.length) <= limit && editDistance(input, expected) <= limit;
}
function createCollectedInfo({ db, Timestamp, HttpsError, nowMs = () => Date.now() }) {
  const fail = (code, message) => { throw new HttpsError(code, message); };
  const invalid = () => fail("invalid-argument", "Paramètres Info collectée invalides.");
  function fields(data, keys) {
    if (!data || typeof data !== "object" || Array.isArray(data) || Object.keys(data).sort().join(",") !== [...keys].sort().join(",")) invalid();
  }
  function identifier(value) {
    if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) invalid();
  }
  function auth(request, organizer = false) {
    if (!request.auth?.uid) fail("unauthenticated", "Authentification requise.");
    if (organizer && request.auth.token?.organizer !== true) fail("permission-denied", "Action réservée à l'organisateur.");
  }
  function policy(value) {
    if (!value || value.version !== VERSION || value.enabled !== true || !Number.isSafeInteger(value.revision) || value.revision < 1 ||
        !Number.isSafeInteger(value.penaltyPoints) || value.penaltyPoints < 1 || value.penaltyPoints > 10000 ||
        !Number.isSafeInteger(value.tolerancePercent) || value.tolerancePercent < 0 || value.tolerancePercent > 15 ||
        !Number.isSafeInteger(value.cooldownSeconds) || value.cooldownSeconds < 5 || value.cooldownSeconds > 300) {
      fail("failed-precondition", "Info collectée n'est pas activée ou sa configuration est invalide.");
    }
    return { version: VERSION, enabled: true, revision: value.revision, penaltyPoints: value.penaltyPoints,
      tolerancePercent: value.tolerancePercent, cooldownSeconds: value.cooldownSeconds };
  }
  async function session(tx, sid) {
    const ref = db.collection("sessions").doc(sid);
    const [snap, runtime] = await Promise.all([tx.get(ref), tx.get(db.collection("runtime").doc("active"))]);
    if (!snap.exists || !runtime.exists || runtime.data().sessionId !== sid) fail("failed-precondition", "Cette session n'est plus la session active.");
    const data = snap.data();
    if (data.participationMode !== "EXPLICIT_V1" || data.participationSchemaVersion !== 1) fail("failed-precondition", "Cette option nécessite une nouvelle session de test à participation explicite.");
    if (data.status !== runtime.data().status) fail("failed-precondition", "État de partie incohérent. Actualisez le terminal.");
    return { ref, data };
  }
  async function getConfig(request) {
    auth(request, true); fields(request.data, ["sessionId"]); identifier(request.data.sessionId);
    return db.runTransaction(async tx => {
      const s = await session(tx, request.data.sessionId);
      const c = s.data.collectedInfo;
      return { ok: true, sessionId: request.data.sessionId, status: s.data.status,
        config: c?.enabled ? policy(c) : { version: VERSION, enabled: false, revision: c?.revision || 0 } };
    });
  }
  async function configure(request) {
    auth(request, true);
    const input = request.data;
    fields(input, input?.enabled === true ? ["sessionId", "expectedRevision", "enabled", "penaltyPoints", "tolerancePercent", "cooldownSeconds"] : ["sessionId", "expectedRevision", "enabled"]);
    identifier(input.sessionId);
    if (typeof input.enabled !== "boolean" || !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) invalid();
    const next = input.enabled ? policy({ ...input, version: VERSION, revision: input.expectedRevision + 1 })
      : { version: VERSION, enabled: false, revision: input.expectedRevision + 1 };
    return db.runTransaction(async tx => {
      const s = await session(tx, input.sessionId);
      if (s.data.status !== "READY" || s.data.startedAt) fail("failed-precondition", "Configurez Info collectée avant le top départ. Une partie commencée n'est pas modifiée.");
      if ((s.data.collectedInfo?.revision || 0) !== input.expectedRevision) fail("failed-precondition", "Configuration modifiée entre-temps. Relisez-la avant de confirmer.");
      let phrases = [];
      if (next.enabled) {
        const roster = await tx.get(s.ref.collection("players").limit(121));
        if (roster.size > 120) fail("failed-precondition", "Effectif de préparation invalide.");
        for (const agencyId of AGENCIES) {
          const members = roster.docs.map(d => d.data()).filter(p => p.agencyId === agencyId);
          if (!members.length) fail("failed-precondition", "Les quatre agences doivent avoir des fiches préparées.");
          for (const kind of KINDS) {
            let variants;
            try { variants = new Set(members.map(p => normalizePhrase(p.recognitionProtocol?.[kind]))); }
            catch (_) { fail("failed-precondition", "Protocole incomplet : renseignez les deux phrases de chaque agence avant de préparer l'option."); }
            if (variants.size !== 1 || [...variants][0].length < 8) fail("failed-precondition", "Phrases trop courtes ou différentes entre fiches d'une agence. Corrigez les protocoles avant activation.");
            phrases.push({ agencyId, kind, normalized: [...variants][0] });
          }
        }
        if (new Set(phrases.map(p => p.normalized)).size !== phrases.length) fail("failed-precondition", "Deux phrases de reconnaissance sont identiques après normalisation. Utilisez des phrases distinctes.");
      }
      tx.set(s.ref.collection("admin").doc("collectedInfo"), { version: VERSION, revision: next.revision, phrases });
      tx.update(s.ref, { collectedInfo: next });
      return { ok: true, sessionId: input.sessionId, status: "READY", config: next };
    });
  }
  async function submit(request) {
    auth(request); fields(request.data, ["sessionId", "playerId", "targetAgencyId", "phrase", "requestId"]);
    const data = request.data;
    identifier(data.sessionId); identifier(data.playerId);
    if (!AGENCIES.includes(data.targetAgencyId) || typeof data.requestId !== "string" || !/^CI1_[0-9a-f]{32}$/.test(data.requestId)) invalid();
    let input;
    try { input = normalizePhrase(data.phrase); } catch (_) { invalid(); }
    if (input.length < 8) invalid();
    const fingerprint = crypto.createHash("sha256").update(JSON.stringify([data.targetAgencyId, input])).digest("hex");
    return db.runTransaction(async tx => {
      const s = await session(tx, data.sessionId);
      if (s.data.status !== "RUNNING") fail("failed-precondition", "Les transmissions sont fermées pendant la pause ou hors partie.");
      const cfg = policy(s.data.collectedInfo);
      const playerRef = s.ref.collection("players").doc(data.playerId);
      const requestRef = s.ref.collection("collectedInfoRequests").doc(`${data.playerId}__${data.requestId}`);
      const [ps, received, privateSnap, throttle] = await Promise.all([tx.get(playerRef), tx.get(requestRef),
        tx.get(s.ref.collection("admin").doc("collectedInfo")), tx.get(s.ref.collection("collectedInfoThrottles").doc(data.playerId))]);
      if (!ps.exists || ps.data().uid !== request.auth.uid) fail("permission-denied", "Ce terminal ne correspond plus au personnage.");
      const player = ps.data();
      try { if (Participation.participationStatus(player) !== "ACTIVE") throw new Error(); }
      catch (_) { fail("failed-precondition", "Ce personnage ne participe plus à la partie."); }
      if (!AGENCIES.includes(player.agencyId) || player.agencyId === data.targetAgencyId) invalid();
      if (received.exists) {
        const old = received.data();
        if (old.fingerprint !== fingerprint || old.agencyId !== player.agencyId || old.version !== VERSION) fail("already-exists", "Identifiant de transmission déjà utilisé autrement.");
        return { ...old.result, replayed: true };
      }
      const secrets = privateSnap.exists ? privateSnap.data() : {};
      if (secrets.version !== VERSION || secrets.revision !== cfg.revision || !Array.isArray(secrets.phrases) || secrets.phrases.length !== 8 ||
          secrets.phrases.some(p => !AGENCIES.includes(p.agencyId) || !KINDS.includes(p.kind) || typeof p.normalized !== "string" || p.normalized.length < 8 || p.normalized.length > 256)) {
        fail("failed-precondition", "Référentiel privé Info collectée incohérent. Contactez l'organisateur.");
      }
      const sourceThrottleRef = s.ref.collection("collectedInfoThrottles").doc(`AGENCY_${player.agencyId}`);
      const agencyThrottle = await tx.get(sourceThrottleRef);
      const time = nowMs();
      if (!Number.isSafeInteger(time) || time < 0) fail("internal", "Horloge indisponible.");
      for (const [record, delay] of [[throttle, cfg.cooldownSeconds * 1000], [agencyThrottle, 2000]]) {
        if (record.exists && (!Number.isSafeInteger(record.data().lastAttemptMs) || time - record.data().lastAttemptMs < delay)) {
          fail("resource-exhausted", "Patientez avant de transmettre une nouvelle phrase.");
        }
      }
      const possible = secrets.phrases.filter(p => matches(input, p.normalized, cfg.tolerancePercent));
      const found = possible.length === 1 && possible[0].agencyId === data.targetAgencyId ? possible[0] : null;
      let result = { ok: true, status: "NOT_RECOGNIZED", targetAgencyId: data.targetAgencyId, deductedPoints: 0,
        message: "Renseignement non reconnu. Vérifiez la phrase et l'agence sans vous fier aux approximations." };
      let mutation = null;
      if (found) {
        const claimId = `${player.agencyId}__${data.targetAgencyId}__${found.kind}`;
        const claimRef = s.ref.collection("collectedInfoClaims").doc(claimId);
        const eventRef = s.ref.collection("events").doc(`COLLECTED_INFO__${claimId}`);
        const [claim, event] = await Promise.all([tx.get(claimRef), tx.get(eventRef)]);
        if (claim.exists) {
          if (!event.exists || claim.data().version !== VERSION) fail("failed-precondition", "Historique de découverte incohérent. Aucun deuxième retrait.");
          result = { ...result, status: "ALREADY_KNOWN", message: "Votre agence a déjà fait valider cette phrase. Aucune nouvelle pénalité." };
        } else {
          if (event.exists) fail("failed-precondition", "Découverte déjà journalisée. Aucun retrait reconstruit.");
          const targetRef = s.ref.collection("scores").doc(data.targetAgencyId);
          const [targetScore, targetMembers] = await Promise.all([tx.get(targetRef), tx.get(s.ref.collection("players").where("agencyId", "==", data.targetAgencyId).limit(121))]);
          const active = targetMembers.docs.filter(d => {
            try { return Participation.participationStatus(d.data()) === "ACTIVE"; }
            catch (_) { fail("failed-precondition", "Participation de l'agence ciblée incohérente."); }
          });
          if (!active.length || targetMembers.size > 120) fail("failed-precondition", "Aucun participant actif dans l'agence ciblée.");
          if (active.some(d => normalizePhrase(d.data().recognitionProtocol?.[found.kind]) !== found.normalized)) fail("failed-precondition", "Le protocole de cette partie a changé. Faites vérifier la configuration par l'organisateur.");
          const score = targetScore.exists ? targetScore.data() : null;
          let after, amount;
          try {
            Totals.assertScore(score, data.targetAgencyId); amount = Math.min(cfg.penaltyPoints, score.score);
            after = { score: Totals.add(score.score, -amount), agencyBonus: Totals.add(score.agencyBonus, -amount) };
            Totals.assertScore({ ...score, ...after }, data.targetAgencyId);
          } catch (_) { fail("failed-precondition", "Total d'agence incohérent. Aucun retrait ni réparation automatique."); }
          result = { ok: true, status: "ACCEPTED", targetAgencyId: data.targetAgencyId, deductedPoints: amount,
            message: `Phrase authentifiée : ${amount} points retirés à l'agence ${data.targetAgencyId}. Aucun point ajouté à votre agence.` };
          mutation = { claimRef, eventRef, targetRef, after, amount, active, claimId, kind: found.kind };
        }
      }
      // All reads above. No raw phrase, expected answer or similarity score in
      // receipts, events, target notifications, session data or response.
      const now = Timestamp.fromMillis(time);
      tx.set(s.ref.collection("collectedInfoThrottles").doc(data.playerId), { lastAttemptMs: time });
      tx.set(sourceThrottleRef, { lastAttemptMs: time });
      tx.set(requestRef, { version: VERSION, fingerprint, agencyId: player.agencyId, result, createdAt: now });
      if (mutation) {
        const m = mutation;
        tx.update(m.targetRef, { ...m.after, updatedAt: now });
        tx.set(m.claimRef, { version: VERSION, sourceAgencyId: player.agencyId, targetAgencyId: data.targetAgencyId,
          kind: m.kind, playerId: data.playerId, configuredPoints: cfg.penaltyPoints, deductedPoints: m.amount, createdAt: now });
        tx.set(m.eventRef, { type: "COLLECTED_INFO", sourceAgencyId: player.agencyId, targetAgencyId: data.targetAgencyId,
          playerId: data.playerId, pointsDelta: -m.amount, createdAt: now });
        for (const member of m.active) tx.set(member.ref.collection("notifications").doc(`COLLECTED_INFO__${m.claimId}`), {
          type: "COLLECTED_INFO", category: "SECURITY", priority: "IMPORTANT", title: "PROTOCOLE COMPROMIS",
          message: `Une phrase de votre agence a été découverte. ${m.amount} points retirés au score d'agence.`, read: false, createdAt: now
        });
      }
      return result;
    });
  }
  return Object.freeze({ getConfig, configure, submit });
}
module.exports = Object.freeze({ createCollectedInfo, normalizePhrase, matches, editDistance });
