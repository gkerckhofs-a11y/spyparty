"use strict";
const crypto = require("node:crypto");
const MODE = "OPAQUE_V1";
const TOKEN = /^L1_[0-9a-f]{64}$/;
const HASH = /^[0-9a-f]{64}$/;
const SET_ID = /^[A-Za-z0-9_-]{1,64}$/;
const LOCATION_ID = /^D\d{2}$/;

function digest(token) {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}
/** Pure preparation helper for lot 08b. It never writes or logs a credential.
 * Only record is destined for Firestore; token belongs in the printed QR. */
function createCredential(locationId) {
  if (typeof locationId !== "string" || !LOCATION_ID.test(locationId)) throw new TypeError("Invalid location id");
  const token = "L1_" + crypto.randomBytes(32).toString("hex");
  return { locationId, token, record: { schemaVersion: 1, locationId, enabled: true, sha256: digest(token) } };
}

function createLocationProof({ db, HttpsError }) {
  const fail = (code, message) => { throw new HttpsError(code, message); };
  const policyError = () => fail("failed-precondition", "Les QR sécurisés de cette partie ne sont pas correctement configurés. Contactez l'organisateur.");
  const proofError = () => fail("permission-denied", "QR de lieu invalide ou révoqué. Scannez le QR fourni par l'organisateur.");
  function policy(session) {
    if (!Object.hasOwn(session, "locationQrMode") && !Object.hasOwn(session, "locationQrSetId")) return null;
    if (session.locationQrMode !== MODE || typeof session.locationQrSetId !== "string" || !SET_ID.test(session.locationQrSetId) ||
        session.participationMode !== "EXPLICIT_V1" || session.participationSchemaVersion !== 1) policyError();
    return session.locationQrSetId;
  }
  const validSet = snap => snap.exists && snap.data().schemaVersion === 1 && snap.data().enabled === true;
  function validRecord(record, locationId) {
    return record && record.schemaVersion === 1 && record.locationId === locationId && record.enabled === true &&
      typeof record.sha256 === "string" && HASH.test(record.sha256);
  }
  /** Called only after organizer authorization by createSession. No activation
   * or migration is performed here; an absent policy leaves old sessions alone. */
  async function creationFields(data) {
    if (!Object.hasOwn(data, "locationQrMode") && !Object.hasOwn(data, "locationQrSetId")) return {};
    if (data.participationMode !== "EXPLICIT_V1" || data.locationQrMode !== MODE ||
        typeof data.locationQrSetId !== "string" || !SET_ID.test(data.locationQrSetId)) {
      fail("invalid-argument", "Mode et jeu de QR sécurisés invalides. Une session de test EXPLICIT_V1 est requise.");
    }
    const setRef = db.collection("locationQrSets").doc(data.locationQrSetId);
    await db.runTransaction(async tx => {
      const [set, credentials, locations] = await Promise.all([
        tx.get(setRef), tx.get(setRef.collection("credentials")), tx.get(db.collection("locations"))
      ]);
      if (!validSet(set)) policyError();
      const available = locations.docs.filter(doc => doc.data().enabled !== false);
      const records = new Map(credentials.docs.map(doc => [doc.id, doc.data()]));
      if (!available.length || available.some(doc => !LOCATION_ID.test(doc.id) || !validRecord(records.get(doc.id), doc.id))) policyError();
    });
    return { locationQrMode: MODE, locationQrSetId: data.locationQrSetId };
  }

  /** Part of scan-routing's read transaction, after session/ownership checks.
   * Never trust a client-supplied mode, hash, set id, scanned flag or timestamp. */
  async function resolveInTransaction(tx, session, data) {
    const setId = policy(session);
    if (typeof data?.locationId !== "string" || data.locationId.length > 16) {
      fail("invalid-argument", "Lieu invalide.");
    }
    const locationId = data.locationId.trim().toUpperCase();
    if (!LOCATION_ID.test(locationId)) fail("invalid-argument", "QR de lieu non reconnu.");
    const locationRef = db.collection("locations").doc(locationId);
    let locationSnap;
    if (setId) {
      if (typeof data.locationToken !== "string" || !TOKEN.test(data.locationToken)) proofError();
      const setRef = db.collection("locationQrSets").doc(setId);
      const [set, credential, location] = await Promise.all([
        tx.get(setRef), tx.get(setRef.collection("credentials").doc(locationId)), tx.get(locationRef)
      ]);
      if (!validSet(set)) proofError();
      const record = credential.exists ? credential.data() : null;
      if (!validRecord(record, locationId)) proofError();
      const expected = Buffer.from(record.sha256, "hex");
      const actual = Buffer.from(digest(data.locationToken), "hex");
      if (!crypto.timingSafeEqual(expected, actual)) proofError();
      locationSnap = location;
    } else {
      // A secure QR must not silently degrade to an old Dxx-only scan.
      if (Object.hasOwn(data, "locationToken")) fail("failed-precondition", "Ce QR sécurisé n'est pas configuré pour cette partie.");
      locationSnap = await tx.get(locationRef);
    }
    if (!locationSnap.exists || locationSnap.data().enabled === false) fail("not-found", "Lieu inconnu ou inactif.");
    const row = locationSnap.data();
    // No spread of master records into callable responses. Private fields added
    // accidentally later (token/hash/answers) must never appear in a scan reply.
    const location = { id: locationId };
    for (const field of ["name", "description", "imageUrl", "icon"]) {
      if (typeof row[field] === "string") location[field] = row[field];
    }
    return { locationId, location };
  }
  return Object.freeze({ creationFields, resolveInTransaction });
}
module.exports = Object.freeze({ MODE, createCredential, createLocationProof });
