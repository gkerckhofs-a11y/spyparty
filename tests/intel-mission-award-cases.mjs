import vm from 'node:vm';

/** Shared scenarios for both missions. In the repository harness the actual
 * normalizer, completion helper and callables run, with Firebase replaced.
 */
export function registerIntelMissionAwardCases({ test, assert, load, plain }) {
  const root = 'sessions/intel-pair', pp = id => root + '/players/' + id;
  const receipt = (id, mid) => root + '/personalAwards/' + mid + '-' + id;
  const privatePath = id => root + '/privateIntelObjectives/' + id;
  const active = () => ({ schemaVersion: 1, status: 'ACTIVE', firstJoinedAtMs: 2, changedAtMs: 2, endedAtMs: null, revision: 1 });
  const mids = ['M08', 'M09'];
  const word = mid => mid === 'M08' ? 'ORCHIDEE' : 'BRUME';
  const points = mid => mid === 'M08' ? 70 : 80;
  function fixture(mid = 'M08', count = 8) {
    const initial = {
      'runtime/active': { sessionId: 'intel-pair', status: 'RUNNING' },
      [root]: { status: 'RUNNING', participationMode: 'EXPLICIT_V1', participationSchemaVersion: 1,
        registrationRevision: 5, activeParticipantCount: 999, activeDistribution: { SIS: 999 } },
      [root + '/scores/SIS']: { agencyId: 'SIS', score: 150, personalPoints: 100, agencyBonus: 50, keep: 'untouched' },
      [root + '/scores/CIA']: { agencyId: 'CIA', score: 777, personalPoints: 700, agencyBonus: 77 },
      [root + '/agencyMissions/M12-SIS']: { status: 'ACTIVE', progressValue: '1/4' }
    };
    for (let i = 0; i < count; i++) initial[pp('p' + i)] = {
      agencyId: 'SIS', agentCode: String(i + 1).padStart(3, '0'), uid: 'u' + i, participation: active(), score: 15,
      completedMissionIds: ['M01', 'M13'], activeMissionIds: [mid], missionRoute08: ['M01', mid, mids.find(x => x !== mid)],
      missions: { M01: { status: 'COMPLETE', contacts: ['001', '002'] }, [mid]: { status: 'ACTIVE', attempts: 0 },
        [mids.find(x => x !== mid)]: { status: 'LOCKED' }, M13: { status: 'COMPLETE', durationMinutes: 5, startedGameElapsedMs: 40, scannedLocations: ['D02', 'D03'] } },
      confidentialIntel: [{ id: 'OWN', value: 'private-keep' }], acquiredIntel: [{ id: 'EARNED', value: 'earned-keep' }],
      intelObjectives: { [mid]: { hint: 'Indice initial', availability: 'WAITING_FOR_HOLDER', holderCount: 0 } }
    };
    initial[privatePath('p0')] = { M08: { answer: word('M08') }, M09: { answer: word('M09') } };
    const h = load(initial); h.stub('refreshMissionConfig', async () => {}); h.stub('syncIntelAvailability', async () => {});
    h.stub('ensurePersonalTimedMissionStarted', async () => {});
    for (const id of mids) Object.assign(h.h.MISSION[id], { id, name: id === 'M08' ? 'The Courier' : 'Loose Lips',
      scope: 'PERSONAL', type: 'INTEL_SUBMIT', enabled: true, pointsAgent: points(id), adaptiveIntel: true, answer: 'DEFAULT-' + id });
    h.service = vm.runInContext('intelMissionAwards', h.context);
    h.submit = (id = mid, answer = word(id), extra = {}) => h.service.submit({ sessionId: 'intel-pair', playerId: 'p0', missionId: id, actorUid: 'u0', answer, ...extra });
    h.api = (id = mid, answer = word(id), extra = {}) => h.context.exports.submitIntelMission({ auth: { uid: 'u0', token: {} }, data: { sessionId: 'intel-pair', playerId: 'p0', missionId: id, answer, ...extra } });
    h.depart = id => { const p = h.store.get(pp(id)); p.uid = null; p.participation = { ...p.participation, status: 'LEFT', changedAtMs: 3, endedAtMs: 3, revision: 2 }; h.store.get(root).registrationRevision++; };
    return h;
  }
  test('Intel pair: both missions award correct personal/agency amounts and only four atomic writes', async () => {
    for (const mid of mids) {
      const h = fixture(mid); const result = await h.submit();
      assert.equal(result.completed, true); assert.equal(result.points, points(mid)); assert.equal(result.agencyPoints, points(mid) / 8 * 10);
      assert.equal(h.store.get(pp('p0')).score, 15 + points(mid)); assert.equal(h.store.get(root + '/scores/SIS').score, 150 + result.agencyPoints);
      assert.equal(h.store.get(root + '/scores/SIS').agencyBonus, 50); assert.equal(h.store.get(root + '/scores/CIA').score, 777);
      assert.deepEqual(h.writes.map(w => w.path).sort(), [pp('p0'), root + '/scores/SIS', receipt('p0', mid), root + '/events/PRORATA_' + mid + '__p0'].sort());
    }
  });
  test('Intel pair: success advances M08 to M09 without erasing clues or old clocks', async () => {
    const h = fixture(); const before = plain(h.store.get(pp('p0')));
    h.h.MISSION.M13.durationMinutes = 99;
    await h.submit('M08'); assert.equal(h.store.get(pp('p0')).activeMissionIds[0], 'M09'); await h.submit('M09');
    const after = h.store.get(pp('p0')); assert.equal(after.score, 165); assert.equal(h.store.get(root + '/scores/SIS').score, 337.5);
    assert.deepEqual(plain(after.acquiredIntel), before.acquiredIntel); assert.deepEqual(plain(after.confidentialIntel), before.confidentialIntel);
    assert.deepEqual(plain(after.intelObjectives), before.intelObjectives); assert.deepEqual(plain(after.missions.M13), before.missions.M13);
    assert.deepEqual(plain(h.store.get(root + '/agencyMissions/M12-SIS')), { status: 'ACTIVE', progressValue: '1/4' });
  });
  test('Intel pair: wrong answer changes only that mission attempt and emits no secret or reward', async () => {
    for (const mid of mids) {
      const h = fixture(mid), before = plain(h.store.get(pp('p0'))); const r = await h.submit(mid, 'WRONG');
      assert.equal(r.status, 'FAIL'); assert.equal(h.store.get(pp('p0')).missions[mid].attempts, 1);
      assert.equal(h.store.has(receipt('p0', mid)), false); assert.equal(h.store.get(pp('p0')).score, 15);
      assert.deepEqual(plain(h.store.get(pp('p0')).missions.M13), before.missions.M13);
      const event = h.writes.find(w => w.path.includes('/events/')).data; assert.ok(!JSON.stringify(event).includes(word(mid))); assert.ok(!JSON.stringify(event).includes('WRONG'));
      await h.submit(); assert.equal(h.store.get(pp('p0')).missions[mid].attempts, 1);
    }
  });
  test('Intel pair: assigned private answer wins; missing or damaged adaptive objectives never fall back', async () => {
    for (const mid of mids) {
      const h = fixture(mid); assert.equal((await h.submit(mid, h.h.MISSION[mid].answer)).status, 'FAIL');
      for (const bad of [undefined, null, {}, { answer: '' }, { answer: 12 }]) {
        const f = fixture(mid); if (bad === undefined) delete f.store.get(privatePath('p0'))[mid]; else f.store.get(privatePath('p0'))[mid] = bad;
        await assert.rejects(f.submit(mid, f.h.MISSION[mid].answer)); assert.equal(f.writes.length, 0);
      }
      h.h.MISSION[mid].adaptiveIntel = false; await h.submit(); assert.equal(h.store.get(receipt('p0', mid)).answerSource, 'PRIVATE');
    }
  });
  test('Intel pair: explicitly nonadaptive missions with no assigned target use the configured value', async () => {
    for (const mid of mids) {
      const h = fixture(mid); h.h.MISSION[mid].adaptiveIntel = false; h.store.delete(privatePath('p0')); h.store.get(pp('p0')).intelObjectives = {};
      await h.submit(mid, h.h.MISSION[mid].answer); assert.equal(h.store.get(receipt('p0', mid)).answerSource, 'CONFIGURED');
    }
  });
  test('Intel pair: real active records determine the denominator, not phones, quota or client amounts', async () => {
    for (const n of [1, 7, 8, 10, 120]) for (const mid of mids) {
      const h = fixture(mid, n); if (n > 1) h.store.get(pp('p1')).uid = null;
      if (n < 120) h.store.set(pp('absent'), { agencyId: 'SIS', uid: 'a-phone', participation: { schemaVersion: 1, status: 'NOT_JOINED', firstJoinedAtMs: null, changedAtMs: 1, endedAtMs: null, revision: 0 } });
      const r = await h.submit(mid, word(mid), { pointsAgent: 9999, agencyId: 'CIA', activeAgencyParticipants: 1 });
      assert.equal(r.agencyPoints, points(mid) / n * 10); assert.equal(r.award.agencyParticipantsAtAward, n);
    }
  });
  test('Intel pair: replay preserves the initial receipt after membership/answer/points changes', async () => {
    for (const mid of mids) {
      const h = fixture(mid); await h.submit(); const saved = plain(h.store.get(receipt('p0', mid))); h.depart('p7'); h.h.MISSION[mid].pointsAgent = 999;
      h.store.get(privatePath('p0'))[mid].answer = 'CHANGED'; h.writes.length = 0;
      const r = await h.submit(); assert.equal(r.alreadyComplete, true); assert.equal(r.points, points(mid)); assert.equal(h.writes.length, 0); assert.deepEqual(plain(h.store.get(receipt('p0', mid))), saved);
    }
  });
  test('Intel pair: reactivated or corrupt award history cannot pay a second time', async () => {
    for (const mid of mids) for (const mode of ['reactivate', 'receipt', 'event']) {
      const h = fixture(mid); await h.submit();
      if (mode === 'reactivate') { const p = h.store.get(pp('p0')); p.missions[mid].status = 'ACTIVE'; p.completedMissionIds = ['M01', 'M13']; p.activeMissionIds = [mid]; }
      if (mode === 'receipt') h.store.get(receipt('p0', mid)).agencyPoints = 999;
      if (mode === 'event') h.store.delete(root + '/events/PRORATA_' + mid + '__p0');
      h.writes.length = 0; await assert.rejects(h.submit()); assert.equal(h.writes.length, 0);
    }
  });
  test('Intel pair: old successful missions are not migrated; failed/abandoned missions are not successes', async () => {
    for (const mid of mids) {
      const h = fixture(mid); h.store.get(pp('p0')).missions[mid].status = 'COMPLETE'; h.store.get(pp('p0')).completedMissionIds.push(mid);
      const r = await h.submit(); assert.equal(r.historicalCompletion, true); assert.equal(h.writes.length, 0);
      for (const status of ['FAILED', 'ABANDONED', 'DISABLED']) { const f = fixture(mid); f.store.get(pp('p0')).missions[mid].status = status; f.store.get(pp('p0')).completedMissionIds.push(mid); await assert.rejects(f.submit()); assert.equal(f.writes.length, 0); }
    }
  });
  test('Intel pair: pauses, closed/archived sessions, departed players and stale owners cannot change an attempt', async () => {
    for (const mid of mids) for (const state of ['PAUSED', 'READY', 'FINISHED', 'archive', 'LEFT', 'owner']) {
      const h = fixture(mid); if (['PAUSED', 'READY', 'FINISHED'].includes(state)) h.store.get(root).status = state;
      if (state === 'archive') h.store.get('runtime/active').sessionId = 'another'; if (state === 'LEFT') h.depart('p0'); if (state === 'owner') h.store.get(pp('p0')).uid = 'new-phone';
      await assert.rejects(h.submit()); await assert.rejects(h.submit(mid, 'WRONG')); assert.equal(h.writes.length, 0);
    }
  });
  test('Intel pair: invalid input, score, membership and attempts are rejected without inventing data', async () => {
    for (const mid of mids) {
      for (const answer of ['', null, 1, [word(mid)], 'x'.repeat(257)]) { const h = fixture(mid); await assert.rejects(h.submit(mid, answer)); assert.equal(h.writes.length, 0); }
      for (const mutate of [h => { h.h.MISSION[mid].pointsAgent = -1; }, h => { h.h.MISSION[mid].pointsAgent = '70'; },
        h => { h.store.get(pp('p0')).score = Number.MAX_SAFE_INTEGER; }, h => { delete h.store.get(pp('p1')).participation; },
        h => { h.store.get(pp('p0')).missions[mid].attempts = '1'; }, h => h.store.delete(root + '/scores/SIS')]) {
        const h = fixture(mid); mutate(h); await assert.rejects(h.submit()); assert.equal(h.writes.length, 0);
      }
    }
  });
  test('Intel pair: zero-point success creates one receipt and no fabricated extra intel', async () => {
    for (const mid of mids) { const h = fixture(mid); h.h.MISSION[mid].pointsAgent = 0; await h.submit(); assert.equal(h.store.get(pp('p0')).score, 15); assert.equal(h.store.get(root + '/scores/SIS').score, 150); h.writes.length = 0; await h.submit(); assert.equal(h.writes.length, 0); }
  });
  test('Intel pair: every read is before writes; failed commit callback leaves scores, clues and progression intact', async () => {
    for (const mid of mids) {
      const h = fixture(mid), before = plain([...h.store]), run = h.db.runTransaction;
      h.db.runTransaction = fn => run(async tx => { let wrote = false, count = 0; const guarded = { ...tx, get: ref => { assert.equal(wrote, false); return tx.get(ref); } };
        for (const method of ['set', 'update']) guarded[method] = (...args) => { wrote = true; if (++count === 3) throw new Error('ABORT'); return tx[method](...args); };
        return fn(guarded);
      });
      await assert.rejects(h.submit()); assert.equal(h.writes.length, 0); assert.deepEqual(plain([...h.store]), before);
    }
  });
  test('Intel pair: transaction retry rechecks private answer, participation and count', async () => {
    for (const mode of ['answer', 'departure', 'pause']) {
      const h = fixture(), run = h.db.runTransaction; let first = true;
      h.db.runTransaction = async fn => {
        if (first) { first = false; await fn({ get: ref => ref.get(), set() {}, update() {} });
          if (mode === 'answer') h.store.get(privatePath('p0')).M08.answer = 'NEW'; if (mode === 'departure') h.depart('p7'); if (mode === 'pause') h.store.get(root).status = 'PAUSED'; }
        return run(fn);
      };
      if (mode === 'pause') { await assert.rejects(h.submit()); assert.equal(h.writes.length, 0); }
      else { const r = await h.submit(); if (mode === 'answer') { assert.equal(r.status, 'FAIL'); assert.equal(h.store.has(receipt('p0', 'M08')), false); }
        else assert.equal(r.agencyPoints, 70 / 7 * 10); }
    }
  });
  test('Intel pair: no answer or source identity in receipts and public completion events', async () => {
    const h = fixture(); await h.submit(); const record = h.store.get(receipt('p0', 'M08')), event = h.store.get(root + '/events/PRORATA_M08__p0');
    assert.ok(!JSON.stringify({ record, event }).includes(word('M08'))); assert.equal(event.agentCode, '001');
    assert.deepEqual(plain(h.store.get(privatePath('p0'))), { M08: { answer: word('M08') }, M09: { answer: word('M09') } });
  });
  test('Intel pair: legacy mode is delegated and M04 is outside the shared service', async () => {
    for (const mid of mids) { const h = fixture(mid); delete h.store.get(root).participationMode; assert.equal((await h.submit()).handled, false); assert.equal(h.writes.length, 0); }
    const h = fixture(); await assert.rejects(h.submit('M04', 'FALCON')); assert.equal(h.writes.length, 0);
  });
  test('Intel pair integration: real callable runs both missions in sequence and handles retry', async () => {
    const h = fixture(); assert.equal((await h.api('M08', 'WRONG')).status, 'FAIL');
    assert.equal((await h.api('M08')).agencyPoints, 87.5); assert.equal((await h.api('M09')).agencyPoints, 100);
    assert.equal((await h.api('M08')).alreadyComplete, true); assert.equal(h.store.get(pp('p0')).score, 165);
  });
  test('Intel pair integration: known answers remain valid after source-repair failure; downstream timer is separate', async () => {
    const h = fixture(); h.stub('syncIntelAvailability', async () => { throw new Error('SOURCE_REPAIR'); });
    h.stub('ensurePersonalTimedMissionStarted', async () => { throw new Error('TIMER'); });
    const result = await h.api(); assert.equal(result.status, 'SUCCESS'); assert.equal(result.intelAvailabilityPending, true); assert.equal(result.nextMissionPending, true);
    assert.equal(h.store.get(receipt('p0', 'M08')).agencyPoints, 87.5);
  });
  test('Intel pair integration: generic helper cannot bypass answer or owner; M04 remains unweighted', async () => {
    const h = fixture(); await assert.rejects(h.h.completePersonalMission('intel-pair', 'p0', 'M08', { lastInput: word('M08') }));
    assert.equal((await h.h.completePersonalMission('intel-pair', 'p0', 'M08', { lastInput: 'WRONG' }, null, { uid: 'u0' })).status, 'FAIL');
    const p = h.store.get(pp('p0')); p.missionRoute08 = ['M01', 'M04']; p.activeMissionIds = ['M04']; p.missions.M04 = { status: 'ACTIVE' }; h.h.MISSION.M04.pointsAgent = 30;
    await h.h.completePersonalMission('intel-pair', 'p0', 'M04'); assert.equal(h.store.get(root + '/scores/SIS').score, 180);
  });
  test('Intel pair integration: historical callables still use unweighted gains and their existing reply shape', async () => {
    for (const mid of mids) {
      const h = fixture(mid); delete h.store.get(root).participationMode;
      const result = await h.api(); assert.equal(result.status, 'SUCCESS');
      assert.equal(h.store.get(root + '/scores/SIS').score, 150 + points(mid)); assert.equal(h.store.has(receipt('p0', mid)), false);
    }
  });
  test('Intel pair integration: missing session during source reconciliation cannot return a false success', async () => {
    const h = fixture(); h.stub('syncIntelAvailability', async () => { h.store.delete(root); });
    await assert.rejects(h.api(), e => e.code === 'failed-precondition'); assert.equal(h.writes.length, 0);
  });
}
