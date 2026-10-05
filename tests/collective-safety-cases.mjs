import { createRequire } from 'node:module';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const P = require('../functions/lib/participation.js');

export function registerCollectiveSafetyCases({ test, assert, load, plain }) {
  const sid = 'safety', root = `sessions/${sid}`, agency = 'SIS';
  const active = () => P.transitionParticipation(P.createParticipation(1), 'JOIN', 2);
  function fixture(explicit = true) {
    const data = {
      [root]: { status: 'RUNNING', ...(explicit ? { participationMode: 'EXPLICIT_V1', participationSchemaVersion: 1,
        registrationOpen: true, registrationRevision: 1, participantCapacity: 120, activeParticipantCount: 3,
        activeDistribution: { SIS: 3, CIA: 0, KGB: 0, SDECE: 0 } } : {}) },
      'runtime/active': { sessionId: sid, status: 'RUNNING' },
      [root + '/scores/SIS']: { agencyId: agency, score: 500, personalPoints: 100, agencyBonus: 400 },
    };
    for (const mid of ['M02', 'M10', 'M15', 'M11', 'M12']) data[root + '/agencyMissions/' + mid + '-SIS'] = { agencyId: agency, missionId: mid, status: mid === 'M11' || mid === 'M12' ? 'LOCKED' : 'COMPLETE', pointsAwarded: mid === 'M02' ? 100 : 0, progressValue: '3/3', completedCount: 3, totalAgents: 3 };
    for (let i = 1; i <= 3; i++) {
      data['locations/D0' + i] = { enabled: true, name: 'Test location ' + i };
      const id = 'p' + i;
      const p = { agencyId: agency, agentCode: String(i).padStart(3, '0'), agentKey: id, qrToken: 'TestToken-' + id,
        uid: 'phone-' + id, ...(explicit ? { participation: active() } : {}), missions: { M01: { status: 'COMPLETE', contacts: [] } }, completedMissionIds: ['M01'] };
      data[root + '/players/' + id] = p;
      data['agents/' + id] = { ...p, enabled: true };
    }
    const h = load(data);
    h.store.get(root).startedAt = vm.runInContext('Timestamp.fromMillis(900000)', h.context);
    h.stub('refreshMissionConfig', async () => {});
    h.stub('ensurePersonalTimedMissionStarted', async () => {});
    h.activate = () => h.h.activateFlashTransmissionForAgency(sid, agency);
    h.gate = () => h.h.syncRendezvousGate09(sid, agency);
    h.chain = () => h.h.syncAgencyCollectiveChain(sid, agency);
    h.mission = mid => h.store.get(root + '/agencyMissions/' + mid + '-SIS');
    return h;
  }
  test('Collective safety: legacy late arrivals do not reopen Full Cell or pay its bonus twice', async () => {
    const h = fixture(false), state = plain(h.mission('M02')), score = plain(h.store.get(root + '/scores/SIS'));
    h.store.set(root + '/players/late', { agencyId: agency, uid: 'late-phone', missions: { M01: { status: 'ACTIVE', contacts: [] } } });
    const result = await h.h.syncFullCellForAgency(sid, agency);
    assert.equal(result.alreadyComplete, true); assert.deepEqual(plain(h.mission('M02')), state);
    assert.deepEqual(plain(h.store.get(root + '/scores/SIS')), score); assert.equal(h.writes.length, 0);
  });
  test('Collective safety: real late claim preserves all completed collective missions and their score', async () => {
    const h = fixture();
    for (const mid of ['M02', 'M10', 'M15', 'M11', 'M12']) h.mission(mid).status = 'COMPLETE';
    const late = { agencyId: agency, agentCode: '004', agentKey: 'late', qrToken: 'TestToken-late', enabled: true, uid: null,
      participation: P.createParticipation(1), missions: { M01: { status: 'LOCKED', contacts: [] } }, completedMissionIds: [] };
    h.store.set('agents/late', { ...late }); h.store.set(root + '/players/late', { ...late });
    const before = plain([...h.store].filter(([p]) => p.includes('/agencyMissions/') || p.includes('/scores/')));
    await h.context.exports.claimAgent({ auth: { uid: 'late-phone' }, data: { token: 'TestToken-late' } });
    await h.h.syncFullCellForAgency(sid, agency); await h.gate(); await h.chain();
    assert.equal(h.store.get(root + '/players/late').participation.status, 'ACTIVE');
    assert.deepEqual(plain([...h.store].filter(([p]) => p.includes('/agencyMissions/') || p.includes('/scores/'))), before);
  });
  test('Collective safety: M11 has one private assignment, event and timer across repeats and late arrivals', async () => {
    const h = fixture(); assert.equal((await h.activate()).activated, true);
    const before = plain([...h.store]); h.writes.length = 0;
    assert.equal((await h.activate()).alreadyActive, true); assert.equal(h.writes.length, 0); assert.deepEqual(plain([...h.store]), before);
    const secret = plain(h.store.get(root + '/admin/flashM11_SIS'));
    h.store.set(root + '/players/late', { agencyId: agency, uid: 'phone-late', agentCode: '004', participation: active() });
    assert.equal((await h.activate()).alreadyActive, true); assert.deepEqual(plain(h.store.get(root + '/admin/flashM11_SIS')), secret);
    assert.equal(h.store.get(root + '/players/late').flashM11, undefined);
    assert.equal([...h.store.keys()].filter(p => p.includes('/events/FLASH_EXCHANGE_ACTIVATED')).length, 1);
  });
  test('Collective safety: ACTIVE historical M11 and terminal states are never converted or rerolled', async () => {
    for (const status of ['ACTIVE', 'COMPLETE', 'FAILED', 'DISABLED']) {
      const h = fixture(); Object.assign(h.mission('M11'), { status, mode: 'HISTORICAL', marker: 'preserve' });
      const before = plain(h.mission('M11')); assert.equal((await h.activate()).activated, false);
      assert.deepEqual(plain(h.mission('M11')), before); assert.equal(h.writes.length, 0);
    }
  });
  test('Collective safety: stale runtime, pause, finish and pending M15 cannot start M11 or reopen gates', async () => {
    for (const kind of ['PAUSED', 'FINISHED', 'runtime', 'M15']) {
      const h = fixture(); h.mission('M10').status = 'LOCKED';
      if (['PAUSED', 'FINISHED'].includes(kind)) h.store.get(root).status = kind;
      if (kind === 'runtime') h.store.get('runtime/active').sessionId = 'other';
      if (kind === 'M15') h.mission('M15').status = 'ACTIVE';
      assert.equal((await h.activate()).activated, false);
      if (kind !== 'M15') { await h.gate(); await h.chain(); }
      assert.equal(h.writes.length, 0);
    }
  });
  test('Collective safety: a private M11 exchange in an incompatible public state blocks instead of regenerating', async () => {
    const h = fixture(); h.store.set(root + '/admin/flashM11_SIS', { preserve: 'existing-private-data' });
    await assert.rejects(h.activate(), e => e.code === 'failed-precondition'); assert.equal(h.writes.length, 0);
  });
  test('Collective safety: M11 reads before writing and a failed commit leaves assignment timer and event untouched', async () => {
    const h = fixture(), before = plain([...h.store]), run = h.db.runTransaction;
    h.db.runTransaction = fn => run(async tx => {
      let wrote = false, count = 0;
      return fn({ ...tx, get: r => { assert.equal(wrote, false); return tx.get(r); },
        set: (...args) => { wrote = true; if (++count === 3) throw new Error('ABORT'); return tx.set(...args); } });
    });
    await assert.rejects(h.activate(), /ABORT/); assert.equal(h.writes.length, 0); assert.deepEqual(plain([...h.store]), before);
  });
  test('Collective safety: retry after another M11 activation returns its stored winner, without overwriting codes', async () => {
    const h = fixture(), run = h.db.runTransaction; let first = true, winner;
    h.db.runTransaction = async fn => {
      if (first) {
        first = false; await fn({ get: r => r.get(), set() {}, update() {} });
        h.db.runTransaction = run; await h.activate(); winner = plain([...h.store]); h.writes.length = 0;
      }
      return run(fn);
    };
    assert.equal((await h.activate()).alreadyActive, true); assert.equal(h.writes.length, 0); assert.deepEqual(plain([...h.store]), winner);
  });
  test('Collective safety: a retried M10 opening cannot overwrite a concurrently completed Rendezvous', async () => {
    const h = fixture(), run = h.db.runTransaction; h.mission('M10').status = 'LOCKED';
    h.db.runTransaction = async fn => {
      await fn({ get: r => r.get(), set() {}, update() {} });
      Object.assign(h.mission('M10'), { status: 'COMPLETE', pointsAwarded: 123, progressValue: 'winner' });
      return run(fn);
    };
    await h.gate(); assert.equal(h.writes.length, 0); assert.equal(h.mission('M10').progressValue, 'winner');
  });
  test('Collective safety: repeated AVAILABLE M10 and completed M15/M12 gates are read-only', async () => {
    const h = fixture(); h.mission('M10').status = 'AVAILABLE'; h.mission('M11').status = 'COMPLETE'; h.mission('M12').status = 'COMPLETE';
    await h.gate(); await h.chain(); assert.equal(h.writes.length, 0);
  });
  test('Collective safety: a retried Checkmate opening cannot overwrite a concurrent final reward', async () => {
    const h = fixture(), run = h.db.runTransaction; let n = 0;
    h.mission('M11').status = 'COMPLETE'; h.mission('M15').status = 'ACTIVE';
    h.db.runTransaction = async fn => {
      if (++n === 2) {
        await fn({ get: r => r.get(), set() {}, update() {} });
        Object.assign(h.mission('M12'), { status: 'COMPLETE', finalMode: 'LETTERS_V1', pointsAwarded: 300 });
      }
      return run(fn);
    };
    await h.chain(); assert.equal(h.writes.length, 0); assert.equal(h.mission('M12').finalMode, 'LETTERS_V1');
  });
  test('Agency access: actual callable grants only the owned agency and repeated access is read-only', async () => {
    const h = fixture(), req = { auth: { uid: 'phone-p1' }, data: { sessionId: sid, playerId: 'p1' } };
    const result = await h.context.exports.prepareAgencyMissionAccess(req);
    assert.equal(result.agencyId, 'SIS'); assert.equal(h.writes.length, 1); assert.equal(h.writes[0].path, root + '/agencyAccess/phone-p1');
    h.writes.length = 0; await h.context.exports.prepareAgencyMissionAccess(req); assert.equal(h.writes.length, 0);
  });
  test('Agency access: spoofed agency, wrong owner, departed card and invalid session fail closed', async () => {
    for (const kind of ['spoof', 'owner', 'LEFT', 'session', 'unauthenticated']) {
      const h = fixture(), req = { auth: { uid: 'phone-p1' }, data: { sessionId: sid, playerId: 'p1' } };
      if (kind === 'spoof') req.data.agencyId = 'CIA';
      if (kind === 'owner') req.auth.uid = 'stranger';
      if (kind === 'LEFT') h.store.get(root + '/players/p1').participation = P.transitionParticipation(active(), 'LEAVE', 3);
      if (kind === 'session') h.store.get(root).status = 'UNKNOWN';
      if (kind === 'unauthenticated') delete req.auth;
      await assert.rejects(h.context.exports.prepareAgencyMissionAccess(req)); assert.equal(h.writes.length, 0);
    }
  });
  test('Agency access: recovery grants the replacement terminal, never the previous owner or another agency', async () => {
    const h = fixture(); h.store.get(root + '/players/p1').uid = 'replacement';
    await assert.rejects(h.context.exports.prepareAgencyMissionAccess({ auth: { uid: 'phone-p1' }, data: { sessionId: sid, playerId: 'p1' } }));
    const r = await h.context.exports.prepareAgencyMissionAccess({ auth: { uid: 'replacement' }, data: { sessionId: sid, playerId: 'p1' } });
    assert.equal(r.agencyId, agency); assert.equal(h.writes.length, 1);
  });
}
