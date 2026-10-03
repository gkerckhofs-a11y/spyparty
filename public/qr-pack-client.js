/* Browser adapter for the lot 08b1 pack format. Cross-tested against the actual
 * Node pack/provisioning modules; no Firebase, storage, logs or DOM access here. */
(function (root) {
  "use strict";
  const IDS = Array.from({ length: 10 }, (_, i) => `D${String(i + 1).padStart(2, "0")}`);
  const HASH = /^[0-9a-f]{64}$/, TOKEN = /^L1_[0-9a-f]{64}$/;
  const MAX_BYTES = 256000;
  const fail = () => { throw new Error("Paquet QR invalide, incomplet ou incompatible. Aucun secret n'est affiché."); };
  function exact(value, names) {
    if (!value || typeof value !== "object" || Array.isArray(value) ||
        Object.keys(value).sort().join(",") !== [...names].sort().join(",")) fail();
  }
  function identifier(value, pattern) { if (typeof value !== "string" || !pattern.test(value)) fail(); return value; }
  const project = value => identifier(value, /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/);
  const setId = value => identifier(value, /^[A-Za-z0-9_-]{1,64}$/);
  function ready() {
    if (root.isSecureContext !== true || !root.crypto?.subtle || typeof root.crypto.getRandomValues !== "function") {
      throw new Error("La préparation des QR exige HTTPS et la cryptographie du navigateur. Aucune clé n'a été générée.");
    }
  }
  const hex = bytes => Array.from(bytes, n => n.toString(16).padStart(2, "0")).join("");
  async function sha(text) {
    ready();
    return hex(new Uint8Array(await root.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));
  }
  function freeze(value) {
    if (value && typeof value === "object") { Object.values(value).forEach(freeze); Object.freeze(value); }
    return value;
  }
  function rows(input) {
    if (!Array.isArray(input) || input.length !== 10) fail();
    const result = input.map(row => {
      exact(row, ["locationId", "name"]);
      if (!IDS.includes(row.locationId) || typeof row.name !== "string" || !row.name.trim() || row.name.length > 160 || /[\u0000-\u001f\u007f]/.test(row.name)) fail();
      return { locationId: row.locationId, name: row.name };
    }).sort((a, b) => a.locationId.localeCompare(b.locationId));
    if (new Set(result.map(r => r.locationId)).size !== 10) fail();
    return result;
  }
  async function descriptor(input) {
    exact(input, ["schemaVersion", "projectId", "baseUrl", "locations", "catalogueSha256"]);
    const d = { schemaVersion: input.schemaVersion, projectId: project(input.projectId), baseUrl: input.baseUrl,
      locations: rows(input.locations), catalogueSha256: input.catalogueSha256 };
    if (d.schemaVersion !== 1 || typeof d.catalogueSha256 !== "string" || !HASH.test(d.catalogueSha256) ||
        ![`https://${d.projectId}.web.app/`, `https://${d.projectId}.firebaseapp.com/`].includes(d.baseUrl)) fail();
    if (await sha(JSON.stringify(d.locations)) !== d.catalogueSha256) fail();
    return freeze(d);
  }
  function qrUrl(base, id, token) {
    const url = new URL(base); url.searchParams.set("loc", id);
    url.hash = new URLSearchParams({ locationToken: token }).toString(); return url.href;
  }
  async function inspect(input) {
    // Snapshot the input before awaiting crypto; never trust a mutable upload.
    let saved;
    try { saved = JSON.stringify(input); if (saved.length > MAX_BYTES) fail(); input = JSON.parse(saved); }
    catch (_) { fail(); }
    exact(input, ["schemaVersion", "kind", "setId", "descriptor", "entries"]);
    if (input.schemaVersion !== 1 || input.kind !== "PRIVATE_LOCATION_QR_PACK" || !Array.isArray(input.entries) || input.entries.length !== 10) fail();
    const id = setId(input.setId), d = await descriptor(input.descriptor);
    const names = new Map(d.locations.map(r => [r.locationId, r.name]));
    const entries = input.entries.map(row => {
      exact(row, ["locationId", "name", "token", "url"]);
      if (!IDS.includes(row.locationId) || names.get(row.locationId) !== row.name || typeof row.token !== "string" || !TOKEN.test(row.token) ||
          row.url !== qrUrl(d.baseUrl, row.locationId, row.token)) fail();
      return { locationId: row.locationId, name: row.name, token: row.token, url: row.url };
    }).sort((a, b) => a.locationId.localeCompare(b.locationId));
    if (new Set(entries.map(e => e.locationId)).size !== 10 || new Set(entries.map(e => e.token)).size !== 10) fail();
    const credentials = await Promise.all(entries.map(async row => ({ schemaVersion: 1, locationId: row.locationId, enabled: true, sha256: await sha(row.token) })));
    const manifest = { schemaVersion: 1, projectId: d.projectId, setId: id, catalogueSha256: d.catalogueSha256, credentials };
    const pack = { schemaVersion: 1, kind: "PRIVATE_LOCATION_QR_PACK", setId: id, descriptor: d, entries };
    return freeze({ pack, manifest, manifestSha256: await sha(JSON.stringify(manifest)) });
  }
  async function prepare(inputDescriptor, requestedId) {
    ready(); const id = setId(requestedId), d = await descriptor(inputDescriptor);
    const entries = d.locations.map(row => {
      const token = "L1_" + hex(root.crypto.getRandomValues(new Uint8Array(32)));
      return { ...row, token, url: qrUrl(d.baseUrl, row.locationId, token) };
    });
    return inspect({ schemaVersion: 1, kind: "PRIVATE_LOCATION_QR_PACK", setId: id, descriptor: d, entries });
  }
  async function readBackup(file) {
    if (!file || typeof file.text !== "function" || !Number.isSafeInteger(file.size) || file.size < 1 || file.size > MAX_BYTES) fail();
    let parsed;
    try { const raw = await file.text(); if (typeof raw !== "string" || raw.length > MAX_BYTES) fail(); parsed = JSON.parse(raw); }
    catch (_) { fail(); }
    return inspect(parsed);
  }
  root.SpyQrPack = Object.freeze({ descriptor, prepare, inspect, readBackup, setId, ready, MAX_BYTES });
})(globalThis);
