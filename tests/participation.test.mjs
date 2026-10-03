import test from 'node:test';
import assert from 'node:assert/strict';
import participation from '../functions/lib/participation.js';

const {
  createParticipation, validateParticipation, transitionParticipation: move,
  participationStatus: status, isActiveParticipant: active,
  summarizeParticipants: summary, countActiveParticipants: count
} = participation;
const fresh = () => createParticipation(1000);
const joined = () => move(fresh(), 'JOIN', 2000);
const player = (state = joined(), extra = {}) => ({
  id: 'SIS-14', agentCode: '008', agencyId: 'SIS', uid: 'old-terminal',
  participation: state, ...extra
});
const deepFreeze = value => {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
};

test('a prepared card is NOT_JOINED, not an active participant', () => {
  const state = fresh();
  assert.equal(state.schemaVersion, 1);
  assert.equal(status(player(state)), 'NOT_JOINED');
  assert.equal(active(player(state)), false);
  assert.equal(count([player(state)]), 0);
  assert.equal(state.firstJoinedAtMs, null);
});

test('first registration makes exactly one active participant', () => {
  const state = joined();
  assert.equal(state.status, 'ACTIVE');
  assert.equal(state.firstJoinedAtMs, 2000);
  assert.equal(state.changedAtMs, 2000);
  assert.equal(state.revision, 1);
  assert.equal(count([player(state)]), 1);
});

test('a repeated JOIN preserves first registration and revision', () => {
  assert.deepEqual(move(joined(), 'JOIN', 3000), joined());
});

test('screen lock, disconnect and stale heartbeat cannot change headcount', () => {
  for (const telemetry of [
    { connected: false }, { online: false, lastSeen: 0 },
    { visibilityState: 'hidden' }, { connected: true, lastSeen: null }
  ]) {
    assert.equal(count([player(joined(), telemetry)], 'SIS'), 1);
  }
});

test('detaching a UID does not remove participation', () => {
  assert.equal(count([player(joined(), { uid: null, claimedAt: null })]), 1);
});

test('replacing a terminal preserves participation and progression data', () => {
  const before = deepFreeze(player(joined(), {
    missions: { M01: { status: 'COMPLETE' }, M05: { progressIndex: 2 } },
    score: 170, acquiredIntel: [{ id: 'I101', value: 'BERLIN' }]
  }));
  // Only a local model example, not the future authenticated transfer endpoint.
  const after = { ...before, uid: 'replacement-terminal' };
  assert.equal(count([after]), count([before]));
  for (const key of ['participation', 'missions', 'score', 'acquiredIntel', 'agentCode']) {
    assert.deepEqual(after[key], before[key]);
  }
});

test('a UID or claimedAt never turns a prepared card into a participant', () => {
  assert.equal(active(player(fresh(), { uid: 'some-uid', claimedAt: 1000 })), false);
});

test('35 prepared records and 32 registrations count as 32 participants', () => {
  const agencies = ['SIS', 'CIA', 'KGB', 'SDECE'];
  const players = Array.from({ length: 35 }, (_, i) => player(i < 32 ? joined() : fresh(), {
    id: `player-${i}`, agencyId: agencies[i % 4], uid: i % 2 ? null : 'a-terminal'
  }));
  const result = summary(players);
  assert.equal(result.activeTotal, 32);
  assert.deepEqual(result.activeByAgency, { SIS: 8, CIA: 8, KGB: 8, SDECE: 8 });
  assert.equal(result.countsByStatus.NOT_JOINED, 3);
  assert.equal(result.needsMigration, false);
});

test('leaving is explicit and preserves the first join time', () => {
  const state = move(joined(), 'LEAVE', 3000);
  assert.equal(state.status, 'LEFT');
  assert.equal(state.firstJoinedAtMs, 2000);
  assert.equal(state.endedAtMs, 3000);
  assert.equal(state.revision, 2);
  assert.equal(count([player(state)]), 0);
  assert.deepEqual(move(state, 'LEAVE', 4000), state);
});

test('organizer removal is distinct from voluntary departure', () => {
  const state = move(joined(), 'REMOVE', 3000);
  assert.equal(state.status, 'REMOVED');
  assert.equal(count([player(state)]), 0);
  assert.deepEqual(move(state, 'REMOVE', 4000), state);
  assert.throws(() => move(state, 'LEAVE', 4000));
});

test('a never-joined card can be blocked without inventing a join', () => {
  const state = move(fresh(), 'REMOVE', 1500);
  assert.equal(state.firstJoinedAtMs, null);
  assert.equal(state.status, 'REMOVED');
  assert.equal(count([player(state)]), 0);
});

test('QR registration cannot undo either type of departure', () => {
  for (const command of ['LEAVE', 'REMOVE']) {
    assert.throws(() => move(move(joined(), command, 3000), 'JOIN', 4000), /reinstatement/);
  }
});

test('explicit reinstatement preserves first join and does not modify old states', () => {
  for (const command of ['LEAVE', 'REMOVE']) {
    const old = move(joined(), command, 3000);
    const state = move(old, 'REINSTATE', 4000);
    assert.equal(state.status, 'ACTIVE');
    assert.equal(state.firstJoinedAtMs, 2000);
    assert.equal(state.endedAtMs, null);
    assert.equal(state.revision, 3);
    assert.equal(count([player(state)]), 1);
    assert.equal(old.endedAtMs, 3000);
  }
});

test('a blocked never-joined card gets its first join on explicit reinstatement', () => {
  const state = move(move(fresh(), 'REMOVE', 1500), 'REINSTATE', 2000);
  assert.equal(state.firstJoinedAtMs, 2000);
  assert.equal(state.status, 'ACTIVE');
});

