"use strict";

const crypto = require("node:crypto");
const { participationStatus } = require("./participation");
const TTL_MS = 10 * 60 * 1000;
const digest = value => crypto.createHash("sha256").update(value).digest("hex");

/** No Firebase imports: dependencies are supplied by the real callable entry points. */
function createRecoveryHandlers({ db, Timestamp, HttpsError, agentCodeAliases }) {
  const fail = (code, message) => { throw new HttpsError(code, message); };
  function auth(request, organizer = false) {
    if (!request.auth || typeof request.auth.uid !== "string" || !request.auth.uid) {
      fail("unauthenticated", "Authentification requise.");
    }
    if (organizer && request.auth.token?.organizer !== true) {
      fail("permission-denied", "Accès organisateur requis.");
    }
    return request.auth.uid;
  }
  function id(value) {
    if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) {
      fail("invalid-argument", "Identifiant de récupération invalide.");
    }
    return value;
  }
  function revision(player) {
    const value = player.terminalRevision ?? 0;
    if (!Number.isSafeInteger(value) || value < 0 || value >= Number.MAX_SAFE_INTEGER) {
      fail("failed-precondition", "Révision du terminal invalide.");
    }
    return value;
  }
  async function context(tx, sessionId, playerId) {
    const sessionRef = db.collection("sessions").doc(sessionId);
    const playerRef = sessionRef.collection("players").doc(playerId);
    const grantRef = sessionRef.collection("terminalRecoveries").doc(playerId);
    const [runtime, session, player, grant] = await Promise.all([
      tx.get(db.collection("runtime").doc("active")), tx.get(sessionRef),
      tx.get(playerRef), tx.get(grantRef)
    ]);
    if (!runtime.exists || runtime.data().sessionId !== sessionId || !session.exists) {
      fail("failed-precondition", "Cette partie n'est plus active.");
    }
    const s = session.data();
    if (s.participationMode !== "EXPLICIT_V1" || s.participationSchemaVersion !== 1) {
      fail("failed-precondition", "Récupération réservée aux nouvelles sessions de test EXPLICIT_V1.");
    }
    if (!["READY", "RUNNING", "PAUSED"].includes(s.status)) {
      fail("failed-precondition", "La partie est terminée ou indisponible.");
    }
    if (!player.exists) fail("not-found", "Personnage introuvable dans cette partie.");
    const p = player.data();
    let status;
    try { status = participationStatus(p); } catch (_) { status = "INVALID"; }
    if (status !== "ACTIVE" || p.agentKey !== playerId) {
      fail("failed-precondition", "Seul un participant actif peut récupérer son terminal.");
    }
    return { sessionRef, playerRef, grantRef, player: p, grant: grant.exists ? grant.data() : null };
  }
  function checkProof(grant, token) {
    if (!grant || typeof token !== "string" || !/^[a-f0-9]{48}$/.test(token) ||
        typeof grant.tokenHash !== "string" || !/^[a-f0-9]{64}$/.test(grant.tokenHash) ||
        !crypto.timingSafeEqual(Buffer.from(digest(token), "hex"), Buffer.from(grant.tokenHash, "hex"))) {
      fail("permission-denied", "Autorisation de récupération invalide.");
    }
  }
  function response(sessionId, playerId, player) {
    return { ok: true, sessionId, playerId, agentCode: player.agentCode, token: player.qrToken };
  }

  async function issue(request) {
    const organizerUid = auth(request, true);
    const sessionId = id(request.data?.sessionId);
    const code = request.data?.agentCode;
    if (typeof code !== "string" || !code.trim() || code.length > 64) {
      fail("invalid-argument", "Indiquez le matricule de la carte à récupérer.");
    }
    const aliases = agentCodeAliases(code);
    const matches = await db.collection("sessions").doc(sessionId).collection("players")
      .where("agentCode", "in", aliases).limit(2).get();
    if (matches.size !== 1) fail("failed-precondition", "Matricule introuvable ou ambigu dans cette session.");
    const playerId = matches.docs[0].id;
    const token = crypto.randomBytes(24).toString("hex");
    const grantId = crypto.randomBytes(16).toString("hex");
    return db.runTransaction(async tx => {
      const c = await context(tx, sessionId, playerId);
      if (!aliases.includes(c.player.agentCode)) fail("failed-precondition", "Le matricule a changé. Recommencez la recherche.");
      const now = Timestamp.now().toMillis();
      const grant = { grantId, tokenHash: digest(token), status: "PENDING",
        boundUid: c.player.uid ?? null, boundRevision: revision(c.player),
        boundParticipationRevision: c.player.participation.revision,
        createdAtMs: now, expiresAtMs: now + TTL_MS, issuedBy: organizerUid,
        consumedBy: null, consumedAtMs: null };
      tx.set(c.grantRef, grant); // A new grant invalidates the previous grant for this card.
      tx.set(c.sessionRef.collection("terminalRecoveryEvents").doc(grantId + "-ISSUED"),
        { type: "TERMINAL_RECOVERY_ISSUED", playerId, actorUid: organizerUid, atMs: now });
      return { ok: true, sessionId, playerId, agentCode: c.player.agentCode,
        grantId, recoveryToken: token, expiresAtMs: grant.expiresAtMs };
    });
  }

  async function cancel(request) {
    const organizerUid = auth(request, true);
    const sessionId = id(request.data?.sessionId);
    const playerId = id(request.data?.playerId);
    const grantId = id(request.data?.grantId);
    return db.runTransaction(async tx => {
      const c = await context(tx, sessionId, playerId);
      if (!c.grant || c.grant.grantId !== grantId) fail("failed-precondition", "Cette autorisation a été remplacée.");
      if (c.grant.status === "CANCELLED") return { ok: true };
      if (c.grant.status !== "PENDING") fail("failed-precondition", "Cette autorisation a déjà été utilisée.");
      const now = Timestamp.now().toMillis();
      tx.update(c.grantRef, { status: "CANCELLED", cancelledAtMs: now });
      tx.set(c.sessionRef.collection("terminalRecoveryEvents").doc(grantId + "-CANCELLED"),
        { type: "TERMINAL_RECOVERY_CANCELLED", playerId, actorUid: organizerUid, atMs: now });
      return { ok: true };
    });
  }

  async function redeem(request) {
    const uid = auth(request);
    const sessionId = id(request.data?.sessionId);
    const playerId = id(request.data?.playerId);
    const token = request.data?.recoveryToken;
    return db.runTransaction(async tx => {
      const c = await context(tx, sessionId, playerId);
      checkProof(c.grant, token);
      const now = Timestamp.now().toMillis();
      if (!Number.isSafeInteger(c.grant.expiresAtMs) || now >= c.grant.expiresAtMs) {
        fail("deadline-exceeded", "Ce lien a expiré. Demandez-en un nouveau à l'organisateur.");
      }
      if (c.player.participation.revision !== c.grant.boundParticipationRevision) {
        fail("failed-precondition", "La participation a changé. Nouvelle autorisation requise.");
      }
      if (c.grant.status === "CONSUMED" && c.grant.consumedBy === uid && c.player.uid === uid &&
          revision(c.player) === c.grant.boundRevision + 1) {
        return response(sessionId, playerId, c.player); // Lost HTTP response: same owner may retry without a second write.
      }
      if (c.grant.status !== "PENDING") fail("permission-denied", "Ce lien est annulé ou a déjà été utilisé.");
      if ((c.player.uid ?? null) !== c.grant.boundUid || revision(c.player) !== c.grant.boundRevision) {
        fail("failed-precondition", "Le terminal a changé. Nouvelle autorisation requise.");
      }
      const [roster, agent, contacts] = await Promise.all([
        tx.get(c.sessionRef.collection("players")), tx.get(db.collection("agents").doc(playerId)),
        tx.get(c.sessionRef.collection("contacts"))
      ]);
      if (!agent.exists || agent.data().enabled === false || !c.player.qrToken ||
          agent.data().qrToken !== c.player.qrToken) fail("failed-precondition", "La carte a été désactivée ou remplacée.");
      if (roster.docs.some(doc => doc.id !== playerId && doc.data().uid === uid)) {
        fail("already-exists", "Ce navigateur possède déjà une autre carte. Utilisez un navigateur distinct.");
      }
      const contactPatches = [];
      for (const doc of contacts.docs) {
        const d = doc.data();
        const patch = {};
        if (d.requestedByPlayerId === playerId) patch.fromUid = uid;
        if (d.targetPlayerId === playerId) patch.toUid = uid;
        if (Object.keys(patch).length) contactPatches.push([doc.ref, patch]);
      }
      if (contactPatches.length > 400) fail("resource-exhausted", "Trop de contacts pour un transfert unique. Contactez l'organisateur.");
      // Never detach the old UID before the proof is consumed. No score,
      // participation, membership count, timer, mission or intel field is changed.
      tx.update(c.playerRef, { uid, terminalRevision: c.grant.boundRevision + 1, terminalChangedAtMs: now });
      for (const [ref, patch] of contactPatches) tx.update(ref, patch);
      tx.update(c.grantRef, { status: "CONSUMED", consumedBy: uid, consumedAtMs: now });
      tx.set(c.sessionRef.collection("terminalRecoveryEvents").doc(c.grant.grantId + "-CONSUMED"),
        { type: "TERMINAL_RECOVERY_CONSUMED", playerId, actorUid: uid, atMs: now });
      return response(sessionId, playerId, c.player);
    });
  }
  return Object.freeze({ issue, cancel, redeem });
}

module.exports = Object.freeze({ createRecoveryHandlers, TTL_MS });
