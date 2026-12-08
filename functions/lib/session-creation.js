"use strict";
const crypto = require("node:crypto");
const Pack = require("./location-qr-pack");
const MODES = Object.freeze(["LEGACY", "EXPLICIT", "SECURE"]);
const id = value => typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const hash = value => crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");

function createSessionCreation({ db, Timestamp, HttpsError, getProjectId }) {
  const fail = (code, message) => { throw new HttpsError(code, message); };
  const runtimeRef = db.collection("runtime").doc("active");
  function authorize(request) {
    if (!request.auth?.uid) fail("unauthenticated", "Authentification requise.");
    if (request.auth.token?.organizer !== true) fail("permission-denied", "Action réservée à l'organisateur.");
  }
  function project() {
    try { return Pack.project(getProjectId()); }
    catch (_) { fail("failed-precondition", "Projet serveur non identifié. Aucune création effectuée."); }
  }
  function bounds(config) {
    const min = config.minPlayers ?? 12, max = config.maxPlayers ?? 120;
    if (![min, max].every(Number.isSafeInteger) || min < 12 || max > 120 || min > max) fail("failed-precondition", "Limites de participants incohérentes.");
    return { minPlayers: min, maxPlayers: max };
  }
  async function current(tx) {
    const runtime = await tx.get(runtimeRef);
    if (!runtime.exists) return { sessionId: null, status: "NONE", canCreate: true };
    const sid = runtime.data().sessionId;
    if (!id(sid)) fail("failed-precondition", "Référence de session incohérente. Aucune partie remplacée.");
    const snap = await tx.get(db.collection("sessions").doc(sid));
    if (!snap.exists || !["READY", "RUNNING", "PAUSED", "FINISHED"].includes(snap.data().status) ||
        runtime.data().status !== snap.data().status) fail("failed-precondition", "État de session incohérent. Actualisez ou contactez l'organisateur.");
    return { sessionId: sid, status: snap.data().status, canCreate: snap.data().status === "FINISHED" };
  }
  function free(state) {
    if (!state.canCreate) fail("failed-precondition", "Une partie est déjà préparée, en cours ou en pause. Terminez-la explicitement avant d'en créer une autre.");
  }
  async function installedSet(tx, setRef, projectId, locations) {
    const [set, records] = await Promise.all([tx.get(setRef), tx.get(setRef.collection("credentials"))]);
    if (!set.exists || set.data().enabled !== true || set.data().schemaVersion !== 1 || set.data().projectId !== projectId) return null;
    try {
      const rows = Pack.canonicalLocations(locations.docs.filter(doc => doc.data().enabled !== false).map(doc => ({ locationId: doc.id, name: doc.data().name })));
      const credentials = records.docs.map(doc => {
        const record = doc.data(); if (record.locationId !== doc.id) throw new Error("Identity mismatch"); return record;
      });
      const manifest = Pack.normalizeManifest({ schemaVersion: 1, projectId, setId: setRef.id,
        catalogueSha256: Pack.catalogueDigest(rows), credentials });
      if (set.data().catalogueSha256 !== manifest.catalogueSha256 || set.data().manifestSha256 !== Pack.manifestDigest(manifest)) return null;
      return { setId: setRef.id, locationCount: credentials.length };
    } catch (_) { return null; }
  }
  async function options(request) {
    authorize(request); const projectId = project();
    return db.runTransaction(async tx => {
      const state = await current(tx);
      const [config, sets, locations] = await Promise.all([tx.get(db.collection("config").doc("app")),
        tx.get(db.collection("locationQrSets").limit(51)), tx.get(db.collection("locations"))]);
      if (sets.size > 50) fail("resource-exhausted", "Trop de jeux de QR pour cette liste. Aucun jeu n'a été choisi automatiquement.");
      const qrSets = [];
      for (const set of sets.docs) {
        const valid = await installedSet(tx, set.ref, projectId, locations);
        if (valid) qrSets.push(valid);
      }
      qrSets.sort((a, b) => a.setId.localeCompare(b.setId));
      return { ok: true, projectId, current: state, ...bounds(config.exists ? config.data() : {}), qrSets };
    });
  }
  function modern(request) {
    const data = request.data || {}, meta = data.newSessionRequest;
    if (meta === undefined) return null; // Legacy client; live-session guard still applies.
    try { Pack.fields(meta, ["id", "mode", "projectId", "expectedSessionId", "confirm", "experimentalAcknowledged"]); }
    catch (_) { fail("invalid-argument", "Confirmation de nouvelle session invalide."); }
    if (typeof meta.id !== "string" || !/^NS1_[0-9a-f]{32}$/.test(meta.id || "") || !MODES.includes(meta.mode) || meta.projectId !== project() || meta.confirm !== true ||
        (meta.expectedSessionId !== null && !id(meta.expectedSessionId)) || typeof meta.experimentalAcknowledged !== "boolean" ||
        (meta.mode !== "LEGACY" && meta.experimentalAcknowledged !== true)) fail("invalid-argument", "Mode ou confirmation de test invalide.");
    if (!Number.isSafeInteger(data.playerCount) || !Number.isSafeInteger(data.randomMissionCount) || data.randomMissionCount < 0 || data.randomMissionCount > 10) fail("invalid-argument", "Paramètres de nouvelle partie invalides.");
    const own = name => Object.hasOwn(data, name);
    if (own("checkmateLetters")) {
      if (meta.mode === "LEGACY") fail("invalid-argument", "Checkmate par lettres exige une nouvelle session explicite.");
      try { require("./checkmate-letters").settings(data.checkmateLetters); }
      catch (_) { fail("invalid-argument", "Règle de clôture Checkmate invalide."); }
    }
    if (own("courseExpressMode") && (meta.mode === "LEGACY" || data.courseExpressMode !== "ASSIGNED_PAIR_V1")) fail("invalid-argument", "Mode Course Express invalide pour cette nouvelle partie.");
    if (meta.mode === "LEGACY") {
      if (["participationMode", "participantCapacity", "locationQrMode", "locationQrSetId"].some(own)) fail("invalid-argument", "Le mode historique ne doit pas contenir de paramètres du mode de test.");
    } else {
      if (data.participationMode !== "EXPLICIT_V1" || !Number.isSafeInteger(data.participantCapacity) || data.participantCapacity < data.playerCount || data.participantCapacity > 120) fail("invalid-argument", "Participation ou capacité de test invalide.");
      if (meta.mode === "SECURE") {
        if (data.locationQrMode !== "OPAQUE_V1" || !id(data.locationQrSetId) || data.locationQrSetId.length > 64) fail("invalid-argument", "Choisissez un jeu de QR sécurisé installé.");
      } else if (own("locationQrMode") || own("locationQrSetId")) fail("invalid-argument", "Ce mode conserve les QR historiques ; aucun jeu sécurisé ne doit être transmis.");
    }
    const fingerprint = hash({ classicV3: data.classicV3 || null, ...(own("checkmateLetters") ? { checkmateLetters: data.checkmateLetters } : {}), mode: meta.mode, projectId: meta.projectId, expectedSessionId: meta.expectedSessionId,
      playerCount: data.playerCount, randomMissionCount: data.randomMissionCount,
      participantCapacity: data.participantCapacity ?? null, participationMode: data.participationMode ?? null,
      locationQrMode: data.locationQrMode ?? null, locationQrSetId: data.locationQrSetId ?? null,
      ...(own("courseExpressMode") ? { courseExpressMode: data.courseExpressMode } : {}) });
    return { ...meta, fingerprint, actorUid: request.auth.uid };
  }
  function receiptRef(meta) { return db.collection("sessionCreationRequests").doc(meta.id); }
  async function previous(tx, meta) {
    if (!meta) return null;
    const snap = await tx.get(receiptRef(meta));
    if (!snap.exists) return null;
    const record = snap.data();
    if (record.actorUid !== meta.actorUid || record.fingerprint !== meta.fingerprint || !record.result?.sessionId) fail("already-exists", "Cette demande a déjà été utilisée pour une autre création. Aucun résultat remplacé.");
    return { ...record.result, alreadyCreated: true };
  }
  async function preflight(request) {
    authorize(request); const meta = modern(request);
    return db.runTransaction(async tx => {
      const cached = await previous(tx, meta); if (cached) return { result: cached };
      const state = await current(tx); free(state);
      if (meta && meta.expectedSessionId !== state.sessionId) fail("failed-precondition", "La session de référence a changé. Actualisez avant de confirmer.");
      return { meta, expectedSessionId: state.sessionId };
    });
  }
  function draft(context, sessionRef, request) {
    const writes = [], paths = new Set();
    return {
      set(ref, data) {
        if (ref.path !== runtimeRef.path && ref.path !== sessionRef.path && !ref.path.startsWith(sessionRef.path + "/")) fail("internal", "Écriture de création hors périmètre.");
        if (paths.has(ref.path) || writes.length >= 399) fail("internal", "Plan de création incohérent ou trop volumineux.");
        paths.add(ref.path); writes.push({ ref, data });
      },
      async commit(result) {
        return db.runTransaction(async tx => {
          const cached = await previous(tx, context.meta); if (cached) return cached;
          const state = await current(tx); free(state);
          if (state.sessionId !== context.expectedSessionId) fail("failed-precondition", "Une autre partie a été créée pendant la préparation. Aucune partie remplacée.");
          if ((await tx.get(sessionRef)).exists) fail("already-exists", "Identifiant de session déjà présent. Aucun dossier écrasé.");
          if (context.meta) {
            const config = await tx.get(db.collection("config").doc("app"));
            const limits = bounds(config.exists ? config.data() : {});
            if (result.playerCount < limits.minPlayers || result.playerCount > limits.maxPlayers ||
                (request.data.participantCapacity && request.data.participantCapacity > limits.maxPlayers)) fail("failed-precondition", "Les limites de participants ont changé. Actualisez la préparation.");
            if (context.meta.mode === "SECURE") {
              const locations = await tx.get(db.collection("locations"));
              const qrSet = await installedSet(tx, db.collection("locationQrSets").doc(request.data.locationQrSetId), context.meta.projectId, locations);
              if (!qrSet) fail("failed-precondition", "Le jeu de QR a changé, est révoqué ou incomplet. Aucune partie créée.");
            }
          }
          if (request.data.courseExpressMode !== undefined) {
            const planned = writes.find(row => row.ref.path === sessionRef.path)?.data;
            if (planned?.courseExpressMode !== "ASSIGNED_PAIR_V1" || !Array.isArray(planned.courseExpressPool)) fail("failed-precondition", "Destinations de session absentes.");
            const locations = await tx.get(db.collection("locations"));
            const names = new Map(locations.docs.filter(doc => doc.data().enabled !== false).map(doc => [doc.id, doc.data().name]));
            if (planned.courseExpressPool.length < 2 || planned.courseExpressPool.some(row => names.get(row.locationId) !== row.name)) fail("failed-precondition", "Les lieux ont changé pendant la préparation. Actualisez sans créer une partie partielle.");
          }
          if (!paths.has(sessionRef.path) || !paths.has(runtimeRef.path)) fail("internal", "Plan de création incomplet.");
          const output = context.meta ? { ...result, alreadyCreated: false, creation: {
            ...(request.data.checkmateLetters !== undefined ? { checkmateLetters: request.data.checkmateLetters } : {}),
            mode: context.meta.mode, locationQrSetId: request.data.locationQrSetId || null,
            ...(request.data.courseExpressMode !== undefined ? { courseExpressMode: request.data.courseExpressMode } : {})
          } } : result;
          for (const { ref, data } of writes) tx.set(ref, data);
          if (context.meta) tx.set(receiptRef(context.meta), { actorUid: context.meta.actorUid, fingerprint: context.meta.fingerprint,
            result: output, createdAt: Timestamp.now() });
          return output;
        });
      }
    };
  }
  return Object.freeze({ options, preflight, draft });
}
module.exports = Object.freeze({ createSessionCreation, MODES });
