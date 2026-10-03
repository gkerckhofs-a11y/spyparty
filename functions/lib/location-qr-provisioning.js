"use strict";
const Pack = require("./location-qr-pack");

function createQrProvisioning({ db, Timestamp, HttpsError, getProjectId }) {
  const fail = (code, message) => { throw new HttpsError(code, message); };
  const invalid = () => fail("invalid-argument", "Demande de préparation QR invalide. Aucun secret n'est affiché.");
  function authorize(request) {
    if (!request.auth?.uid) fail("unauthenticated", "Authentification requise.");
    if (request.auth.token?.organizer !== true) fail("permission-denied", "Action réservée à l'organisateur.");
    let projectId;
    try { projectId = Pack.project(getProjectId()); }
    catch (_) { fail("failed-precondition", "Projet serveur non identifié : installation refusée."); }
    return projectId;
  }
  function checkGate(snap, projectId) {
    if (!snap.exists || snap.data().enabled !== true || snap.data().projectId !== projectId) {
      fail("failed-precondition", "Préparation des QR non autorisée sur ce projet. Activation serveur explicite requise.");
    }
  }
  function catalogue(snap) {
    try {
      return Pack.canonicalLocations(snap.docs.filter(doc => doc.data().enabled !== false).map(doc => ({ locationId: doc.id, name: doc.data().name })));
    } catch (_) { fail("failed-precondition", "Dix lieux actifs D01 à D10 avec leurs noms sont requis. Aucune modification des lieux n'a été faite."); }
  }
  const gateRef = () => db.collection("config").doc("locationQrProvisioning");
  async function preparation(request) {
    const projectId = authorize(request);
    try { Pack.fields(request.data, ["expectedProjectId"]); }
    catch (_) { invalid(); }
    if (request.data.expectedProjectId !== projectId) fail("failed-precondition", "Le projet demandé ne correspond pas au serveur.");
    return db.runTransaction(async tx => {
      const [gate, locations] = await Promise.all([tx.get(gateRef()), tx.get(db.collection("locations"))]);
      checkGate(gate, projectId);
      return { ok: true, descriptor: Pack.makeDescriptor(projectId, catalogue(locations)) };
    });
  }
  async function install(request) {
    const projectId = authorize(request);
    let manifest;
    try {
      Pack.fields(request.data, ["manifest", "manifestSha256", "confirmation", "privateBackupSaved"]);
      manifest = Pack.normalizeManifest(request.data.manifest);
      if (request.data.manifestSha256 !== Pack.manifestDigest(manifest) || request.data.privateBackupSaved !== true ||
          request.data.confirmation !== `INSTALL ${projectId}/${manifest.setId}`) invalid();
    } catch (_) { invalid(); }
    if (manifest.projectId !== projectId) fail("failed-precondition", "Ce paquet a été préparé pour un autre projet. Aucun QR n'a été installé.");
    const fingerprint = Pack.manifestDigest(manifest);
    const setRef = db.collection("locationQrSets").doc(manifest.setId);
    const eventRef = db.collection("locationQrProvisioningEvents").doc(manifest.setId);
    return db.runTransaction(async tx => {
      // The parent read makes concurrent installations of this id conflict.
      // Read the children too: an orphaned set must not be silently replaced.
      const [gate, locations, existing, children, event] = await Promise.all([
        tx.get(gateRef()), tx.get(db.collection("locations")), tx.get(setRef),
        tx.get(setRef.collection("credentials")), tx.get(eventRef)
      ]);
      checkGate(gate, projectId);
      const rows = catalogue(locations);
      if (Pack.catalogueDigest(rows) !== manifest.catalogueSha256) {
        fail("failed-precondition", "Le catalogue des lieux a changé. Préparez un nouveau paquet avant installation.");
      }
      if (existing.exists) {
        const set = existing.data();
        const recordMap = new Map(children.docs.map(doc => [doc.id, doc.data()]));
        const sameRecords = children.size === 10 && manifest.credentials.every(row => {
          const actual = recordMap.get(row.locationId);
          if (!actual) return false;
          try { Pack.fields(actual, ["schemaVersion", "enabled", "locationId", "sha256"]); }
          catch (_) { return false; }
          return actual.schemaVersion === 1 && actual.enabled === true && actual.locationId === row.locationId && actual.sha256 === row.sha256;
        });
        if (set.schemaVersion !== 1 || set.enabled !== true || set.projectId !== projectId ||
            set.installedBy !== request.auth.uid || set.manifestSha256 !== fingerprint ||
            set.catalogueSha256 !== manifest.catalogueSha256 || !sameRecords || !event.exists ||
            event.data().manifestSha256 !== fingerprint || event.data().installedBy !== request.auth.uid) {
          fail("already-exists", "Ce jeu de QR existe déjà ou a été modifié/révoqué. Il n'est pas remplacé : utilisez un nouvel identifiant.");
        }
        return { ok: true, alreadyInstalled: true, projectId, setId: manifest.setId, locationCount: 10, sessionChanged: false };
      }
      if (!children.empty || event.exists) fail("already-exists", "Un historique ou des empreintes existent pour cet identifiant. Aucune reprise automatique.");
      const now = Timestamp.now();
      tx.set(setRef, { schemaVersion: 1, enabled: true, projectId, catalogueSha256: manifest.catalogueSha256,
        manifestSha256: fingerprint, installedBy: request.auth.uid, installedAt: now, locationCount: 10 });
      for (const row of manifest.credentials) tx.set(setRef.collection("credentials").doc(row.locationId), row);
      tx.set(eventRef, { type: "LOCATION_QR_SET_INSTALLED", projectId, setId: manifest.setId,
        manifestSha256: fingerprint, installedBy: request.auth.uid, installedAt: now, locationCount: 10 });
      // Only private QR registry/journal writes: no sessions, runtime, agents,
      // locations, scores or public board modification; no raw secret received.
      return { ok: true, alreadyInstalled: false, projectId, setId: manifest.setId, locationCount: 10, sessionChanged: false };
    });
  }
  return Object.freeze({ preparation, install });
}
module.exports = Object.freeze({ createQrProvisioning });
