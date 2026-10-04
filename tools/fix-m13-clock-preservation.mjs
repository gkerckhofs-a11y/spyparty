import fs from 'node:fs';
function once(s,a,b){if(s.split(a).length!==2)throw new Error('Expected one clock anchor: '+a.slice(0,100));return s.replace(a,b);}
let module=fs.readFileSync('functions/lib/course-express-award.js','utf8');
module=once(module,
 '      const clockState = unstarted ? { ...state, startedAt: now, startedGameElapsedMs: started, durationMinutes, requiredScans: required } : state;',
 `      // Shared normalization overwrites QR_RACE duration from configuration.
      // Restore this race's actual clock on every write and after terminal helpers.
      const clockFields = { startedGameElapsedMs: started, durationMinutes,
        ...(unstarted ? { startedAt: now } : Object.hasOwn(raw, "startedAt") ? { startedAt: raw.startedAt } : {}) };
      const clockState = { ...state, ...clockFields, requiredScans: required };`);
module=once(module,
 '        tx.update(playerRef, { missions: next.missions, completedMissionIds: next.completedMissionIds, activeMissionIds: next.activeMissionIds });',
 '        tx.update(playerRef, { missions: { ...next.missions, M13: { ...next.missions.M13, ...clockFields } }, completedMissionIds: next.completedMissionIds, activeMissionIds: next.activeMissionIds });');
module=once(module,
 '      tx.update(playerRef, { missions: next.missions, completedMissionIds: next.completedMissionIds, activeMissionIds: next.activeMissionIds, score: ownAfter });',
 '      tx.update(playerRef, { missions: { ...next.missions, M13: { ...next.missions.M13, ...clockFields } }, completedMissionIds: next.completedMissionIds, activeMissionIds: next.activeMissionIds, score: ownAfter });');
fs.writeFileSync('functions/lib/course-express-award.js',module);
let tests=fs.readFileSync('tests/course-express-award-cases.mjs','utf8');const end=tests.lastIndexOf('\n}');if(end<0)throw new Error('Missing test registration end');
tests=tests.slice(0,end)+`
  test('Course Express prorata: later duration setting cannot overwrite intermediate or completed stored clocks',async()=>{
    const h=fixture(),clock=h.clock();h.h.MISSION.M13.durationMinutes=60;
    await h.direct('D02');assert.deepEqual(h.clock(),clock);
    h.time(1050000);await h.direct('D03');assert.deepEqual(h.clock(),clock);
    assert.equal(h.store.get(rr('p0')).durationMinutes,5);assert.equal(h.store.get(rr('p0')).remainingMsAtAward,150000);
  });
  test('Course Express prorata: a shortened configuration does not prematurely end a race already started for five minutes',async()=>{
    const h=fixture();h.last();h.h.MISSION.M13.durationMinutes=1;h.time(1050000);
    const r=await h.direct();assert.equal(r.complete,true);assert.equal(r.remainingMs,150000);
    assert.equal(h.store.get(pp('p0')).missions.M13.durationMinutes,5);
  });
`+tests.slice(end);
fs.writeFileSync('tests/course-express-award-cases.mjs',tests);
console.log('M13_CLOCK_PRESERVED: original timer survives progress, completion and expiration; regression assertions retained');
