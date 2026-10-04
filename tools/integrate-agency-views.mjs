import fs from 'node:fs';
const read=f=>fs.readFileSync(f,'utf8');
function once(s,a,b){if(s.split(a).length!==2)throw new Error('Expected one agency-view anchor: '+a.slice(0,100));return s.replace(a,b);}
let server=read('functions/index.js');
const start=server.indexOf('exports.claimAgent = onCall('),end=server.indexOf('exports.releaseMyAgent = onCall(',start);
let claim=server.slice(start,end);
claim=once(claim,'  const appConfigSnap =',`  if (session.eventRulesVersion === 2) {
    await agencyViews.bind(sessionId, playerId, request.auth.uid);
    if (["READY", "RUNNING"].includes(session.status)) {
      const assigned = await eventRules.ensureCourse({auth: request.auth, data: {sessionId, playerId}});
      player = {...player, eventRulesVersion: 2, courseTargets: assigned.targets};
    }
    await agencyViews.syncAgency(sessionId, player.agencyId);
  }
  const appConfigSnap =`);
server=server.slice(0,start)+claim+server.slice(end);
server+='\n\nconst agencyViews = require("./lib/agency-views").createAgencyViews({db, HttpsError});\nexports.syncAgencyPublicView = onDocumentWritten({document: "sessions/{sessionId}/agencyMissions/{docId}", retry: true}, async event => {\n  await agencyViews.sync(event.params.sessionId, event.params.docId);\n});\n';
let front=read('public/app.js');
front=once(front,'watch(sessionRef.collection("agencyMissions").where("agencyId", "==", initialPlayer.agencyId), snap => {',
 'watch(sessionRef.collection(initialPlayer.eventRulesVersion === 2 ? "agencyViews" : "agencyMissions").where("agencyId", "==", initialPlayer.agencyId), snap => {');
let rules=read('firestore.rules');
rules=once(rules,'    // MASTER :',`    function eventV2(sessionId) {
      return get(/databases/$(database)/documents/sessions/$(sessionId)).data.get('eventRulesVersion', 0) == 2;
    }
    function ownsAgencyView(sessionId, agencyId) {
      let binding = get(/databases/$(database)/documents/sessions/$(sessionId)/terminalAccess/$(request.auth.uid)).data;
      let player = get(/databases/$(database)/documents/sessions/$(sessionId)/players/$(binding.playerId)).data;
      return player.uid == request.auth.uid && player.agencyId == agencyId && binding.agencyId == agencyId
        && player.participation.status == 'ACTIVE';
    }

    // MASTER :`);
rules=once(rules,'      match /agencyMissions/{docId} {\n        allow read: if signedIn();',
 '      match /agencyMissions/{docId} {\n        allow read: if organizer() || (signedIn() && !eventV2(sessionId));');
rules=once(rules,'      match /public/{docId} {',`      match /agencyViews/{docId} {
        allow read: if organizer() || (signedIn() && ownsAgencyView(sessionId, resource.data.agencyId));
        allow write: if false;
      }
      match /terminalAccess/{uid} {
        allow read: if organizer() || (signedIn() && request.auth.uid == uid);
        allow write: if false;
      }

      match /public/{docId} {`);
let tests=read('tests/runtime.test.mjs');
tests=once(tests,"'./lib/contact-awards'].includes(name)","'./lib/contact-awards','./lib/agency-views'].includes(name)");
let core=read('functions/lib/event-rules-core.js');
core=once(core,'!/[A-Z]+/.test(previous.password)','!/^[A-Z]+$/.test(previous.password)');
for(const [f,c]of Object.entries({'functions/index.js':server,'public/app.js':front,'firestore.rules':rules,'tests/runtime.test.mjs':tests,'functions/lib/event-rules-core.js':core}))fs.writeFileSync(f,c);
console.log('AGENCY_VIEWS_INTEGRATED: own-agency live displays without private codes; legacy sessions retain compatibility');
