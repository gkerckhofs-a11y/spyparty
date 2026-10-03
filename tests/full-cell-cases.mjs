import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('../functions/lib/participation.js');
const F = require('../functions/lib/full-cell.js');

// Registered by runtime.test.mjs: these call the ACTUAL startSession handler,
// Full Cell dispatcher and player trigger, using the existing local Firestore.
export function registerFullCellCases({ test, assert, load, plain }) {
  const agencies = ['SIS', 'CIA', 'KGB', 'SDECE'];
  const root = 'sessions/full-cell-test';
  const sessionId = 'full-cell-test';
  const playerPath = id => root + '/players/' + id;
  const m02Path = agency => root + '/agencyMissions/M02-' + agency;
  const scorePath = agency => root + '/scores/' + agency;
  const org = { auth: { uid: 'organizer', token: { organizer: true } }, data: {} };
  const row = (id, agency = 'SIS', active = true, complete = false) => ({
    agencyId: agency, agentCode: id, uid: 'phone-' + id, score: 40,
    participation: active ? P.transitionParticipation(P.createParticipation(1), 'JOIN', 2) : P.createParticipation(1),
    completedMissionIds: complete ? ['M01'] : [],
    activeMissionIds: [complete ? 'M05' : 'M01'],
    missions: { M01: { status: complete ? 'COMPLETE' : 'ACTIVE', contacts: [] } },
    acquiredIntel: [{ value: 'preserved' }]
  });
  function fixture(players = { a: row('a'), b: row('b') }) {
    const initial = {
      'runtime/active': { sessionId, status: 'READY' },
      [root]: { sessionId, status: 'READY', participationMode: 'EXPLICIT_V1', participationSchemaVersion: 1,
        participantCapacity: 120, registrationRevision: 2, activeParticipantCount: 2 }
    };
    for (const agency of agencies) {
      initial[m02Path(agency)] = { missionId: 'M02', agencyId: agency, status: 'ACTIVE', pointsAwarded: 0,
        progressValue: '0/99', totalAgents: 99, completedCount: 0 };
      initial[scorePath(agency)] = { agencyId: agency, score: 50, personalPoints: 50, agencyBonus: 0, extra: 'keep' };
      initial[root + '/agencyMissions/M10-' + agency] = { missionId: 'M10', agencyId: agency, status: 'LOCKED' };
    }
    for (const [id, data] of Object.entries(players)) initial[playerPath(id)] = data;
    return load(initial);
  }
  const start = h => h.context.exports.startSession(org);
  const sync = (h, agency = 'SIS') => h.h.syncFullCellForAgency(sessionId, agency);
  const get = (h, id) => h.store.get(playerPath(id));
  const complete = (h, id) => { get(h, id).missions.M01.status = 'COMPLETE'; get(h, id).completedMissionIds = ['M01']; };
  const depart = (h, id, command) => { get(h, id).participation = P.transitionParticipation(get(h, id).participation, command, 3); };
  const snap = data => ({ exists: Boolean(data), data: () => data });
  const trigger = (h, before, after, id = 'b') => h.context.exports.syncRendezvousGateOnPlayer09({
    params: { sessionId, playerId: id }, data: { before: snap(before), after: snap(after) }
  });
  const fail = error => error.code === 'failed-precondition';

  test('Full Cell explicit: top depart freezes only registered players, independently of UID', async () => {
    const a = row('a'); a.uid = null;
    const h = fixture({ a, b: row('b'), absent: row('absent', 'SIS', false) });
    await start(h);
    const m = h.store.get(m02Path('SIS'));
    assert.deepEqual(plain(m.rosterPlayerIds), ['a', 'b']); assert.equal(m.totalAgents, 2);
    assert.equal(m.rosterPending, false); assert.equal(m.rosterVersion, 1);
    assert.equal(h.store.get(root).status, 'RUNNING');
  });
  test('Full Cell explicit: 35 prepared / 32 registered excludes the three absent cards', async () => {
    const players = {};
    for (const agency of agencies) for (let i = 0; i < 8; i++) players[agency + i] = row(agency + i, agency, true, true);
    for (const agency of agencies.slice(0, 3)) players['absent-' + agency] = row('absent-' + agency, agency, false);
    const h = fixture(players); await start(h);
    for (const agency of agencies) {
      const r = await sync(h, agency); assert.equal(r.total, 8); assert.equal(r.completedCount, 8); assert.equal(r.complete, true);
    }
  });
  test('Full Cell explicit: no reward or roster freeze before top depart', async () => {
    const h = fixture({ a: row('a', 'SIS', true, true) });
    const r = await sync(h); assert.equal(r.ignored, true); assert.equal(h.writes.length, 0);
  });
  test('Full Cell explicit: repeat start does not grow or reinitialize the frozen roster', async () => {
    const h = fixture(); await start(h); h.store.set(playerPath('late'), row('late')); h.writes.length = 0;
    await start(h); assert.equal(h.writes.length, 0);
    assert.deepEqual(plain(h.store.get(m02Path('SIS')).rosterPlayerIds), ['a', 'b']);
  });
  test('Full Cell explicit: a late participant never adds an obligation to the started operation', async () => {
    const h = fixture(); await start(h); h.store.set(playerPath('late'), row('late'));
    complete(h, 'a'); complete(h, 'b'); const r = await sync(h);
    assert.equal(r.complete, true); assert.equal(r.total, 2); assert.equal(get(h, 'late').missions.M01.status, 'ACTIVE');
  });
  for (const command of ['LEAVE', 'REMOVE']) test('Full Cell explicit: ' + command + ' removes the remaining obligation without erasing the player', async () => {
    const h = fixture(); await start(h); complete(h, 'a'); const before = plain(get(h, 'b'));
    depart(h, 'b', command); const r = await sync(h);
    assert.equal(r.total, 1); assert.equal(r.completedCount, 1); assert.equal(r.complete, true);
    const after = plain(get(h, 'b')); delete before.participation; delete after.participation; assert.deepEqual(after, before);
    assert.ok(h.store.has(playerPath('b')));
  });
  test('Full Cell explicit: an already validated participant remains in validation history after departure', async () => {
    const h = fixture(); await start(h); complete(h, 'a'); await sync(h); depart(h, 'a', 'LEAVE'); await sync(h);
    const m = h.store.get(m02Path('SIS')); assert.deepEqual(plain(m.validatedPlayerIds), ['a']);
    assert.equal(m.totalAgents, 1); assert.equal(m.completedCount, 0); assert.equal(m.status, 'ACTIVE');
  });
  test('Full Cell explicit: empty agency receives no free reward', async () => {
    const h = fixture(); await start(h); const r = await sync(h, 'KGB');
    assert.equal(r.total, 0); assert.equal(r.complete, false); assert.equal(h.store.get(scorePath('KGB')).score, 50);
  });
  test('Full Cell explicit: departure of all required agents does not produce an automatic success', async () => {
    const h = fixture(); await start(h); depart(h, 'a', 'LEAVE'); depart(h, 'b', 'REMOVE');
    const r = await sync(h); assert.equal(r.total, 0); assert.equal(r.complete, false);
    assert.equal(h.store.get(m02Path('SIS')).progressValue, '0/0'); assert.equal(h.store.get(scorePath('SIS')).score, 50);
  });
  test('Full Cell explicit: initially empty agency waits then freezes its first nonempty group', async () => {
    const h = fixture(); await start(h); h.store.set(playerPath('k'), row('k', 'KGB')); await sync(h, 'KGB');
    h.store.set(playerPath('later'), row('later', 'KGB')); complete(h, 'k');
    const r = await sync(h, 'KGB'); assert.equal(r.total, 1); assert.equal(r.complete, true);
    assert.deepEqual(plain(h.store.get(m02Path('KGB')).rosterPlayerIds), ['k']);
  });
  test('Full Cell explicit: completion score receipt and event are issued once, personal scores unchanged', async () => {
    const h = fixture(); await start(h); complete(h, 'a'); complete(h, 'b');
    const before = plain([...h.store].filter(([p]) => p.includes('/players/')));
    const first = await sync(h); h.writes.length = 0; const second = await sync(h);
    assert.equal(first.awarded, true); assert.equal(second.awarded, false); assert.equal(h.writes.length, 0);
    assert.equal(h.store.get(scorePath('SIS')).score, 150); assert.equal(h.store.get(scorePath('SIS')).agencyBonus, 100);
    assert.equal(h.store.get(scorePath('SIS')).personalPoints, 50); assert.equal(h.store.get(scorePath('SIS')).extra, 'keep');
    assert.deepEqual(plain([...h.store].filter(([p]) => p.includes('/players/'))), before);
    assert.equal([...h.store.keys()].filter(p => p.includes('/agencyAwards/')).length, 1);
    assert.equal([...h.store.keys()].filter(p => p.includes('/events/FULL_CELL_V1__')).length, 1);
  });
  test('Full Cell explicit: a completed operation stays immutable after arrivals or departures', async () => {
    const h = fixture(); await start(h); complete(h, 'a'); complete(h, 'b'); await sync(h);
    const before = plain(h.store.get(m02Path('SIS')));
    h.store.set(playerPath('late'), row('late')); depart(h, 'a', 'LEAVE'); h.writes.length = 0; await sync(h);
    assert.deepEqual(plain(h.store.get(m02Path('SIS'))), before); assert.equal(h.writes.length, 0);
  });
  test('Full Cell explicit: a saved receipt prevents a second award after accidental mission-state reset', async () => {
    const h = fixture(); await start(h); complete(h, 'a'); complete(h, 'b'); await sync(h);
    Object.assign(h.store.get(m02Path('SIS')), { status: 'ACTIVE', pointsAwarded: 0 }); h.writes.length = 0;
    await assert.rejects(sync(h), fail); assert.equal(h.writes.length, 0); assert.equal(h.store.get(scorePath('SIS')).score, 150);
  });
  test('Full Cell explicit: repeated partial synchronization is read-only', async () => {
    const h = fixture(); await start(h); complete(h, 'a'); await sync(h); h.writes.length = 0; await sync(h);
    assert.equal(h.writes.length, 0); assert.equal(h.store.get(m02Path('SIS')).progressValue, '1/2');
  });
  test('Full Cell explicit: UID replacement or release does not change the cohort or denominator', async () => {
    const h = fixture(); await start(h); const before = plain(h.store.get(m02Path('SIS')));
    get(h, 'a').uid = null; get(h, 'b').uid = 'replacement'; await sync(h);
    assert.deepEqual(plain(h.store.get(m02Path('SIS'))), before);
    assert.equal(F.shouldSyncPlayer(row('a'), { ...row('a'), uid: null }), false);
  });
  for (const status of ['PAUSED', 'FINISHED']) test('Full Cell explicit: no award or mutation in ' + status, async () => {
    const h = fixture(); await start(h); complete(h, 'a'); complete(h, 'b'); h.store.get(root).status = status; h.writes.length = 0;
    const r = await sync(h); assert.equal(r.ignored, true); assert.equal(h.writes.length, 0);
  });
  test('Full Cell explicit: stale events cannot mutate an archived session', async () => {
    const h = fixture(); await start(h); h.store.get('runtime/active').sessionId = 'different'; h.writes.length = 0;
    const r = await sync(h); assert.equal(r.ignored, true); assert.equal(h.writes.length, 0);
  });
  test('Full Cell explicit: old or malformed participation aborts the start without partial writes', async () => {
    const h = fixture(); delete get(h, 'a').participation;
    await assert.rejects(start(h), fail); assert.equal(h.writes.length, 0); assert.equal(h.store.get(root).status, 'READY');
  });
  test('Full Cell explicit: a missing cohort document fails closed instead of granting a bonus', async () => {
    const h = fixture(); await start(h); complete(h, 'a'); h.store.delete(playerPath('b')); h.writes.length = 0;
    await assert.rejects(sync(h), fail); assert.equal(h.writes.length, 0);
  });
  test('Full Cell explicit: invalid reward and invalid score never partially complete a mission', async () => {
    for (const corrupt of ['reward', 'score']) {
      const h = fixture(); await start(h); complete(h, 'a'); complete(h, 'b'); h.writes.length = 0;
      if (corrupt === 'reward') h.h.MISSION.M02.pointsAgency = NaN;
      else h.store.get(scorePath('SIS')).score = 'not a score';
      await assert.rejects(sync(h), fail); assert.equal(h.writes.length, 0); assert.equal(h.store.get(m02Path('SIS')).status, 'ACTIVE');
    }
  });
  test('Full Cell explicit: disabled mission leaves progress and score unchanged', async () => {
    const h = fixture(); await start(h); h.h.MISSION.M02.enabled = false; h.writes.length = 0;
    assert.equal(await sync(h), null); assert.equal(h.writes.length, 0);
  });
  test('Full Cell explicit: player trigger reconciles a recorded departure using current documents', async () => {
    const h = fixture(); await start(h); complete(h, 'a'); const before = plain(get(h, 'b')); depart(h, 'b', 'LEAVE');
    await trigger(h, before, plain(get(h, 'b')));
    assert.equal(h.store.get(m02Path('SIS')).status, 'COMPLETE'); assert.equal(h.store.get(scorePath('SIS')).score, 150);
    h.writes.length = 0; await trigger(h, before, plain(get(h, 'b'))); assert.equal(h.writes.length, 0);
  });
  test('Full Cell explicit: player trigger reacts to M01 completion but not a terminal-only change', async () => {
    const h = fixture(); await start(h); const before = plain(get(h, 'a')); complete(h, 'a');
    await trigger(h, before, plain(get(h, 'a')), 'a'); assert.equal(h.store.get(m02Path('SIS')).progressValue, '1/2');
    const after = plain(get(h, 'a')); get(h, 'a').uid = 'new'; h.writes.length = 0;
    await trigger(h, after, plain(get(h, 'a')), 'a'); assert.equal(h.writes.length, 0);
  });
  test('Full Cell explicit: transactions perform every read before their first write', async () => {
    const h = fixture(); const original = h.db.runTransaction;
    h.db.runTransaction = fn => original(async tx => {
      let written = false;
      const guarded = { ...tx, get: ref => { assert.equal(written, false, 'read after write'); return tx.get(ref); } };
      for (const name of ['set', 'update', 'delete']) guarded[name] = (...args) => { written = true; return tx[name](...args); };
      return fn(guarded);
    });
    await start(h); complete(h, 'a'); complete(h, 'b'); await sync(h);
    assert.equal(h.store.get(m02Path('SIS')).status, 'COMPLETE');
  });
  test('Full Cell explicit: ordinary sessions retain the legacy start shape', async () => {
    const h = fixture(); delete h.store.get(root).participationMode; delete h.store.get(root).participationSchemaVersion;
    const before = plain(h.store.get(m02Path('SIS'))); await start(h);
    assert.deepEqual(plain(h.store.get(m02Path('SIS'))), before);
  });
}
