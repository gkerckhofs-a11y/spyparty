import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Pack = require('../functions/lib/location-qr-pack.js');
const Tool = require('../tools/prepare-location-qr-pack.cjs');
const projectId = 'demo-spy-qr';
const rows = () => Pack.IDS.map((locationId, i) => ({ locationId, name: `Poste ${i + 1} — Échange` }));
const descriptor = () => Pack.makeDescriptor(projectId, rows());
const prepare = () => Pack.preparePack(descriptor(), 'test-set');
const clone = x => JSON.parse(JSON.stringify(x));
const toolPath = new URL('../tools/prepare-location-qr-pack.cjs', import.meta.url);
const repository = path.resolve(import.meta.dirname, '..');
function temp(t) { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spy-qr-unit-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir; }

test('QR pack: ten unique proofs and correct URLs preserve all supplied names', () => {
  const pack = prepare(); assert.equal(pack.entries.length, 10);
  assert.equal(new Set(pack.entries.map(r => r.token)).size, 10);
  for (const row of pack.entries) {
    const url = new URL(row.url); assert.equal(url.origin, `https://${projectId}.web.app`);
    assert.equal(url.searchParams.get('loc'), row.locationId);
    assert.equal(new URLSearchParams(url.hash.slice(1)).get('locationToken'), row.token);
    assert.equal(url.searchParams.has('locationToken'), false);
    assert.equal(row.name, rows().find(r => r.locationId === row.locationId).name);
    assert.match(row.token, /^L1_[0-9a-f]{64}$/);
  }
});
test('QR pack: server manifest contains hashes only, and rebuilding from backup keeps exactly those hashes', () => {
  const pack = prepare(), manifest = Pack.toManifest(pack), text = JSON.stringify(manifest);
  for (const entry of pack.entries) assert.equal(text.includes(entry.token), false);
  assert.deepEqual(Pack.toManifest(clone(pack)), manifest);
  assert.equal(Pack.manifestDigest(manifest), Pack.manifestDigest(clone(manifest)));
});
test('QR pack: new preparation generates a different set of credentials, never overwrites the old pack', () => {
  const first = prepare(), before = clone(first), second = prepare();
  assert.notEqual(first.entries[0].token, second.entries[0].token); assert.deepEqual(first, before);
});
test('QR pack: canonical order makes catalogue and manifest fingerprints reproducible', () => {
  const d = descriptor(); assert.equal(Pack.catalogueDigest(rows().reverse()), d.catalogueSha256);
  const m = Pack.toManifest(prepare()); const reversed = clone(m); reversed.credentials.reverse();
  assert.equal(Pack.manifestDigest(m), Pack.manifestDigest(reversed));
});
test('QR pack: missing, duplicate, renamed or unexpected locations cannot silently replace canonical D01-D10', () => {
  for (const change of [r => r.pop(), r => { r[9] = r[0]; }, r => { r[0].locationId = 'D11'; }, r => { r[0].name = ''; }, r => { r[0].name = 'name\nprivate'; }]) {
    const r = rows(); change(r); assert.throws(() => Pack.makeDescriptor(projectId, r));
  }
  const d = descriptor(); d.locations[0].name = 'changed'; assert.throws(() => Pack.preparePack(d, 'test-set'));
});
test('QR pack: foreign hosts, query credentials, HTTP, arbitrary paths and invalid identifiers are refused', () => {
  for (const base of ['http://demo-spy-qr.web.app/', 'https://other.web.app/', 'https://demo-spy-qr.web.app/?key=x', 'https://demo-spy-qr.web.app/subpath/', 'https://demo-spy-qr.web.app/#secret']) {
    const d = descriptor(); d.baseUrl = base; assert.throws(() => Pack.preparePack(d, 'test-set'));
  }
  for (const id of ['../x', '', 'a/b', 'x'.repeat(65)]) assert.throws(() => Pack.preparePack(descriptor(), id));
  for (const id of ['x', '../project', 'Demo-spy-qr', 'demo-spy-qr.web.app']) assert.throws(() => Pack.makeDescriptor(id, rows()));
});
test('QR pack: exact firebaseapp.com alias is allowed for the same project', () => {
  const d = descriptor(); d.baseUrl = `https://${projectId}.firebaseapp.com/`;
  assert.match(Pack.preparePack(d, 'test-set').entries[0].url, /^https:\/\/demo-spy-qr\.firebaseapp\.com\//);
});
test('QR pack: corrupted private backups never yield an installable manifest', () => {
  for (const mutate of [p => p.entries.pop(), p => { p.entries[0].token = 'broken'; }, p => { p.entries[0].name = 'other'; },
    p => { p.entries[0].url = p.entries[1].url; }, p => { p.entries[0].token = [p.entries[0].token]; },
    p => { p.entries[0].extra = 'raw-secret'; }, p => { p.descriptor.catalogueSha256 = '0'.repeat(64); }]) {
    const p = prepare(); mutate(p); assert.throws(() => Pack.toManifest(p));
  }
});
test('QR pack: install manifest rejects secrets, wrong types, duplicate hashes and unrecognized fields', () => {
  for (const mutate of [m => { m.token = 'raw-secret'; }, m => { m.credentials[0].token = 'raw-secret'; },
    m => { m.credentials[0].sha256 = [m.credentials[0].sha256]; }, m => { m.credentials[0].enabled = 'true'; },
    m => { m.credentials[1].sha256 = m.credentials[0].sha256; }, m => { m.schemaVersion = 2; }, m => { m.credentials.pop(); }]) {
    const m = Pack.toManifest(prepare()); mutate(m); assert.throws(() => Pack.normalizeManifest(m));
  }
});
test('QR pack: offline save produces a private backup and separate hash manifest with restrictive POSIX modes', t => {
  const dir = temp(t), pack = prepare(), files = Tool.savePack(pack, path.join(dir, 'new-pack'));
  assert.deepEqual(JSON.parse(fs.readFileSync(files.privatePackPath, 'utf8')), pack);
  const saved = JSON.parse(fs.readFileSync(files.manifestPath, 'utf8'));
  assert.deepEqual(saved.manifest, Pack.toManifest(pack)); assert.equal(saved.manifestSha256, Pack.manifestDigest(saved.manifest));
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(files.privatePackPath).mode & 0o777, 0o600);
    assert.equal(fs.statSync(path.dirname(files.privatePackPath)).mode & 0o777, 0o700);
  }
});
test('QR pack: an existing output directory is refused without overwriting the original backup', t => {
  const dir = temp(t), out = path.join(dir, 'new-pack'), first = Tool.savePack(prepare(), out);
  const before = fs.readFileSync(first.privatePackPath, 'utf8');
  assert.throws(() => Tool.savePack(prepare(), out)); assert.equal(fs.readFileSync(first.privatePackPath, 'utf8'), before);
});
test('QR pack: storage inside the repository or Hosting is refused', () => {
  const out = path.join(repository, 'private-qr-must-not-exist');
  assert.throws(() => Tool.savePack(prepare(), out)); assert.equal(fs.existsSync(out), false);
  assert.throws(() => Tool.savePack(prepare(), path.join(repository, 'public', 'private-qr-must-not-exist')));
});
test('QR pack: a parent symlink into the repository cannot bypass the output restriction', t => {
  const dir = temp(t), alias = path.join(dir, 'repo-link'); fs.symlinkSync(repository, alias, 'dir');
  assert.throws(() => Tool.savePack(prepare(), path.join(alias, 'private-qr-must-not-exist')));
  assert.equal(fs.existsSync(path.join(repository, 'private-qr-must-not-exist')), false);
});
test('QR pack: symlink output is not followed or overwritten', t => {
  const dir = temp(t), target = path.join(dir, 'target'); fs.mkdirSync(target);
  const link = path.join(dir, 'link'); fs.symlinkSync(target, link, 'dir');
  assert.throws(() => Tool.savePack(prepare(), link)); assert.equal(fs.readdirSync(target).length, 0);
});
test('QR pack CLI: real offline command saves ten payloads and prints no token', t => {
  const dir = temp(t), input = path.join(dir, 'catalogue.json'), output = path.join(dir, 'pack');
  fs.writeFileSync(input, JSON.stringify(descriptor()));
  const r = spawnSync(process.execPath, [toolPath.pathname, '--catalogue', input, '--set-id', 'test-set', '--out-dir', output], { encoding: 'utf8' });
  assert.equal(r.status, 0); assert.match(r.stdout, /10 contenus/); assert.match(r.stdout, /Aucune connexion Firebase/);
  const p = JSON.parse(fs.readFileSync(path.join(output, 'location-qr-pack.private.json'), 'utf8'));
  for (const row of p.entries) assert.equal((r.stdout + r.stderr).includes(row.token), false);
});
test('QR pack CLI: invalid input and unexpected options fail without reflecting file contents', t => {
  const dir = temp(t), input = path.join(dir, 'bad.json'); fs.writeFileSync(input, 'PRIVATE_TEST_MARKER invalid json');
  const r = spawnSync(process.execPath, [toolPath.pathname, '--catalogue', input, '--set-id', 'test-set', '--out-dir', path.join(dir, 'pack')], { encoding: 'utf8' });
  assert.notEqual(r.status, 0); assert.equal((r.stdout + r.stderr).includes('PRIVATE_TEST_MARKER'), false);
  assert.equal(fs.existsSync(path.join(dir, 'pack')), false);
  assert.throws(() => Tool.main(['--catalogue', input, '--set-id', 'set', '--apply', 'yes']));
});
