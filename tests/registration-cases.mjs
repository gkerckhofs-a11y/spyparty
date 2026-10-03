import { createRequire } from 'node:module';
import { registerFlexibleRegistrationCases } from './flexible-registration-cases.mjs';
const require = createRequire(import.meta.url);
const { transitionParticipation, summarizeParticipants } = require('../functions/lib/participation');

// Registered by runtime.test.mjs: tests run the REAL callable handlers.
// These local doubles do not emulate Firestore contention or security rules.
export function registerRegistrationCases({ test, assert, load, plain }) {
  const agencies = ['SIS', 'CIA', 'KGB', 'SDECE'];
  const mode = 'EXPLICIT_V1';
  function fixture() {
    const initial = {};
    for (const agency of agencies) {
      initial['agencies/' + agency] = { name: agency };
      for (let n = 1; n <= 12; n++) {
        const id = agency + '-' + n;
        initial['agents/' + id] = {
          agencyId: agency, agentCode: agency === 'SIS' ? String(n).padStart(3, '0') : id,
          qrToken: 'Opaque-' + id + '-CaseSensitive', enabled: true, sortOrder: n
        };
        initial['intelPool/' + id] = {
          preferredAgency: agency, intelValue: 'INTEL-' + id, sortOrder: n, enabled: true
        };
      }
    }
    const h = load(initial);
    h.stub('sessionIdNow', () => 'registration-test');
    return h;
  }
  async function prepare(options = { participationMode: mode }, count = 35) {
    const h = fixture();
    const r = await h.context.exports.createSession({
      auth: { uid: 'organizer', token: { organizer: true } },
      data: { playerCount: count, ...options }
    });
    assert.equal(r.sessionId, 'registration-test');
    h.writes.length = 0;
    return h;
  }
  const sessionPath = 'sessions/registration-test';
  const playerPath = id => sessionPath + '/players/' + id;
  const claim = (h, id = 'SIS-1', uid = 'phone-1', extra = {}) => h.context.exports.claimAgent({
    auth: { uid, token: {} }, data: { token: 'Opaque-' + id + '-CaseSensitive', ...extra }
  });
  const participantRows = h => [...h.store].filter(([p]) => p.startsWith(sessionPath + '/players/') && p.split('/').length === 4).map(([p, d]) => ({ ...d, id: p.split('/').at(-1) }));
  const errorCode = code => error => error.code === code;

  test('registration API: creating explicit sessions initializes all 35 participants as NOT_JOINED', async () => {
    const h = await prepare();
    const s = h.store.get(sessionPath);
    assert.equal(s.participationMode, mode);
    assert.equal(s.registrationOpen, true);
    const rows = participantRows(h);
    assert.equal(rows.length, 35);
    assert.equal(summarizeParticipants(rows).activeTotal, 0);
    for (const row of rows) assert.equal(row.participation.status, 'NOT_JOINED');
  });
  test('registration API: ordinary creation retains legacy shape, without silent migration', async () => {
    const h = await prepare({});
    assert.equal(Object.hasOwn(h.store.get(sessionPath), 'participationMode'), false);
    for (const row of participantRows(h)) assert.equal(Object.hasOwn(row, 'participation'), false);
    const r = await claim(h);
    assert.equal(r.player.uid, 'phone-1');
    assert.equal(Object.hasOwn(r.player, 'participation'), false);
  });
  test('registration API: unknown creation mode is rejected before any writes', async () => {
    const h = fixture();
    await assert.rejects(h.context.exports.createSession({ auth: { uid: 'o', token: { organizer: true } }, data: { playerCount: 35, participationMode: 'BAD' } }), errorCode('invalid-argument'));
    assert.equal(h.writes.length, 0);
  });
  test('registration API: only organizers can prepare explicit sessions', async () => {
    const h = fixture();
    await assert.rejects(h.context.exports.createSession({ auth: { uid: 'u', token: {} }, data: { playerCount: 35, participationMode: mode } }), errorCode('permission-denied'));
    assert.equal(h.writes.length, 0);
  });
  test('registration API: first scan preserves dossier and records participation, counters and join', async () => {
    const h = await prepare();
    const before = plain(h.store.get(playerPath('SIS-1')));
    const result = await claim(h);
    assert.equal(result.player.participation.status, 'ACTIVE');
    assert.equal(result.player.participation.revision, 1);
    assert.equal(result.player.agentCode, '001');
    const after = plain(h.store.get(playerPath('SIS-1')));
    for (const k of ['uid', 'claimedAt', 'participation']) { delete before[k]; delete after[k]; }
    assert.deepEqual(after, before);
    assert.equal(h.writes.length, 3);
    assert.equal(h.writes[0].path, playerPath('SIS-1'));
    assert.equal(h.writes[1].path, sessionPath);
    assert.equal(h.writes[2].path, sessionPath + '/registrationEvents/JOIN-SIS-1');
  });
  test('registration API: 32 actual claims among 35 prepared cards count exactly 32', async () => {
    const h = await prepare();
    const ids = participantRows(h).slice(0, 32).map(p => p.id);
    for (const id of ids) await claim(h, id, 'phone-' + id);
    assert.equal(summarizeParticipants(participantRows(h)).activeTotal, 32);
    assert.equal(h.store.get(sessionPath).playerCount, 35, 'legacy playerCount still describes prepared places');
  });
  test('registration API: repeat scan is read-only and preserves first join, score and dossier', async () => {
    const h = await prepare(); await claim(h);
    const p = h.store.get(playerPath('SIS-1'));
    p.score = 240; p.acquiredIntel = [{ value: 'retained' }];
    p.missions.M13 = { status: 'ACTIVE' }; // A rescan must not start a timer.
    const before = plain(p); h.writes.length = 0;
    await claim(h); assert.deepEqual(plain(h.store.get(playerPath('SIS-1'))), before);
    assert.equal(h.writes.length, 0);
  });
  test('registration API: another phone cannot take the same card', async () => {
    const h = await prepare(); await claim(h); h.writes.length = 0;
    await assert.rejects(claim(h, 'SIS-1', 'other-phone'), errorCode('already-exists'));
    assert.equal(h.writes.length, 0);
  });
  test('registration API: losing the terminal link does not free an ACTIVE participant', async () => {
    const h = await prepare(); await claim(h);
    h.store.get(playerPath('SIS-1')).uid = null; h.writes.length = 0;
    await assert.rejects(claim(h), errorCode('failed-precondition'));
    assert.equal(summarizeParticipants(participantRows(h)).activeTotal, 1);
    assert.equal(h.writes.length, 0);
  });
  for (const [command, status] of [['LEAVE', 'LEFT'], ['REMOVE', 'REMOVED']]) {
    test('registration API: a scan cannot reverse ' + status, async () => {
      const h = await prepare(); await claim(h);
      const p = h.store.get(playerPath('SIS-1'));
      p.participation = transitionParticipation(p.participation, command, p.participation.changedAtMs);
      h.writes.length = 0;
      await assert.rejects(claim(h), errorCode('failed-precondition'));
      assert.equal(h.store.get(playerPath('SIS-1')).participation.status, status);
      assert.equal(h.writes.length, 0);
    });
  }
  for (const status of ['PAUSED', 'FINISHED', 'INVALID']) {
    test('registration API: no first admission in ' + status, async () => {
      const h = await prepare(); h.store.get(sessionPath).status = status;
      await assert.rejects(claim(h), errorCode('failed-precondition'));
      assert.equal(h.writes.length, 0);
    });
  }
  for (const status of ['PAUSED', 'FINISHED']) {
    test('registration API: an existing owner can reopen a dossier in ' + status + ' without writes', async () => {
      const h = await prepare(); await claim(h); h.store.get(sessionPath).status = status;
      h.writes.length = 0; const r = await claim(h);
      assert.equal(r.player.uid, 'phone-1'); assert.equal(h.writes.length, 0);
    });
  }
  test('registration API: closed registration prevents joins but not owner access', async () => {
    const h = await prepare(); await claim(h); h.store.get(sessionPath).registrationOpen = false;
    h.writes.length = 0; await claim(h);
    await assert.rejects(claim(h, 'SIS-2', 'phone-2'), errorCode('failed-precondition'));
    assert.equal(h.writes.length, 0);
  });
  test('registration API: missing explicit state is refused rather than inferred from UID', async () => {
    const h = await prepare(); delete h.store.get(playerPath('SIS-1')).participation;
    await assert.rejects(claim(h), errorCode('failed-precondition'));
    assert.equal(h.writes.length, 0);
  });
  test('registration API: newly supported unprepared card never steals a slot', async () => {
    const h = await prepare(); const before = plain(participantRows(h));
    const result = await claim(h, 'SIS-12');
    assert.equal(result.player.participation.status, 'ACTIVE');
    assert.deepEqual(plain(participantRows(h).filter(p => p.id !== 'SIS-12')), before);
    assert.equal(participantRows(h).length, 36);
  });
  test('registration API: client state, clock and uid are ignored', async () => {
    const h = await prepare(); const r = await claim(h, 'SIS-1', 'phone-1', { uid: 'forged', participation: { status: 'ACTIVE' }, atMs: 999999999, score: 100000 });
    assert.equal(r.player.uid, 'phone-1'); assert.equal(r.player.score, 0);
    assert.equal(r.player.participation.firstJoinedAtMs, 1000000);
  });
  test('registration API: unauthenticated call writes nothing', async () => {
    const h = await prepare();
    await assert.rejects(h.context.exports.claimAgent({ data: { token: 'Opaque-SIS-1-CaseSensitive' } }), errorCode('unauthenticated'));
    assert.equal(h.writes.length, 0);
  });
  for (const change of ['runtime', 'finished', 'disabled', 'token']) {
    test('registration API: transaction rechecks ' + change + ' after initial lookup', async () => {
      const h = await prepare(); const original = h.db.runTransaction;
      h.db.runTransaction = async callback => {
        if (change === 'runtime') h.store.get('runtime/active').sessionId = 'another-session';
        if (change === 'finished') h.store.get(sessionPath).status = 'FINISHED';
        if (change === 'disabled') h.store.get('agents/SIS-1').enabled = false;
        if (change === 'token') h.store.get('agents/SIS-1').qrToken = 'changed';
        return original(callback);
      };
      await assert.rejects(claim(h), errorCode(['disabled', 'token'].includes(change) ? 'permission-denied' : 'failed-precondition'));
      assert.equal(h.writes.length, 0);
    });
  }
  registerFlexibleRegistrationCases({ test, assert, prepare, fixture, claim, participantRows, sessionPath, playerPath, plain });

}
