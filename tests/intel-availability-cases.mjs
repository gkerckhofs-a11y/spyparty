import { createRequire } from 'node:module';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const P = require('../functions/lib/participation.js');
const I = require('../functions/lib/intel-availability.js');

export function registerIntelAvailabilityCases({ test, assert, load, plain }) {
  const sid='intel-availability-test', root='sessions/'+sid;
  const pp=id=>root+'/players/'+id, op=id=>root+'/privateIntelObjectives/'+id;
  const part=()=>P.transitionParticipation(P.createParticipation(1),'JOIN',2);
  const req=id=>({auth:{uid:'u-'+id,token:{}},data:{sessionId:sid,playerId:id}});
  function fixture(mid='M08') {
    const answer=mid==='M08'?'ORCHIDÉE':'BRUME';
    const network=mid+'_NETWORK';
    const initial={'runtime/active':{sessionId:sid},[root]:{status:'RUNNING',participationMode:'EXPLICIT_V1',participationSchemaVersion:1,
      registrationRevision:4,activeParticipantCount:4,participantCapacity:120,
      activeDistribution:{SIS:1,CIA:1,KGB:1,SDECE:1},startedAt:'keep-start',totalPausedMs:123}};
    ['a','b','c','d'].forEach((id,i)=>{
      const agency=['SIS','CIA','KGB','SDECE'][i];
      initial[pp(id)]={agentKey:id,agencyId:agency,agentCode:id==='a'?'007':id.toUpperCase()+'01',uid:'u-'+id,qrToken:'t-'+id,
        claimedAt:'keep-claim',participation:part(),score:20,acquiredIntel:[{id:'KEEP',value:'earned'}],
        missions:{M01:{status:'COMPLETE'},M08:{status:id==='a'&&mid==='M08'?'ACTIVE':'COMPLETE'},M09:{status:id==='a'&&mid==='M09'?'ACTIVE':'COMPLETE'}},
        missionRoute08:['M01',mid],completedMissionIds:id==='a'?['M01']:['M01','M08','M09'],activeMissionIds:id==='a'?[mid]:[],
        confidentialIntel:id==='b'?[{id:'ORIGINAL',source:network,category:'INTEL',value:answer,label:'original'}]:[],
        intelObjectives:{[mid]:{hint:id==='a'?'Indice inchangé':'Autre indice',targetType:'INTEL',holderCount:1}}};
      initial[op(id)]={playerId:id,[mid]:{answer:id==='a'?answer:'SECRET-'+id,hint:id==='a'?'Indice inchangé':'Autre indice',targetType:'INTEL',holderCount:99},createdAt:'keep-private'};
      initial['agents/'+id]={agentCode:initial[pp(id)].agentCode,agencyId:agency,qrToken:'t-'+id};
      initial[root+'/scores/'+agency]={score:20,personalPoints:20,agencyBonus:0};
    });
    initial[root+'/agencyMissions/M12-SIS']={status:'ACTIVE',progressValue:'0/4',startedAt:'keep-checkmate'};
    const h=load(initial);h.stub('refreshMissionConfig',async()=>{});
    for(const fn of ['syncFullCellForAgency','syncFlashDepartureDependencies','syncContactDepartureDependencies','ensurePersonalTimedMissionStarted']) h.stub(fn,async()=>null);
    h.h.MISSION.M08.enabled=mid==='M08';h.h.MISSION.M09.enabled=mid==='M09';
    h.h.MISSION[mid].adaptiveIntel=true;h.h.MISSION[mid].pointsAgent=40;
    h.mid=mid;h.answer=answer;h.network=network;
    h.sync=()=>h.h.syncIntelAvailability(sid);
    h.depart=(id,command='LEAVE')=>{const p=h.store.get(pp(id));p.participation=P.transitionParticipation(p.participation,command,500);p.uid=null;};
    h.notes=()=>[...h.store].filter(([path])=>path.includes('/notifications/INTEL_RELAY_'));
    h.carrier=()=>[...h.store].find(([path,p])=>path.startsWith(root+'/players/')&&!path.slice((root+'/players/').length).includes('/')&&(p.confidentialIntel||[]).some(i=>i.reissued))?.[0].split('/').at(-1);
    return h;
  }
  const protectedData=h=>plain([...h.store].filter(([path])=>path===root||path.includes('/privateIntelObjectives/')||path.includes('/scores/')||path.includes('/agencyMissions/')));
  const missionData=h=>plain(['a','b','c','d'].map(id=>{const p=h.store.get(pp(id));return {id,score:p.score,missions:p.missions,active:p.activeMissionIds,done:p.completedMissionIds,acquired:p.acquiredIntel,claimedAt:p.claimedAt};}));
  for(const mid of ['M08','M09']) for(const command of ['LEAVE','REMOVE']) test('Intel availability: '+mid+' '+command+' restores the same information to another participant',async()=>{
    const h=fixture(mid);h.depart('b',command);const before=protectedData(h),missions=missionData(h);const r=await h.sync();
    assert.equal(r.reissued,1);assert.equal(r.waiting,0);assert.notEqual(h.carrier(),'a');assert.notEqual(h.carrier(),'b');
    assert.equal(h.store.get(pp('a')).intelObjectives[mid].hint,'Indice inchangé');
    assert.equal(h.store.get(pp('a')).intelObjectives[mid].holderCount,1);assert.equal(h.store.get(pp('a')).intelObjectives[mid].availability,'READY');
    assert.ok(h.store.get(pp(h.carrier())).confidentialIntel.some(i=>i.value===h.answer&&i.source===h.network));
    assert.match(h.notes()[0][1].message,new RegExp(h.answer));
    assert.deepEqual(protectedData(h),before);assert.deepEqual(missionData(h),missions);
  });
  test('Intel availability: an existing holder prevents gratuitous redistribution',async()=>{
    const h=fixture();const r=await h.sync();assert.equal(r.reissued,0);assert.equal(h.notes().length,0);
    assert.equal(h.store.get(pp('a')).intelObjectives.M08.holderCount,1);
  });
  test('Intel availability: one departing holder among several needs no replacement',async()=>{
    const h=fixture();h.store.get(pp('c')).confidentialIntel=plain(h.store.get(pp('b')).confidentialIntel);h.depart('b');await h.sync();
    assert.equal(h.notes().length,0);assert.equal(h.store.get(pp('a')).intelObjectives.M08.holderCount,1);
  });
  test('Intel availability: UID loss and recovery never remove a participating holder',async()=>{
    const h=fixture();h.store.get(pp('b')).uid=null;const r=await h.sync();assert.equal(r.reissued,0);assert.equal(h.notes().length,0);
  });
  test('Intel availability: replacement information remains in the dossier after notification was read',async()=>{
    const h=fixture();h.depart('b');await h.sync();const [path,note]=h.notes()[0];note.read=true;const before=plain(h.store.get(pp(h.carrier())).confidentialIntel);
    h.writes.length=0;await h.sync();assert.equal(h.writes.length,0);assert.equal(h.store.get(path).read,true);
    assert.deepEqual(plain(h.store.get(pp(h.carrier())).confidentialIntel),before);
  });
  test('Intel availability: a replacement departing in turn moves unchanged information to a third person',async()=>{
    const h=fixture();h.depart('b');await h.sync();const first=h.carrier();h.depart(first);await h.sync();
    const other=['c','d'].find(id=>id!==first);assert.ok(h.store.get(pp(other)).confidentialIntel.some(i=>i.reissued&&i.value===h.answer));
    assert.equal(h.notes().length,2);assert.equal(h.store.get(op('a')).M08.answer,h.answer);
  });
  test('Intel availability: never chooses a player seeking that same answer, including a locked mission',async()=>{
    const h=fixture();h.store.get(op('c')).M08.answer=h.answer;h.store.get(pp('c')).completedMissionIds=['M01'];h.store.get(pp('c')).missions.M08.status='LOCKED';
    h.depart('b');await h.sync();assert.equal(h.carrier(),'d');assert.equal(h.store.get(pp('c')).confidentialIntel.length,0);
  });
  test('Intel availability: one holder serves all seekers of the same normalized answer',async()=>{
    const h=fixture();const c=h.store.get(pp('c'));c.completedMissionIds=['M01'];c.missions.M08.status='ACTIVE';c.activeMissionIds=['M08'];
    h.store.get(op('c')).M08.answer='orchidee';h.depart('b');await h.sync();
    assert.equal(h.notes().length,1);assert.equal(h.carrier(),'d');assert.equal(c.score,20);
    assert.equal(h.store.get(pp('c')).intelObjectives.M08.holderCount,1);
  });
  test('Intel availability: an absent prepared card is not a holder or a replacement',async()=>{
    const h=fixture();h.store.get(pp('b')).participation=P.createParticipation(1);h.store.get(pp('c')).participation=P.createParticipation(1);
    await h.sync();assert.equal(h.carrier(),'d');
  });
  test('Intel availability: a late active participant can carry information without inheriting progress',async()=>{
    const h=fixture();h.depart('b');h.depart('c');h.depart('d');let result=await h.sync();assert.equal(result.waiting,1);
    const d=h.store.get(pp('d'));d.participation=P.transitionParticipation(d.participation,'REINSTATE',501);
    const before=plain({missions:d.missions,score:d.score,acquiredIntel:d.acquiredIntel});await h.sync();
    assert.equal(h.carrier(),'d');const after=h.store.get(pp('d'));assert.deepEqual(plain({missions:after.missions,score:after.score,acquiredIntel:after.acquiredIntel}),before);
  });
  test('Intel availability: nobody eligible means explicit waiting, no answer or free points for the seeker',async()=>{
    const h=fixture();for(const id of ['b','c','d'])h.depart(id);const r=await h.sync();
    const a=h.store.get(pp('a'));assert.equal(r.reissued,0);assert.equal(r.waiting,1);assert.equal(a.intelObjectives.M08.availability,'WAITING_FOR_HOLDER');
    assert.equal(a.intelObjectives.M08.holderCount,0);assert.equal(a.confidentialIntel.length,0);assert.equal(a.score,20);assert.equal(a.missions.M08.status,'ACTIVE');
  });
  test('Intel availability: no eligible alternative even with multiple seekers never gives their own answer',async()=>{
    const h=fixture();h.depart('b');h.depart('d');h.store.get(op('c')).M08.answer=h.answer;
    const c=h.store.get(pp('c'));c.completedMissionIds=['M01'];c.missions.M08.status='ACTIVE';
    const r=await h.sync();assert.equal(r.reissued,0);assert.equal(r.waiting,2);assert.equal(h.notes().length,0);
  });
  for(const status of ['COMPLETE','FAILED','ABANDONED']) test('Intel availability: '+status+' objectives are preserved and do not trigger unneeded knowledge',async()=>{
    const h=fixture();const a=h.store.get(pp('a'));a.missions.M08.status=status;a.completedMissionIds.push('M08');h.depart('b');
    const before=plain(a);const r=await h.sync();assert.equal(r.reissued,0);assert.deepEqual(plain(h.store.get(pp('a'))),before);
  });
  test('Intel availability: current-session public state and event stream receive no expected answer',async()=>{
    const h=fixture();h.depart('b');const result=await h.sync();const a=h.store.get(pp('a'));
    assert.ok(!JSON.stringify(a.intelObjectives).includes(h.answer));assert.ok(!JSON.stringify(result).includes(h.answer));
    assert.ok(!h.writes.some(w=>w.path.includes('/public/')||w.path.includes('/events/')));
    assert.ok(!h.notes().some(([path])=>path.startsWith(pp('a')+'/')));
  });
  for(const status of ['READY','PAUSED','FINISHED']) test('Intel availability: '+status+' defers without changing hints or knowledge',async()=>{
    const h=fixture();h.store.get(root).status=status;h.depart('b');await h.sync();assert.equal(h.writes.length,0);
  });
  test('Intel availability: archived sessions and legacy mode remain untouched',async()=>{
    for(const legacy of [true,false]){const h=fixture();h.depart('b');if(legacy)delete h.store.get(root).participationMode;else h.store.set('runtime/active',{sessionId:'other'});
      await h.sync();assert.equal(h.writes.length,0);}
  });
  test('Intel availability: disabled or non-adaptive missions retain their existing behavior',async()=>{
    for(const flag of ['enabled','adaptiveIntel']){const h=fixture();h.depart('b');h.h.MISSION.M08[flag]=false;await h.sync();assert.equal(h.writes.length,0);}
  });
  test('Intel availability: missing private answer fails before any partial redistribution',async()=>{
    const h=fixture();h.depart('b');h.store.delete(op('a'));await assert.rejects(h.sync(),e=>e.code==='failed-precondition');assert.equal(h.writes.length,0);
  });
  test('Intel availability: malformed roster fails closed without choosing an uninitialized holder',async()=>{
    const h=fixture();h.depart('b');delete h.store.get(pp('c')).participation;
    await assert.rejects(h.sync(),e=>e.code==='failed-precondition');assert.equal(h.writes.length,0);
  });
  test('Intel availability: corrupted ledger does not overwrite valid knowledge',async()=>{
    const h=fixture();h.depart('b');h.store.set(root+'/admin/intelReissueLedger',{schemaVersion:99,entries:{}});
    await assert.rejects(h.sync(),e=>e.code==='failed-precondition');assert.equal(h.writes.length,0);
  });
  test('Intel availability: transaction performs all reads before any write',async()=>{
    const h=fixture();h.depart('b');const original=h.db.runTransaction;
    h.db.runTransaction=fn=>original(async tx=>{let wrote=false;const wrap={...tx,get:r=>{assert.equal(wrote,false);return tx.get(r);}};
      for(const method of ['set','update','delete'])wrap[method]=(...args)=>{wrote=true;return tx[method](...args);};return fn(wrap);});await h.sync();
  });
  test('Intel availability: real leaveSession redistributes after recording the departure',async()=>{
    const h=fixture();const result=await h.context.exports.leaveSession({...req('b'),data:{...req('b').data,expectedRevision:1,confirm:true}});
    assert.equal(result.status,'LEFT');assert.equal(result.reconciliationPending,false);assert.equal(h.notes().length,1);
  });
  test('Intel availability: failed contact reconciliation does not prevent attempting the intel repair',async()=>{
    const h=fixture();h.stub('syncContactDepartureDependencies',async()=>{throw new Error('test failure');});
    const result=await h.context.exports.leaveSession({...req('b'),data:{...req('b').data,expectedRevision:1,confirm:true}});
    assert.equal(result.status,'LEFT');assert.equal(result.reconciliationPending,true);assert.equal(h.notes().length,1);
  });
  test('Intel availability: actual resume repairs a departure deferred during pause',async()=>{
    const h=fixture();h.store.get(root).status='PAUSED';h.store.get(root).pausedAt=vm.runInContext('Timestamp.now()',h.context);
    await h.context.exports.leaveSession({...req('b'),data:{...req('b').data,expectedRevision:1,confirm:true}});assert.equal(h.notes().length,0);
    const r=await h.context.exports.resumeSession({auth:{uid:'o',token:{organizer:true}},data:{}});
    assert.deepEqual(plain(r.fullCellPending),[]);assert.equal(h.notes().length,1);
  });
  for(const mid of ['M08','M09']) test('Intel availability: actual '+mid+' submission still validates the unchanged answer after redistribution',async()=>{
    const h=fixture(mid);h.depart('b');const before=plain(h.store.get(op('a')));
    const result=await h.context.exports.submitIntelMission({...req('a'),data:{...req('a').data,missionId:mid,answer:h.answer}});
    assert.equal(result.status,'SUCCESS');assert.equal(h.store.get(pp('a')).score,60);
    assert.equal(h.store.get(pp('a')).missions[mid].status,'COMPLETE');assert.deepEqual(plain(h.store.get(op('a'))),before);assert.equal(h.notes().length,1);
  });
  test('Intel availability: known correct answer remains usable when no replacement holder is possible',async()=>{
    const h=fixture();for(const id of ['b','c','d'])h.depart(id);
    const result=await h.context.exports.submitIntelMission({...req('a'),data:{...req('a').data,missionId:'M08',answer:h.answer}});
    assert.equal(result.status,'SUCCESS');assert.equal(h.store.get(pp('a')).score,60);assert.equal(h.notes().length,0);
  });
  test('Intel availability: wrong answer cannot turn redistribution into automatic success',async()=>{
    const h=fixture();h.depart('b');const result=await h.context.exports.submitIntelMission({...req('a'),data:{...req('a').data,missionId:'M08',answer:'wrong'}});
    assert.equal(result.status,'FAIL');assert.equal(h.store.get(pp('a')).score,20);assert.equal(h.store.get(pp('a')).missions.M08.status,'ACTIVE');
  });
  test('Intel availability: departed users cannot use submission to trigger or acquire new information',async()=>{
    const h=fixture();h.depart('a');h.depart('b');await assert.rejects(h.context.exports.submitIntelMission({...req('a'),data:{...req('a').data,missionId:'M08',answer:h.answer}}));assert.equal(h.writes.length,0);
  });
  test('Intel availability: repeated real player callbacks use current state and produce one notification',async()=>{
    const h=fixture();const before=plain(h.store.get(pp('b')));h.depart('b');const after=plain(h.store.get(pp('b')));
    const event={params:{sessionId:sid,playerId:'b'},data:{before:{exists:true,data:()=>before},after:{exists:true,data:()=>after}}};
    await h.context.exports.syncIntelAvailabilityOnPlayer(event);assert.equal(h.notes().length,1);h.writes.length=0;
    await h.context.exports.syncIntelAvailabilityOnPlayer(event);assert.equal(h.writes.length,0);
  });
  test('Intel availability: actual RUNNING session callback restores missing active information',async()=>{
    const h=fixture();h.depart('b');const after=plain(h.store.get(root));
    await h.context.exports.syncIntelAvailabilityOnSession({params:{sessionId:sid},data:{before:{exists:true,data:()=>({...after,status:'PAUSED'})},after:{exists:true,data:()=>after}}});assert.equal(h.notes().length,1);
  });
  test('Intel availability: terminal changes and redistribution fields alone do not loop the callback',()=>{
    const p={participation:part(),uid:'x',missions:{M08:{status:'ACTIVE'}}};
    assert.equal(I.shouldSync(p,{...p,uid:null}),false);assert.equal(I.shouldSync(p,{...p,confidentialIntel:[{value:'x'}]}),false);
    assert.equal(I.shouldSync(p,{...p,missions:{M08:{status:'COMPLETE'}}}),true);
  });
}