test('reinstating an active participant is a no-op; first use requires JOIN', () => {
  assert.deepEqual(move(joined(), 'REINSTATE', 3000), joined());
  assert.throws(() => move(fresh(), 'REINSTATE', 3000));
  assert.throws(() => move(fresh(), 'LEAVE', 3000));
});

test('old records remain UNINITIALIZED regardless of UID or connection', () => {
  for (const uid of [null, 'old-terminal']) {
    const old = { id: 'old', agencyId: 'KGB', uid, claimedAt: 1000, online: true };
    assert.equal(status(old), 'UNINITIALIZED');
    assert.equal(active(old), false);
    assert.equal(summary([old]).needsMigration, true);
    assert.throws(() => count([old]), /migration/);
    assert.equal(Object.hasOwn(old, 'participation'), false);
  }
});

test('mixed old/new records cannot silently undercount for scoring', () => {
  const rows = [player(), { id: 'old', agencyId: 'CIA', uid: 'old' }];
  assert.equal(summary(rows).activeTotal, 1);
  assert.equal(summary(rows).countsByStatus.UNINITIALIZED, 1);
  assert.throws(() => count(rows, 'SIS'), /migration/);
});

test('malformed or unsupported explicit states fail closed', () => {
  for (const state of [null, undefined, [], 'ACTIVE', {},
    { ...joined(), status: 'UNKNOWN' }, { ...joined(), schemaVersion: 2 },
    { ...joined(), uid: 'intruder' }, { ...joined(), firstJoinedAtMs: null },
    { ...fresh(), revision: 1 }, { ...joined(), revision: 0 }]) {
    assert.throws(() => status(player(state === undefined ? joined() : state,
      state === undefined ? { participation: undefined } : {})));
  }
});

test('invalid timestamps and revisions are rejected without coercion', () => {
  for (const value of [-1, NaN, Infinity, '2000', null, undefined, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => createParticipation(value));
    assert.throws(() => move(joined(), 'LEAVE', value));
    assert.throws(() => validateParticipation({ ...joined(), revision: value }));
  }
});

test('backwards time, inconsistent history and revision overflow are refused', () => {
  assert.throws(() => move(joined(), 'LEAVE', 1999), /backwards/);
  assert.throws(() => validateParticipation({ ...joined(), firstJoinedAtMs: 5000 }));
  assert.throws(() => validateParticipation({ ...joined(), endedAtMs: 2000 }));
  assert.throws(() => validateParticipation({ ...move(joined(), 'LEAVE', 3000), endedAtMs: null }));
  assert.throws(() => move({ ...joined(), revision: Number.MAX_SAFE_INTEGER }, 'LEAVE', 3000));
});

test('time zero is a valid explicit first join time', () => {
  const state = move(createParticipation(0), 'JOIN', 0);
  assert.equal(move(state, 'JOIN', 1).firstJoinedAtMs, 0);
});

test('terminal events and arbitrary commands are not participation commands', () => {
  for (const command of ['DISCONNECT', 'LOCK_SCREEN', 'RECOVER_TERMINAL', 'ACTIVE', '', null]) {
    assert.throws(() => move(joined(), command, 3000), /Unsupported/);
  }
});

test('duplicate session identities are rejected instead of counted twice', () => {
  assert.throws(() => count([player(), player(joined(), { uid: 'different' })]), /Duplicate/);
});

test('displayed codes and shared UID do not merge distinct participant documents', () => {
  assert.equal(count([player(), player(joined(), { id: 'other-document' })]), 2);
});

test('invalid rosters, missing stable ids and unknown agencies are rejected', () => {
  for (const rows of [null, {}, [null], [player(joined(), { id: '' })],
    [player(joined(), { id: ' id ' })], [player(joined(), { agencyId: 'UNKNOWN' })]]) {
    assert.throws(() => count(rows));
  }
  assert.throws(() => count([], 'UNKNOWN'));
});

test('an empty agency has zero participants, not an implicit player', () => {
  assert.equal(count([]), 0);
  assert.equal(count([], 'SIS'), 0);
  assert.equal(count([player()], 'KGB'), 0);
});

test('no mutation of frozen input or previously calculated snapshots', () => {
  const rows = deepFreeze([player()]);
  const previous = summary(rows);
  const left = move(rows[0].participation, 'LEAVE', 3000);
  assert.equal(count([{ ...rows[0], participation: left }]), 0);
  assert.equal(previous.activeTotal, 1);
  assert.equal(rows[0].participation.status, 'ACTIVE');
  assert.ok(Object.isFrozen(previous.activeByAgency));
  assert.ok(Object.isFrozen(left));
});

test('state and summary survive JSON roundtrips', () => {
  const state = joined();
  assert.deepEqual(validateParticipation(JSON.parse(JSON.stringify(state))), state);
  assert.deepEqual(JSON.parse(JSON.stringify(summary([player()]))), summary([player()]));
});

test('all command/state pairs preserve validation or reject without mutation', () => {
  const states = [fresh(), joined(), move(joined(), 'LEAVE', 3000), move(joined(), 'REMOVE', 3000)];
  for (const state of states) {
    const before = JSON.stringify(state);
    for (const cmd of ['JOIN', 'LEAVE', 'REMOVE', 'REINSTATE']) {
      const allowed = cmd === 'REMOVE' ||
        (cmd === 'JOIN' && ['NOT_JOINED', 'ACTIVE'].includes(state.status)) ||
        (cmd === 'LEAVE' && ['ACTIVE', 'LEFT'].includes(state.status)) ||
        (cmd === 'REINSTATE' && state.status !== 'NOT_JOINED');
      if (allowed) validateParticipation(move(state, cmd, 4000));
      else assert.throws(() => move(state, cmd, 4000));
      assert.equal(JSON.stringify(state), before);
    }
  }
});
