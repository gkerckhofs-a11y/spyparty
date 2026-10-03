import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Pack = require('../functions/lib/location-qr-pack.js');
const { createQrProvisioning } = require('../functions/lib/location-qr-provisioning.js');
const coreSource = fs.readFileSync(new URL('../public/qr-pack-client.js', import.meta.url), 'utf8');
const uiSource = fs.readFileSync(new URL('../public/qr-organizer.js', import.meta.url), 'utf8');
const projectId = 'demo-spy-qr';
const names = () => Pack.IDS.map(locationId => ({ locationId, name: `Lieu ${locationId} — Échange` }));
const descriptor = () => Pack.makeDescriptor(projectId, names());
const plain = value => JSON.parse(JSON.stringify(value));
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const file = value => { const text = typeof value === 'string' ? value : JSON.stringify(value); return { size: Buffer.byteLength(text), async text() { return text; } }; };
const err = code => Object.assign(new Error('PRIVATE_ERROR_MUST_NOT_BE_DISPLAYED'), { code: 'functions/' + code });

// Browser APIs/DOM are simulated; Web Crypto itself is Node's real implementation.
class Element {
  constructor(tag) { this.tagName = tag.toUpperCase(); this.children = []; this.textContent = ''; this.value = ''; this.checked = false; this.disabled = false; this.files = []; this.attributes = {}; }
  append(...nodes) { nodes.forEach(n => this.appendChild(n)); }
  appendChild(node) { node.parent = this; this.children.push(node); return node; }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(n => n !== this); }
  setAttribute(key, value) { this.attributes[key] = value; }
  click() { return this.onclick?.(); }
}
function setup() {
  const body = new Element('body'), host = new Element('main'); body.appendChild(host);
  const traverse = (node, id) => node.id === id ? node : node.children.map(n => traverse(n, id)).find(Boolean);
  const document = { body, createElement: tag => new Element(tag), getElementById: id => traverse(body, id) || null };
  const requests = [], prompts = [], blobs = new Map(), revoked = [], timers = [], traps = [];
  let identity = { projectId, uid: 'organizer' }, response = async (name, data) => name === 'getLocationQrPreparation'
    ? { data: { ok: true, descriptor: descriptor() } }
    : { data: { ok: true, alreadyInstalled: false, projectId, setId: data.manifest.setId, locationCount: 10, sessionChanged: false } };
  let confirm = true, randomCalls = 0;
  class BlobURL extends URL {
    static createObjectURL(blob) { const url = 'blob:test/' + (blobs.size + 1); blobs.set(url, blob); return url; }
    static revokeObjectURL(url) { revoked.push(url); blobs.delete(url); }
  }
  const events = new Map();
  const trap = new Proxy({}, { get() { traps.push('storage'); throw new Error('No storage expected'); } });
  const context = vm.createContext({ document, isSecureContext: true, URL: BlobURL, URLSearchParams, TextEncoder, Blob,
    crypto: { subtle: webcrypto.subtle, getRandomValues(bytes) { randomCalls++; return webcrypto.getRandomValues(bytes); } },
    localStorage: trap, sessionStorage: trap, fetch() { traps.push('network'); },
    console: { log() { traps.push('log'); }, error() { traps.push('error'); } },
    confirm: message => { prompts.push(message); return confirm; },
    addEventListener: (name, fn) => events.set(name, fn), removeEventListener: name => events.delete(name),
    setTimeout: fn => { timers.push(fn); return timers.length; }
  });
  vm.runInContext(coreSource + '\n' + uiSource, context);
  const deps = { host, getIdentity: () => identity,
    call: name => async data => { requests.push({ name, data: plain(data) }); return response(name, data); } };
  const controller = context.SpyQrOrganizer.mount(deps);
  const h = { context, core: context.SpyQrPack, controller, deps, body, host, events, requests, prompts, blobs, revoked, timers, traps,
    node: id => document.getElementById('qrAdmin' + id), respond: fn => { response = fn; }, confirm: value => { confirm = value; },
    identify: value => { identity = value; }, random: () => randomCalls,
    text: () => { const collect = n => n.textContent + n.children.map(collect).join(''); return collect(body); } };
  h.load = () => h.node('Load').onclick();
  h.generate = async () => { h.node('Set').value = 'test-set'; await h.node('Generate').onclick(); };
  h.backup = async () => { h.node('Save').onclick(); return JSON.parse(await [...blobs.values()].at(-1).text()); };
  h.import = async value => { h.node('Backup').files = [file(value)]; await h.node('Backup').onchange(); };
  h.confirmInstall = () => { h.node('Saved').checked = true; h.node('Saved').onchange(); h.node('Confirmation').value = `INSTALL ${projectId}/test-set`; h.node('Confirmation').oninput(); };
  return h;
}
async function prepared() { const h = setup(); await h.load(); await h.generate(); return h; }
async function installable() { const h = await prepared(); h.pack = await h.backup(); await h.import(h.pack); h.confirmInstall(); return h; }

