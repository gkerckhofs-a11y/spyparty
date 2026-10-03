import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createParticipation, transitionParticipation } = require('../functions/lib/participation.js');

export function registerTerminalRecoveryCases({ test, assert, load, plain }) {
  const sid = 'recovery-test'; const pid = 'KGB-K05';
  const sp = 'sessions/' + sid; const pp = sp + '/players/' + pid;
  const gp = sp + '/terminalRecoveries/' + pid;
  const token = 'OpaqueCardTokenCaseSensitive01';
  const organizer = { uid: 'organizer', token: { organizer: true } };
  const active = () => transitionParticipation(createParticipation(100), 'JOIN', 200);
  function setup() {
    const h = load({
      'runtime/active': { sessionId: sid, status: 'RUNNING' },
      [sp]: { status: 'RUNNING', participationMode: 'EXPLICIT_V1', participationSchemaVersion: 1,
        activeParticipantCount: 2, activeDistribution: { KGB: 2 }, registrationRevision: 7 },
      ['agents/' + pid]: { enabled: true, agencyId: 'KGB', agentCode: 'K12-845', qrToken: token },
      [pp]: { agentKey: pid, agencyId: 'KGB', agentCode: 'K12-845', qrToken: token, uid: 'old-phone',
        claimedAt: 'first-claim-keep', participation: active(), score: 200, activeMissionIds: ['M05'],
        completedMissionIds: ['M01'], missions: { M01: { status: 'COMPLETE' }, M05: { status: 'ACTIVE', progressIndex: 1 } },
        confidentialIntel: [{ value: 'keep-secret' }], acquiredIntel: [{ value: 'keep-evidence' }],
        flashM11: { receivedCode: 'keep-code' } },
      [sp + '/players/other']: { agentKey: 'other', agencyId: 'KGB', uid: 'other-phone', participation: active() },
      [sp + '/scores/KGB']: { score: 500, agencyBonus: 100, personalPoints: 400 },
      [sp + '/agencyMissions/M11-KGB']: { status: 'ACTIVE', startedGameElapsedMs: 1200 },
      [sp + '/contacts/out']: { requestedByPlayerId: pid, targetPlayerId: 'other', fromUid: 'old-phone', toUid: 'other-phone', status: 'PENDING' },
      [sp + '/contacts/in']: { requestedByPlayerId: 'other', targetPlayerId: pid, fromUid: 'other-phone', toUid: 'old-phone', status: 'CONFIRMED' },
      [pp + '/notifications/n']: { message: 'keep-notification', read: false }
    });
    return h;
  }
  const issue = (h, data = {}, auth = organizer) => h.context.exports.issueTerminalRecovery({ auth, data: { sessionId: sid, agentCode: 'K12-845', ...data } });
  const redeem = (h, grant, uid = 'new-phone', data = {}) => h.context.exports.redeemTerminalRecovery({ auth: { uid, token: {} },
    data: { sessionId: sid, playerId: pid, recoveryToken: grant.recoveryToken, ...data } });
  const cancel = (h, grant, auth = organizer) => h.context.exports.cancelTerminalRecovery({ auth,
    data: { sessionId: sid, playerId: pid, grantId: grant.grantId } });
  const fails = code => e => e.code === code;
  const full = h => plain([...h.store]);

  test('recovery: issue requires organizer claim; ordinary player and anonymous calls write nothing', async () => {
    for (const actor of [undefined, { uid: 'player', token: {} }]) {
      const h = setup();
      await assert.rejects(h.context.exports.issueTerminalRecovery({ auth: actor, data: { sessionId: sid, agentCode: 'K12-845' } }), fails(actor ? 'permission-denied' : 'unauthenticated'));
      assert.equal(h.writes.length, 0);
    }
  });
  test('recovery: issuance never releases the old terminal or changes the dossier', async () => {
    const h = setup(); const before = plain(h.store.get(pp)); const g = await issue(h);
    assert.deepEqual(plain(h.store.get(pp)), before); assert.equal(g.playerId, pid);
    assert.equal(g.expiresAtMs, 1_600_000); assert.match(g.recoveryToken, /^[a-f0-9]{48}$/);
    assert.equal(JSON.stringify(full(h)).includes(g.recoveryToken), false);
    assert.equal(h.store.get(gp).status, 'PENDING');
  });
  test('recovery: transfer changes only binding metadata, preserving participation score dossier and time', async () => {
    const h = setup(); const before = plain(h.store.get(pp)); const session = plain(h.store.get(sp));
    const g = await issue(h); const r = await redeem(h, g);
    const after = plain(h.store.get(pp)); delete after.terminalRevision; delete after.terminalChangedAtMs; after.uid = before.uid;
    assert.deepEqual(after, before); assert.deepEqual(plain(h.store.get(sp)), session);
    assert.equal(h.store.get(sp + '/scores/KGB').score, 500);
    assert.deepEqual(h.store.get(sp + '/agencyMissions/M11-KGB'), { status: 'ACTIVE', startedGameElapsedMs: 1200 });
    assert.equal(h.store.get(pp).uid, 'new-phone'); assert.equal(r.token, token); assert.equal(r.playerId, pid);
    assert.equal(h.store.get(pp + '/notifications/n').message, 'keep-notification');
  });
  test('recovery: contacts follow the new UID without changing pending or confirmed status', async () => {
    const h = setup(); const g = await issue(h); await redeem(h, g);
    assert.deepEqual(h.store.get(sp + '/contacts/out'), { requestedByPlayerId: pid, targetPlayerId: 'other', fromUid: 'new-phone', toUid: 'other-phone', status: 'PENDING' });
    assert.deepEqual(h.store.get(sp + '/contacts/in'), { requestedByPlayerId: 'other', targetPlayerId: pid, fromUid: 'other-phone', toUid: 'new-phone', status: 'CONFIRMED' });
  });
  test('recovery: lost-response retry by the same new phone is read-only, another phone cannot reuse proof', async () => {
    const h = setup(); const g = await issue(h); await redeem(h, g); h.writes.length = 0;
    const r = await redeem(h, g); assert.equal(r.token, token); assert.equal(h.writes.length, 0);
    await assert.rejects(redeem(h, g, 'third-phone'), fails('permission-denied')); assert.equal(h.writes.length, 0);
  });
  test('recovery: old UID cannot scan or release the recovered card through actual handlers', async () => {
    const h = setup(); const g = await issue(h); await redeem(h, g); h.writes.length = 0;
    const request = { auth: { uid: 'old-phone', token: {} }, data: { sessionId: sid, playerId: pid, locationId: 'D02' } };
    await assert.rejects(h.context.exports.scanLocation(request), fails('permission-denied'));
    await assert.rejects(h.context.exports.releaseMyAgent(request), fails('permission-denied'));
    assert.equal(h.writes.length, 0);
  });
  test('recovery: new owner can reopen via the normal claimAgent handler without rejoining', async () => {
    const h = setup(); const g = await issue(h); await redeem(h, g); h.writes.length = 0;
    const r = await h.context.exports.claimAgent({ auth: { uid: 'new-phone', token: {} }, data: { token } });
    assert.equal(r.playerId, pid); assert.equal(r.player.score, 200); assert.equal(h.writes.length, 0);
  });
  test('recovery: forged or missing proof is rejected with no writes', async () => {
    for (const proof of [undefined, '', 'wrong', '0'.repeat(48)]) {
      const h = setup(); const g = await issue(h); h.writes.length = 0;
      await assert.rejects(redeem(h, g, 'new-phone', { recoveryToken: proof }), fails('permission-denied'));
      assert.equal(h.writes.length, 0);
    }
  });
  test('recovery: expiry uses server time rather than a client timestamp', async () => {
    const h = setup(); const g = await issue(h); h.store.get(gp).expiresAtMs = 1_000_000; h.writes.length = 0;
    await assert.rejects(redeem(h, g, 'new-phone', { nowMs: 1 }), fails('deadline-exceeded')); assert.equal(h.writes.length, 0);
  });
  test('recovery: cancellation is idempotent and leaves the current owner untouched', async () => {
    const h = setup(); const g = await issue(h); await cancel(h, g); h.writes.length = 0; await cancel(h, g);
    await assert.rejects(redeem(h, g), fails('permission-denied'));
    assert.equal(h.store.get(pp).uid, 'old-phone'); assert.equal(h.writes.length, 0);
  });
  test('recovery: another issued link invalidates the previous one and a stale cancel cannot cancel the new grant', async () => {
    const h = setup(); const first = await issue(h); const next = await issue(h); h.writes.length = 0;
    await assert.rejects(redeem(h, first), fails('permission-denied'));
    await assert.rejects(cancel(h, first), fails('failed-precondition')); assert.equal(h.writes.length, 0);
    await redeem(h, next); assert.equal(h.store.get(pp).uid, 'new-phone');
  });
  test('recovery: cancellation requires organizer and cannot undo a consumed transfer', async () => {
    const h = setup(); const g = await issue(h); h.writes.length = 0;
    await assert.rejects(cancel(h, g, { uid: 'x', token: {} }), fails('permission-denied'));
    assert.equal(h.writes.length, 0); await redeem(h, g); h.writes.length = 0;
    await assert.rejects(cancel(h, g), fails('failed-precondition')); assert.equal(h.writes.length, 0);
  });
  for (const state of ['LEFT', 'REMOVED', 'NOT_JOINED']) test('recovery: no reinstatement or registration from ' + state, async () => {
    const h = setup(); const g = await issue(h);
    h.store.get(pp).participation = state === 'NOT_JOINED' ? createParticipation(300) :
      transitionParticipation(h.store.get(pp).participation, state === 'LEFT' ? 'LEAVE' : 'REMOVE', 300);
    h.writes.length = 0;
    await assert.rejects(issue(h), fails('failed-precondition'));
    await assert.rejects(redeem(h, g), fails('failed-precondition')); assert.equal(h.writes.length, 0);
  });
  test('recovery: a changed participation revision invalidates an unused link even after reinstatement', async () => {
    const h = setup(); const g = await issue(h); const p = h.store.get(pp);
    p.participation = transitionParticipation(transitionParticipation(p.participation, 'LEAVE', 300), 'REINSTATE', 400);
    h.writes.length = 0; await assert.rejects(redeem(h, g), fails('failed-precondition')); assert.equal(h.writes.length, 0);
  });
  for (const status of ['READY', 'PAUSED']) test('recovery: transfer in ' + status + ' does not progress missions or resume the clock', async () => {
    const h = setup(); h.store.get(sp).status = status; const before = plain(h.store.get(sp));
    const g = await issue(h); await redeem(h, g); assert.deepEqual(plain(h.store.get(sp)), before);
    assert.equal(h.store.get(pp).missions.M05.progressIndex, 1);
  });
  test('recovery: closing or switching the active session invalidates a grant', async () => {
    for (const mutation of [h => { h.store.get(sp).status = 'FINISHED'; }, h => { h.store.get('runtime/active').sessionId = 'other'; }]) {
      const h = setup(); const g = await issue(h); mutation(h); h.writes.length = 0;
      await assert.rejects(redeem(h, g), fails('failed-precondition')); assert.equal(h.writes.length, 0);
    }
  });
  test('recovery: legacy sessions are not silently migrated', async () => {
    const h = setup(); delete h.store.get(sp).participationMode;
    await assert.rejects(issue(h), fails('failed-precondition')); assert.equal(h.writes.length, 0);
  });
  test('recovery: detached ACTIVE terminal can recover without changing the headcount', async () => {
    const h = setup(); h.store.get(pp).uid = null; const before = plain(h.store.get(pp).participation);
    const g = await issue(h); await redeem(h, g);
    assert.deepEqual(plain(h.store.get(pp).participation), before); assert.equal(h.store.get(sp).activeParticipantCount, 2);
  });
  test('recovery: a terminal reassigned after grant issuance makes the grant stale', async () => {
    const h = setup(); const g = await issue(h); h.store.get(pp).uid = 'replacement'; h.writes.length = 0;
    await assert.rejects(redeem(h, g), fails('failed-precondition')); assert.equal(h.writes.length, 0);
  });
  test('recovery: disabled or changed master card cannot be recovered', async () => {
    for (const mutation of [a => { a.enabled = false; }, a => { a.qrToken = 'replaced'; }]) {
      const h = setup(); const g = await issue(h); mutation(h.store.get('agents/' + pid)); h.writes.length = 0;
      await assert.rejects(redeem(h, g), fails('failed-precondition')); assert.equal(h.writes.length, 0);
    }
  });
  test('recovery: a browser owning another card is refused rather than merging identities', async () => {
    const h = setup(); const g = await issue(h); h.writes.length = 0;
    await assert.rejects(redeem(h, g, 'other-phone'), fails('already-exists')); assert.equal(h.writes.length, 0);
  });
  test('recovery: client UID and score are ignored', async () => {
    const h = setup(); const g = await issue(h); await redeem(h, g, 'actual-uid', { uid: 'forged', score: 9999 });
    assert.equal(h.store.get(pp).uid, 'actual-uid'); assert.equal(h.store.get(pp).score, 200);
  });
  test('recovery: ambiguous matricules and invalid paths are rejected', async () => {
    const h = setup(); h.store.set(sp + '/players/duplicate', { agentCode: 'K12-845' });
    await assert.rejects(issue(h), fails('failed-precondition'));
    await assert.rejects(issue(h, { sessionId: '../bad' }), fails('invalid-argument')); assert.equal(h.writes.length, 0);
  });
}
