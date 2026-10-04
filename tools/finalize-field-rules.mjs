import fs from 'node:fs';
function once(s,a,b){if(s.split(a).length!==2)throw new Error('Expected exact finalization anchor '+a.slice(0,90));return s.replace(a,b);}
let integration=fs.readFileSync('tools/integrate-field-rules.mjs','utf8');
integration=once(integration,"run=once(run,'    applyMissionMeta(missionMeta || {});',", "run=once(run,'\\n    applyMissionMeta(missionMeta || {});',");
integration=once(integration,"'    if (player.fieldRulesVersion === \"FIELD_V2\") await prepareFieldAccess(sessionId, playerId);\\n    applyMissionMeta(missionMeta || {});');", "'\\n    if (player.fieldRulesVersion === \"FIELD_V2\") await prepareFieldAccess(sessionId, playerId);\\n    applyMissionMeta(missionMeta || {});');");
fs.writeFileSync('tools/integrate-field-rules.mjs',integration);
let service=fs.readFileSync('functions/lib/field-rules.js','utf8');
service=once(service,'const pool = snap.docs.map(d => ({ id: d.id, ...d.data() }))','const pool = snap.docs.map(d => ({ ...d.data(), id: d.id }))');
// Client status must not mark another or finished session as a live membership.
service=once(service,'if (!runtime.exists || runtime.data().sessionId !== sid || (running && ss.data().status !== "RUNNING"))',
 'if (!runtime.exists || runtime.data().sessionId !== sid || !["READY", "RUNNING", "PAUSED", "FINISHED"].includes(ss.data().status) || (running && ss.data().status !== "RUNNING"))');
fs.writeFileSync('functions/lib/field-rules.js',service);
console.log('FIELD_FINALIZED: precise anchors; location ids remain authoritative');
