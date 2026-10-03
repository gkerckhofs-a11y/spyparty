import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Pack = require('../functions/lib/location-qr-pack.js');
const P = require('../functions/lib/participation.js');

export function registerQrProvisioningCases({ test, assert, load, plain }) {
  const projectId = 'demo-spy-qr', setId = 'unit-install', gatePath = 'config/locationQrProvisioning';
  const setPath = 'locationQrSets/' + setId, eventPath = 'locationQrProvisioningEvents/' + setId;
  const org = { uid: 'organizer-one', token: { organizer: true } };
  function fixture() {
    const initial = { [gatePath]: { enabled: true, projectId },
      'runtime/active': { sessionId: 'untouched', status: 'RUNNING' },
      'sessions/untouched': { status: 'RUNNING', score: 800 },
      'sessions/untouched/players/a': { score: 200, missions: { M05: { status: 'ACTIVE' } } },
      'sessions/untouched/scores/SIS': { score: 800 }, 'agents/a': { qrToken: 'existing-agent-token' } };
    for (const id of Pack.IDS) initial['locations/' + id] = { name: 'Lieu ' + id, enabled: true, privateExtra: 'DO-NOT-EXPOSE' };
    const h = load(initial); h.context.process.env.FIREBASE_CONFIG = JSON.stringify({ projectId });
    h.stub('refreshMissionConfig', async () => {});
    const descriptor = Pack.makeDescriptor(projectId, Pack.IDS.map(locationId => ({ locationId, name: 'Lieu ' + locationId })));
    h.pack = Pack.preparePack(descriptor, setId); h.manifest = Pack.toManifest(h.pack);
    h.prep = (auth = org, data = { expectedProjectId: projectId }) => h.context.exports.getLocationQrPreparation({ auth, data });
    h.request = () => ({ auth: org, data: { manifest: h.manifest, manifestSha256: Pack.manifestDigest(h.manifest),
      confirmation: `INSTALL ${projectId}/${setId}`, privateBackupSaved: true } });
    h.install = request => h.context.exports.installLocationQrSet(request || h.request());
    h.game = () => plain([...h.store].filter(([key]) => !key.startsWith('locationQrSets/') && !key.startsWith('locationQrProvisioningEvents/')));
    return h;
  }
  for (const endpoint of ['getLocationQrPreparation', 'installLocationQrSet']) {
    test('QR provisioning: ' + endpoint + ' refuses anonymous callers and non-organizers before writes', async () => {
      for (const auth of [null, { uid: 'player', token: {} }, { uid: 'player', token: { organizer: 'true' } }]) {
        const h = fixture(), r = h.request(); r.auth = auth;
        if (endpoint === 'getLocationQrPreparation') r.data = { expectedProjectId: projectId };
        await assert.rejects(h.context.exports[endpoint](r)); assert.equal(h.writes.length, 0);
      }
    });
  }
  test('QR provisioning: descriptor reads exactly ten existing labels without credentials or mutation', async () => {
    const h = fixture(), r = await h.prep(); assert.equal(r.descriptor.projectId, projectId); assert.equal(r.descriptor.locations.length, 10);
    assert.equal(r.descriptor.locations[0].name, 'Lieu D01'); assert.equal(JSON.stringify(r).includes('DO-NOT-EXPOSE'), false);
    assert.equal(JSON.stringify(r).includes('L1_'), false); assert.equal(h.writes.length, 0);
  });
  test('QR provisioning: disabled, absent or wrong-project server authorization cannot be bypassed from the request', async () => {
    for (const setup of [h => h.store.delete(gatePath), h => { h.store.get(gatePath).enabled = false; }, h => { h.store.get(gatePath).projectId = 'other-project'; }]) {
      const h = fixture(); setup(h); await assert.rejects(h.prep(), e => e.code === 'failed-precondition');
      await assert.rejects(h.install(), e => e.code === 'failed-precondition'); assert.equal(h.writes.length, 0);
    }
  });
  test('QR provisioning: missing or malformed server project config refuses installation', async () => {
    for (const value of ['', 'not-json', '{}']) {
      const h = fixture(); h.context.process.env.FIREBASE_CONFIG = value;
      await assert.rejects(h.install(), e => e.code === 'failed-precondition'); assert.equal(h.writes.length, 0);
    }
  });
  test('QR provisioning: a descriptor request for a different project is rejected', async () => {
    const h = fixture(); await assert.rejects(h.prep(org, { expectedProjectId: 'other-project' })); assert.equal(h.writes.length, 0);
  });
  test('QR provisioning: explicit confirmation and saved-backup acknowledgement are mandatory', async () => {
    for (const patch of [{ confirmation: 'yes' }, { confirmation: `INSTALL other-project/${setId}` }, { privateBackupSaved: false }, { privateBackupSaved: 'true' }, { manifestSha256: '0'.repeat(64) }]) {
      const h = fixture(), r = h.request(); Object.assign(r.data, patch);
      await assert.rejects(h.install(r), e => e.code === 'invalid-argument'); assert.equal(h.writes.length, 0);
    }
  });
  test('QR provisioning: raw private pack, token fields or client overrides are rejected, never stored', async () => {
    for (const mutate of [(r,h) => { r.data.manifest = h.pack; }, (r,h) => { r.data.manifest.credentials[0].token = h.pack.entries[0].token; },
      r => { r.data.force = true; }, r => { r.data.projectId = projectId; }, r => { r.data.manifest.credentials[0].sha256 = [r.data.manifest.credentials[0].sha256]; }]) {
      const h = fixture(), r = h.request(); mutate(r,h);
      await assert.rejects(h.install(r), e => e.code === 'invalid-argument'); assert.equal(h.writes.length, 0);
    }
  });
  test('QR provisioning: foreign-project manifest cannot be installed even with locally correct confirmation', async () => {
    const h = fixture(), r = h.request(); r.data.manifest.projectId = 'other-project'; r.data.manifestSha256 = Pack.manifestDigest(r.data.manifest);
    await assert.rejects(h.install(r), e => e.code === 'failed-precondition'); assert.equal(h.writes.length, 0);
  });
  test('QR provisioning: real installation writes ten hashes, one private set and one audit record only', async () => {
    const h = fixture(), before = h.game(); const result = await h.install();
    assert.equal(result.ok, true); assert.equal(result.alreadyInstalled, false); assert.equal(result.sessionChanged, false);
    assert.equal(h.writes.length, 12); assert.deepEqual(h.game(), before);
    for (const credential of h.manifest.credentials) assert.deepEqual(plain(h.store.get(setPath + '/credentials/' + credential.locationId)), credential);
    const serialized = JSON.stringify({ result, writes: h.writes });
    for (const entry of h.pack.entries) assert.equal(serialized.includes(entry.token), false);
    assert.equal(h.store.get(setPath).installedBy, org.uid); assert.equal(h.store.get(eventPath).locationCount, 10);
    assert.equal(JSON.stringify(result).includes('sha256'), false);
  });
  test('QR provisioning: same actor retry after a lost response is entirely read-only', async () => {
    const h = fixture(); await h.install(); const before = plain([...h.store]); h.writes.length = 0;
    const result = await h.install(); assert.equal(result.alreadyInstalled, true); assert.equal(h.writes.length, 0); assert.deepEqual(plain([...h.store]), before);
  });
  test('QR provisioning: regenerated private keys never overwrite an already installed set id', async () => {
    const h = fixture(); await h.install(); const before = plain([...h.store]); h.writes.length = 0;
    h.manifest = Pack.toManifest(Pack.preparePack(h.pack.descriptor, setId));
    await assert.rejects(h.install(), e => e.code === 'already-exists'); assert.equal(h.writes.length, 0); assert.deepEqual(plain([...h.store]), before);
  });
  test('QR provisioning: another organizer cannot silently acknowledge or replace a previous installation', async () => {
    const h = fixture(); await h.install(); h.writes.length = 0; const r = h.request(); r.auth = { uid: 'other-org', token: { organizer: true } };
    await assert.rejects(h.install(r), e => e.code === 'already-exists'); assert.equal(h.writes.length, 0);
  });
  test('QR provisioning: revoked or partially edited sets cannot be reactivated by retrying installation', async () => {
    for (const mutate of [h => { h.store.get(setPath).enabled = false; }, h => { h.store.get(setPath + '/credentials/D02').enabled = false; },
      h => { h.store.get(setPath + '/credentials/D02').sha256 = '0'.repeat(64); }, h => h.store.delete(setPath + '/credentials/D02'),
      h => h.store.delete(eventPath)]) {
      const h = fixture(); await h.install(); mutate(h); h.writes.length = 0;
      await assert.rejects(h.install(), e => e.code === 'already-exists'); assert.equal(h.writes.length, 0);
    }
  });
  test('QR provisioning: orphan child credentials or old audit history prevent silent recreation', async () => {
    for (const orphan of [setPath + '/credentials/D02', eventPath]) {
      const h = fixture(); h.store.set(orphan, { keep: true });
      await assert.rejects(h.install(), e => e.code === 'already-exists'); assert.equal(h.writes.length, 0); assert.deepEqual(h.store.get(orphan), { keep: true });
    }
  });
  test('QR provisioning: catalogue changes between preparation and confirmation abort without writes', async () => {
    for (const change of [h => { h.store.get('locations/D02').name = 'Renamed'; }, h => { h.store.get('locations/D02').enabled = false; },
      h => h.store.delete('locations/D10'), h => h.store.set('locations/D11', { name: 'Unexpected', enabled: true })]) {
      const h = fixture(); change(h); await assert.rejects(h.install(), e => e.code === 'failed-precondition'); assert.equal(h.writes.length, 0);
    }
  });
  test('QR provisioning: no overwrite after catalogue drift even for an exact retry', async () => {
    const h = fixture(); await h.install(); h.store.get('locations/D03').name = 'Renamed'; h.writes.length = 0;
    await assert.rejects(h.install(), e => e.code === 'failed-precondition'); assert.equal(h.writes.length, 0);
  });
  test('QR provisioning: all transaction reads precede writes; exception before commit leaves no partial set', async () => {
    const h = fixture(), run = h.db.runTransaction;
    h.db.runTransaction = fn => run(async tx => {
      let wrote = false, count = 0; const wrapped = { ...tx, get(ref) { assert.equal(wrote, false); return tx.get(ref); } };
      wrapped.set = (...args) => { wrote = true; if (++count === 5) throw new Error('SIMULATED_TRANSACTION_FAILURE'); return tx.set(...args); };
      return fn(wrapped);
    });
    await assert.rejects(h.install()); assert.equal(h.writes.length, 0); assert.equal(h.store.has(setPath), false);
    h.db.runTransaction = run; const result = await h.install(); assert.equal(result.alreadyInstalled, false);
  });
  test('QR provisioning: generated-and-installed proof is accepted by the actual lot08a choice endpoint', async () => {
    const h = fixture(); await h.install();
    h.store.set('sessions/untouched', { status: 'RUNNING', participationMode: 'EXPLICIT_V1', participationSchemaVersion: 1,
      locationQrMode: 'OPAQUE_V1', locationQrSetId: setId });
    h.store.set('sessions/untouched/players/a', { uid: 'phone', agencyId: 'SIS', agentCode: '007',
      participation: P.transitionParticipation(P.createParticipation(1), 'JOIN', 2),
      completedMissionIds: ['M01'], activeMissionIds: ['M05'], missionRoute08: ['M01','M05'], missions: { M01: { status: 'COMPLETE' }, M05: { status: 'ACTIVE', progressIndex: 0 } } });
    h.writes.length = 0;
    const entry = h.pack.entries.find(e => e.locationId === 'D02');
    const req = { auth: { uid: 'phone', token: {} }, data: { sessionId: 'untouched', playerId: 'a', locationId: 'D02', locationToken: entry.token } };
    const choices = await h.context.exports.getScanMissionChoices(req);
    assert.ok(choices.choices.some(c => c.missionId === 'M05')); assert.equal(h.writes.length, 0);
    delete req.data.locationToken; await assert.rejects(h.context.exports.getScanMissionChoices(req), e => e.code === 'permission-denied'); assert.equal(h.writes.length, 0);
  });
}
