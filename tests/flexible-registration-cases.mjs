// Added to the real createSession/claimAgent harness, not a copied algorithm.
export function registerFlexibleRegistrationCases({ test, assert, prepare, fixture, claim,
  participantRows, sessionPath, playerPath, plain }) {
  const mode = { participationMode: 'EXPLICIT_V1' };
  const fails = code => error => error.code === code;
  const privatePath = id => sessionPath + '/privateIntelObjectives/' + id;
  const savedPlayers = h => plain(participantRows(h));
  const frozenGameplay = h => plain([...h.store].filter(([p]) =>
    p.startsWith(sessionPath + '/scores/') || p.startsWith(sessionPath + '/agencyMissions/')));

  test('flexible registration: configured maximum becomes global capacity, not the forecast', async () => {
    const h = await prepare(); const s = h.store.get(sessionPath);
    assert.equal(s.playerCount, 35); assert.equal(s.participantCapacity, 120);
    assert.equal(s.activeParticipantCount, 0); assert.equal(s.registrationRevision, 0);
    assert.deepEqual(plain(s.activeDistribution), { SIS: 0, CIA: 0, KGB: 0, SDECE: 0 });
  });
  test('flexible registration: the configured maximum is read on creation', async () => {
    const h = fixture(); h.store.set('config/app', { maxPlayers: 40 });
    await h.context.exports.createSession({ auth: { uid: 'o', token: { organizer: true } }, data: { ...mode, playerCount: 35 } });
    assert.equal(h.store.get(sessionPath).participantCapacity, 40);
  });
  test('flexible registration: invalid capacity is rejected before writes', async () => {
    for (const value of [0, -1, 121, 3.5, '40', true, NaN]) {
      const h = fixture();
      await assert.rejects(h.context.exports.createSession({ auth: { uid: 'o', token: { organizer: true } },
        data: { ...mode, playerCount: 35, participantCapacity: value } }), fails('invalid-argument'));
      assert.equal(h.writes.length, 0);
    }
  });
  test('flexible registration: client capacity cannot exceed the configured maximum', async () => {
    const h = fixture(); h.store.set('config/app', { maxPlayers: 40 });
    await assert.rejects(h.context.exports.createSession({ auth: { uid: 'o', token: { organizer: true } },
      data: { ...mode, playerCount: 35, participantCapacity: 41 } }), fails('invalid-argument'));
    assert.equal(h.writes.length, 0);
  });
  test('flexible registration: an unprepared card starts at M01 with zero points and no acquired intel', async () => {
    const h = await prepare(); const donor = h.store.get(playerPath('SIS-1'));
    donor.score = 800; donor.completedMissionIds = ['M01', 'M05'];
    donor.missions.M05 = { status: 'COMPLETE', progressIndex: 3 };
    donor.acquiredIntel = [{ value: 'DO_NOT_INHERIT' }];
    donor.flashM11 = { receivedCode: 'DO_NOT_INHERIT_EITHER' };
    const before = savedPlayers(h); const r = await claim(h, 'SIS-12');
    assert.equal(r.player.agentCode, '012'); assert.equal(r.player.agentKey, 'SIS-12');
    assert.equal(r.player.score, 0); assert.deepEqual(plain(r.player.acquiredIntel), []);
    assert.deepEqual(plain(r.player.completedMissionIds), []);
    assert.deepEqual(plain(r.player.activeMissionIds), ['M01']);
    assert.deepEqual(plain(r.player.missions.M01.contacts), []);
    assert.equal(r.player.flashM11, undefined); assert.equal(r.player.rosterSlotId, undefined);
    assert.equal(r.player.missions.M05.progressIndex, 0);
    assert.deepEqual(savedPlayers(h).filter(p => p.id !== 'SIS-12'), before);
  });
  test('flexible registration: private objectives are created without returning their answers as objectives', async () => {
    const h = await prepare(); const r = await claim(h, 'SIS-12');
    const secret = h.store.get(privatePath('SIS-12'));
    assert.equal(secret.playerId, 'SIS-12');
    for (const id of ['M08', 'M09']) {
      assert.ok(secret[id].answer); assert.equal(Object.hasOwn(r.player.intelObjectives[id], 'answer'), false);
      assert.ok(!r.player.confidentialIntel.filter(x => x.source === id + '_NETWORK').some(x => x.value === secret[id].answer));
    }
    assert.equal(r.player.missionRoute08.length, 10);
    assert.equal(new Set(r.player.missionRoute08).size, 10);
  });
  test('flexible registration: an active colleague is used only for starting assignments, never progression', async () => {
    const h = await prepare(); await claim(h, 'SIS-2', 'donor-phone');
    const donor = h.store.get(playerPath('SIS-2'));
    donor.score = 111; donor.activeMissionIds = ['M11']; donor.acquiredIntel = [{ value: 'not inherited' }];
    const before = plain(donor); const r = await claim(h, 'SIS-12', 'new-phone');
    assert.deepEqual(plain(h.store.get(playerPath('SIS-2'))), before);
    assert.equal(r.player.score, 0); assert.deepEqual(plain(r.player.activeMissionIds), ['M01']);
  });
  test('flexible registration: agency quota does not block additional cards of that agency', async () => {
    const h = await prepare({ ...mode, participantCapacity: 12 }, 12);
    for (let n = 1; n <= 12; n++) await claim(h, 'SIS-' + n, 'phone-' + n);
    const s = h.store.get(sessionPath);
    assert.equal(s.distribution.SIS, 3); assert.equal(s.activeDistribution.SIS, 12);
    assert.equal(s.activeParticipantCount, 12);
    assert.equal(participantRows(h).filter(p => p.agencyId === 'SIS').length, 12);
  });
  test('flexible registration: the same global cap covers prepared and unprepared cards', async () => {
    const h = await prepare({ ...mode, participantCapacity: 2 });
    await claim(h, 'SIS-1', 'one'); await claim(h, 'CIA-12', 'two'); h.writes.length = 0;
    await assert.rejects(claim(h, 'KGB-1', 'three'), fails('resource-exhausted'));
    await assert.rejects(claim(h, 'KGB-12', 'four'), fails('resource-exhausted'));
    assert.equal(h.writes.length, 0); assert.equal(h.store.get(sessionPath).activeParticipantCount, 2);
  });
  test('flexible registration: reopening at capacity does not require a free place', async () => {
    const h = await prepare({ ...mode, participantCapacity: 1 }); await claim(h, 'SIS-12');
    const s = plain(h.store.get(sessionPath)); h.writes.length = 0; await claim(h, 'SIS-12');
    assert.equal(h.writes.length, 0); assert.deepEqual(plain(h.store.get(sessionPath)), s);
  });
  test('flexible registration: rescan leaves one join record and one registration revision', async () => {
    const h = await prepare(); await claim(h, 'SIS-12'); await claim(h, 'SIS-12');
    assert.equal(h.store.get(sessionPath).registrationRevision, 1);
    assert.equal([...h.store.keys()].filter(p => p.startsWith(sessionPath + '/registrationEvents/')).length, 1);
  });
  test('flexible registration: the same terminal cannot claim two different cards', async () => {
    const h = await prepare(); await claim(h); h.writes.length = 0;
    await assert.rejects(claim(h, 'CIA-12'), fails('already-exists'));
    assert.equal(h.writes.length, 0); assert.equal(h.store.has(playerPath('CIA-12')), false);
  });
  test('flexible registration: a late card does not directly rewrite collective missions or scores', async () => {
    const h = await prepare(); h.store.get(sessionPath).status = 'RUNNING';
    for (const [p, d] of h.store) if (p.startsWith(sessionPath + '/agencyMissions/')) { d.status = 'COMPLETE'; d.pointsAwarded = 100; }
    const before = frozenGameplay(h); await claim(h, 'SIS-12');
    assert.deepEqual(frozenGameplay(h), before);
    assert.equal(h.store.get(playerPath('SIS-12')).participation.status, 'ACTIVE');
  });
  test('flexible registration: actual roster, not cached counters, determines admission', async () => {
    const h = await prepare({ ...mode, participantCapacity: 1 }); await claim(h);
    h.store.get(sessionPath).activeParticipantCount = 0; h.writes.length = 0;
    await assert.rejects(claim(h, 'CIA-12', 'second'), fails('resource-exhausted'));
    assert.equal(h.writes.length, 0);
  });
  test('flexible registration: admissions record active agency counts without changing planned distribution', async () => {
    const h = await prepare(); const before = plain(h.store.get(sessionPath).distribution);
    await claim(h, 'SIS-12', 'one'); await claim(h, 'SDECE-12', 'two');
    assert.deepEqual(plain(h.store.get(sessionPath).distribution), before);
    assert.deepEqual(plain(h.store.get(sessionPath).activeDistribution), { SIS: 1, CIA: 0, KGB: 0, SDECE: 1 });
  });
  test('flexible registration: orphan private objectives are not overwritten or reset', async () => {
    const h = await prepare(); h.store.set(privatePath('SIS-12'), { important: 'keep' });
    await assert.rejects(claim(h, 'SIS-12'), fails('failed-precondition'));
    assert.deepEqual(h.store.get(privatePath('SIS-12')), { important: 'keep' }); assert.equal(h.writes.length, 0);
  });
  test('flexible registration: deleted historical participation cannot be silently recreated', async () => {
    const h = await prepare(); h.store.set(sessionPath + '/registrationEvents/JOIN-SIS-12', { type: 'PARTICIPANT_JOINED' });
    await assert.rejects(claim(h, 'SIS-12'), fails('failed-precondition')); assert.equal(h.writes.length, 0);
  });
  test('flexible registration: missing source objective aborts admission without a partial dossier', async () => {
    const h = await prepare(); h.store.delete(privatePath('SIS-1'));
    await assert.rejects(claim(h, 'SIS-12'), fails('failed-precondition'));
    assert.equal(h.store.has(playerPath('SIS-12')), false); assert.equal(h.writes.length, 0);
  });
  test('flexible registration: incoherent self-resolving intel template aborts admission', async () => {
    const h = await prepare(); const own = h.store.get(playerPath('SIS-1')).confidentialIntel.find(i => i.source === 'M08_NETWORK').value;
    h.store.get(privatePath('SIS-1')).M08.answer = own;
    await assert.rejects(claim(h, 'SIS-12'), fails('failed-precondition')); assert.equal(h.writes.length, 0);
  });
  test('flexible registration: old explicit test sessions without capacity require explicit upgrade', async () => {
    const h = await prepare(); delete h.store.get(sessionPath).participantCapacity;
    await assert.rejects(claim(h, 'SIS-12'), fails('failed-precondition')); assert.equal(h.writes.length, 0);
  });
  for (const status of ['PAUSED', 'FINISHED']) test('flexible registration: unprepared card rejected during ' + status, async () => {
    const h = await prepare(); h.store.get(sessionPath).status = status;
    await assert.rejects(claim(h, 'SIS-12'), fails('failed-precondition')); assert.equal(h.writes.length, 0);
  });
  test('flexible registration: unprepared card rejected when registration is closed', async () => {
    const h = await prepare(); h.store.get(sessionPath).registrationOpen = false;
    await assert.rejects(claim(h, 'SIS-12'), fails('failed-precondition')); assert.equal(h.writes.length, 0);
  });
  test('flexible registration: master identity overrides forged agency and scores from client', async () => {
    const h = await prepare(); const r = await claim(h, 'SIS-12', 'phone', { agencyId: 'KGB', agentCode: '999', score: 999999, participantCapacity: 9999 });
    assert.equal(r.player.agencyId, 'SIS'); assert.equal(r.player.agentCode, '012'); assert.equal(r.player.score, 0);
    assert.equal(h.store.get(sessionPath).participantCapacity, 120);
  });
}