test('QR admin: module load and repeated mount perform no call or key generation', () => {
  const h = setup(); assert.equal(h.context.SpyQrOrganizer.mount(h.deps), null); assert.equal(h.requests.length, 0); assert.equal(h.random(), 0); assert.deepEqual(h.traps, []);
});
test('QR browser pack: generated manifest is byte-compatible with the actual Node contract', async () => {
  const h = setup(), result = await h.core.prepare(descriptor(), 'test-set');
  assert.deepEqual(plain(result.manifest), Pack.toManifest(plain(result.pack)));
  assert.equal(result.manifestSha256, Pack.manifestDigest(plain(result.manifest))); assert.ok(Object.isFrozen(result.manifest.credentials[0]));
});
test('QR browser pack: reads a backup from the real offline preparer without generating new keys', async () => {
  const h = setup(), pack = Pack.preparePack(descriptor(), 'test-set'); const read = await h.core.readBackup(file(pack));
  assert.deepEqual(plain(read.manifest), Pack.toManifest(pack)); assert.equal(h.random(), 0);
});
test('QR browser pack: strict parsing refuses corruption, duplicates, wrong names and extra secret fields', async () => {
  const h = setup();
  for (const change of [p => p.entries.pop(), p => { p.entries[1] = p.entries[0]; }, p => { p.entries[0].token = 'bad'; },
    p => { p.entries[0].name = 'changed'; }, p => { p.entries[0].url += '&mission=M11'; }, p => { p.extra = 'secret'; }]) {
    const pack = Pack.preparePack(descriptor(), 'test-set'); change(pack); await assert.rejects(h.core.inspect(pack));
  }
});
test('QR browser pack: project URL and catalogue fingerprints are verified locally', async () => {
  const h = setup();
  for (const change of [d => { d.baseUrl = 'https://other.web.app/'; }, d => { d.locations[0].name = 'changed'; }, d => { d.schemaVersion = 99; }]) {
    const d = descriptor(); change(d); await assert.rejects(h.core.descriptor(d));
  }
});
test('QR browser pack: missing secure cryptography fails closed without Math.random fallback', async () => {
  for (const change of [c => { c.isSecureContext = false; }, c => { c.crypto = {}; }]) {
    const h = setup(); change(h.context); await assert.rejects(h.core.prepare(descriptor(), 'test-set')); assert.equal(h.random(), 0);
  }
});
test('QR browser pack: file size, invalid JSON and hash-only manifest are not accepted as a private backup', async () => {
  const h = setup();
  await assert.rejects(h.core.readBackup({ size: 300000, text() { throw new Error('must not read'); } }));
  await assert.rejects(h.core.readBackup(file('PRIVATE_MARKER invalid json')), e => !e.message.includes('PRIVATE_MARKER'));
  await assert.rejects(h.core.readBackup(file(Pack.toManifest(Pack.preparePack(descriptor(), 'test-set')))));
});
test('QR admin: catalogue is a read request for the configured project only', async () => {
  const h = setup(); await h.load(); assert.deepEqual(h.requests, [{ name: 'getLocationQrPreparation', data: { expectedProjectId: projectId } }]);
  assert.equal(h.random(), 0); assert.equal(h.node('Generate').disabled, false); assert.match(h.node('Catalogue')?.textContent || h.text(), /Lieu D01/);
});
test('QR admin: server authorization refusal does not create keys or enable generation', async () => {
  const h = setup(); h.respond(async () => { throw err('failed-precondition'); }); await h.load();
  assert.equal(h.random(), 0); assert.equal(h.node('Generate').disabled, true); assert.match(h.node('Status').textContent, /Autorisation serveur fermée/);
  assert.equal(h.text().includes('PRIVATE_ERROR'), false);
});
test('QR admin: wrong-project or corrupted catalogue response cannot enable preparation', async () => {
  const h = setup(); const d = Pack.makeDescriptor('another-project', names()); h.respond(async () => ({ data: { ok: true, descriptor: d } })); await h.load();
  assert.equal(h.node('Generate').disabled, true); assert.equal(h.random(), 0);
});
test('QR admin: preparing ten keys is local and does not install or expose them', async () => {
  const h = await prepared(); const backup = await h.backup(); assert.equal(h.requests.length, 1); assert.equal(h.random(), 10);
  for (const row of backup.entries) assert.equal(h.text().includes(row.token), false);
  assert.equal(h.node('Install').disabled, true); assert.equal(h.node('Generate').disabled, true); assert.deepEqual(h.traps, []);
});
test('QR admin: triggering download alone is not mistaken for verified persistence', async () => {
  const h = await prepared(); await h.backup(); h.confirmInstall();
  assert.equal(h.node('Install').disabled, true); await h.node('Install').onclick(); assert.equal(h.requests.length, 1);
});
test('QR admin: actual saved backup must match the prepared keys, not only project and set name', async () => {
  const h = await prepared(); await h.import(Pack.preparePack(descriptor(), 'test-set')); h.confirmInstall();
  assert.equal(h.node('Install').disabled, true); assert.match(h.node('Status').textContent, /clés différentes/);
});
test('QR admin: existing private backup can be resumed without regenerating credentials', async () => {
  const h = setup(); await h.load(); const pack = Pack.preparePack(descriptor(), 'test-set'); await h.import(pack); h.confirmInstall();
  assert.equal(h.random(), 0); assert.equal(h.node('Install').disabled, false);
});
test('QR admin: a file for another project or an obsolete catalogue cannot be installed', async () => {
  const h = setup(); await h.load(); await h.import(Pack.preparePack(Pack.makeDescriptor('another-project', names()), 'test-set')); h.confirmInstall();
  assert.equal(h.node('Install').disabled, true); assert.equal(h.requests.length, 1);
});
test('QR admin: backup acknowledgement and exact phrase are both required', async () => {
  const h = await prepared(); await h.import(await h.backup());
  h.node('Confirmation').value = `INSTALL ${projectId}/test-set`; h.node('Confirmation').oninput(); assert.equal(h.node('Install').disabled, true);
  h.node('Saved').checked = true; h.node('Confirmation').value = 'yes'; h.node('Saved').onchange(); assert.equal(h.node('Install').disabled, true);
});
test('QR admin: cancelling final confirmation makes no mutation request', async () => {
  const h = await installable(); h.confirm(false); await h.node('Install').onclick(); assert.equal(h.requests.length, 1); assert.equal(h.prompts.length, 1);
});
test('QR admin: sends only the actual hash manifest after explicit confirmation, never the private pack', async () => {
  const h = await installable(); await h.node('Install').onclick();
  const request = h.requests[1]; assert.equal(request.name, 'installLocationQrSet'); assert.equal(request.data.privateBackupSaved, true);
  assert.deepEqual(request.data.manifest, Pack.toManifest(h.pack)); assert.equal(request.data.manifestSha256, Pack.manifestDigest(request.data.manifest));
  assert.deepEqual(Object.keys(request.data).sort(), ['confirmation', 'manifest', 'manifestSha256', 'privateBackupSaved']);
  for (const entry of h.pack.entries) assert.equal(JSON.stringify(h.requests).includes(entry.token), false);
  assert.match(h.node('Status').textContent, /Aucune partie ni aucun score modifié/); assert.equal(h.node('Install').disabled, true);
});
test('QR admin: an install double-click results in one call', async () => {
  const h = await installable(), d = deferred(); h.respond(() => d.promise); const pending = h.node('Install').onclick();
  await h.node('Install').onclick(); assert.equal(h.requests.length, 2);
  d.resolve({ data: { ok: true, alreadyInstalled: false, projectId, setId: 'test-set', locationCount: 10, sessionChanged: false } }); await pending;
});
test('QR admin: lost-response retry preserves the entire original manifest and confirmation', async () => {
  const h = await installable(); h.respond(async () => { throw err('unavailable'); }); await h.node('Install').onclick();
  assert.match(h.node('Status').textContent, /peut-être réussi/); assert.equal(h.node('Reset').disabled, true); assert.equal(h.node('Backup').disabled, true);
  h.respond(async () => ({ data: { ok: true, alreadyInstalled: true, projectId, setId: 'test-set', locationCount: 10, sessionChanged: false } }));
  await h.node('Install').onclick(); assert.deepEqual(h.requests[1], h.requests[2]); assert.equal(h.prompts.length, 1); assert.equal(h.random(), 10);
  assert.match(h.node('Status').textContent, /déjà enregistrée/);
});
test('QR admin: mismatched successful response is uncertain, not a claimed installation', async () => {
  const h = await installable(); h.respond(async () => ({ data: { ok: true, projectId: 'wrong', setId: 'test-set', locationCount: 10, sessionChanged: false, alreadyInstalled: false } }));
  await h.node('Install').onclick(); assert.match(h.node('Status').textContent, /Résultat incertain/); assert.equal(h.node('Reset').disabled, true);
});
test('QR admin: explicit server conflict stops retries without replacing or revoking a set', async () => {
  const h = await installable(); h.respond(async () => { throw err('already-exists'); }); await h.node('Install').onclick();
  assert.match(h.node('Status').textContent, /pas été remplacé/); assert.equal(h.node('Install').disabled, true); assert.equal(h.node('Reset').disabled, false); assert.equal(h.requests.length, 2);
});
test('QR admin: reset is local, confirmed, and clears saved-backup acknowledgement', async () => {
  const h = await installable(); await h.node('Reset').onclick(); assert.equal(h.requests.length, 1); assert.equal(h.node('Saved').checked, false);
  assert.equal(h.node('Install').disabled, true); assert.equal(h.node('Load').disabled, false);
});
test('QR admin: after logout/project change, a delayed response cannot restore a private workflow', async () => {
  const h = setup(), d = deferred(); h.respond(() => d.promise); const pending = h.load();
  h.identify({ projectId, uid: 'someone-else' }); d.resolve({ data: { ok: true, descriptor: descriptor() } }); await pending;
  assert.equal(h.node('Generate').disabled, true); assert.equal(h.node('Load').disabled, true); assert.equal(h.random(), 0);
});
test('QR admin: dispose suppresses late install result, removes unload listener and revokes object URLs', async () => {
  const h = await installable(), d = deferred(); h.respond(() => d.promise); const pending = h.node('Install').onclick(); h.controller.dispose();
  d.resolve({ data: { ok: true, alreadyInstalled: false, projectId, setId: 'test-set', locationCount: 10, sessionChanged: false } }); await pending;
  assert.match(h.node('Status').textContent, /Panneau fermé/); assert.equal(h.events.has('beforeunload'), false); assert.equal(h.blobs.size, 0); assert.equal(h.node('Install').disabled, true);
});
test('QR admin: download URLs are temporary and removed even if the panel remains open', async () => {
  const h = await prepared(); await h.backup(); assert.equal(h.blobs.size, 1); h.timers.forEach(fn => fn()); assert.equal(h.blobs.size, 0); assert.equal(h.revoked.length, 1);
});
test('QR admin: local download failure does not enable installation', async () => {
  const h = await prepared(); h.context.URL.createObjectURL = () => { throw new Error('download fail'); }; h.node('Save').onclick();
  assert.match(h.node('Status').textContent, /pas pu être demandé/); assert.equal(h.node('Install').disabled, true); assert.equal(h.requests.length, 1);
});
test('QR admin: uninstalled work prompts before leaving; installed work does not block navigation', async () => {
  const h = await installable(); let prevented = 0; const event = { preventDefault() { prevented++; } }; h.events.get('beforeunload')(event); assert.equal(prevented, 1);
  await h.node('Install').onclick(); h.events.get('beforeunload')(event); assert.equal(prevented, 1);
});
test('QR admin: catalogue names are inserted as text, not interpreted as HTML', async () => {
  const h = setup(), rows = names(); rows[0].name = '<img src=x onerror=evil()>';
  h.respond(async () => ({ data: { ok: true, descriptor: Pack.makeDescriptor(projectId, rows) } })); await h.load();
  assert.ok(h.text().includes('<img')); assert.equal(h.body.children.flatMap(n => n.children).some(n => n.tagName === 'IMG'), false);
});

