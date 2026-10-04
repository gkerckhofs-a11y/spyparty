import { createRequire } from 'node:module';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const P = require('../functions/lib/participation.js');
const Q = require('../functions/lib/location-proof.js');
const Scoring = require('../functions/lib/scoring.js');

export function registerCourseExpressAwardCases({ test, assert, load, plain }) {
  const sid='m13-prorata-test',root='sessions/'+sid,pp=id=>root+'/players/'+id,rr=id=>root+'/personalAwards/M13-'+id;
  const active=()=>P.transitionParticipation(P.createParticipation(1),'JOIN',2);
  function fixture(count=8,legacy=false){
    const data={'runtime/active':{sessionId:sid,status:'RUNNING'},
      [root]:{status:'RUNNING',totalPausedMs:0,...(legacy?{}:{participationMode:'EXPLICIT_V1',participationSchemaVersion:1}),
        registrationRevision:8,activeParticipantCount:999,activeDistribution:{SIS:999}},
      [root+'/scores/SIS']:{agencyId:'SIS',score:150,personalPoints:100,agencyBonus:50,keep:'preserve'},
      [root+'/scores/CIA']:{agencyId:'CIA',score:800,personalPoints:600,agencyBonus:200},
      [root+'/agencyMissions/M11-SIS']:{status:'ACTIVE',assignments:{p0:{locationId:'D03'}}},
      [root+'/agencyMissions/M12-SIS']:{status:'ACTIVE',progressValue:'2/4'}};
    for(let i=1;i<=6;i++)data['locations/D0'+i]={name:'Poste D0'+i,enabled:true};
    for(let i=0;i<count;i++)data[pp('p'+i)]={agentKey:'p'+i,uid:'u'+i,agencyId:'SIS',agentCode:String(i+1).padStart(3,'0'),
      participation:active(),score:15,claimedAt:'ORIGINAL',acquiredIntel:[{id:'EARNED',value:'keep'}],confidentialIntel:[{id:'OWN',value:'keep'}],
      missionRoute08:['M01','M13','M04'],completedMissionIds:['M01'],activeMissionIds:['M13'],
      missions:{M01:{status:'COMPLETE'},M13:{status:'ACTIVE',scannedLocations:[],startedGameElapsedMs:0,durationMinutes:5,requiredScans:2},M04:{status:'LOCKED'}}};
    data[pp('other')]={agencyId:'CIA',uid:'cia',score:0,participation:active()};
    const h=load(data);h.stub('refreshMissionConfig',async()=>{});h.stub('ensurePersonalTimedMissionStarted',async()=>{});
    Object.assign(h.h.MISSION.M13,{enabled:true,scope:'PERSONAL',type:'QR_RACE',pointsAgent:40,durationMinutes:5,requiredScans:2,allowedLocations:['D02','D03','D04'],ordered:false});
    h.context.__now=1000000;vm.runInContext('Date.now=()=>__now;',h.context);
    h.timestamp=ms=>{h.context.__time=ms;return vm.runInContext('Timestamp.fromMillis(__time)',h.context);};
    h.store.get(root).startedAt=h.timestamp(900000);
    for(let i=0;i<count;i++)h.store.get(pp('p'+i)).missions.M13.startedAt=h.timestamp(900000);
    h.processor=vm.runInContext('processQrRaceScan',h.context);
    h.expire=vm.runInContext('expirePersonalTimedMissionIfNeeded',h.context);
    h.start=vm.runInContext('ensurePersonalTimedMissionStarted',h.context);
    h.request=(loc='D03',id='p0',extra={})=>({auth:{uid:'u'+id.slice(1),token:{}},data:{sessionId:sid,playerId:id,missionId:'M13',locationId:loc,...extra}});
    h.scan=(loc,id,extra)=>h.context.exports.scanLocation(h.request(loc,id,extra));
    h.direct=(loc='D03',id='p0',uid='u'+id.slice(1),mission='M13')=>h.processor(sid,id,loc,mission,{uid});
    h.replay=(id='p0',actor={uid:'u'+id.slice(1)})=>h.h.completePersonalMission(sid,id,'M13',{scannedLocations:['D02','D03'],progressValue:'2/2'},null,actor);
    h.last=(id='p0')=>{Object.assign(h.store.get(pp(id)).missions.M13,{scannedLocations:['D02'],progressValue:'1/2',lastLocation:'D02'});};
    h.time=ms=>{h.context.__now=ms;};
    h.depart=id=>{const p=h.store.get(pp(id));p.participation=P.transitionParticipation(p.participation,'LEAVE',3);p.uid=null;h.store.get(root).registrationRevision++;};
    h.clock=()=>plain({start:h.store.get(pp('p0')).missions.M13.startedAt,elapsed:h.store.get(pp('p0')).missions.M13.startedGameElapsedMs,duration:h.store.get(pp('p0')).missions.M13.durationMinutes});
    return h;
  }
  test('Course Express prorata: distinct real scans reward the last point only without changing the running clock',async()=>{
    const h=fixture(),clock=h.clock(),others=plain(h.store.get(root+'/scores/CIA')),flash=plain(h.store.get(root+'/agencyMissions/M11-SIS'));
    let r=await h.scan('D02');assert.equal(r.operation.missionId,'M13');assert.equal(h.store.get(pp('p0')).score,15);assert.equal(h.store.has(rr('p0')),false);
    h.time(1050000);r=await h.scan('D03');const p=h.store.get(pp('p0')),s=h.store.get(root+'/scores/SIS'),receipt=h.store.get(rr('p0'));
    assert.equal(r.operation.screenType,'SUCCESS');assert.match(r.operation.instruction,/40 points personnels/);assert.match(r.operation.instruction,/50 points agence/);
    assert.equal(p.score,55);assert.equal(s.score,200);assert.equal(s.personalPoints,150);assert.equal(s.agencyBonus,50);assert.equal(s.keep,'preserve');
    assert.equal(receipt.agencyParticipantsAtAward,8);assert.equal(receipt.remainingMsAtAward,150000);assert.equal(receipt.durationMinutes,5);
    assert.deepEqual(h.clock(),clock);assert.deepEqual(plain(h.store.get(root+'/scores/CIA')),others);assert.deepEqual(plain(h.store.get(root+'/agencyMissions/M11-SIS')),flash);
    assert.equal(p.missions.M13.status,'COMPLETE');assert.equal(p.activeMissionIds[0],'M04');assert.equal(p.claimedAt,'ORIGINAL');
    assert.deepEqual(plain(p.acquiredIntel),[{id:'EARNED',value:'keep'}]);assert.deepEqual(plain(p.confidentialIntel),[{id:'OWN',value:'keep'}]);
  });
  test('Course Express prorata: duplicate QR is read-only and never restarts the clock',async()=>{
    const h=fixture();await h.direct('D02');const clock=h.clock();h.time(1100000);h.writes.length=0;
    const r=await h.direct('D02');assert.equal(r.duplicate,true);assert.equal(r.count,1);assert.equal(r.remainingMs,100000);assert.equal(h.writes.length,0);assert.deepEqual(h.clock(),clock);
  });
  test('Course Express prorata: QR outside configured locations is rejected without counting or extending time',async()=>{
    const h=fixture(),before=plain(h.store.get(pp('p0')));const r=await h.direct('D06');assert.equal(r.rejected,true);assert.equal(r.reason,'NOT_ALLOWED');assert.equal(h.writes.length,0);assert.deepEqual(plain(h.store.get(pp('p0'))),before);
  });
  test('Course Express prorata: optional ordered mode retains order and duplicate checks',async()=>{
    const h=fixture();h.h.MISSION.M13.ordered=true;let r=await h.direct('D03');assert.equal(r.wrongOrder,true);assert.equal(r.expected,'D02');assert.equal(h.writes.length,0);
    await h.direct('D02');r=await h.direct('D02');assert.equal(r.duplicate,true);r=await h.direct('D03');assert.equal(r.complete,true);
  });
  test('Course Express prorata: unordered mode and empty allowed list retain the existing mechanics',async()=>{
    const h=fixture();h.h.MISSION.M13.allowedLocations=[];await h.scan('D06');const r=await h.scan('D01');assert.equal(r.operation.screenType,'SUCCESS');assert.deepEqual(plain(h.store.get(rr('p0')).scannedLocations),['D06','D01']);
  });
  test('Course Express prorata: protected sessions still require the right opaque proof at each point',async()=>{
    const h=fixture(),credentials={};Object.assign(h.store.get(root),{locationQrMode:'OPAQUE_V1',locationQrSetId:'unit-race'});h.store.set('locationQrSets/unit-race',{schemaVersion:1,enabled:true});
    for(const id of ['D02','D03']){const c=Q.createCredential(id);credentials[id]=c;h.store.set('locationQrSets/unit-race/credentials/'+id,c.record);}
    await assert.rejects(h.scan('D02'),e=>e.code==='permission-denied');assert.equal(h.writes.length,0);
    await h.scan('D02','p0',{locationToken:credentials.D02.token});await assert.rejects(h.scan('D03','p0',{locationToken:credentials.D02.token}));
    await h.scan('D03','p0',{locationToken:credentials.D03.token});assert.equal(h.store.get(rr('p0')).agencyPoints,50);
  });
  for(const [offset,success] of [[-1,true],[0,false],[1,false]])test('Course Express prorata: final scan at deadline '+offset+'ms '+(success?'succeeds':'fails without points'),async()=>{
    const h=fixture();h.last();h.time(1200000+offset);const r=await h.direct();
    assert.equal(!!r.complete,success);assert.equal(h.store.has(rr('p0')),success);assert.equal(h.store.get(pp('p0')).score,success?55:15);
    if(!success){assert.equal(r.expired,true);assert.equal(h.store.get(pp('p0')).missions.M13.status,'FAILED');assert.deepEqual(plain(h.store.get(pp('p0')).missions.M13.scannedLocations),['D02']);assert.equal(h.store.get(root+'/scores/SIS').score,150);}
  });
  test('Course Express prorata: expired duplicate or excluded point fails the mission rather than reviving it',async()=>{
    for(const location of ['D02','D06']){const h=fixture();h.last();h.time(1200000);const r=await h.direct(location);assert.equal(r.expired,true);assert.equal(h.store.has(rr('p0')),false);}
  });
  test('Course Express prorata: pause blocks scans and resume subtracts paused duration instead of restarting',async()=>{
    const h=fixture();h.last();const originalClock=h.clock();h.time(1100000);Object.assign(h.store.get(root),{status:'PAUSED',pausedAt:h.timestamp(1100000)});
    await assert.rejects(h.direct());assert.equal(h.writes.length,0);h.time(1500000);await assert.rejects(h.direct());assert.equal(h.writes.length,0);
    Object.assign(h.store.get(root),{status:'RUNNING',pausedAt:null,totalPausedMs:400000});
    const r=await h.direct();assert.equal(r.complete,true);assert.equal(r.remainingMs,100000);assert.deepEqual(h.clock(),originalClock);
  });
  test('Course Express prorata: countdown started at mission activation is not replaced by first scan time',async()=>{
    const h=fixture();
    // Use the actual function source independently of the fixture's next-mission stub.
    const fs=require('node:fs');const source=fs.readFileSync(require.resolve('../functions/index.js'),'utf8');
    const from=source.indexOf('async function ensurePersonalTimedMissionStarted('),to=source.indexOf('async function expirePersonalTimedMissionIfNeeded(',from);
    const start=vm.runInContext('('+source.slice(from,to).trim()+')',h.context);
    const raw=h.store.get(pp('p0')).missions.M13;delete raw.startedAt;delete raw.startedGameElapsedMs;delete raw.durationMinutes;
    h.time(1000000);await start(sid,'p0');const clock=h.clock();h.time(1060000);await h.direct('D02');assert.deepEqual(h.clock(),clock);
    assert.equal(h.store.get(pp('p0')).missions.M13.startedGameElapsedMs,100000);
  });
  test('Course Express prorata: a not-yet-started empty mission gets one guarded initial clock, not a repeat reset',async()=>{
    const h=fixture(),raw=h.store.get(pp('p0')).missions.M13;delete raw.startedAt;delete raw.startedGameElapsedMs;delete raw.durationMinutes;
    let r=await h.direct('D02');assert.equal(r.remainingMs,300000);const clock=h.clock();h.time(1030000);r=await h.direct('D02');assert.equal(r.remainingMs,270000);assert.deepEqual(h.clock(),clock);
  });
  test('Course Express prorata: recorded duration wins over a later change to mission settings',async()=>{
    const h=fixture();h.h.MISSION.M13.durationMinutes=60;h.last();h.time(1200000);const r=await h.direct();assert.equal(r.expired,true);assert.equal(h.store.get(pp('p0')).missions.M13.durationMinutes,5);
  });
  test('Course Express prorata: partial progress without a clock is refused, not restarted with extra time',async()=>{
    const h=fixture();h.last();delete h.store.get(pp('p0')).missions.M13.startedGameElapsedMs;await assert.rejects(h.direct());assert.equal(h.writes.length,0);
  });
  test('Course Express prorata: invalid timer state, elapsed origin and session clock are rejected without repair',async()=>{
    for(const change of [h=>{h.store.get(pp('p0')).missions.M13.startedGameElapsedMs=-1;},h=>{h.store.get(pp('p0')).missions.M13.startedGameElapsedMs='0';},
      h=>{h.store.get(pp('p0')).missions.M13.startedGameElapsedMs=200000;},h=>{h.store.get(pp('p0')).missions.M13.durationMinutes=0;},
      h=>{h.store.get(root).totalPausedMs=-1;},h=>{h.store.get(root).startedAt=null;}]){const h=fixture();change(h);await assert.rejects(h.direct('D02'));assert.equal(h.writes.length,0);}
  });
  for(const n of [1,7,10,30,120])test('Course Express prorata: '+n+' participants use the exact existing calculator',async()=>{
    const h=fixture(n);h.last();await h.scan('D03');const expected=Scoring.calculatePersonalAward({points:40,activeAgencyParticipants:n});
    assert.equal(h.store.get(rr('p0')).agencyPoints,expected.agencyPoints);assert.equal(h.store.get(root+'/scores/SIS').score,150+expected.agencyPoints);
  });
  test('Course Express prorata: eight or ten agents completing at stable membership each contribute 400 points',async()=>{
    for(const n of [8,10]){const h=fixture(n);for(let i=0;i<n;i++){h.last('p'+i);await h.direct('D03','p'+i);}assert.equal(h.store.get(root+'/scores/SIS').score,550);}
  });
  test('Course Express prorata: disconnected active members count but unjoined, left and removed cards do not',async()=>{
    const h=fixture();h.store.get(pp('p1')).uid=null;const p=h.store.get(pp('p2'));
    for(const status of ['NOT_JOINED','LEFT','REMOVED'])h.store.set(pp(status),{...p,participation:status==='NOT_JOINED'?P.createParticipation(1):P.transitionParticipation(active(),status==='LEFT'?'LEAVE':'REMOVE',3)});
    h.last();await h.direct();assert.equal(h.store.get(rr('p0')).agencyParticipantsAtAward,8);
  });
  test('Course Express prorata: request time, points, membership and scanned-list overrides are ignored',async()=>{
    const h=fixture();await h.scan('D02','p0',{scannedLocations:['D02','D03'],requiredScans:1,pointsAgent:9000,agencyId:'CIA',now:0,remainingMs:999999});
    assert.equal(h.store.has(rr('p0')),false);await h.scan('D03');assert.equal(h.store.get(rr('p0')).agencyPoints,50);assert.equal(h.store.get(root+'/scores/CIA').score,800);
  });
  test('Course Express prorata: helper cannot finish a running mission from fabricated scans',async()=>{
    const h=fixture();h.last();await assert.rejects(h.replay());assert.equal(h.writes.length,0);
  });
  test('Course Express prorata: replay keeps receipt, timing and amounts after membership/configuration changes',async()=>{
    const h=fixture();h.last();await h.direct();const before=plain(h.store.get(rr('p0')));h.depart('p7');h.time(9999999);
    Object.assign(h.h.MISSION.M13,{pointsAgent:999,durationMinutes:100,requiredScans:4,allowedLocations:['D05']});h.writes.length=0;
    const r=await h.replay();assert.equal(r.alreadyComplete,true);assert.equal(r.points,40);assert.equal(r.agencyPoints,50);assert.equal(h.writes.length,0);assert.deepEqual(plain(h.store.get(rr('p0'))),before);
  });
  test('Course Express prorata: subsequent awards use new membership without rewriting prior successes',async()=>{
    const h=fixture();h.last();await h.direct();const before=plain(h.store.get(rr('p0')));h.depart('p7');h.last('p1');await h.direct('D03','p1');
    assert.equal(h.store.get(rr('p1')).agencyParticipantsAtAward,7);assert.deepEqual(plain(h.store.get(rr('p0'))),before);
  });
  test('Course Express prorata: repeated completion processor pays once; outer route refuses a stale finished scan',async()=>{
    const h=fixture();h.last();await h.direct();h.writes.length=0;assert.equal((await h.direct()).alreadyComplete,true);assert.equal(h.writes.length,0);
    await assert.rejects(h.scan('D03'));assert.equal(h.store.get(root+'/scores/SIS').score,200);
  });
  test('Course Express prorata: corrupt receipt, scans or reactivated mission cannot grant a second award',async()=>{
    for(const change of [h=>{h.store.get(rr('p0')).agencyPoints=999;},h=>{h.store.get(rr('p0')).remainingMsAtAward=0;},
      h=>{h.store.get(pp('p0')).missions.M13.status='ACTIVE';},h=>{h.store.get(pp('p0')).missions.M13.scannedLocations=['D02'];}]){
      const h=fixture();h.last();await h.direct();change(h);h.writes.length=0;await assert.rejects(h.replay());assert.equal(h.writes.length,0);}
  });
  test('Course Express prorata: historical completion has no retroactive points or receipt',async()=>{
    const h=fixture(),p=h.store.get(pp('p0'));Object.assign(p.missions.M13,{status:'COMPLETE',scannedLocations:['D02','D03']});p.completedMissionIds.push('M13');p.activeMissionIds=['M04'];
    assert.equal((await h.replay()).historicalCompletion,true);assert.equal(h.writes.length,0);assert.equal(h.store.has(rr('p0')),false);
  });
  test('Course Express prorata: orphan success event is not interpreted as an unpaid race',async()=>{
    const h=fixture();h.last();h.store.set(root+'/events/PRORATA_M13__p0',{missionId:'M13'});await assert.rejects(h.direct());assert.equal(h.writes.length,0);
  });
  for(const status of ['READY','PAUSED','FINISHED'])test('Course Express prorata: '+status+' cannot validate or expire a race through a late scan',async()=>{
    const h=fixture();h.last();h.time(1300000);h.store.get(root).status=status;await assert.rejects(h.direct());assert.equal(h.writes.length,0);
  });
  test('Course Express prorata: archive, stolen terminal or nonparticipant is rejected again inside the scan transaction',async()=>{
    for(const kind of ['archive','uid','LEFT','REMOVED','NOT_JOINED']){const h=fixture();h.last();
      if(kind==='archive')h.store.set('runtime/active',{sessionId:'OTHER'});if(kind==='uid')h.store.get(pp('p0')).uid='different-phone';
      if(['LEFT','REMOVED','NOT_JOINED'].includes(kind))h.store.get(pp('p0')).participation=kind==='NOT_JOINED'?P.createParticipation(1):P.transitionParticipation(active(),kind==='LEFT'?'LEAVE':'REMOVE',3);
      await assert.rejects(h.direct());assert.equal(h.writes.length,0);}
  });
  test('Course Express prorata: missing actor or wrong chosen mission cannot invoke the internal scan path',async()=>{
    const h=fixture();await assert.rejects(h.processor(sid,'p0','D02','M13'));await assert.rejects(h.direct('D02','p0','u0','M05'));await assert.rejects(h.replay('p0',{}));assert.equal(h.writes.length,0);
  });
  test('Course Express prorata: terminal failed/abandoned states cannot be normalized into a rewarded completion',async()=>{
    for(const status of ['FAILED','ABANDONED','DISABLED']){const h=fixture(),p=h.store.get(pp('p0'));p.missions.M13.status=status;p.completedMissionIds.push('M13');await assert.rejects(h.direct());assert.equal(h.writes.length,0);}
  });
  test('Course Express prorata: corrupt scan history or impossible configuration is refused without silent deduplication',async()=>{
    for(const change of [h=>{h.store.get(pp('p0')).missions.M13.scannedLocations=['D02','D02'];},h=>{h.store.get(pp('p0')).missions.M13.scannedLocations='D02';},
      h=>{h.h.MISSION.M13.requiredScans=0;},h=>{h.h.MISSION.M13.requiredScans='2';},h=>{h.h.MISSION.M13.requiredScans=4;},
      h=>{h.h.MISSION.M13.allowedLocations=['D02','D02'];},h=>{h.h.MISSION.M13.enabled=false;}]){const h=fixture();change(h);await assert.rejects(h.direct('D02'));assert.equal(h.writes.length,0);}
  });
  test('Course Express prorata: incomplete roster or invalid score leaves the last valid scan and time untouched',async()=>{
    for(const change of [h=>{delete h.store.get(pp('p7')).participation;},h=>h.store.delete(root+'/scores/SIS'),h=>{h.store.get(root+'/scores/SIS').personalPoints='100';},
      h=>{h.h.MISSION.M13.pointsAgent=-1;},h=>{h.h.MISSION.M13.pointsAgent=Infinity;},h=>{h.store.get(pp('p0')).score=Number.MAX_SAFE_INTEGER;}]){
      const h=fixture();h.last();change(h);const p=plain(h.store.get(pp('p0')));await assert.rejects(h.direct());assert.equal(h.writes.length,0);assert.deepEqual(plain(h.store.get(pp('p0'))),p);}
  });
  test('Course Express prorata: zero-point race still completes and records one receipt',async()=>{
    const h=fixture();h.h.MISSION.M13.pointsAgent=0;h.last();await h.direct();assert.equal(h.store.get(root+'/scores/SIS').score,150);assert.equal(h.store.get(rr('p0')).agencyPoints,0);h.writes.length=0;await h.replay();assert.equal(h.writes.length,0);
  });
  test('Course Express prorata: terminal reward is exactly four atomic writes with no key or intel in the event',async()=>{
    const h=fixture();h.last();await h.direct();assert.deepEqual(h.writes.map(w=>w.path).sort(),[pp('p0'),root+'/scores/SIS',rr('p0'),root+'/events/PRORATA_M13__p0'].sort());
    assert.equal(h.store.get(root+'/events/PRORATA_M13__p0').pointsAgent,40);assert.ok(!JSON.stringify(h.store.get(root+'/events/PRORATA_M13__p0')).includes('confidential'));
  });
  test('Course Express prorata: transaction abort restores neither points nor a false final scan',async()=>{
    const h=fixture();h.last();const before=plain([...h.store]),run=h.db.runTransaction;
    h.db.runTransaction=fn=>run(async tx=>{let wrote=false,count=0;const wrapped={...tx,get:r=>{assert.equal(wrote,false);return tx.get(r);}};
      for(const method of ['set','update'])wrapped[method]=(...args)=>{wrote=true;if(++count===3)throw new Error('ABORT');return tx[method](...args);};return fn(wrapped);});
    await assert.rejects(h.direct());assert.equal(h.writes.length,0);assert.deepEqual(plain([...h.store]),before);
  });
  test('Course Express prorata: callback retry after deadline expires instead of using a stale successful result',async()=>{
    const h=fixture();h.last();h.time(1199999);const run=h.db.runTransaction;let first=true;
    h.db.runTransaction=async fn=>{if(first){first=false;await fn({get:r=>r.get(),set(){},update(){}});h.time(1200000);}return run(fn);};
    const r=await h.direct();assert.equal(r.expired,true);assert.equal(h.store.has(rr('p0')),false);assert.equal(h.store.get(pp('p0')).score,15);assert.equal(h.writes.length,2);
  });
  test('Course Express prorata: retry rechecks roster and commits only the updated contribution',async()=>{
    const h=fixture();h.last();const run=h.db.runTransaction;let first=true;
    h.db.runTransaction=async fn=>{if(first){first=false;await fn({get:r=>r.get(),set(){},update(){}});h.depart('p7');}return run(fn);};
    await h.direct();assert.equal(h.store.get(rr('p0')).agencyParticipantsAtAward,7);assert.equal(h.store.get(root+'/scores/SIS').score,150+(40/7)*10);assert.equal(h.writes.length,4);
  });
  test('Course Express prorata: retry rereads visited points and does not count the same QR twice',async()=>{
    const h=fixture(),run=h.db.runTransaction;let first=true;
    h.db.runTransaction=async fn=>{if(first){first=false;await fn({get:r=>r.get(),set(){},update(){}});h.last();}return run(fn);};
    const r=await h.direct('D02');assert.equal(r.duplicate,true);assert.equal(h.writes.length,0);assert.equal(h.store.get(pp('p0')).score,15);
  });
  test('Course Express prorata: retry during pause discards the attempted progress and reward',async()=>{
    const h=fixture();h.last();const run=h.db.runTransaction;let first=true;
    h.db.runTransaction=async fn=>{if(first){first=false;await fn({get:r=>r.get(),set(){},update(){}});h.store.get(root).status='PAUSED';}return run(fn);};
    await assert.rejects(h.direct());assert.equal(h.store.has(rr('p0')),false);assert.equal(h.writes.length,0);
  });
  test('Course Express prorata: the existing expiry helper cannot reopen a paid race or duplicate its reward',async()=>{
    const h=fixture();h.last();await h.direct();h.time(1500000);h.writes.length=0;await h.expire(sid,'p0','M13');assert.equal(h.writes.length,0);assert.equal(h.store.get(pp('p0')).missions.M13.status,'COMPLETE');
    const e=fixture();e.last();e.time(1200000);await e.expire(sid,'p0','M13');e.writes.length=0;assert.equal((await e.direct()).alreadyExpired,true);assert.equal(e.writes.length,0);assert.equal(e.store.has(rr('p0')),false);
  });
  test('Course Express prorata: next-timer failures do not conceal committed success or expiration',async()=>{
    for(const expired of [false,true]){const h=fixture();h.last();if(expired)h.time(1200000);h.stub('ensurePersonalTimedMissionStarted',async()=>{throw new Error('NEXT_TIMER');});
      const r=await h.direct();assert.equal(r.nextMissionPending,true);assert.equal(!!r.complete,!expired);assert.equal(h.store.get(pp('p0')).score,expired?15:55);
      h.stub('ensurePersonalTimedMissionStarted',async()=>{});h.writes.length=0;assert.equal((await h.replay()).nextMissionPending,false);assert.equal(h.writes.length,0);}
  });
  test('Course Express prorata: legacy sessions keep unweighted reward and existing countdown',async()=>{
    const h=fixture(8,true);await h.scan('D02');await h.scan('D03');assert.equal(h.store.get(pp('p0')).score,55);assert.equal(h.store.get(root+'/scores/SIS').score,190);assert.equal(h.store.has(rr('p0')),false);
  });
  test('Course Express prorata: M04 still receives its configured unweighted amount as explicitly requested',async()=>{
    const h=fixture(),p=h.store.get(pp('p0'));p.missionRoute08=['M01','M04'];p.activeMissionIds=['M04'];p.missions.M04={status:'ACTIVE'};p.missions.M13.status='LOCKED';h.h.MISSION.M04.pointsAgent=30;
    await h.h.completePersonalMission(sid,'p0','M04');assert.equal(h.store.get(root+'/scores/SIS').score,180);assert.equal(h.store.has(root+'/personalAwards/M04-p0'),false);
  });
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

}
