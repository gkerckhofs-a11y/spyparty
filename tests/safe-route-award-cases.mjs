import { createRequire } from 'node:module';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const P = require('../functions/lib/participation.js');
const Q = require('../functions/lib/location-proof.js');
const Score = require('../functions/lib/scoring.js');

export function registerSafeRouteAwardCases({ test, assert, load, plain }) {
  const sid='m05-prorata-test', root='sessions/'+sid, pp=id=>root+'/players/'+id;
  const rr=id=>root+'/personalAwards/M05-'+id;
  const active=()=>P.transitionParticipation(P.createParticipation(1),'JOIN',2);
  function fixture(count=8,legacy=false) {
    const initial={
      'runtime/active':{sessionId:sid,status:'RUNNING'},
      [root]:{status:'RUNNING',...(legacy?{}:{participationMode:'EXPLICIT_V1',participationSchemaVersion:1}),
        activeParticipantCount:999,activeDistribution:{SIS:999},registrationRevision:8},
      [root+'/scores/SIS']:{agencyId:'SIS',score:150,personalPoints:100,agencyBonus:50,keep:'unchanged'},
      [root+'/scores/CIA']:{agencyId:'CIA',score:800,personalPoints:600,agencyBonus:200},
      [root+'/agencyMissions/M11-SIS']:{status:'ACTIVE',assignments:{p0:{locationId:'D04'}}},
      [root+'/agencyMissions/M12-SIS']:{status:'ACTIVE',progressValue:'1/4'}
    };
    for(let n=1;n<=6;n++)initial['locations/D0'+n]={name:'Lieu D0'+n,enabled:true};
    for(let i=0;i<count;i++)initial[pp('p'+i)]={uid:'u'+i,agentKey:'p'+i,agencyId:'SIS',agentCode:String(i+1).padStart(3,'0'),
      participation:active(),score:15,claimedAt:'old',acquiredIntel:[{id:'EARNED',value:'keep'}],confidentialIntel:[{id:'OWN',value:'confidential'}],
      missionRoute08:['M01','M05','M06'],completedMissionIds:['M01'],activeMissionIds:['M05'],
      missions:{M01:{status:'COMPLETE'},M05:{status:'ACTIVE',progressIndex:0,attempts:0,startedAt:'keep-time'},M06:{status:'LOCKED'}}};
    initial[pp('foreign')]={agencyId:'CIA',uid:'foreign',participation:active(),score:0};
    const h=load(initial);h.stub('refreshMissionConfig',async()=>{});h.stub('ensurePersonalTimedMissionStarted',async()=>{});
    Object.assign(h.h.MISSION.M05,{enabled:true,type:'SEQUENCE',scope:'PERSONAL',pointsAgent:50,route:['D02','D05','D04']});
    h.processor=vm.runInContext('processSequenceScan',h.context);
    h.direct=(loc='D04',id='p0',uid='u'+id.slice(1))=>h.processor(sid,id,loc,{uid});
    h.scan=(loc,id='p0',extra={})=>h.context.exports.scanLocation({auth:{uid:'u'+id.slice(1),token:{}},data:{sessionId:sid,playerId:id,missionId:'M05',locationId:loc,...extra}});
    h.replay=(id='p0',actor={uid:'u'+id.slice(1)},patch={progressIndex:3,lastLocation:'D04'})=>h.h.completePersonalMission(sid,id,'M05',patch,null,actor);
    h.last=(id='p0')=>{Object.assign(h.store.get(pp(id)).missions.M05,{progressIndex:2,lastLocation:'D05',progressValue:'2/3',attempts:2});};
    h.depart=id=>{const p=h.store.get(pp(id));p.participation=P.transitionParticipation(p.participation,'LEAVE',3);p.uid=null;h.store.get(root).registrationRevision++;};
    return h;
  }
  test('Safe Route prorata: all actual scans preserve order and award only at the third relay',async()=>{
    const h=fixture(),beforeOther=plain(h.store.get(root+'/scores/CIA')),collective=plain(h.store.get(root+'/agencyMissions/M11-SIS'));
    for(const loc of ['D02','D05']){const r=await h.scan(loc);assert.equal(r.operation.missionId,'M05');assert.equal(h.store.get(pp('p0')).score,15);assert.equal(h.store.has(rr('p0')),false);}
    const r=await h.scan('D04'),p=h.store.get(pp('p0')),s=h.store.get(root+'/scores/SIS'),receipt=h.store.get(rr('p0'));
    assert.equal(r.operation.screenType,'SUCCESS');assert.match(r.operation.instruction,/50 points personnels/);assert.match(r.operation.instruction,/62.5 points agence/);
    assert.equal(p.score,65);assert.equal(s.score,212.5);assert.equal(s.personalPoints,162.5);assert.equal(s.agencyBonus,50);assert.equal(s.keep,'unchanged');
    assert.equal(p.missions.M05.progressIndex,3);assert.equal(p.missions.M05.status,'COMPLETE');assert.equal(p.activeMissionIds[0],'M06');
    assert.equal(p.missions.M05.startedAt,'keep-time');assert.equal(p.claimedAt,'old');
    assert.deepEqual(plain(p.acquiredIntel),[{id:'EARNED',value:'keep'}]);assert.deepEqual(plain(p.confidentialIntel),[{id:'OWN',value:'confidential'}]);
    assert.deepEqual(plain(receipt.route),['D02','D05','D04']);assert.equal(receipt.agencyParticipantsAtAward,8);assert.equal(receipt.agencyPoints,62.5);
    assert.deepEqual(plain(h.store.get(root+'/scores/CIA')),beforeOther);assert.deepEqual(plain(h.store.get(root+'/agencyMissions/M11-SIS')),collective);
  });
  test('Safe Route prorata: same QR repeated immediately cannot advance to a different next relay',async()=>{
    const h=fixture();await h.scan('D02');const before=plain(h.store.get(pp('p0')));h.writes.length=0;
    const r=await h.scan('D02');assert.match(r.operation.instruction,/D05/);assert.deepEqual(plain(h.store.get(pp('p0'))),before);assert.equal(h.writes.length,0);
  });
  test('Safe Route prorata: wrong-order and outside-route points never advance or reset the route',async()=>{
    const h=fixture();for(const loc of ['D04','D05','D06']){const r=await h.scan(loc);assert.equal(r.operation.missionId,'M05');assert.match(r.operation.instruction,/D02/);}
    assert.equal(h.store.get(pp('p0')).missions.M05.progressIndex,0);assert.equal(h.writes.length,0);
  });
  test('Safe Route prorata: OPAQUE_V1 proofs are still required on every relay',async()=>{
    const h=fixture(),credentials={};Object.assign(h.store.get(root),{locationQrMode:'OPAQUE_V1',locationQrSetId:'unit-safe-route'});
    h.store.set('locationQrSets/unit-safe-route',{schemaVersion:1,enabled:true});
    for(const loc of ['D02','D05','D04']){const c=Q.createCredential(loc);credentials[loc]=c;h.store.set('locationQrSets/unit-safe-route/credentials/'+loc,c.record);}
    await assert.rejects(h.scan('D02'),e=>e.code==='permission-denied');assert.equal(h.writes.length,0);
    for(const loc of ['D02','D05','D04'])await h.scan(loc,'p0',{locationToken:credentials[loc].token});assert.equal(h.store.get(rr('p0')).agencyPoints,62.5);
    for(const c of Object.values(credentials))assert.ok(!JSON.stringify(h.writes).includes(c.token));
  });
  test('Safe Route prorata: client index, route, gain and agency parameters are ignored',async()=>{
    const h=fixture();await h.scan('D04','p0',{progressIndex:2,route:['D04'],pointsAgent:9000,agencyId:'CIA',activeAgencyParticipants:1});
    assert.equal(h.writes.length,0);h.last();await h.scan('D04','p0',{pointsAgent:9000,agencyPoints:9000,activeAgencyParticipants:1});assert.equal(h.store.get(rr('p0')).agencyPoints,62.5);
  });
  test('Safe Route prorata: generic completion helper cannot create visits or pay an unfinished mission',async()=>{
    const h=fixture();await assert.rejects(h.replay(),e=>e.code==='failed-precondition');h.last();await assert.rejects(h.replay(),e=>e.code==='failed-precondition');assert.equal(h.writes.length,0);
  });
  for(const count of [1,7,10,30,120])test('Safe Route prorata: '+count+' participants use the existing precise calculator',async()=>{
    const h=fixture(count);h.last();await h.scan('D04');const expected=Score.calculatePersonalAward({points:50,activeAgencyParticipants:count});
    assert.equal(h.store.get(rr('p0')).agencyPoints,expected.agencyPoints);assert.equal(h.store.get(root+'/scores/SIS').score,150+expected.agencyPoints);
  });
  test('Safe Route prorata: eight or ten completed teams each contribute 500 points at stable membership',async()=>{
    for(const n of [8,10]){const h=fixture(n);for(let i=0;i<n;i++){h.last('p'+i);await h.scan('D04','p'+i);}assert.equal(h.store.get(root+'/scores/SIS').score,650);}
  });
  test('Safe Route prorata: active disconnected members count; prepared and departed cards do not',async()=>{
    const h=fixture();h.store.get(pp('p1')).uid=null;const p=h.store.get(pp('p2'));
    for(const [id,status] of [['absent','NOT_JOINED'],['left','LEFT'],['removed','REMOVED']])h.store.set(pp(id),{...p,participation:status==='NOT_JOINED'?P.createParticipation(1):P.transitionParticipation(active(),status==='LEFT'?'LEAVE':'REMOVE',3)});
    h.last();await h.scan('D04');assert.equal(h.store.get(rr('p0')).agencyParticipantsAtAward,8);
  });
  test('Safe Route prorata: next gain uses new membership, earlier receipt remains untouched',async()=>{
    const h=fixture();h.last();await h.scan('D04');const first=plain(h.store.get(rr('p0')));h.depart('p7');h.last('p1');await h.scan('D04','p1');
    assert.equal(h.store.get(rr('p1')).agencyParticipantsAtAward,7);assert.deepEqual(plain(h.store.get(rr('p0'))),first);
  });
  test('Safe Route prorata: retry returns the original amounts even after route, points and membership change',async()=>{
    const h=fixture();h.last();await h.scan('D04');const first=plain(h.store.get(rr('p0')));h.depart('p7');h.h.MISSION.M05.pointsAgent=500;h.h.MISSION.M05.route=['D01'];h.writes.length=0;
    const r=await h.replay();assert.equal(r.alreadyComplete,true);assert.equal(r.points,50);assert.equal(r.agencyPoints,62.5);assert.equal(h.writes.length,0);assert.deepEqual(plain(h.store.get(rr('p0'))),first);
  });
  test('Safe Route prorata: a second final processor call pays once; stale full scan is refused by router',async()=>{
    const h=fixture();h.last();await h.direct();h.writes.length=0;const r=await h.direct();assert.equal(r.alreadyComplete,true);assert.equal(h.writes.length,0);
    await assert.rejects(h.scan('D04'),e=>e.code==='failed-precondition');assert.equal(h.store.get(root+'/scores/SIS').score,212.5);
  });
  test('Safe Route prorata: reactivating mission with a receipt cannot issue a second reward',async()=>{
    const h=fixture();h.last();await h.scan('D04');const p=h.store.get(pp('p0'));p.missions.M05.status='ACTIVE';p.completedMissionIds=['M01'];p.activeMissionIds=['M05'];p.missions.M05.progressIndex=2;h.writes.length=0;
    await assert.rejects(h.direct());assert.equal(h.writes.length,0);
  });
  test('Safe Route prorata: old successful mission without receipt is preserved without retroactive points',async()=>{
    const h=fixture(),p=h.store.get(pp('p0'));p.missions.M05.status='COMPLETE';p.missions.M05.progressIndex=3;p.completedMissionIds.push('M05');p.activeMissionIds=['M06'];
    const r=await h.replay();assert.equal(r.historicalCompletion,true);assert.equal(h.writes.length,0);assert.equal(h.store.has(rr('p0')),false);
  });
  test('Safe Route prorata: orphan event and corrupt receipt are not treated as unpaid successes',async()=>{
    const h=fixture();h.last();h.store.set(root+'/events/PRORATA_M05__p0',{missionId:'M05'});await assert.rejects(h.direct());assert.equal(h.writes.length,0);
    const other=fixture();other.last();await other.direct();other.store.get(rr('p0')).agencyPoints=999;other.writes.length=0;await assert.rejects(other.replay());assert.equal(other.writes.length,0);
  });
  for(const status of ['READY','PAUSED','FINISHED'])test('Safe Route prorata: '+status+' blocks both intermediate and final steps',async()=>{
    const h=fixture();h.store.get(root).status=status;await assert.rejects(h.direct('D02'));h.last();await assert.rejects(h.direct());assert.equal(h.writes.length,0);
  });
  test('Safe Route prorata: archived session and owner changes are checked in the progress transaction',async()=>{
    for(const kind of ['archive','uid','LEFT','REMOVED','NOT_JOINED']){const h=fixture();h.last();
      if(kind==='archive')h.store.set('runtime/active',{sessionId:'OTHER'});if(kind==='uid')h.store.get(pp('p0')).uid='new-phone';
      if(['LEFT','REMOVED','NOT_JOINED'].includes(kind))h.store.get(pp('p0')).participation=kind==='NOT_JOINED'?P.createParticipation(1):P.transitionParticipation(active(),kind==='LEFT'?'LEAVE':'REMOVE',3);
      await assert.rejects(h.direct());assert.equal(h.writes.length,0);}
  });
  test('Safe Route prorata: anonymous internal scan or replay cannot advance a player',async()=>{
    const h=fixture();await assert.rejects(h.processor(sid,'p0','D02'),e=>e.code==='permission-denied');await assert.rejects(h.replay('p0',{}),e=>e.code==='permission-denied');assert.equal(h.writes.length,0);
  });
  for(const status of ['FAILED','ABANDONED','DISABLED'])test('Safe Route prorata: raw '+status+' is not normalized into a paid success',async()=>{
    const h=fixture(),p=h.store.get(pp('p0'));p.missions.M05.status=status;p.completedMissionIds.push('M05');await assert.rejects(h.direct());assert.equal(h.writes.length,0);
  });
  test('Safe Route prorata: invalid index, route or mission state is rejected without resetting progress',async()=>{
    for(const change of [h=>{h.store.get(pp('p0')).missions.M05.progressIndex=-1;},h=>{h.store.get(pp('p0')).missions.M05.progressIndex=3;},h=>{h.store.get(pp('p0')).missions.M05.progressIndex='2';},
      h=>{h.h.MISSION.M05.route=[];},h=>{h.h.MISSION.M05.route=['not-a-location'];},h=>{h.h.MISSION.M05.enabled=false;},
      h=>{h.store.get(pp('p0')).missions.M05.status='LOCKED';h.store.get(pp('p0')).activeMissionIds=['M06'];h.store.get(pp('p0')).missionRoute08=['M01','M06','M05'];}]){
      const h=fixture();change(h);await assert.rejects(h.direct('D02'));assert.equal(h.writes.length,0);}
  });
  test('Safe Route prorata: incomplete own agency roster or missing score refuses only final award without losing previous steps',async()=>{
    for(const kind of ['roster','score']){const h=fixture();await h.scan('D02');await h.scan('D05');const before=plain(h.store.get(pp('p0')));
      if(kind==='roster')delete h.store.get(pp('p7')).participation;else h.store.delete(root+'/scores/SIS');h.writes.length=0;await assert.rejects(h.direct());
      assert.deepEqual(plain(h.store.get(pp('p0'))),before);assert.equal(h.writes.length,0);}
  });
  test('Safe Route prorata: invalid points or totals fail without an unrecorded final step',async()=>{
    for(const change of [h=>{h.h.MISSION.M05.pointsAgent=-1;},h=>{h.h.MISSION.M05.pointsAgent='50';},h=>{h.h.MISSION.M05.pointsAgent=Infinity;},
      h=>{h.store.get(root+'/scores/SIS').personalPoints='100';},h=>{h.store.get(pp('p0')).score=Number.MAX_SAFE_INTEGER;}]){const h=fixture();h.last();change(h);await assert.rejects(h.direct());assert.equal(h.writes.length,0);}
  });
  test('Safe Route prorata: a configured zero-point route completes once without giving free points',async()=>{
    const h=fixture();h.h.MISSION.M05.pointsAgent=0;h.last();await h.direct();assert.equal(h.store.get(root+'/scores/SIS').score,150);assert.equal(h.store.get(pp('p0')).score,15);
    assert.equal(h.store.get(rr('p0')).agencyPoints,0);h.writes.length=0;await h.replay();assert.equal(h.writes.length,0);
  });
  test('Safe Route prorata: configured route length is preserved and displayed instead of hardcoded three',async()=>{
    const h=fixture();h.h.MISSION.M05.route=['D02','D05'];let r=await h.scan('D02');assert.match(r.operation.stateLabel,/1\/2/);
    r=await h.scan('D05');assert.match(r.operation.stateLabel,/2\/2/);assert.equal(h.store.get(rr('p0')).route.length,2);
  });
  test('Safe Route prorata: revisiting a previous point when the route explicitly requests it remains possible',async()=>{
    const h=fixture();h.h.MISSION.M05.route=['D02','D05','D02'];await h.scan('D02');await h.scan('D05');await h.scan('D02');assert.equal(h.store.get(rr('p0')).locationId,'D02');
  });
  test('Safe Route prorata: final step, personal and agency scores, receipt and event commit as four writes',async()=>{
    const h=fixture();h.last();await h.direct();assert.deepEqual(h.writes.map(w=>w.path).sort(),[pp('p0'),root+'/scores/SIS',rr('p0'),root+'/events/PRORATA_M05__p0'].sort());
  });
  test('Safe Route prorata: mid-transaction failure preserves previous step and all totals',async()=>{
    const h=fixture();h.last();const before=plain([...h.store]),run=h.db.runTransaction;
    h.db.runTransaction=fn=>run(async tx=>{let wrote=false,count=0;const wrap={...tx,get:r=>{assert.equal(wrote,false);return tx.get(r);}};
      for(const method of ['set','update'])wrap[method]=(...args)=>{wrote=true;if(++count===3)throw new Error('ABORT');return tx[method](...args);};return fn(wrap);});
    await assert.rejects(h.direct());assert.equal(h.writes.length,0);assert.deepEqual(plain([...h.store]),before);
  });
  test('Safe Route prorata: retry of an intermediate callback recomputes the index rather than overwriting progress',async()=>{
    const h=fixture(),run=h.db.runTransaction;let first=true;
    h.db.runTransaction=async fn=>{if(first){first=false;await fn({get:r=>r.get(),set(){},update(){}});Object.assign(h.store.get(pp('p0')).missions.M05,{progressIndex:1,lastLocation:'D02',attempts:1});}return run(fn);};
    const r=await h.direct('D02');assert.equal(r.wrongOrder,true);assert.equal(r.expected,'D05');assert.equal(h.writes.length,0);assert.equal(h.store.get(pp('p0')).missions.M05.progressIndex,1);
  });
  test('Safe Route prorata: final callback retry recalculates live membership once, without double payment',async()=>{
    const h=fixture();h.last();const run=h.db.runTransaction;let first=true;
    h.db.runTransaction=async fn=>{if(first){first=false;await fn({get:r=>r.get(),set(){},update(){}});h.depart('p7');}return run(fn);};
    await h.direct();assert.equal(h.store.get(rr('p0')).agencyParticipantsAtAward,7);assert.equal(h.store.get(root+'/scores/SIS').score,150+(50/7)*10);assert.equal(h.writes.length,4);
  });
  test('Safe Route prorata: failure to start the following timer is reported separately from the paid reward',async()=>{
    const h=fixture();h.last();h.stub('ensurePersonalTimedMissionStarted',async()=>{throw new Error('TIMER');});const r=await h.scan('D04');
    assert.match(r.operation.instruction,/Gain enregistré/);assert.equal(h.store.get(root+'/scores/SIS').score,212.5);
    h.stub('ensurePersonalTimedMissionStarted',async()=>{});h.writes.length=0;const retry=await h.replay();assert.equal(retry.nextMissionPending,false);assert.equal(h.writes.length,0);
  });
  test('Safe Route prorata: historical sessions keep their ordered nonweighted reward path',async()=>{
    const h=fixture(8,true);for(const loc of ['D02','D05','D04'])await h.scan(loc);assert.equal(h.store.get(pp('p0')).score,65);assert.equal(h.store.get(root+'/scores/SIS').score,200);assert.equal(h.store.has(rr('p0')),false);
  });
  test('Safe Route prorata: Eyes Only remains the explicit user exception without coefficient or new receipt',async()=>{
    const h=fixture(),p=h.store.get(pp('p0'));p.missionRoute08=['M01','M04'];p.activeMissionIds=['M04'];p.missions.M04={status:'ACTIVE'};p.missions.M05.status='LOCKED';h.h.MISSION.M04.pointsAgent=30;
    await h.h.completePersonalMission(sid,'p0','M04');assert.equal(h.store.get(pp('p0')).score,45);assert.equal(h.store.get(root+'/scores/SIS').score,180);assert.equal(h.store.has(root+'/personalAwards/M04-p0'),false);
  });
}
