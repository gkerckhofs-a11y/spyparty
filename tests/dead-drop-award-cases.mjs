import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('../functions/lib/participation.js');
const Scoring = require('../functions/lib/scoring.js');
export function registerDeadDropAwardCases({ test, assert, load, plain }) {
  const sid='prorata-m03-test', root='sessions/'+sid, pp=id=>root+'/players/'+id, receipt=id=>root+'/personalAwards/M03-'+id;
  const active=()=>P.transitionParticipation(P.createParticipation(1),'JOIN',2);
  function fixture(count=8, legacy=false) {
    const initial={
      'runtime/active':{sessionId:sid,status:'RUNNING'},
      [root]:{status:'RUNNING',...(legacy?{}:{participationMode:'EXPLICIT_V1',participationSchemaVersion:1}),registrationRevision:10,
        activeParticipantCount:999,activeDistribution:{SIS:999},playerCount:35},
      [root+'/scores/SIS']:{agencyId:'SIS',score:150,personalPoints:100,agencyBonus:50,extraKeep:'preserve'},
      [root+'/scores/CIA']:{agencyId:'CIA',score:500,personalPoints:400,agencyBonus:100},
      'locations/D02':{name:'Dead Drop Alpha',enabled:true},
      [root+'/agencyMissions/M11-SIS']:{status:'ACTIVE',assignments:{p0:{locationId:'D02'}}},
      [root+'/agencyMissions/M12-SIS']:{status:'ACTIVE',progressValue:'2/4'}
    };
    for(let i=0;i<count;i++) initial[pp('p'+i)]={agentKey:'p'+i,uid:'u'+i,agencyId:'SIS',agentCode:String(i+1).padStart(3,'0'),
      participation:active(),score:15,claimedAt:'ORIGINAL',acquiredIntel:[{id:'KEEP',value:'secret'}],
      confidentialIntel:[{id:'OWN',value:'keep'}],missionRoute08:['M01','M03','M05'],completedMissionIds:['M01'],activeMissionIds:['M03'],
      missions:{M01:{status:'COMPLETE',contacts:['001','002']},M03:{status:'ACTIVE'},M05:{status:'LOCKED',progressIndex:0}}};
    initial[pp('cia')]={agencyId:'CIA',agentCode:'C01',uid:'cia',participation:active(),score:12};
    const h=load(initial);h.stub('refreshMissionConfig',async()=>{});h.stub('ensurePersonalTimedMissionStarted',async()=>{});
    h.h.MISSION.M03.pointsAgent=40;h.h.MISSION.M03.locationId='D02';
    h.h.MISSION.M03.scope='PERSONAL';h.h.MISSION.M03.enabled=true;
    h.request=(id='p0')=>({auth:{uid:'u'+id.slice(1),token:{}},data:{sessionId:sid,playerId:id,missionId:'M03',locationId:'D02'}});
    h.scan=id=>h.context.exports.scanLocation(h.request(id));
    h.complete=(id='p0',uid='u'+id.slice(1),locationId='D02')=>h.h.completePersonalMission(sid,id,'M03',{lastLocation:locationId,progressValue:'1/1'},null,{uid});
    h.depart=id=>{const p=h.store.get(pp(id));p.participation=P.transitionParticipation(p.participation,'LEAVE',3);p.uid=null;h.store.get(root).registrationRevision++;};
    h.finish=async()=>{const r=await h.complete();h.writes.length=0;return r;};
    return h;
  }
  test('Dead Drop prorata: actual scan gives 40 personal and 50 agency points for eight active members',async()=>{
    const h=fixture(),other=plain(h.store.get(root+'/scores/CIA')),next=plain(h.store.get(pp('p0')).acquiredIntel);
    const result=await h.scan();const p=h.store.get(pp('p0')),s=h.store.get(root+'/scores/SIS'),r=h.store.get(receipt('p0'));
    assert.equal(result.operation.missionId,'M03');assert.match(result.operation.instruction,/40 points personnels/);assert.match(result.operation.instruction,/50 points agence/);
    assert.equal(p.score,55);assert.equal(s.score,200);assert.equal(s.personalPoints,150);assert.equal(s.agencyBonus,50);assert.equal(s.extraKeep,'preserve');
    assert.equal(r.personalPoints,40);assert.equal(r.agencyPoints,50);assert.equal(r.agencyParticipantsAtAward,8);assert.equal(r.referenceAgencySize,10);
    assert.equal(r.policyVersion,Scoring.SCORE_POLICY_VERSION);assert.equal(p.missions.M03.status,'COMPLETE');assert.equal(p.activeMissionIds[0],'M05');
    assert.equal(p.missions.M03.agencyPointsAwarded,50);assert.equal(p.missions.M03.awardReceiptId,'M03-p0');
    assert.deepEqual(plain(p.acquiredIntel),next);assert.equal(p.claimedAt,'ORIGINAL');assert.deepEqual(plain(h.store.get(root+'/scores/CIA')),other);
  });
  for(const n of [1,7,10,30,120])test('Dead Drop prorata: '+n+' participants use the existing unrounded calculator',async()=>{
    const h=fixture(n);const result=await h.complete();const expected=Scoring.calculatePersonalAward({points:40,activeAgencyParticipants:n});
    assert.equal(result.award.agencyPoints,expected.agencyPoints);assert.equal(h.store.get(root+'/scores/SIS').score,150+expected.agencyPoints);
    assert.equal(h.store.get(pp('p0')).score,55);
  });
  test('Dead Drop prorata: all eight versus all ten equal successes contribute 400 to either agency group',async()=>{
    for(const n of [8,10]){const h=fixture(n);for(let i=0;i<n;i++)await h.complete('p'+i);
      assert.equal(h.store.get(root+'/scores/SIS').score,550);assert.equal([...h.store.keys()].filter(k=>k.startsWith(root+'/personalAwards/')).length,n);}
  });
  test('Dead Drop prorata: prepared, departed and removed members are excluded, not disconnected members',async()=>{
    const h=fixture();h.store.get(pp('p1')).uid=null;
    const template=h.store.get(pp('p1'));
    h.store.set(pp('unclaimed'),{...template,agentKey:'unclaimed',uid:'not-proof',participation:P.createParticipation(1)});
    h.store.set(pp('left'),{...template,agentKey:'left',participation:P.transitionParticipation(active(),'LEAVE',3)});
    h.store.set(pp('removed'),{...template,agentKey:'removed',participation:P.transitionParticipation(active(),'REMOVE',3)});
    const result=await h.complete();assert.equal(result.award.agencyParticipantsAtAward,8);assert.equal(result.agencyPoints,50);
  });
  test('Dead Drop prorata: identity caches and forged request amounts do not control the award',async()=>{
    const h=fixture(),r=h.request();Object.assign(r.data,{points:99999,pointsAgent:99999,agencyPoints:99999,agencyId:'CIA',activeAgencyParticipants:1});
    await h.context.exports.scanLocation(r);assert.equal(h.store.get(receipt('p0')).agencyPoints,50);assert.equal(h.store.get(root+'/scores/CIA').score,500);
  });
  test('Dead Drop prorata: retry does not recalculate the first gain after membership or configured points change',async()=>{
    const h=fixture();await h.complete();const saved=plain(h.store.get(receipt('p0')));h.depart('p7');h.h.MISSION.M03.pointsAgent=90;h.writes.length=0;
    const again=await h.complete();assert.equal(again.alreadyComplete,true);assert.equal(again.points,40);assert.equal(again.agencyPoints,50);
    assert.deepEqual(plain(h.store.get(receipt('p0'))),saved);assert.equal(h.writes.length,0);assert.equal(h.store.get(root+'/scores/SIS').score,200);
  });
  test('Dead Drop prorata: subsequent gains use the new count without rewriting earlier receipts',async()=>{
    const h=fixture();await h.complete();const before=plain(h.store.get(receipt('p0')));h.depart('p7');await h.complete('p1');
    assert.deepEqual(plain(h.store.get(receipt('p0'))),before);assert.equal(h.store.get(receipt('p1')).agencyParticipantsAtAward,7);
    assert.equal(h.store.get(receipt('p1')).agencyPoints,(40/7)*10);assert.equal(h.store.get(root+'/scores/SIS').score,200+(40/7)*10);
  });
  test('Dead Drop prorata: a late registered member is included in the next gain only',async()=>{
    const h=fixture();await h.complete();h.store.set(pp('late'),{...h.store.get(pp('p2')),agentKey:'late',uid:'late'});
    await h.complete('p1');assert.equal(h.store.get(receipt('p0')).agencyParticipantsAtAward,8);assert.equal(h.store.get(receipt('p1')).agencyParticipantsAtAward,9);
  });
  test('Dead Drop prorata: manually reactivated M03 cannot obtain a second reward',async()=>{
    const h=fixture();await h.complete();const p=h.store.get(pp('p0'));p.completedMissionIds=['M01'];p.missions.M03.status='ACTIVE';p.activeMissionIds=['M03'];h.writes.length=0;
    await assert.rejects(h.complete(),e=>e.code==='failed-precondition');assert.equal(h.writes.length,0);assert.equal(h.store.get(root+'/scores/SIS').score,200);
  });
  test('Dead Drop prorata: old completion without receipt is not migrated or granted extra points',async()=>{
    const h=fixture(),p=h.store.get(pp('p0'));p.completedMissionIds.push('M03');p.missions.M03.status='COMPLETE';p.activeMissionIds=['M05'];
    const r=await h.complete();assert.equal(r.historicalCompletion,true);assert.equal(h.writes.length,0);assert.equal(h.store.has(receipt('p0')),false);
  });
  test('Dead Drop prorata: orphan public award event blocks a fresh payment',async()=>{
    const h=fixture();h.store.set(root+'/events/PRORATA_M03__p0',{type:'MISSION_COMPLETE'});await assert.rejects(h.complete());assert.equal(h.writes.length,0);
  });
  test('Dead Drop prorata: corrupt or foreign receipt fails closed',async()=>{
    for(const change of [r=>{r.agencyPoints=900;},r=>{r.playerId='other';},r=>{r.policyVersion='UNKNOWN';}]){const h=fixture();await h.complete();change(h.store.get(receipt('p0')));h.writes.length=0;
      await assert.rejects(h.complete());assert.equal(h.writes.length,0);}
  });
  for(const state of ['READY','PAUSED','FINISHED'])test('Dead Drop prorata: '+state+' cannot receive a delayed gain',async()=>{
    const h=fixture();h.store.get(root).status=state;await assert.rejects(h.complete());assert.equal(h.writes.length,0);
  });
  test('Dead Drop prorata: archived session, lost terminal and non-active participants are rejected at award time',async()=>{
    for(const kind of ['archive','wrong-uid','LEFT','REMOVED','NOT_JOINED']){const h=fixture();
      if(kind==='archive')h.store.set('runtime/active',{sessionId:'OTHER'});
      if(kind==='wrong-uid')h.store.get(pp('p0')).uid='new-phone';
      if(['LEFT','REMOVED','NOT_JOINED'].includes(kind))h.store.get(pp('p0')).participation=kind==='NOT_JOINED'?P.createParticipation(1):P.transitionParticipation(active(),kind==='LEFT'?'LEAVE':'REMOVE',3);
      await assert.rejects(h.complete());assert.equal(h.writes.length,0);}
  });
  test('Dead Drop prorata: no internal unauthenticated bypass when M03 uses the generic helper',async()=>{
    const h=fixture();await assert.rejects(h.h.completePersonalMission(sid,'p0','M03',{lastLocation:'D02'}),e=>e.code==='permission-denied');assert.equal(h.writes.length,0);
  });
  test('Dead Drop prorata: incomplete agency roster is not guessed from UID',async()=>{
    const h=fixture();delete h.store.get(pp('p7')).participation;await assert.rejects(h.complete());assert.equal(h.writes.length,0);
  });
  test('Dead Drop prorata: another agency is not included in the current agency denominator',async()=>{
    const h=fixture();delete h.store.get(pp('cia')).participation;const r=await h.complete();assert.equal(r.agencyPoints,50);
  });
  for(const value of [-1,NaN,Infinity,'40',Number.MAX_VALUE])test('Dead Drop prorata: invalid configured points '+String(value)+' never alter scores',async()=>{
    const h=fixture();h.h.MISSION.M03.pointsAgent=value;await assert.rejects(h.complete());assert.equal(h.writes.length,0);
  });
  test('Dead Drop prorata: zero-point completion is recorded once without a fabricated score',async()=>{
    const h=fixture();h.h.MISSION.M03.pointsAgent=0;await h.complete();assert.equal(h.store.get(root+'/scores/SIS').score,150);assert.equal(h.store.get(pp('p0')).score,15);
    assert.equal(h.store.get(receipt('p0')).agencyPoints,0);h.writes.length=0;await h.complete();assert.equal(h.writes.length,0);
  });
  test('Dead Drop prorata: missing or invalid totals do not reset a score to zero',async()=>{
    for(const kind of ['missing','string','nonfinite','overflow']){const h=fixture();
      if(kind==='missing')h.store.delete(root+'/scores/SIS');if(kind==='string')h.store.get(root+'/scores/SIS').personalPoints='100';
      if(kind==='nonfinite')h.store.get(pp('p0')).score=NaN;if(kind==='overflow')h.store.get(root+'/scores/SIS').score=Number.MAX_SAFE_INTEGER;
      await assert.rejects(h.complete());assert.equal(h.writes.length,0);}
  });
  test('Dead Drop prorata: wrong location, disabled mission or inactive mission never produces a payment',async()=>{
    for(const kind of ['location','disabled','inactive']){const h=fixture();if(kind==='disabled')h.h.MISSION.M03.enabled=false;if(kind==='inactive'){h.store.get(pp('p0')).missions.M03.status='FAILED';h.store.get(pp('p0')).completedMissionIds.push('M03');}
      await assert.rejects(h.complete('p0','u0',kind==='location'?'D03':'D02'));assert.equal(h.writes.length,0);}
  });
  test('Dead Drop prorata: mission, both scores, receipt and deterministic event are committed together',async()=>{
    const h=fixture();await h.complete();assert.deepEqual(h.writes.map(w=>w.path).sort(),[pp('p0'),root+'/scores/SIS',receipt('p0'),root+'/events/PRORATA_M03__p0'].sort());
    const event=h.store.get(root+'/events/PRORATA_M03__p0');assert.equal(event.pointsAgent,40);assert.equal(event.agencyPoints,50);
    assert.equal(event.agentCode,'001');assert.equal(JSON.stringify(event).includes('secret'),false);
  });
  test('Dead Drop prorata: transaction failure before commit leaves mission, receipt and scores unchanged',async()=>{
    const h=fixture(),before=plain([...h.store]),original=h.db.runTransaction;h.db.runTransaction=fn=>original(async tx=>{
      let wrote=false,count=0;const wrap={...tx,get(ref){assert.equal(wrote,false);return tx.get(ref);}};
      for(const method of ['set','update'])wrap[method]=(...args)=>{wrote=true;if(++count===3)throw new Error('ABORT');return tx[method](...args);};return fn(wrap);
    });await assert.rejects(h.complete());assert.equal(h.writes.length,0);assert.deepEqual(plain([...h.store]),before);
  });
  test('Dead Drop prorata: a retried transaction reevaluates membership and only the committed attempt pays',async()=>{
    const h=fixture(),run=h.db.runTransaction;let discarded=false;
    h.db.runTransaction=async fn=>{if(!discarded){discarded=true;await fn({get:r=>r.get(),set(){},update(){},delete(){}});h.depart('p7');}return run(fn);};
    await h.complete();const r=h.store.get(receipt('p0'));assert.equal(r.agencyParticipantsAtAward,7);assert.equal(h.store.get(root+'/scores/SIS').score,150+(40/7)*10);assert.equal(h.writes.length,4);
  });
  test('Dead Drop prorata: delayed next-mission startup failure does not make a committed award look unpaid',async()=>{
    const h=fixture();h.stub('ensurePersonalTimedMissionStarted',async()=>{throw new Error('DELAYED_TIMER');});
    const r=await h.complete();assert.equal(r.nextMissionPending,true);assert.equal(r.completed,true);assert.equal(h.store.get(root+'/scores/SIS').score,200);
    h.stub('ensurePersonalTimedMissionStarted',async()=>{});h.writes.length=0;const retry=await h.complete();assert.equal(retry.nextMissionPending,false);assert.equal(h.writes.length,0);
  });
  test('Dead Drop prorata: historical M03 still follows its unweighted path with no new receipt',async()=>{
    const h=fixture(8,true);await h.scan();assert.equal(h.store.get(pp('p0')).score,55);assert.equal(h.store.get(root+'/scores/SIS').score,190);assert.equal(h.store.has(receipt('p0')),false);
  });
  test('Dead Drop prorata: other personal rewards still use their existing calculation in this bounded lot',async()=>{
    const h=fixture(),p=h.store.get(pp('p0'));p.missionRoute08=['M01','M06'];p.activeMissionIds=['M06'];p.missions.M03.status='LOCKED';p.missions.M06={status:'ACTIVE'};
    h.h.MISSION.M06.pointsAgent=40;await h.h.completePersonalMission(sid,'p0','M06');
    assert.equal(h.store.get(root+'/scores/SIS').score,190);assert.equal(h.store.get(pp('p0')).score,55);assert.equal(h.store.has(receipt('p0')),false);
  });
}
