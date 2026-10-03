import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('../functions/lib/participation.js');
const Q = require('../functions/lib/location-proof.js');
const Scoring = require('../functions/lib/scoring.js');

export function registerNumbersStationAwardCases({ test, assert, load, plain }) {
  const sid = 'prorata-m06-test', root = 'sessions/' + sid;
  const pp = id => root + '/players/' + id, receipt = id => root + '/personalAwards/M06-' + id;
  const privatePath = id => root + '/privateIntelObjectives/' + id;
  const active = () => P.transitionParticipation(P.createParticipation(1), 'JOIN', 2);
  function fixture(count = 8, legacy = false) {
    const initial = {
      'runtime/active': { sessionId: sid, status: 'RUNNING' },
      [root]: { status: 'RUNNING', ...(legacy ? {} : { participationMode: 'EXPLICIT_V1', participationSchemaVersion: 1 }),
        registrationRevision: 8, activeParticipantCount: 999, activeDistribution: { SIS: 999 }, playerCount: 35 },
      [root + '/scores/SIS']: { agencyId: 'SIS', score: 150, personalPoints: 100, agencyBonus: 50, keep: 'preserve' },
      [root + '/scores/CIA']: { agencyId: 'CIA', score: 70, personalPoints: 20, agencyBonus: 50 },
      [root + '/agencyMissions/M11-SIS']: { status: 'ACTIVE', assignments: { p0: { locationId: 'D06' } } },
      [root + '/agencyMissions/M12-SIS']: { status: 'ACTIVE', progressValue: '1/4' },
      'locations/D06': { name: 'Station radio', enabled: true },
      'locations/D05': { name: 'Autre point', enabled: true }
    };
    for (let i = 0; i < count; i++) initial[pp('p' + i)] = {
      agentKey: 'p' + i, uid: 'u' + i, agencyId: 'SIS', agentCode: String(i + 1).padStart(3, '0'),
      participation: active(), score: 15, claimedAt: 'ORIGINAL', acquiredIntel: [{ id: 'KEEP', value: 'keep-earned' }],
      confidentialIntel: [{ id: 'OWN', value: 'keep-confidential' }], missionRoute08: ['M01', 'M06', 'M05'],
      completedMissionIds: ['M01'], activeMissionIds: ['M06'],
      missions: { M01: { status: 'COMPLETE', contacts: ['001', '002'] },
        M06: { status: 'ACTIVE', lastLocation: 'D06', progressValue: '1/2', attempts: 0 },
        M05: { status: 'LOCKED', progressIndex: 0 } }
    };
    initial[pp('foreign')] = { agencyId: 'CIA', uid: 'foreign', participation: active(), score: 0 };
    const h = load(initial); h.stub('refreshMissionConfig', async () => {}); h.stub('ensurePersonalTimedMissionStarted', async () => {});
    Object.assign(h.h.MISSION.M06, { scope: 'PERSONAL', enabled: true, locationId: 'D06', answer: 'BERLIN', pointsAgent: 50,
      intelReward: { id: 'I101', name: 'Numbers Station', category: 'LOCATION', value: 'BERLIN', visibility: 'AGENT' } });
    h.request = (answer = 'BERLIN', id = 'p0') => ({ auth: { uid: 'u' + id.slice(1), token: {} },
      data: { sessionId: sid, playerId: id, missionId: 'M06', answer } });
    h.submit = (answer, id) => h.context.exports.submitMissionAnswer(h.request(answer, id));
    h.complete = (answer = 'BERLIN', id = 'p0', actor = { uid: 'u' + id.slice(1) }) =>
      h.h.completePersonalMission(sid, id, 'M06', { lastInput: answer, lastLocation: 'D06' }, { id: 'FORGED', value: 'ignore' }, actor);
    h.scan = data => h.context.exports.scanLocation({ auth: { uid: 'u0', token: {} },
      data: { sessionId: sid, playerId: 'p0', missionId: 'M06', locationId: 'D06', ...data } });
    h.depart = id => { const p = h.store.get(pp(id)); p.participation = P.transitionParticipation(p.participation, 'LEAVE', 3); p.uid = null; h.store.get(root).registrationRevision++; };
    h.event = root + '/events/PRORATA_M06__p0';
    return h;
  }
  test('Numbers Station prorata: actual answer grants 50 personal, 62.5 agency and I101 together for eight active agents', async () => {
    const h = fixture(), beforeOther = plain(h.store.get(root + '/scores/CIA')), beforeCollective = plain(h.store.get(root + '/agencyMissions/M12-SIS'));
    const response = await h.submit(), p = h.store.get(pp('p0')), s = h.store.get(root + '/scores/SIS'), r = h.store.get(receipt('p0'));
    assert.equal(response.status, 'SUCCESS'); assert.equal(response.operation.missionId, 'M06');
    assert.match(response.operation.instruction, /50 points personnels/); assert.match(response.operation.instruction, /62.5 points agence/);
    assert.equal(p.score, 65); assert.equal(s.score, 212.5); assert.equal(s.personalPoints, 162.5); assert.equal(s.agencyBonus, 50); assert.equal(s.keep, 'preserve');
    assert.equal(r.personalPoints, 50); assert.equal(r.agencyPoints, 62.5); assert.equal(r.agencyParticipantsAtAward, 8);
    assert.equal(r.policyVersion, Scoring.SCORE_POLICY_VERSION); assert.equal(r.intelGranted, true); assert.equal(r.intelReward.id, 'I101');
    assert.equal(p.acquiredIntel.filter(i => i.id === 'I101').length, 1); assert.equal(p.acquiredIntel.find(i => i.id === 'I101').sourceMission, 'M06');
    assert.equal(p.missions.M06.status, 'COMPLETE'); assert.equal(p.activeMissionIds[0], 'M05'); assert.equal(p.claimedAt, 'ORIGINAL');
    assert.deepEqual(plain(p.confidentialIntel), [{ id: 'OWN', value: 'keep-confidential' }]);
    assert.deepEqual(plain(h.store.get(root + '/scores/CIA')), beforeOther); assert.deepEqual(plain(h.store.get(root + '/agencyMissions/M12-SIS')), beforeCollective);
    assert.deepEqual(h.writes.map(w => w.path).sort(), [pp('p0'), root + '/scores/SIS', receipt('p0'), h.event].sort());
  });
  test('Numbers Station prorata: the real secure scan is required before the answer path can grant points', async () => {
    const h = fixture(), credential = Q.createCredential('D06');
    delete h.store.get(pp('p0')).missions.M06.lastLocation;
    Object.assign(h.store.get(root), { locationQrMode: 'OPAQUE_V1', locationQrSetId: 'unit-m06' });
    h.store.set('locationQrSets/unit-m06', { schemaVersion: 1, enabled: true }); h.store.set('locationQrSets/unit-m06/credentials/D06', credential.record);
    await assert.rejects(h.submit(), e => e.code === 'failed-precondition'); assert.equal(h.writes.length, 0);
    await assert.rejects(h.scan(), e => e.code === 'permission-denied'); assert.equal(h.writes.length, 0);
    const scanned = await h.scan({ locationToken: credential.token }); assert.equal(scanned.operation.missionId, 'M06'); assert.equal(h.store.get(pp('p0')).score, 15);
    const result = await h.submit(); assert.equal(result.status, 'SUCCESS'); assert.equal(h.store.get(receipt('p0')).agencyPoints, 62.5);
  });
  test('Numbers Station prorata: fake lastLocation and reward in an internal call cannot fabricate a recorded scan', async () => {
    const h = fixture(); delete h.store.get(pp('p0')).missions.M06.lastLocation;
    await assert.rejects(h.complete(), e => e.code === 'failed-precondition'); assert.equal(h.writes.length, 0);
  });
  test('Numbers Station prorata: wrong answer keeps the visit and mission, logs failure without revealing the expected answer', async () => {
    const h = fixture(), response = await h.submit('WRONG');
    assert.equal(response.status, 'FAIL'); assert.equal(response.operation.answerEnabled, true); assert.equal(response.operation.missionId, 'M06');
    const p = h.store.get(pp('p0')); assert.equal(p.missions.M06.status, 'ACTIVE'); assert.equal(p.missions.M06.lastLocation, 'D06'); assert.equal(p.missions.M06.attempts, 1);
    assert.equal(p.score, 15); assert.equal(h.store.get(root + '/scores/SIS').score, 150); assert.equal(h.store.has(receipt('p0')), false);
    assert.deepEqual(plain(p.acquiredIntel), [{ id: 'KEEP', value: 'keep-earned' }]); assert.ok(!JSON.stringify(response).includes('BERLIN'));
    const events = h.writes.filter(w => w.path.includes('/events/')); assert.equal(events.length, 1); assert.ok(!JSON.stringify(events).includes('BERLIN')); assert.ok(!JSON.stringify(events).includes('WRONG'));
    await h.submit(); assert.equal(h.store.get(pp('p0')).score, 65); assert.equal(h.store.get(pp('p0')).missions.M06.attempts, 1);
  });
  for (const count of [1, 7, 10, 30, 120]) test('Numbers Station prorata: ' + count + ' active participants use the unrounded calculator', async () => {
    const h = fixture(count); await h.submit(); const expected = Scoring.calculatePersonalAward({ points: 50, activeAgencyParticipants: count });
    assert.equal(h.store.get(receipt('p0')).agencyPoints, expected.agencyPoints); assert.equal(h.store.get(root + '/scores/SIS').score, 150 + expected.agencyPoints);
  });
  test('Numbers Station prorata: eight or ten complete groups each contribute 500 agency points', async () => {
    for (const n of [8, 10]) { const h = fixture(n); for (let i = 0; i < n; i++) await h.submit('BERLIN', 'p' + i);
      assert.equal(h.store.get(root + '/scores/SIS').score, 650); assert.equal([...h.store.keys()].filter(k => k.startsWith(root + '/personalAwards/')).length, n); }
  });
  test('Numbers Station prorata: counts explicit members rather than claimed phones or prepared cards', async () => {
    const h = fixture(); h.store.get(pp('p1')).uid = null; const example = h.store.get(pp('p2'));
    h.store.set(pp('not-joined'), { ...example, participation: P.createParticipation(1), uid: 'present-but-not-active' });
    h.store.set(pp('left'), { ...example, participation: P.transitionParticipation(active(), 'LEAVE', 3) });
    h.store.set(pp('removed'), { ...example, participation: P.transitionParticipation(active(), 'REMOVE', 3) });
    await h.submit(); assert.equal(h.store.get(receipt('p0')).agencyParticipantsAtAward, 8);
  });
  test('Numbers Station prorata: client point, agency, answer and intel overrides have no authority', async () => {
    const h = fixture(), req = h.request(); Object.assign(req.data, { agencyId: 'CIA', pointsAgent: 9000, activeAgencyParticipants: 1,
      expectedAnswer: 'BERLIN', intelReward: { id: 'FORGED', value: 'fraud' } });
    await h.context.exports.submitMissionAnswer(req); assert.equal(h.store.get(receipt('p0')).agencyPoints, 62.5);
    assert.ok(!h.store.get(pp('p0')).acquiredIntel.some(i => i.id === 'FORGED')); assert.equal(h.store.get(root + '/scores/CIA').score, 70);
    const second = fixture(); await second.complete(); assert.ok(!second.store.get(pp('p0')).acquiredIntel.some(i => i.id === 'FORGED'));
  });
  test('Numbers Station prorata: receipt and awarded intel remain unchanged after config, membership and reward edits', async () => {
    const h = fixture(); await h.submit(); const saved = plain(h.store.get(receipt('p0'))), intel = plain(h.store.get(pp('p0')).acquiredIntel);
    h.depart('p7'); h.h.MISSION.M06.pointsAgent = 999; h.h.MISSION.M06.answer = 'CHANGED'; h.h.MISSION.M06.intelReward.value = 'CHANGED'; h.writes.length = 0;
    const repeated = await h.submit(); assert.equal(repeated.alreadyComplete, true); assert.match(repeated.operation.instruction, /déjà enregistré/);
    assert.equal(repeated.operation.intelReward.value, 'BERLIN'); assert.equal(h.writes.length, 0);
    assert.deepEqual(plain(h.store.get(receipt('p0'))), saved); assert.deepEqual(plain(h.store.get(pp('p0')).acquiredIntel), intel);
  });
  test('Numbers Station prorata: subsequent gains see new membership without rewriting earlier receipts', async () => {
    const h = fixture(); await h.submit(); const first = plain(h.store.get(receipt('p0'))); h.depart('p7'); await h.submit('BERLIN', 'p1');
    assert.deepEqual(plain(h.store.get(receipt('p0'))), first); assert.equal(h.store.get(receipt('p1')).agencyParticipantsAtAward, 7);
    h.store.set(pp('late'), { ...h.store.get(pp('p3')), participation: active() }); await h.submit('BERLIN', 'p2');
    assert.equal(h.store.get(receipt('p2')).agencyParticipantsAtAward, 8);
  });
  test('Numbers Station prorata: an existing identical I101 is preserved, not duplicated or rewritten', async () => {
    const h = fixture(), existing = { id: 'I101', value: 'BERLIN', acquiredAt: 'ORIGINAL-INTEL', sourceMission: 'M06' };
    h.store.get(pp('p0')).acquiredIntel.push(existing); await h.submit(); const list = h.store.get(pp('p0')).acquiredIntel;
    assert.equal(list.filter(i => i.id === 'I101').length, 1); assert.deepEqual(plain(list.find(i => i.id === 'I101')), existing);
    assert.equal(h.store.get(receipt('p0')).intelGranted, false);
  });
  test('Numbers Station prorata: conflicting or malformed acquired intel blocks the award rather than erasing evidence', async () => {
    for (const value of [[{ id: 'I101', value: 'OTHER' }], [{ id: 'I101', value: 'BERLIN' }, { id: 'I101', value: 'BERLIN' }], { invalid: true }]) {
      const h = fixture(); h.store.get(pp('p0')).acquiredIntel = value; await assert.rejects(h.submit()); assert.equal(h.writes.length, 0);
    }
  });
  test('Numbers Station prorata: optional no-intel reward still records the correct gain', async () => {
    const h = fixture(); h.h.MISSION.M06.intelReward = null; await h.submit(); assert.equal(h.store.get(receipt('p0')).intelReward, null);
    assert.equal(h.store.get(pp('p0')).score, 65); assert.deepEqual(plain(h.store.get(pp('p0')).acquiredIntel), [{ id: 'KEEP', value: 'keep-earned' }]);
  });
  test('Numbers Station prorata: private adaptive objective overrides configured answer inside the transaction', async () => {
    const h = fixture(); h.store.set(privatePath('p0'), { M06: { answer: 'PARIS' }, preserve: true });
    assert.equal((await h.submit('BERLIN')).status, 'FAIL'); assert.equal((await h.submit('paris')).status, 'SUCCESS');
    assert.equal(h.store.get(receipt('p0')).answerSource, 'PRIVATE'); assert.deepEqual(plain(h.store.get(privatePath('p0'))), { M06: { answer: 'PARIS' }, preserve: true });
  });
  test('Numbers Station prorata: nonadaptive mode uses the configured answer and preserves normalization', async () => {
    const h = fixture(); h.h.MISSION.M06.adaptiveIntel = false; h.store.set(privatePath('p0'), { M06: { answer: 'PARIS' } });
    assert.equal((await h.submit('  bérlin  ')).status, 'SUCCESS'); assert.equal(h.store.get(receipt('p0')).answerSource, 'CONFIGURED');
  });
  test('Numbers Station prorata: missing or corrupt expected answer cannot match an empty value', async () => {
    for (const kind of ['config', 'private']) { const h = fixture(); if (kind === 'config') h.h.MISSION.M06.answer = ''; else h.store.set(privatePath('p0'), { M06: { answer: 123 } });
      await assert.rejects(h.submit()); assert.equal(h.writes.length, 0); }
  });
  test('Numbers Station prorata: input shape and attempts are checked before changing a dossier', async () => {
    for (const input of ['', 123, null, ['BERLIN'], 'x'.repeat(257)]) { const h = fixture(); await assert.rejects(h.submit(input), e => e.code === 'invalid-argument'); assert.equal(h.writes.length, 0); }
    const h = fixture(); h.store.get(pp('p0')).missions.M06.attempts = -1; await assert.rejects(h.submit()); assert.equal(h.writes.length, 0);
  });
  test('Numbers Station prorata: reactivated mission with a receipt never earns a second payment', async () => {
    const h = fixture(); await h.submit(); const p = h.store.get(pp('p0')); p.missions.M06.status = 'ACTIVE'; p.completedMissionIds = ['M01']; p.activeMissionIds = ['M06']; h.writes.length = 0;
    await assert.rejects(h.submit()); assert.equal(h.writes.length, 0); assert.equal(h.store.get(root + '/scores/SIS').score, 212.5);
  });
  test('Numbers Station prorata: old completion without a receipt is not upgraded or granted new intel', async () => {
    const h = fixture(), p = h.store.get(pp('p0')); p.missions.M06.status = 'COMPLETE'; p.completedMissionIds.push('M06'); p.activeMissionIds = ['M05'];
    const r = await h.submit(); assert.equal(r.alreadyComplete, true); assert.match(r.operation.instruction, /Aucun gain recalculé/); assert.equal(h.writes.length, 0);
  });
  for (const state of ['FAILED', 'ABANDONED', 'DISABLED']) test('Numbers Station prorata: raw ' + state + ' cannot become a rewarded normalized COMPLETE', async () => {
    const h = fixture(), p = h.store.get(pp('p0')); p.missions.M06.status = state; p.completedMissionIds.push('M06'); await assert.rejects(h.submit()); assert.equal(h.writes.length, 0);
  });
  test('Numbers Station prorata: inconsistent receipt or orphan event fails closed', async () => {
    const h = fixture(); await h.submit(); h.store.get(receipt('p0')).agencyPoints = 999; h.writes.length = 0; await assert.rejects(h.submit()); assert.equal(h.writes.length, 0);
    const other = fixture(); other.store.set(other.event, { missionId: 'M06' }); await assert.rejects(other.submit()); assert.equal(other.writes.length, 0);
  });
  for (const status of ['READY', 'PAUSED', 'FINISHED']) test('Numbers Station prorata: ' + status + ' rejects correct and wrong delayed answers', async () => {
    const h = fixture(); h.store.get(root).status = status; await assert.rejects(h.complete()); await assert.rejects(h.complete('WRONG')); assert.equal(h.writes.length, 0);
  });
  test('Numbers Station prorata: active-session reference, actor UID and participation are checked in the award transaction', async () => {
    for (const kind of ['archive', 'uid', 'LEFT', 'REMOVED', 'NOT_JOINED']) {
      const h = fixture(); if (kind === 'archive') h.store.set('runtime/active', { sessionId: 'OTHER' }); if (kind === 'uid') h.store.get(pp('p0')).uid = 'new-phone';
      if (['LEFT', 'REMOVED', 'NOT_JOINED'].includes(kind)) h.store.get(pp('p0')).participation = kind === 'NOT_JOINED' ? P.createParticipation(1) : P.transitionParticipation(active(), kind === 'LEFT' ? 'LEAVE' : 'REMOVE', 3);
      await assert.rejects(h.complete()); await assert.rejects(h.complete('WRONG')); assert.equal(h.writes.length, 0);
    }
  });
  test('Numbers Station prorata: direct helper call without owner context cannot bypass validation', async () => {
    const h = fixture(); await assert.rejects(h.complete('BERLIN', 'p0', {}), e => e.code === 'permission-denied'); assert.equal(h.writes.length, 0);
  });
  test('Numbers Station prorata: incomplete own agency roster fails instead of inferring membership from phones', async () => {
    const h = fixture(); delete h.store.get(pp('p7')).participation; await assert.rejects(h.submit()); assert.equal(h.writes.length, 0);
    const other = fixture(); delete other.store.get(pp('foreign')).participation; await other.submit(); assert.equal(other.store.get(receipt('p0')).agencyParticipantsAtAward, 8);
  });
  test('Numbers Station prorata: invalid points, totals or reward stop the entire successful transaction', async () => {
    for (const mutate of [h => { h.h.MISSION.M06.pointsAgent = -1; }, h => { h.h.MISSION.M06.pointsAgent = NaN; }, h => { h.h.MISSION.M06.pointsAgent = '50'; },
      h => { h.h.MISSION.M06.intelReward.value = null; }, h => h.store.delete(root + '/scores/SIS'),
      h => { h.store.get(root + '/scores/SIS').personalPoints = '100'; }, h => { h.store.get(pp('p0')).score = Number.MAX_SAFE_INTEGER; }]) {
      const h = fixture(); mutate(h); await assert.rejects(h.submit()); assert.equal(h.writes.length, 0);
    }
  });
  test('Numbers Station prorata: a zero-point valid success grants its configured intel only once', async () => {
    const h = fixture(); h.h.MISSION.M06.pointsAgent = 0; await h.submit(); assert.equal(h.store.get(pp('p0')).score, 15); assert.equal(h.store.get(root + '/scores/SIS').score, 150);
    assert.equal(h.store.get(receipt('p0')).agencyPoints, 0); assert.equal(h.store.get(pp('p0')).acquiredIntel.length, 2); h.writes.length = 0; await h.submit(); assert.equal(h.writes.length, 0);
  });
  test('Numbers Station prorata: disabled, wrong current mission or absent visit cannot reward', async () => {
    for (const kind of ['disabled', 'route', 'location']) { const h = fixture(); if (kind === 'disabled') h.h.MISSION.M06.enabled = false;
      if (kind === 'route') { const p = h.store.get(pp('p0')); p.missionRoute08 = ['M01', 'M05', 'M06']; p.activeMissionIds = ['M05']; p.missions.M05.status = 'ACTIVE'; }
      if (kind === 'location') h.store.get(pp('p0')).missions.M06.lastLocation = 'D05'; await assert.rejects(h.submit()); assert.equal(h.writes.length, 0); }
  });
  test('Numbers Station prorata: transaction reads precede writes and an abort leaves scores and intel untouched', async () => {
    const h = fixture(), before = plain([...h.store]), run = h.db.runTransaction; h.db.runTransaction = fn => run(async tx => {
      let wrote = false, count = 0; const wrap = { ...tx, get(ref) { assert.equal(wrote, false); return tx.get(ref); } };
      for (const method of ['set', 'update']) wrap[method] = (...args) => { wrote = true; if (++count === 3) throw new Error('ABORT'); return tx[method](...args); };
      return fn(wrap);
    }); await assert.rejects(h.complete()); assert.equal(h.writes.length, 0); assert.deepEqual(plain([...h.store]), before);
  });
  test('Numbers Station prorata: retried transaction rereads membership and commits only the final count', async () => {
    const h = fixture(), run = h.db.runTransaction; let tried = false;
    h.db.runTransaction = async fn => { if (!tried) { tried = true; await fn({ get: ref => ref.get(), set() {}, update() {} }); h.depart('p7'); } return run(fn); };
    await h.complete(); assert.equal(h.store.get(receipt('p0')).agencyParticipantsAtAward, 7); assert.equal(h.store.get(root + '/scores/SIS').score, 150 + (50 / 7) * 10);
    assert.equal(h.store.get(pp('p0')).acquiredIntel.filter(i => i.id === 'I101').length, 1); assert.equal(h.writes.length, 4);
  });
  test('Numbers Station prorata: private answer change on transaction retry rejects stale answer without any reward', async () => {
    const h = fixture(); h.store.set(privatePath('p0'), { M06: { answer: 'BERLIN' } }); const run = h.db.runTransaction; let tried = false;
    h.db.runTransaction = async fn => { if (!tried) { tried = true; await fn({ get: ref => ref.get(), set() {}, update() {} }); h.store.get(privatePath('p0')).M06.answer = 'PARIS'; } return run(fn); };
    const r = await h.complete(); assert.equal(r.status, 'FAIL'); assert.equal(h.store.get(pp('p0')).score, 15); assert.equal(h.store.has(receipt('p0')), false);
  });
  test('Numbers Station prorata: failure to start the next timer is signalled separately from a committed gain', async () => {
    const h = fixture(); h.stub('ensurePersonalTimedMissionStarted', async () => { throw new Error('TIMER'); });
    const r = await h.submit(); assert.equal(r.status, 'SUCCESS'); assert.equal(r.nextMissionPending, true); assert.match(r.operation.instruction, /Gain enregistré/);
    h.stub('ensurePersonalTimedMissionStarted', async () => {}); h.writes.length = 0; const repeat = await h.submit(); assert.equal(repeat.nextMissionPending, false); assert.equal(h.writes.length, 0);
  });
  test('Numbers Station prorata: historical sessions still validate their answer and award unweighted points', async () => {
    const h = fixture(8, true); assert.equal((await h.submit('WRONG')).status, 'FAIL'); assert.equal((await h.submit()).status, 'SUCCESS');
    assert.equal(h.store.get(root + '/scores/SIS').score, 200); assert.equal(h.store.get(pp('p0')).score, 65); assert.equal(h.store.has(receipt('p0')), false);
    assert.equal(h.store.get(pp('p0')).acquiredIntel.filter(i => i.id === 'I101').length, 1);
  });
}
