import { createRequire } from 'node:module';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const P = require('../functions/lib/participation.js');

export function registerContactMissionAwardCases({ test, assert, load, plain }) {
  const sid='contact-award-test',root='sessions/'+sid,pp=id=>root+'/players/'+id,rr=(mid,id)=>root+'/personalAwards/'+mid+'-'+id;
  const active=()=>P.transitionParticipation(P.createParticipation(1),'JOIN',2);
  function fixture() {
    const data={'runtime/active':{sessionId:sid,status:'RUNNING'},[root]:{status:'RUNNING',participationMode:'EXPLICIT_V1',participationSchemaVersion:1,
      registrationRevision:8,activeParticipantCount:999,activeDistribution:{SIS:999,CIA:999}}};
    for(const [agency,ids] of [['SIS',['a','b','c']],['CIA',['d','e']],['KGB',['k']]]) {
      data[root+'/scores/'+agency]={agencyId:agency,score:100,personalPoints:50,agencyBonus:50,keep:'preserved'};
      ids.forEach((id,i)=>{data[pp(id)]={id,agentKey:id,uid:'u-'+id,agentCode:agency==='SIS'?String(i+1).padStart(3,'0'):agency==='CIA'?'C0'+(i+1):'K12-845',
        agencyId:agency,participation:active(),score:10,claimedAt:'ORIGINAL',foreignContactTargetAgencyId:agency==='SIS'?'CIA':'SIS',
        missionRoute08:['M01','M07','M13','M04'],completedMissionIds:[],activeMissionIds:['M01'],
        missions:{M01:{status:'ACTIVE',contacts:[]},M07:{status:'LOCKED'},M13:{status:'LOCKED',durationMinutes:5,startedGameElapsedMs:42}},
        confidentialIntel:[{id:'SECRET',value:'retain'}],acquiredIntel:[{id:'EARNED',value:'retain'}]};});
    }
    const h=load(data);h.stub('refreshMissionConfig',async()=>{});h.stub('ensurePersonalTimedMissionStarted',async()=>{});
    h.stub('syncFullCellForAgency',async()=>{});h.stub('syncFlashDepartureDependencies',async()=>({supported:false}));h.stub('syncIntelAvailability',async()=>({supported:false}));
    h.h.MISSION.M01.requiredContacts=2;h.h.MISSION.M01.pointsAgent=30;h.h.MISSION.M07.pointsAgent=40;
    h.service=vm.runInContext('contactMissionAwards',h.context);
    h.req=(id,code)=>({auth:{uid:'u-'+id,token:{}},data:{sessionId:sid,playerId:id,targetCode:code}});
    h.family=(id,code)=>h.context.exports.submitFamilyContact(h.req(id,code));
    h.request=(id,code)=>h.context.exports.requestForeignContact(h.req(id,code));
    h.confirm=(id,cid='M07__a__d')=>h.context.exports.confirmForeignContact({auth:{uid:'u-'+id,token:{}},data:{sessionId:sid,playerId:id,contactId:cid}});
    h.foreign=id=>{const p=h.store.get(pp(id));p.missions.M01.status='COMPLETE';p.completedMissionIds=['M01'];p.missions.M07={status:'ACTIVE'};p.activeMissionIds=['M07'];};
    h.drop=id=>{const p=h.store.get(pp(id));p.participation=P.transitionParticipation(p.participation,'LEAVE',3);p.uid=null;h.store.get(root).registrationRevision++;};
    h.sync=()=>h.h.syncContactDepartureDependencies(sid);
    h.direct=(method,id,targetId)=>h.service[method]({sessionId:sid,playerId:id,actorUid:'u-'+id,
      ...(method==='confirmForeign'?{contactId:targetId||'M07__a__d'}:{targetPlayerId:targetId})});
    return h;
  }
  test('Contact gains: Family Reunion needs reciprocal distinct encounters and aggregates both completions safely',async()=>{
    const h=fixture();let result=await h.family('a','002');assert.equal(result.status,'PENDING');assert.equal(h.store.get(pp('a')).score,10);
    await h.family('a','002');await h.family('b','001');assert.equal(h.store.get(pp('a')).score,10);
    await h.family('c','001');await h.family('a','003');assert.equal(h.store.get(pp('a')).score,40);assert.equal(h.store.get(rr('M01','a')).agencyPoints,100);
    await h.family('b','003');result=await h.family('c','002');
    assert.equal(result.awards.length,2);assert.equal(h.store.get(root+'/scores/SIS').score,400);assert.equal(h.store.get(root+'/scores/SIS').personalPoints,350);
    for(const id of ['a','b','c']){assert.equal(h.store.get(pp(id)).score,40);assert.equal(h.store.get(rr('M01',id)).agencyParticipantsAtAward,3);}
    assert.equal(h.store.get(root+'/scores/SIS').agencyBonus,50);assert.equal(h.store.get(root+'/scores/SIS').keep,'preserved');
  });
  test('Contact gains: confirming Family contacts preserves codes, unread notification, dossiers and prior clock details',async()=>{
    const h=fixture();h.h.MISSION.M01.requiredContacts=1;h.h.MISSION.M13.durationMinutes=60;
    await h.family('a','2');const notePath=pp('b')+'/notifications/M01__a__b';h.store.get(notePath).read=true;h.store.get(notePath).privateKeep='note';
    const p=plain(h.store.get(pp('a')));await h.family('b','1');
    assert.deepEqual(plain(h.store.get(pp('a')).missions.M01.contacts),['002']);assert.equal(h.store.get(notePath).read,true);assert.equal(h.store.get(notePath).privateKeep,'note');
    assert.equal(h.store.get(notePath).status,'CONFIRMED');assert.equal(h.store.get(pp('a')).missions.M13.durationMinutes,5);
    assert.equal(h.store.get(pp('a')).missions.M13.startedGameElapsedMs,42);assert.deepEqual(plain(h.store.get(pp('a')).acquiredIntel),p.acquiredIntel);
    assert.deepEqual(plain(h.store.get(pp('a')).confidentialIntel),p.confidentialIntel);assert.equal(h.store.get(pp('a')).claimedAt,'ORIGINAL');
  });
  test('Contact gains: M07 uses explicit recipient confirmation and awards each eligible agency with its own denominator',async()=>{
    const h=fixture();h.foreign('a');h.foreign('d');await h.request('a','C01');await h.request('d','001');assert.equal(h.store.get(root+'/contacts/M07__a__d').status,'PENDING');
    await assert.rejects(h.confirm('a'));const result=await h.confirm('d');assert.equal(result.awards.length,2);
    assert.equal(h.store.get(pp('a')).score,50);assert.equal(h.store.get(pp('d')).score,50);
    assert.equal(h.store.get(rr('M07','a')).agencyPoints,(40/3)*10);assert.equal(h.store.get(rr('M07','d')).agencyPoints,200);
    assert.equal(h.store.get(root+'/scores/SIS').score,100+(40/3)*10);assert.equal(h.store.get(root+'/scores/CIA').score,300);
  });
  test('Contact gains: receiver can help without its own M07 active, or with a different agency target, without a free reward',async()=>{
    for(const mode of ['locked','different']){const h=fixture();h.foreign('a');if(mode==='different'){h.foreign('d');h.store.get(pp('d')).foreignContactTargetAgencyId='KGB';}
      await h.request('a','C01');const result=await h.confirm('d');assert.equal(result.awards.length,1);assert.equal(h.store.get(pp('d')).score,10);
      assert.equal(h.store.has(rr('M07','d')),false);assert.equal(h.store.get(root+'/scores/CIA').score,100);}
  });
  test('Contact gains: already confirmed M07 can serve the later eligible participant, never repay the original player',async()=>{
    const h=fixture();h.foreign('a');await h.request('a','C01');await h.confirm('d');const before=plain(h.store.get(rr('M07','a')));
    h.foreign('d');await h.request('d','001');assert.equal(h.store.get(pp('d')).score,50);assert.deepEqual(plain(h.store.get(rr('M07','a'))),before);
    const score=plain(h.store.get(root+'/scores/CIA'));h.writes.length=0;await h.confirm('d');assert.equal(h.writes.length,0);assert.deepEqual(plain(h.store.get(root+'/scores/CIA')),score);
  });
  test('Contact gains: departure reconciliation completes an earned lowered Family goal with the same prorata receipt',async()=>{
    const h=fixture();await h.family('a','002');await h.family('b','001');h.drop('b');h.drop('c');await h.sync();
    assert.equal(h.store.get(pp('a')).missions.M01.status,'COMPLETE');assert.deepEqual(plain(h.store.get(pp('a')).missions.M01.contacts),['002']);
    assert.equal(h.store.get(rr('M01','a')).agencyPoints,300);assert.equal(h.store.get(rr('M01','a')).completionReason,'AVAILABLE_CONTACTS_RECONCILED');
    assert.equal(h.store.get(root+'/scores/SIS').score,400);h.writes.length=0;await h.sync();assert.equal(h.writes.length,0);
  });
  test('Contact gains: all pending requests are cancelled on departure but confirmed encounters and awarded points stay',async()=>{
    const h=fixture();h.h.MISSION.M01.requiredContacts=1;await h.family('a','002');await h.family('b','001');
    const confirmed=plain(h.store.get(root+'/contacts/M01__a__b')),receipt=plain(h.store.get(rr('M01','a')));
    h.foreign('a');await h.request('a','C01');h.drop('d');await h.sync();assert.equal(h.store.get(root+'/contacts/M07__a__d').status,'CANCELLED');
    assert.deepEqual(plain(h.store.get(root+'/contacts/M01__a__b')),confirmed);assert.deepEqual(plain(h.store.get(rr('M01','a'))),receipt);
    h.store.get(pp('d')).participation=P.transitionParticipation(h.store.get(pp('d')).participation,'REINSTATE',4);h.store.get(pp('d')).uid='u-d';
    await assert.rejects(h.confirm('d'));assert.equal(h.store.get(root+'/contacts/M07__a__d').status,'CANCELLED');
  });
  test('Contact gains: isolated player still waits, and returning colleagues do not grow a previously lowered goal',async()=>{
    const h=fixture();h.drop('b');h.drop('c');await h.sync();assert.equal(h.store.get(pp('a')).missions.M01.contactAvailability,'WAITING_FOR_COLLEAGUE');
    assert.equal(h.store.get(pp('a')).score,10);assert.equal(h.store.has(rr('M01','a')),false);
    const b=h.store.get(pp('b'));b.participation=P.transitionParticipation(b.participation,'REINSTATE',4);b.uid='u-b';await h.sync();
    assert.equal(h.store.get(pp('a')).missions.M01.effectiveRequiredContacts,1);await h.family('a','002');await h.family('b','001');assert.equal(h.store.get(rr('M01','a')).agencyParticipantsAtAward,2);
  });
  test('Contact gains: active participants without phones count; client points and cached counts are ignored',async()=>{
    const h=fixture();h.foreign('a');h.store.get(pp('b')).uid=null;await h.request('a','C01');
    await h.context.exports.confirmForeignContact({auth:{uid:'u-d',token:{}},data:{sessionId:sid,playerId:'d',contactId:'M07__a__d',pointsAgent:9000,agencyPoints:9000,activeAgencyParticipants:1}});
    assert.equal(h.store.get(rr('M07','a')).agencyParticipantsAtAward,3);assert.equal(h.store.get(rr('M07','a')).personalPoints,40);
  });
  test('Contact gains: old completed missions and historical receipts are not migrated or paid again',async()=>{
    const h=fixture();h.h.MISSION.M01.requiredContacts=1;const a=h.store.get(pp('a'));a.missions.M01.status='COMPLETE';a.completedMissionIds=['M01'];a.activeMissionIds=['M07'];
    h.store.set(rr('M01','a'),{missionId:'M01',playerId:'a',points:30,completedAt:'old'});const before=plain(h.store.get(rr('M01','a')));
    await h.family('b','001');await h.family('a','002');assert.equal(h.store.get(pp('a')).score,10);assert.deepEqual(plain(h.store.get(rr('M01','a'))),before);
  });
  test('Contact gains: generic helper cannot create an unconfirmed encounter; receipt/mission corruption fails closed',async()=>{
    for(const mid of ['M01','M07']){const h=fixture();if(mid==='M07')h.foreign('a');
      await assert.rejects(h.h.completePersonalMission(sid,'a',mid,{contacts:['002','003'],lastInput:'C01'},null,{uid:'u-a'}));assert.equal(h.writes.length,0);}
    const h=fixture();h.foreign('a');await h.request('a','C01');await h.confirm('d');h.store.get(pp('a')).missions.M07.status='ACTIVE';h.store.get(pp('a')).completedMissionIds=['M01'];h.store.get(pp('a')).activeMissionIds=['M07'];
    h.writes.length=0;await assert.rejects(h.direct('confirmForeign','d'));assert.equal(h.writes.length,0);
  });
  test('Contact gains: same agency, wrong target, self contact and invalid confirmation actor cannot grant points',async()=>{
    const h=fixture();h.foreign('a');
    await assert.rejects(h.request('a','K12-845'));await assert.rejects(h.request('a','002'));await assert.rejects(h.family('b','C01'));await assert.rejects(h.family('b','002'));
    await h.request('a','C01');await assert.rejects(h.confirm('e'));await assert.rejects(h.confirm('a'));assert.equal(h.store.get(pp('a')).score,10);
  });
  test('Contact gains: session, owner and both participants are reread even without the departure cleanup',async()=>{
    for(const kind of ['PAUSED','FINISHED','READY','archive','owner','LEFT','REMOVED']){const h=fixture();h.foreign('a');await h.request('a','C01');h.writes.length=0;
      if(['PAUSED','FINISHED','READY'].includes(kind))h.store.get(root).status=kind;
      if(kind==='archive')h.store.set('runtime/active',{sessionId:'other'});if(kind==='owner')h.store.get(pp('d')).uid='new-phone';
      if(['LEFT','REMOVED'].includes(kind))h.store.get(pp('a')).participation=P.transitionParticipation(h.store.get(pp('a')).participation,kind==='LEFT'?'LEAVE':'REMOVE',3);
      await assert.rejects(h.direct('confirmForeign','d'));assert.equal(h.writes.length,0);assert.equal(h.store.get(root+'/contacts/M07__a__d').status,'PENDING');}
  });
  test('Contact gains: invalid rewards or either agency score abort both M07 awards and the contact confirmation',async()=>{
    for(const change of [h=>{h.h.MISSION.M07.pointsAgent=-1;},h=>{h.store.get(root+'/scores/CIA').score='100';},h=>{h.store.delete(root+'/scores/SIS');}]){
      const h=fixture();h.foreign('a');h.foreign('d');await h.request('a','C01');change(h);h.writes.length=0;await assert.rejects(h.direct('confirmForeign','d'));
      assert.equal(h.writes.length,0);assert.equal(h.store.get(root+'/contacts/M07__a__d').status,'PENDING');assert.equal(h.store.get(pp('a')).score,10);assert.equal(h.store.get(pp('d')).score,10);}
  });
  test('Contact gains: zero configured reward validates once and stores both receipts without invented points',async()=>{
    const h=fixture();h.foreign('a');h.foreign('d');h.h.MISSION.M07.pointsAgent=0;await h.request('a','C01');await h.confirm('d');
    for(const id of ['a','d']){assert.equal(h.store.get(pp(id)).score,10);assert.equal(h.store.get(rr('M07',id)).agencyPoints,0);}
    h.writes.length=0;await h.confirm('d');assert.equal(h.writes.length,0);
  });
  test('Contact gains: all reads precede writes and an aborted confirmation leaves both rewards and notification pending',async()=>{
    const h=fixture();h.foreign('a');h.foreign('d');await h.request('a','C01');const before=plain([...h.store]);h.writes.length=0;const run=h.db.runTransaction;
    h.db.runTransaction=fn=>run(async tx=>{let wrote=false,n=0;const wrap={...tx,get:r=>{assert.equal(wrote,false);return tx.get(r);}};
      for(const method of ['set','update'])wrap[method]=(...args)=>{wrote=true;if(++n===4)throw new Error('ABORT');return tx[method](...args);};return fn(wrap);});
    await assert.rejects(h.direct('confirmForeign','d'));assert.equal(h.writes.length,0);assert.deepEqual(plain([...h.store]),before);
  });
  test('Contact gains: callback retry after departure, reassignment or pause cannot keep a stale confirmation',async()=>{
    for(const change of [h=>h.drop('a'),h=>{h.store.get(pp('a')).foreignContactTargetAgencyId='KGB';},h=>{h.store.get(root).status='PAUSED';}]){
      const h=fixture();h.foreign('a');await h.request('a','C01');h.writes.length=0;const run=h.db.runTransaction;let first=true;
      h.db.runTransaction=async fn=>{if(first){first=false;await fn({get:r=>r.get(),set(){},update(){}});change(h);}return run(fn);};
      await assert.rejects(h.direct('confirmForeign','d'));assert.equal(h.writes.length,0);assert.equal(h.store.get(root+'/contacts/M07__a__d').status,'PENDING');}
  });
  test('Contact gains: callback retry recalculates the current agency size and does not overwrite another contact list',async()=>{
    const h=fixture();h.foreign('a');await h.request('a','C01');const run=h.db.runTransaction;let first=true;
    h.db.runTransaction=async fn=>{if(first){first=false;await fn({get:r=>r.get(),set(){},update(){}});h.drop('c');}return run(fn);};
    await h.direct('confirmForeign','d');assert.equal(h.store.get(rr('M07','a')).agencyParticipantsAtAward,2);assert.equal(h.store.get(rr('M07','a')).agencyPoints,200);
    const f=fixture();await f.direct('family','a','b');const tx=f.db.runTransaction;let firstFamily=true;
    f.db.runTransaction=async fn=>{if(firstFamily){firstFamily=false;await fn({get:r=>r.get(),set(){},update(){}});f.store.get(pp('b')).missions.M01.contacts=['003'];}return tx(fn);};
    await f.direct('family','b','a');assert.deepEqual(plain(f.store.get(pp('b')).missions.M01.contacts),['003','001']);assert.equal(f.store.get(pp('b')).score,40);
  });
  test('Contact gains: failed Full Cell or next-timer follow-up is separate from a committed encounter and reward',async()=>{
    const h=fixture();h.h.MISSION.M01.requiredContacts=1;await h.family('a','002');
    h.stub('syncFullCellForAgency',async()=>{throw new Error('FULLCELL');});h.stub('ensurePersonalTimedMissionStarted',async()=>{throw new Error('TIMER');});
    const r=await h.family('b','001');assert.equal(r.status,'CONFIRMED');assert.equal(r.fullCellPending,true);assert.equal(r.nextMissionPending,true);
    assert.equal(h.store.get(pp('a')).score,40);assert.equal(h.store.get(pp('b')).score,40);
  });
  test('Contact gains: real leaveSession reconciles pending contacts and pays only the earned lowered goal',async()=>{
    const h=fixture();await h.family('a','002');await h.family('b','001');h.drop('b');
    const r=await h.context.exports.leaveSession({auth:{uid:'u-c',token:{}},data:{sessionId:sid,playerId:'c',expectedRevision:1,confirm:true}});
    assert.equal(r.reconciliationPending,false);assert.equal(h.store.get(pp('a')).score,40);assert.equal(h.store.get(rr('M01','a')).agencyPoints,300);
  });
  test('Contact gains: historical handlers keep raw points and M04 remains an explicit unweighted exception',async()=>{
    const h=fixture();delete h.store.get(root).participationMode;h.h.MISSION.M01.requiredContacts=1;
    await h.family('a','002');await h.family('b','001');assert.equal(h.store.get(root+'/scores/SIS').score,160);assert.equal(h.store.has(rr('M01','a')),false);
    const f=fixture();f.foreign('a');const a=f.store.get(pp('a'));a.missionRoute08=['M01','M04'];a.activeMissionIds=['M04'];a.missions.M04={status:'ACTIVE'};f.h.MISSION.M04.pointsAgent=30;
    await f.h.completePersonalMission(sid,'a','M04');assert.equal(f.store.get(root+'/scores/SIS').score,130);assert.equal(f.store.has(rr('M04','a')),false);
  });
}
