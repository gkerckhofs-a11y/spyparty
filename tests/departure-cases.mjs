import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('../functions/lib/participation.js');

// Runs through the actual registered handlers. Firebase is a local double.
export function registerDepartureCases({ test, assert, load, plain }) {
  const sessionId = 'departure-test';
  const root = 'sessions/' + sessionId;
  const path = id => root + '/players/' + id;
  const orgAuth = { uid: 'organizer', token: { organizer: true } };
  const fail = code => error => error.code === code;
  const request = (playerId = 'b', uid = 'phone-b', expectedRevision = 1) => ({
    auth: { uid, token: {} }, data: { sessionId, playerId, expectedRevision, confirm: true }
  });
  function fixture() {
    const initial = {
      'runtime/active': { sessionId, status: 'READY' },
      [root]: { sessionId, status: 'READY', participationMode: 'EXPLICIT_V1', participationSchemaVersion: 1,
        registrationRevision: 2, activeParticipantCount: 2, participantCapacity: 120,
        activeDistribution: { SIS: 2, CIA: 0, KGB: 0, SDECE: 0 } }
    };
    for (const agency of ['SIS', 'CIA', 'KGB', 'SDECE']) {
      initial[root + '/agencyMissions/M02-' + agency] = { missionId: 'M02', agencyId: agency,
        status: 'ACTIVE', pointsAwarded: 0, completedCount: 0, totalAgents: 2 };
      initial[root + '/scores/' + agency] = { agencyId: agency, score: 50, personalPoints: 50, agencyBonus: 0 };
      initial[root + '/agencyMissions/M10-' + agency] = { missionId: 'M10', agencyId: agency, status: 'LOCKED' };
    }
    for (const id of ['a', 'b']) {
      initial['agents/' + id] = { agencyId: 'SIS', agentCode: id === 'a' ? '007' : '008', qrToken: 'token-' + id };
      initial[path(id)] = { agentKey: id, agencyId: 'SIS', agentCode: id === 'a' ? '007' : '008', qrToken: 'token-' + id,
        uid: 'phone-' + id, claimedAt: 'original-date', score: 321, acquiredIntel: [{ value: 'keep' }],
        participation: P.transitionParticipation(P.createParticipation(1), 'JOIN', 2),
        completedMissionIds: id === 'a' ? ['M01'] : [], activeMissionIds: id === 'a' ? ['M05'] : ['M01'],
        missions: { M01: { status: id === 'a' ? 'COMPLETE' : 'ACTIVE', contacts: ['prior-contact'] },
          M05: { status: id === 'a' ? 'ACTIVE' : 'LOCKED', progressIndex: 1, startedGameElapsedMs: 500 } } };
    }
    const h = load(initial); h.stub('refreshMissionConfig', async () => {});
    return h;
  }
  async function started() { const h = fixture(); await h.context.exports.startSession({ auth: orgAuth, data: {} }); h.writes.length = 0; return h; }
  const leave = h => h.context.exports.leaveSession(request());
  const remove = h => h.context.exports.removeParticipant({ ...request(), auth: orgAuth });
  const preserved = p => { const { participation, uid, terminalRevokedAt, ...rest } = plain(p); return rest; };
  const logs = h => [...h.store].filter(([key]) => key.startsWith(root + '/participationEvents/'));

  for (const endpoint of ['leaveSession', 'removeParticipant', 'getParticipationRoster']) {
    test('departure: ' + endpoint + ' rejects unauthenticated callers without writes', async () => {
      const h = await started(); await assert.rejects(h.context.exports[endpoint]({ data: request().data }), fail('unauthenticated'));
      assert.equal(h.writes.length, 0);
    });
  }
  for (const endpoint of ['removeParticipant', 'getParticipationRoster']) {
    test('departure: ' + endpoint + ' requires the organizer claim', async () => {
      const h = await started(); await assert.rejects(h.context.exports[endpoint](request()), fail('permission-denied'));
      assert.equal(h.writes.length, 0);
    });
  }
  test('departure: leave cannot target somebody else', async () => {
    const h = await started(); await assert.rejects(h.context.exports.leaveSession(request('a')), fail('permission-denied'));
    assert.equal(h.writes.length, 0);
  });
  test('departure: missing confirmation or stale revision is refused', async () => {
    for (const data of [{ confirm: false }, { expectedRevision: 0 }, { expectedRevision: '1' }]) {
      const h = await started(); const r = request(); Object.assign(r.data, data);
      await assert.rejects(h.context.exports.leaveSession(r)); assert.equal(h.writes.length, 0);
    }
  });
  for (const [label, invoke, expected] of [['leave', leave, 'LEFT'], ['removal', remove, 'REMOVED']]) {
    test('departure: ' + label + ' preserves dossier and history and adjusts real headcount once', async () => {
      const h = await started(); const before = preserved(h.store.get(path('b'))); const peer = plain(h.store.get(path('a')));
      const result = await invoke(h); const after = h.store.get(path('b'));
      assert.equal(result.status, expected); assert.equal(after.participation.status, expected);
      assert.equal(after.participation.firstJoinedAtMs, 2); assert.equal(after.uid, null);
      assert.deepEqual(preserved(after), before); assert.deepEqual(plain(h.store.get(path('a'))), peer);
      assert.equal(h.store.get(root).activeParticipantCount, 1); assert.equal(h.store.get(root).activeDistribution.SIS, 1);
      assert.equal(h.store.get(root).registrationRevision, 3); assert.equal(logs(h).length, 1);
      assert.equal(h.store.get(root + '/agencyMissions/M02-SIS').status, 'COMPLETE');
      assert.equal(h.store.get(root + '/scores/SIS').score, 150);
      assert.equal(h.store.get(root + '/scores/CIA').score, 50);
      assert.equal(result.reconciliationPending, false);
      h.writes.length = 0; const retry = await invoke(h);
      assert.equal(retry.alreadyApplied, true); assert.equal(h.writes.length, 0); assert.equal(logs(h).length, 1);
    });
  }
  test('departure: another UID cannot acknowledge a consumed departure', async () => {
    const h = await started(); await leave(h); h.writes.length = 0;
    await assert.rejects(h.context.exports.leaveSession(request('b', 'stranger'))); assert.equal(h.writes.length, 0);
  });
  test('departure: removing a never-joined prepared card does not subtract an active person', async () => {
    const h = await started(); h.store.set(path('absent'), { agencyId: 'SIS', agentCode: '009', uid: null, score: 0, participation: P.createParticipation(1) });
    const result = await h.context.exports.removeParticipant({ auth: orgAuth, data: { sessionId, playerId: 'absent', expectedRevision: 0, confirm: true } });
    assert.equal(result.status, 'REMOVED'); assert.equal(h.store.get(root).activeParticipantCount, 2);
    assert.equal(h.store.get(path('absent')).participation.firstJoinedAtMs, null);
  });
  test('departure: recorded leave is not a terminal reset or an implicit reinstatement', async () => {
    const h = await started(); await leave(h); h.writes.length = 0;
    await assert.rejects(h.context.exports.claimAgent({ auth: request().auth, data: { token: 'token-b' } }), fail('failed-precondition'));
    assert.equal(h.writes.length, 0);
  });
  test('departure: counters come from explicit roster, not forged or stale numbers', async () => {
    const h = await started(); h.store.get(root).activeParticipantCount = 999;
    const r = request(); r.data.activeParticipantCount = 0; r.data.score = -1000; r.data.uid = 'phone-a';
    await h.context.exports.leaveSession(r); assert.equal(h.store.get(root).activeParticipantCount, 1);
    assert.equal(h.store.get(path('b')).score, 321);
  });
  test('departure: pause records departure but Full Cell reconciles at actual resume', async () => {
    const h = await started(); await h.context.exports.pauseSession({ auth: orgAuth, data: {} });
    const before = plain(h.store.get(root + '/scores/SIS')); await leave(h);
    assert.equal(h.store.get(root).status, 'PAUSED'); assert.deepEqual(plain(h.store.get(root + '/scores/SIS')), before);
    const result = await h.context.exports.resumeSession({ auth: orgAuth, data: {} });
    assert.deepEqual(plain(result.fullCellPending), []); assert.equal(h.store.get(root).status, 'RUNNING');
    assert.equal(h.store.get(root + '/agencyMissions/M02-SIS').status, 'COMPLETE'); assert.equal(h.store.get(root + '/scores/SIS').score, 150);
  });
  test('departure: failed Full Cell synchronization does not disguise an already committed departure', async () => {
    const h = await started(); h.stub('syncFullCellForAgency', async () => { throw new Error('simulated failure'); });
    const result = await leave(h); assert.equal(result.ok, true); assert.equal(result.reconciliationPending, true);
    assert.equal(h.store.get(path('b')).participation.status, 'LEFT'); assert.equal(logs(h).length, 1);
  });
  for (const mode of ['FINISHED', 'ARCHIVED', 'LEGACY']) test('departure: no changes for ' + mode, async () => {
    const h = await started();
    if (mode === 'FINISHED') h.store.get(root).status = 'FINISHED';
    if (mode === 'ARCHIVED') h.store.set('runtime/active', { sessionId: 'other' });
    if (mode === 'LEGACY') delete h.store.get(root).participationMode;
    await assert.rejects(leave(h), fail('failed-precondition')); assert.equal(h.writes.length, 0);
  });
  test('departure: malformed roster cannot partially detach a player', async () => {
    const h = await started(); delete h.store.get(path('a')).participation;
    await assert.rejects(leave(h), fail('failed-precondition')); assert.equal(h.writes.length, 0);
    assert.equal(h.store.get(path('b')).uid, 'phone-b');
  });
  test('departure: organizer list exposes statuses and revisions, not tokens or secrets', async () => {
    const h = await started(); const result = await h.context.exports.getParticipationRoster({ auth: orgAuth, data: { sessionId } });
    assert.equal(result.activeCount, 2); assert.equal(result.players.length, 2); assert.equal(h.writes.length, 0);
    for (const p of result.players) assert.deepEqual(Object.keys(p).sort(), ['agencyId', 'agentCode', 'playerId', 'revision', 'status']);
  });
  const actions = ['syncMyRendezvousGate09', 'expirePersonalTimedMission', 'expireRendezvous', 'expireTriangulation',
    'expireFlashTransmission', 'releaseMyAgent', 'acceptMission', 'abandonMission', 'submitFamilyContact',
    'requestForeignContact', 'confirmForeignContact', 'scanLocation', 'submitMissionAnswer', 'submitInfiltration',
    'markNotificationsRead', 'submitIntelMission', 'submitCheckmate'];
  for (const endpoint of actions) test('departure: subsequent ' + endpoint + ' is blocked before any write', async () => {
    const h = await started(); await leave(h); h.writes.length = 0;
    await assert.rejects(h.context.exports[endpoint]({ ...request(), data: { ...request().data,
      missionId: 'M05', locationId: 'D02', targetCode: '007', contactId: 'contact', answer: 'x', targetToken: 'token-a' } }),
      error => ['permission-denied', 'failed-precondition'].includes(error.code));
    assert.equal(h.writes.length, 0);
  });
  test('departure: restoring a UID alone cannot authorize the departed participant', async () => {
    const h = await started(); await leave(h); h.store.get(path('b')).uid = 'phone-b'; h.writes.length = 0;
    await assert.rejects(h.context.exports.scanLocation({ ...request(), data: { ...request().data, locationId: 'D02' } }), fail('failed-precondition'));
    assert.equal(h.writes.length, 0);
  });
  test('departure: route lookup with an old QR cannot bypass participation and ownership', async () => {
    const h = await started(); await leave(h); h.writes.length = 0;
    await assert.rejects(h.context.exports.getMyMissionRoute08({ auth: request().auth, data: { token: 'token-b' } }));
    assert.equal(h.writes.length, 0);
  });
  test('departure: a delayed personal reward cannot add points to a departed dossier', async () => {
    const h = await started(); await leave(h); h.writes.length = 0;
    await assert.rejects(h.h.completePersonalMission(sessionId, 'b', 'M01'), fail('failed-precondition'));
    assert.equal(h.writes.length, 0); assert.equal(h.store.get(path('b')).score, 321);
  });
  test('departure: all reads occur before the first write in each transaction', async () => {
    const h = await started(); const original = h.db.runTransaction;
    h.db.runTransaction = fn => original(async tx => {
      let wrote = false; const wrapped = { ...tx, get(ref) { assert.equal(wrote, false); return tx.get(ref); } };
      for (const method of ['set', 'update', 'delete']) wrapped[method] = (...args) => { wrote = true; return tx[method](...args); };
      return fn(wrapped);
    });
    await leave(h);
  });
}
