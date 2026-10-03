import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  SCORE_POLICY_VERSION,
  REFERENCE_AGENCY_SIZE,
  calculatePersonalAward,
  calculateCollectiveAward
} = require('../functions/lib/scoring.js');

const personal = (points, count) => calculatePersonalAward({
  points, activeAgencyParticipants: count
});

function closeTo(actual, expected) {
  assert.ok(Math.abs(actual - expected) <= 1e-10 * Math.max(1, Math.abs(expected)),
    `Expected ${actual} to be close to ${expected}`);
}

test('policy uses the agreed reference of ten agents', () => {
  assert.equal(REFERENCE_AGENCY_SIZE, 10);
  assert.equal(SCORE_POLICY_VERSION, 'agency-prorata-v1');
});

test('eight participants: 40 personal points contribute 50 agency points', () => {
  assert.deepEqual(personal(40, 8), {
    policyVersion: 'agency-prorata-v1', kind: 'PERSONAL', rawPoints: 40,
    personalPoints: 40, agencyPoints: 50, agencyParticipantsAtAward: 8,
    referenceAgencySize: 10
  });
});

test('ten participants: personal and agency points are both 40', () => {
  assert.equal(personal(40, 10).agencyPoints, 40);
});

test('same performance at stable headcounts produces equal agency totals', () => {
  for (const count of [1, 2, 3, 7, 8, 9, 10, 12, 30, 40, 120]) {
    let total = 0;
    for (let i = 0; i < count; i++) total += personal(40, count).agencyPoints;
    closeTo(total, 400);
  }
});

test('all supported positive headcounts and representative point rewards', () => {
  for (let count = 1; count <= 120; count++) {
    for (const points of [0, 0.5, 20, 30, 40, 50, 70, 80, 100, 300]) {
      const result = personal(points, count);
      assert.equal(result.personalPoints, points);
      closeTo(result.agencyPoints * count, points * 10);
    }
  }
});

test('fractional contributions are not rounded by the calculator', () => {
  const value = personal(40, 7).agencyPoints;
  closeTo(value, 400 / 7);
  assert.notEqual(value, Math.round(value));
  assert.notEqual(value, Number(value.toFixed(2)));
});

test('collective bonuses remain unweighted and add no personal points', () => {
  for (const points of [0, 70, 100, 120, 300]) {
    const value = calculateCollectiveAward({ points });
    assert.equal(value.kind, 'COLLECTIVE');
    assert.equal(value.personalPoints, 0);
    assert.equal(value.agencyPoints, points);
    assert.equal(value.policyVersion, SCORE_POLICY_VERSION);
  }
});

test('personal contributions and one collective bonus balance independently', () => {
  for (const count of [8, 10, 12]) {
    closeTo(personal(40, count).agencyPoints * count
      + calculateCollectiveAward({ points: 100 }).agencyPoints, 500);
  }
});

test('zero participants is rejected, including for a zero-point personal award', () => {
  assert.throws(() => personal(40, 0), RangeError);
  assert.throws(() => personal(0, 0), RangeError);
});

test('invalid, missing or coerced participation counts are rejected', () => {
  for (const count of [-1, 1.5, NaN, Infinity, -Infinity, '8', null, undefined,
    true, {}, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => personal(40, count), RangeError);
  }
});

test('invalid, missing, negative or coerced reward points are rejected', () => {
  for (const points of [-1, NaN, Infinity, -Infinity, '40', null, undefined, true, {}]) {
    assert.throws(() => personal(points, 8), RangeError);
    assert.throws(() => calculateCollectiveAward({ points }), RangeError);
  }
  assert.throws(() => calculatePersonalAward(), RangeError);
  assert.throws(() => calculateCollectiveAward(), RangeError);
});

test('numeric overflow is rejected rather than stored as infinity', () => {
  assert.throws(() => personal(Number.MAX_VALUE, 1), RangeError);
  assert.ok(Number.isFinite(personal(Number.MAX_VALUE, 10).agencyPoints));
});

test('a later join affects only the newly calculated award snapshot', () => {
  const previous = personal(40, 8);
  const next = personal(40, 10);
  assert.equal(previous.agencyPoints, 50);
  assert.equal(previous.agencyParticipantsAtAward, 8);
  assert.equal(next.agencyPoints, 40);
  assert.equal(previous.agencyPoints, 50);
});

test('a later departure does not rewrite an earlier calculated snapshot', () => {
  const previous = personal(40, 10);
  const next = personal(40, 8);
  assert.equal(previous.agencyPoints, 40);
  assert.equal(previous.agencyParticipantsAtAward, 10);
  assert.equal(next.agencyPoints, 50);
});

test('inputs stay unchanged and returned snapshots are immutable', () => {
  const input = Object.freeze({ points: 40, activeAgencyParticipants: 8 });
  const result = calculatePersonalAward(input);
  assert.deepEqual(input, { points: 40, activeAgencyParticipants: 8 });
  assert.ok(Object.isFrozen(result));
  assert.throws(() => { result.agencyPoints = 99; }, TypeError);
  assert.ok(Object.isFrozen(calculateCollectiveAward({ points: 100 })));
});

test('snapshots serialize with sufficient calculation metadata', () => {
  const result = personal(40, 7);
  const restored = JSON.parse(JSON.stringify(result));
  assert.deepEqual(restored, result);
  closeTo(restored.rawPoints * restored.referenceAgencySize
    / restored.agencyParticipantsAtAward, restored.agencyPoints);
});
