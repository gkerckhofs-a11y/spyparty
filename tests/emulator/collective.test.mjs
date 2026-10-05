import test, { before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, collection, getDoc, getDocs, query, where } from 'firebase/firestore';

const projectId = 'demo-spy-release-ci';
if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' || process.env.GCLOUD_PROJECT !== projectId) throw new Error('Local demo emulator only; no production fallback.');
const requireBackend = createRequire(new URL('../../functions/index.js', import.meta.url));
const { initializeApp, deleteApp } = requireBackend('firebase-admin/app');
const { getFirestore, Timestamp, FieldValue } = requireBackend('firebase-admin/firestore');
const P = requireBackend('./lib/participation');
const source = fs.readFileSync(new URL('../../functions/index.js', import.meta.url), 'utf8');
const sid = 'collective-integration', root = `sessions/${sid}`;
let env, app, db, backend;
const active = () => P.transitionParticipation(P.createParticipation(1), 'JOIN', 2);

// Execute the repository's actual backend in the same JS realm as the Admin
// SDK. Only Cloud Functions registration and Firebase Auth are replaced.
// Transaction/query/write behavior comes from the real local Firestore service.
function loadActualBackend() {
  const register = (...args) => args.at(-1);
  class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
  const admin = { initializeApp() {}, firestore: Object.assign(() => db, { Timestamp, FieldValue }),
    auth() { throw new Error('Firebase Auth is not part of these isolated integration tests.'); } };
  const mockedRequire = name => {
    if (name.startsWith('./lib/')) return requireBackend(name);
    if (name === 'firebase-admin') return admin;
    if (name === 'crypto' || name === 'node:crypto') return requireBackend(name);
    if (name === 'firebase-functions/v2/https') return { onCall: register, HttpsError };
    if (name === 'firebase-functions/v2/firestore') return { onDocumentWritten: register, onDocumentCreated: register };
    throw new Error('Unexpected backend dependency: ' + name);
  };
  const module = { exports: {} };
  return new Function('require', 'module', 'exports', source + '\nreturn { endpoints: exports, activateFlashTransmissionForAgency, syncFullCellForAgency, syncRendezvousGate09, syncAgencyCollectiveChain };')(mockedRequire, module, module.exports);
}
before(async () => {
  env = await initializeTestEnvironment({ projectId, firestore: { host: '127.0.0.1', port: 8080,
    rules: fs.readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8') } });
  app = initializeApp({ projectId }, 'collective-tests'); db = getFirestore(app); backend = loadActualBackend();
});
after(async () => { await db?.terminate(); if (app) await deleteApp(app); await env?.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  const batch = db.batch();
  batch.set(db.doc(root), { status: 'RUNNING', startedAt: Timestamp.now(), participationMode: 'EXPLICIT_V1', participationSchemaVersion: 1,
    registrationOpen: true, registrationRevision: 1, participantCapacity: 120, activeParticipantCount: 8,
    activeDistribution: { SIS: 8, CIA: 0, KGB: 0, SDECE: 0 } });
  batch.set(db.doc('runtime/active'), { sessionId: sid, status: 'RUNNING' });
  for (const mid of ['M02', 'M10', 'M15', 'M11', 'M12']) batch.set(db.doc(root + '/agencyMissions/' + mid + '-SIS'), {
    agencyId: 'SIS', missionId: mid, status: ['M11', 'M12'].includes(mid) ? 'LOCKED' : 'COMPLETE', pointsAwarded: 100,
    progressValue: '8/8', completedCount: 8, totalAgents: 8 });
  batch.set(db.doc(root + '/scores/SIS'), { agencyId: 'SIS', score: 500, personalPoints: 100, agencyBonus: 400 });
  for (let i = 1; i <= 8; i++) {
    const id = 'p' + i;
    const p = { agencyId: 'SIS', agentCode: String(i).padStart(3, '0'), agentKey: id, qrToken: 'TestToken-' + id,
      uid: 'phone-' + id, participation: active(), missions: { M01: { status: 'COMPLETE', contacts: [] } }, completedMissionIds: ['M01'] };
    batch.set(db.doc(root + '/players/' + id), p);
    batch.set(db.doc('agents/' + id), { agencyId: 'SIS', agentCode: p.agentCode, qrToken: p.qrToken, enabled: true });
    batch.set(db.doc('locations/D0' + i), { enabled: true, name: 'Synthetic location ' + i });
  }
  await batch.commit();
});
const activate = () => backend.activateFlashTransmissionForAgency(sid, 'SIS');
const read = async suffix => (await db.doc(root + '/' + suffix).get()).data();

test('Firestore integration: six concurrent actual M11 activations create exactly one exchange and event', { timeout: 60000 }, async () => {
  const results = await Promise.all(Array.from({ length: 6 }, activate));
  assert.equal(results.filter(r => r.activated).length, 1); assert.equal(results.filter(r => r.alreadyActive).length, 5);
  const state = await read('agencyMissions/M11-SIS'), secret = await read('admin/flashM11_SIS');
  assert.equal(state.status, 'ACTIVE'); assert.equal(Object.keys(state.assignments).length, 8); assert.equal(secret.participantIds.length, 8);
  assert.equal(Object.keys(secret.ownCodesByPlayer).length, 8);
  assert.equal((await db.collection(root + '/events').where('type', '==', 'FLASH_EXCHANGE_ACTIVATED').get()).size, 1);
  for (const id of secret.participantIds) assert.equal((await read('players/' + id)).flashM11.locationId, state.assignments[id].locationId);
  await Promise.all(Array.from({ length: 4 }, activate));
  assert.deepEqual(await read('admin/flashM11_SIS'), secret); assert.deepEqual(await read('agencyMissions/M11-SIS'), state);
});

test('Firestore integration: a real late claim never reopens or repays completed collective missions', { timeout: 60000 }, async () => {
  await db.doc(root + '/agencyMissions/M11-SIS').update({ status: 'COMPLETE' });
  await db.doc(root + '/agencyMissions/M12-SIS').update({ status: 'COMPLETE', finalMode: 'LETTERS_V1', pointsAwarded: 300 });
  const before = (await db.collection(root + '/agencyMissions').get()).docs.map(d => [d.id, d.data()]);
  const score = await read('scores/SIS');
  const late = { agencyId: 'SIS', agentCode: '009', agentKey: 'late', qrToken: 'TestToken-late', enabled: true, uid: null,
    participation: P.createParticipation(1), missions: { M01: { status: 'LOCKED', contacts: [] } }, completedMissionIds: [] };
  await db.doc('agents/late').set({ agencyId: 'SIS', agentCode: '009', qrToken: late.qrToken, enabled: true });
  await db.doc(root + '/players/late').set(late);
  await backend.endpoints.claimAgent({ auth: { uid: 'late-phone' }, data: { token: 'TestToken-late' } });
  assert.equal((await read('players/late')).participation.status, 'ACTIVE');
  await Promise.all(Array.from({ length: 4 }, async () => {
    await backend.syncFullCellForAgency(sid, 'SIS'); await backend.syncRendezvousGate09(sid, 'SIS'); await backend.syncAgencyCollectiveChain(sid, 'SIS');
  }));
  assert.deepEqual((await db.collection(root + '/agencyMissions').get()).docs.map(d => [d.id, d.data()]), before);
  assert.deepEqual(await read('scores/SIS'), score);
});

test('Firestore integration: actual access endpoint and browser rules agree on ownership and recovery', async () => {
  const client = uid => env.authenticatedContext(uid).firestore();
  const request = uid => ({ auth: { uid }, data: { sessionId: sid, playerId: 'p1' } });
  await assertFails(getDoc(doc(client('phone-p1'), root + '/agencyMissions/M11-SIS')));
  const grant = await backend.endpoints.prepareAgencyMissionAccess(request('phone-p1'));
  assert.equal(grant.agencyId, 'SIS');
  assert.equal((await assertSucceeds(getDocs(query(collection(client('phone-p1'), root + '/agencyMissions'), where('agencyId', '==', 'SIS'))))).size, 5);
  await db.doc(root + '/agencyMissions/M11-CIA').set({ agencyId: 'CIA', status: 'ACTIVE', marker: 'synthetic adversary state' });
  await assertFails(getDoc(doc(client('phone-p1'), root + '/agencyMissions/M11-CIA')));
  await db.doc(root + '/players/p1').update({ uid: 'replacement' });
  await assertFails(getDoc(doc(client('phone-p1'), root + '/agencyMissions/M11-SIS')));
  await assert.rejects(backend.endpoints.prepareAgencyMissionAccess(request('phone-p1')));
  await backend.endpoints.prepareAgencyMissionAccess(request('replacement'));
  await assertSucceeds(getDoc(doc(client('replacement'), root + '/agencyMissions/M11-SIS')));
  await db.doc(root + '/players/p1').update({ participation: P.transitionParticipation(active(), 'LEAVE', 3) });
  await assertFails(getDoc(doc(client('replacement'), root + '/agencyMissions/M11-SIS')));
});

test('Firestore integration: stopping the session prevents all new gate transitions and M11 activation', async () => {
  await db.doc(root).update({ status: 'PAUSED' }); await db.doc('runtime/active').update({ status: 'PAUSED' });
  await db.doc(root + '/agencyMissions/M10-SIS').update({ status: 'LOCKED' });
  const before = (await db.collection(root + '/agencyMissions').get()).docs.map(d => [d.id, d.data()]);
  await backend.syncRendezvousGate09(sid, 'SIS'); await backend.syncAgencyCollectiveChain(sid, 'SIS');
  assert.equal((await activate()).activated, false);
  assert.deepEqual((await db.collection(root + '/agencyMissions').get()).docs.map(d => [d.id, d.data()]), before);
  assert.equal((await db.doc(root + '/admin/flashM11_SIS').get()).exists, false);
});
