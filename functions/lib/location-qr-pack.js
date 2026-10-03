"use strict";
const crypto = require("node:crypto");
const { createCredential } = require("./location-proof");
const IDS = Object.freeze(Array.from({ length: 10 }, (_, i) => `D${String(i + 1).padStart(2, "0")}`));
const HASH = /^[0-9a-f]{64}$/;
const TOKEN = /^L1_[0-9a-f]{64}$/;
const fail = () => { throw new TypeError("Paquet QR invalide ou incomplet. Aucun secret n'est affiché."); };
function fields(value, names) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).sort().join(",") !== [...names].sort().join(",")) fail();
}
function project(value) {
  if (typeof value !== "string" || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(value)) fail();
  return value;
}
function setId(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(value)) fail();
  return value;
}
function sha(value) { return crypto.createHash("sha256").update(value, "utf8").digest("hex"); }
function canonicalLocations(rows) {
  if (!Array.isArray(rows) || rows.length !== 10) fail();
  const normalized = rows.map(row => {
    fields(row, ["locationId", "name"]);
    if (!IDS.includes(row.locationId) || typeof row.name !== "string" || !row.name.trim() ||
        row.name.length > 160 || /[\u0000-\u001f\u007f]/.test(row.name)) fail();
    return { locationId: row.locationId, name: row.name };
  }).sort((a, b) => a.locationId.localeCompare(b.locationId));
  if (new Set(normalized.map(r => r.locationId)).size !== 10) fail();
  return normalized;
}
function catalogueDigest(rows) { return sha(JSON.stringify(canonicalLocations(rows))); }
function baseUrl(value, projectId) {
  // Multi-site Hosting/custom domains require an explicit later configuration.
  // Do not create permanent printed QR pointing to a guessed or foreign host.
  if (value !== `https://${projectId}.web.app/` && value !== `https://${projectId}.firebaseapp.com/`) fail();
  return value;
}
function descriptor(value) {
  fields(value, ["schemaVersion", "projectId", "baseUrl", "locations", "catalogueSha256"]);
  if (value.schemaVersion !== 1) fail();
  const projectId = project(value.projectId), locations = canonicalLocations(value.locations);
  if (value.catalogueSha256 !== catalogueDigest(locations)) fail();
  return { schemaVersion: 1, projectId, baseUrl: baseUrl(value.baseUrl, projectId), locations, catalogueSha256: value.catalogueSha256 };
}
function makeDescriptor(projectId, locations) {
  project(projectId); const rows = canonicalLocations(locations);
  return descriptor({ schemaVersion: 1, projectId, baseUrl: `https://${projectId}.web.app/`, locations: rows, catalogueSha256: catalogueDigest(rows) });
}
function qrUrl(base, id, token) {
  const url = new URL(base); url.searchParams.set("loc", id);
  // The fragment is not part of the initial HTTP request. The client must read
  // and remove it, then send the proof to the callable (lot 08b2).
  url.hash = new URLSearchParams({ locationToken: token }).toString();
  return url.href;
}
function normalizeManifest(value) {
  fields(value, ["schemaVersion", "projectId", "setId", "catalogueSha256", "credentials"]);
  if (value.schemaVersion !== 1 || typeof value.catalogueSha256 !== "string" || !HASH.test(value.catalogueSha256) ||
      !Array.isArray(value.credentials) || value.credentials.length !== 10) fail();
  const credentials = value.credentials.map(row => {
    fields(row, ["schemaVersion", "locationId", "enabled", "sha256"]);
    if (row.schemaVersion !== 1 || row.enabled !== true || !IDS.includes(row.locationId) || typeof row.sha256 !== "string" || !HASH.test(row.sha256)) fail();
    return { schemaVersion: 1, locationId: row.locationId, enabled: true, sha256: row.sha256 };
  }).sort((a, b) => a.locationId.localeCompare(b.locationId));
  if (new Set(credentials.map(r => r.locationId)).size !== 10 || new Set(credentials.map(r => r.sha256)).size !== 10) fail();
  return { schemaVersion: 1, projectId: project(value.projectId), setId: setId(value.setId), catalogueSha256: value.catalogueSha256, credentials };
}
function manifestDigest(manifest) { return sha(JSON.stringify(normalizeManifest(manifest))); }
function toManifest(pack) {
  fields(pack, ["schemaVersion", "kind", "setId", "descriptor", "entries"]);
  if (pack.schemaVersion !== 1 || pack.kind !== "PRIVATE_LOCATION_QR_PACK" || !Array.isArray(pack.entries) || pack.entries.length !== 10) fail();
  const d = descriptor(pack.descriptor), names = new Map(d.locations.map(r => [r.locationId, r.name]));
  const credentials = pack.entries.map(row => {
    fields(row, ["locationId", "name", "token", "url"]);
    if (typeof row.token !== "string" || !TOKEN.test(row.token) || names.get(row.locationId) !== row.name || row.url !== qrUrl(d.baseUrl, row.locationId, row.token)) fail();
    return { schemaVersion: 1, locationId: row.locationId, enabled: true, sha256: sha(row.token) };
  });
  return normalizeManifest({ schemaVersion: 1, projectId: d.projectId, setId: setId(pack.setId), catalogueSha256: d.catalogueSha256, credentials });
}
/** Offline, pure: no Firebase, no file write, no logging or live set activation. */
function preparePack(inputDescriptor, requestedSetId) {
  const d = descriptor(inputDescriptor); setId(requestedSetId);
  const entries = d.locations.map(row => {
    const credential = createCredential(row.locationId);
    return { ...row, token: credential.token, url: qrUrl(d.baseUrl, row.locationId, credential.token) };
  });
  const pack = { schemaVersion: 1, kind: "PRIVATE_LOCATION_QR_PACK", setId: requestedSetId, descriptor: d, entries };
  toManifest(pack); // also checks duplicate credentials and payload consistency
  return pack;
}
module.exports = Object.freeze({ IDS, project, fields, canonicalLocations, catalogueDigest, makeDescriptor,
  descriptor, preparePack, toManifest, normalizeManifest, manifestDigest });
