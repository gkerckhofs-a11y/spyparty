'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const c = require('../functions/light/core');
const protocols = Object.fromEntries(c.AGENCIES.map(a => [a, {approachPhrase:`approach-${a}`, confirmationPhrase:`reply-${a}`, gesture:`gesture-${a}`} ]));

// Independent final ledger: set comparisons instead of the production scoring predicate.
function ledger(e, agency) {
  const present = c.entries(e).filter(p => p.present);
  const board = e.boards[agency];
  let correct = 0, complete = 0, bonus = 0;
  for (const p of present) if (board[p.id] === p.agencyId) correct++;
  for (const other of c.AGENCIES.filter(a => a !== agency)) {
    const actual = present.filter(p => p.agencyId === other).map(p => p.id).sort();
    const guessed = present.filter(p => board[p.id] === other).map(p => p.id).sort();
    if (actual.length && JSON.stringify(actual) === JSON.stringify(guessed)) complete++;
  }
  for (const p of present.filter(p => p.agencyId === agency && p.doubleAgent)) {
    const target = p.doubleAgent.targetAgencyId;
    if (e.boards[target][p.id] === target) bonus += e.pointsInfiltration;
  }
  return {correct, complete, points:correct * e.pointsCorrect + complete * e.pointsComplete + bonus};
}

for (const size of [4, 8, 16, 40, 100, 200, 500]) for (const doubles of [false, true]) {
  test(`10 complete games: ${size} initial players, doubles=${doubles}`, () => {
    for (let run = 0; run < 10; run++) {
      const e = c.createEvent(`simulation-${size}-${doubles}-${run}`, {
        name:'Simulation fictive', maxParticipants:500, doubles,
        pointsCorrect:run % 3, pointsComplete:run % 5, pointsInfiltration:run % 7,
        revealAt:100
      }, protocols, 0);
      for (let i = 0; i < size; i++) {
        const p = c.register(e, {firstName:'Fictif', lastName:String(i), email:`agent${i}@example.test`}, 1).participant;
        c.presence(e, p.id, true);
      }
      const roster = c.entries(e);
      const counts = c.AGENCIES.map(a => roster.filter(p => p.agencyId === a).length);
      assert.ok(Math.max(...counts) - Math.min(...counts) <= 1);
      c.transition(e, 'ready', 10);
      assert.equal(roster.filter(p => p.doubleAgent).length, doubles ? 4 : 0);
      assert.equal(new Set(Object.values(e.targets)).size, 4);
      for (const a of c.AGENCIES) assert.notEqual(e.targets[a], a);
      for (const p of roster) {
        assert.equal(c.register(e, {email:p.email}, 20).participant.id, p.id);
        assert.equal(c.dossier(e, p.id, 99).agencyId, undefined);
        const d = c.dossier(e, p.id, 100);
        assert.equal(d.agencyId, p.agencyId);
        for (const other of c.AGENCIES.filter(a => a !== p.agencyId)) {
          assert.ok(!JSON.stringify(d).includes(`reply-${other}`));
          assert.ok(!JSON.stringify(d).includes(`gesture-${other}`));
        }
      }
      if (size >= 8) {
        const absent = roster.find(p => p.doubleAgent) || roster[0];
        c.presence(e, absent.id, false);
        if (doubles) assert.equal(c.entries(e).filter(p => p.doubleAgent).length, 4);
      }
      c.transition(e, 'start', 100);
      if (size < 500) {
        for (const manual of [false, true]) {
          const p = c.register(e, {firstName:'Retardataire', lastName:String(manual), email:`late${manual}@example.test`}, 101, manual).participant;
          assert.equal(p.present, true);
          assert.equal(p.doubleAgent, null);
        }
      }
      for (const a of c.AGENCIES) {
        const actor = c.entries(e).find(p => p.present && p.agencyId === a);
        if (!actor) continue;
        c.entries(e).filter(p => p.present).forEach((p, i) => {
          const choice = (i + run + c.AGENCIES.indexOf(a)) % 6;
          const guess = choice === 0 ? null : choice <= 3 ? p.agencyId : c.AGENCIES[(i + run) % 4];
          c.assign(e, actor.id, p.id, guess, 101);
        });
      }
      if (run % 2 === 0) {
        const departing = c.entries(e).find(p => p.present && p.doubleAgent) || roster[0];
        c.presence(e, departing.id, false);
        for (const a of c.AGENCIES) assert.equal(e.boards[a][departing.id], undefined);
      }
      const expected = Object.fromEntries(c.AGENCIES.map(a => [a, ledger(e, a)]));
      c.transition(e, 'close', 200);
      for (const row of e.result.rankings) {
        const actual = {correct:row.correct, complete:row.complete, points:row.points};
        assert.deepEqual(actual, expected[row.agencyId]);
      }
      const frozen = JSON.stringify(e.result);
      c.transition(e, 'close', 201);
      assert.equal(JSON.stringify(e.result), frozen);
      assert.throws(() => c.presence(e, roster[0].id, true));
      assert.throws(() => c.assign(e, roster[0].id, roster[0].id, 'CIA', 201));
      assert.equal(c.finalView(e).roster, undefined);
      c.transition(e, 'reveal', 202);
      assert.equal(c.finalView(e).roster.length, c.entries(e).filter(p => p.present).length);
      assert.equal(JSON.stringify(e.result), frozen);
    }
  });
}