// Small transactional Firestore double for cross-boundary browser/server testing.
// No Firebase SDK/network/config changes. Only the actual provisioning module runs.
function server() {
  const store = new Map([['config/locationQrProvisioning', { enabled: true, projectId }]]), writes = [];
  names().forEach(row => store.set('locations/' + row.locationId, { name: row.name, enabled: true }));
  class Ref {
    constructor(path) { this.path = path; this.id = path.split('/').at(-1); }
    collection(name) { return new Query(this.path + '/' + name); }
    async get() { return { exists: store.has(this.path), id: this.id, ref: this, data: () => store.get(this.path) }; }
  }
  class Query {
    constructor(path) { this.path = path; }
    doc(id) { return new Ref(this.path + '/' + id); }
    async get() {
      const docs = await Promise.all([...store.keys()].filter(p => p.startsWith(this.path + '/') && !p.slice(this.path.length + 1).includes('/')).map(p => new Ref(p).get()));
      return { docs, size: docs.length, empty: !docs.length };
    }
  }
  const db = { collection: path => new Query(path), runTransaction: async fn => {
    const pending = []; const result = await fn({ get: ref => ref.get(), set: (ref, data) => pending.push([ref.path, plain(data)]) });
    pending.forEach(([p, d]) => { store.set(p, d); writes.push({ path: p, data: d }); }); return result;
  }};
  class HttpsError extends Error { constructor(code, msg) { super(msg); this.code = 'functions/' + code; } }
  const handlers = createQrProvisioning({ db, Timestamp: { now: () => ({ seconds: 123 }) }, HttpsError, getProjectId: () => projectId });
  return { store, writes, respond: async (name, data) => ({ data: await (name === 'getLocationQrPreparation' ? handlers.preparation : handlers.install)({ auth: { uid: 'organizer', token: { organizer: true } }, data }) }) };
}
test('QR admin integration: real browser-generated backup reaches actual server verifier as twelve hash-only writes', async () => {
  const h = setup(), s = server(); h.respond(s.respond); await h.load(); await h.generate(); const pack = await h.backup(); await h.import(pack); h.confirmInstall(); await h.node('Install').onclick();
  assert.equal(s.writes.length, 12); assert.ok(s.store.has('locationQrSets/test-set')); assert.equal(s.writes.some(w => /^(sessions|runtime|agents|locations)\//.test(w.path)), false);
  for (const row of pack.entries) assert.equal(JSON.stringify(s.writes).includes(row.token), false);
  assert.match(h.node('Status').textContent, /Dix empreintes installées/);
});
test('QR admin integration: retry through actual server after response loss is read-only and does not regenerate proofs', async () => {
  const h = setup(), s = server(); let lost = true; h.respond(async (name, data) => {
    const reply = await s.respond(name, data); if (name === 'installLocationQrSet' && lost) { lost = false; throw err('unavailable'); } return reply;
  });
  await h.load(); await h.generate(); const pack = await h.backup(); await h.import(pack); h.confirmInstall(); await h.node('Install').onclick();
  assert.equal(s.writes.length, 12); await h.node('Install').onclick(); assert.equal(s.writes.length, 12); assert.equal(h.random(), 10); assert.match(h.node('Status').textContent, /déjà enregistrée/);
});
test('QR admin wiring: modules load before app and dashboard owns the panel lifecycle only', () => {
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  for (const file of ['qr-pack-client.js', 'qr-organizer.js']) { assert.ok(html.includes(`src="/${file}"`)); assert.ok(html.indexOf(`src="/${file}"`) < html.indexOf('src="/app.js"')); }
  assert.match(app, /SpyQrOrganizer\.mount\(/); assert.match(app, /organizerUnsubs\.push\(\(\) => qrOrganizer\?\.dispose\(\)\)/);
  assert.equal(uiSource.includes('createSession'), false); assert.equal(uiSource.includes('localStorage'), false);
});
