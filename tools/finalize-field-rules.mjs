import fs from 'node:fs';
function once(s,a,b){if(s.split(a).length!==2)throw new Error('Expected exact finalization anchor '+a.slice(0,90));return s.replace(a,b);}
let integration=fs.readFileSync('tools/integrate-field-rules.mjs','utf8');
integration=once(integration,"run=once(run,'    applyMissionMeta(missionMeta || {});',", "run=once(run,'\\n    applyMissionMeta(missionMeta || {});',");
integration=once(integration,"'    if (player.fieldRulesVersion === \"FIELD_V2\") await prepareFieldAccess(sessionId, playerId);\\n    applyMissionMeta(missionMeta || {});');", "'\\n    if (player.fieldRulesVersion === \"FIELD_V2\") await prepareFieldAccess(sessionId, playerId);\\n    applyMissionMeta(missionMeta || {});');");
fs.writeFileSync('tools/integrate-field-rules.mjs',integration);
let service=fs.readFileSync('functions/lib/field-rules.js','utf8');
service=once(service,'const pool = snap.docs.map(d => ({ id: d.id, ...d.data() }))','const pool = snap.docs.map(d => ({ ...d.data(), id: d.id }))');
service=once(service,'if (!runtime.exists || runtime.data().sessionId !== sid || (running && ss.data().status !== "RUNNING"))',
 'if (!runtime.exists || runtime.data().sessionId !== sid || !["READY", "RUNNING", "PAUSED", "FINISHED"].includes(ss.data().status) || (running && ss.data().status !== "RUNNING"))');
service=once(service,'      const member = c.ref.collection("memberships").doc(request.auth.uid);',
 '      if (c.player.missions?.M13?.assignedLocations) assignedRaceMission(getMission("M13"), c.session, c.player);\n      const member = c.ref.collection("memberships").doc(request.auth.uid);');
fs.writeFileSync('functions/lib/field-rules.js',service);
let test=fs.readFileSync('tests/departure-terminal.test.mjs','utf8');
test=once(test,'all seven subscriptions through the gate','all eight subscriptions including the final through the gate');
test=once(test,'assert.equal((block.match(/watch\\(/g)||[]).length,7);','assert.equal((block.match(/watch\\(/g)||[]).length,8);\n  assert.match(block,/watch\\(sessionRef.collection\\("fieldFinalPublic"\\)/);');
fs.writeFileSync('tests/departure-terminal.test.mjs',test);
console.log('FIELD_FINALIZED: precise anchors, immutable IDs, invalid assignments rejected before writes and final subscription guarded');
