import fs from 'node:fs';
const read=p=>fs.readFileSync(p,'utf8');
function once(s,a,b){if(s.split(a).length!==2)throw new Error('Expected one infiltration anchor '+a.slice(0,100));return s.replace(a,b);}
let server=read('functions/index.js');
server=once(server,'async function completePersonalMission(sessionId, playerId, missionId, patch = {}, intelReward = null, actor = {}) {',
 `async function completePersonalMission(sessionId, playerId, missionId, patch = {}, intelReward = null, actor = {}) {
  if (missionId === "M14") {
    const previous = await infiltrationAward.replay({ sessionId, playerId, actorUid: actor.uid });
    if (previous.handled) return previous;
  }`);
const begin=server.indexOf('exports.submitInfiltration = onCall('),end=server.indexOf('exports.sendOrganizerNotification =',begin);
if(begin<0||end<=begin)throw new Error('Infiltration boundaries missing');
let block=server.slice(begin,end);
block=once(block,'  await departures.guard(request);',
 `  await departures.guard(request);
  const revised = await runFieldInfiltration(request);
  if (revised.handled) return revised;`);
server=server.slice(0,begin)+block+server.slice(end);
server+=`

const infiltrationAward = require("./lib/infiltration-award").createInfiltrationAward({
  db, Timestamp, HttpsError, getMission: () => MISSION.M14,
  normalizePlayerMissions, withMissionCompletion, intelFromTarget: infiltrationIntelFromTarget
});
async function runFieldInfiltration(request) {
  const sessionId = clean(request.data?.sessionId), playerId = clean(request.data?.playerId);
  const result = await infiltrationAward.submit({ sessionId, playerId, actorUid: request.auth.uid, targetToken: normalizeToken(request.data?.targetToken) });
  if (result.handled && result.status === "SUCCESS") {
    try { await ensurePersonalTimedMissionStarted(sessionId, playerId); }
    catch (_) { result.followupPending = true; result.message += " Gain enregistré ; actualisez le terminal pour la mission suivante."; }
  }
  return result;
}
`;
let tests=read('tests/runtime.test.mjs');
tests=once(tests,"import { registerContactMissionsCases } from './contact-missions-cases.mjs';","import { registerContactMissionsCases } from './contact-missions-cases.mjs';\nimport { registerInfiltrationAwardCases } from './infiltration-award-cases.mjs';");
tests=once(tests,"'./lib/contact-missions'].includes(name)","'./lib/contact-missions','./lib/infiltration-award'].includes(name)");
tests+='\nregisterInfiltrationAwardCases({test,assert,load,plain});\n';
fs.writeFileSync('functions/index.js',server);fs.writeFileSync('tests/runtime.test.mjs',tests);
console.log('INFILTRATION_INTEGRATED: weighted personal contribution, unchanged capped transfer, separate losses; no negative earned bonuses');
