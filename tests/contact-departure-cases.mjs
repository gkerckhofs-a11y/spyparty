import { createRequire } from 'node:module';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const P = require('../functions/lib/participation.js');
const C = require('../functions/lib/contact-departures.js');

export function registerContactDepartureCases({ test, assert, load, plain }) {
  const sid='contact-test', root='sessions/'+sid, pp=id=>root+'/players/'+id, cp=id=>root+'/contacts/'+id;
  const ids=['a','b','c','d','e'];
  const part=()=>P.transitionParticipation(P.createParticipation(1),'JOIN',2);
  const req=(id,targetCode)=>({auth:{uid:'u-'+id,token:{}},data:{sessionId:sid,playerId:id,targetCode}});
  function fixture() {
    const initial={'runtime/active':{sessionId:sid},[root]:{status:'RUNNING',participationMode:'EXPLICIT_V1',participationSchemaVersion:1,
      registrationRevision:5,activeParticipantCount:5,participantCapacity:120,activeDistribution:{SIS:3,CIA:1,KGB:1,SDECE:0}}};
    ids.forEach((id,i)=>{
      const agency=i<3?'SIS':i===3?'CIA':'KGB';
      const code=i<3?'00'+(i+1):id==='d'?'C01':'K12-845';
      initial[pp(id)]={agentKey:id,agentCode:code,agencyId:agency,uid:'u-'+id,qrToken:'t-'+id,participation:part(),score:0,
        foreignContactTargetAgencyId:agency==='SIS'?'CIA':'SIS',missions:{M01:{status:'ACTIVE',contacts:[]}},completedMissionIds:[],activeMissionIds:['M01'],
        missionRoute08:['M01','M07','M05'],acquiredIntel:[{id:'keep',value:'secret'}]};
      initial['agents/'+id]={qrToken:'t-'+id,agencyId:agency,agentCode:code};
    });
    for(const agency of ['SIS','CIA','KGB','SDECE']) initial[root+'/scores/'+agency]={agencyId:agency,score:0,personalPoints:0,agencyBonus:0};
    const h=load(initial);h.stub('refreshMissionConfig',async()=>{});h.stub('syncFullCellForAgency',async()=>{});h.stub('syncFlashDepartureDependencies',async()=>({supported:false}));
    h.stub('ensurePersonalTimedMissionStarted',async()=>{});
    h.h.MISSION.M01.requiredContacts=2;h.h.MISSION.M01.pointsAgent=40;h.h.MISSION.M07.pointsAgent=60;
    h.sync=()=>h.h.syncContactDepartureDependencies(sid);
    h.depart=(id,command='LEAVE')=>{const p=h.store.get(pp(id));p.participation=P.transitionParticipation(p.participation,command,500);p.uid=null;};
    h.foreign=id=>{const p=h.store.get(pp(id));p.completedMissionIds=['M01'];p.activeMissionIds=['M07'];p.missions.M01.status='COMPLETE';p.missions.M07={status:'ACTIVE'};};
    h.contact=(mid,a,b,status='PENDING')=>{
      const cid=mid+'__'+[a,b].sort().join('__');
      h.store.set(cp(cid),{sourceMission:mid,status,participantIds:[a,b].sort(),requestedByPlayerId:a,targetPlayerId:b,
        playerCodes:{[a]:h.store.get(pp(a)).agentCode,[b]:h.store.get(pp(b)).agentCode},fromUid:'u-'+a,toUid:'u-'+b,createdAt:'original'});
      h.store.set(pp(b)+'/notifications/'+cid,{type:mid+'_REQUEST',status,contactId:cid,message:'original',read:false});
      return cid;
    };
    return h;
  }
  test('Contact departure: valid contacts survive a departure and the requirement adapts to remaining colleagues',async()=>{
    const h=fixture();h.store.get(pp('a')).missions.M01.contacts=['002'];h.depart('b');h.depart('c');
    await h.sync();const p=h.store.get(pp('a'));
    assert.equal(p.missions.M01.status,'COMPLETE');assert.equal(p.missions.M01.requiredContacts,1);
    assert.deepEqual(plain(p.missions.M01.contacts),['002']);assert.equal(p.score,40);
    assert.equal(h.store.get(root+'/scores/SIS').score,400); // 40 personal x 10 / one active memberassert.deepEqual(plain(p.acquiredIntel),[{id:'keep',value:'secret'}]);
    h.writes.length=0;await h.sync();assert.equal(h.writes.length,0);
  });
  test('Contact departure: one remaining colleague requires one genuine reciprocal contact, not zero',async()=>{
    const h=fixture();h.depart('c');await h.sync();assert.equal(h.store.get(pp('a')).missions.M01.requiredContacts,1);
    assert.equal(h.store.get(pp('a')).score,0);
    await h.context.exports.submitFamilyContact(req('a','002'));
    const result=await h.context.exports.submitFamilyContact(req('b','001'));
    assert.equal(result.status,'CONFIRMED');assert.equal(h.store.get(pp('a')).missions.M01.status,'COMPLETE');
    assert.equal(h.store.get(pp('b')).missions.M01.status,'COMPLETE');assert.equal(h.store.get(root+'/scores/SIS').score,400); // Two gains of 40 x 10 / two active members
  });
  test('Contact departure: no colleague and no confirmed contact is explicit waiting, not an invented win',async()=>{
    const h=fixture();h.depart('b');h.depart('c');await h.sync();const p=h.store.get(pp('a'));
    assert.equal(p.missions.M01.status,'ACTIVE');assert.equal(p.missions.M01.contactAvailability,'WAITING_FOR_COLLEAGUE');assert.equal(p.score,0);
  });
  test('Contact departure: a late colleague does not increase a lowered Family Reunion goal',async()=>{
    const h=fixture();h.depart('c');await h.sync();const c=h.store.get(pp('c'));c.participation=P.transitionParticipation(c.participation,'REINSTATE',501);
    await h.sync();assert.equal(h.store.get(pp('a')).missions.M01.requiredContacts,1);
  });
  test('Contact departure: terminal changes never alter available participants',async()=>{
    const h=fixture();h.store.get(pp('b')).uid=null;await h.sync();assert.equal(h.store.get(pp('a')).missions.M01.requiredContacts,2);
  });
  test('Contact departure: normalization retains the adjusted goal',()=>{
    const h=fixture();const p=h.store.get(pp('a'));p.missions.M01.effectiveRequiredContacts=1;
    assert.equal(h.h.normalizePlayerMissions(p).missions.M01.requiredContacts,1);
  });
  for(const mid of ['M01','M07']) for(const command of ['LEAVE','REMOVE']) test('Contact departure: '+mid+' '+command+' cancels only pending requests and disables their notifications',async()=>{
    const h=fixture();const target=mid==='M01'?'b':'d';const cid=h.contact(mid,'a',target);h.depart(target,command);await h.sync();
    const contact=h.store.get(cp(cid));assert.equal(contact.status,'CANCELLED');assert.equal(contact.createdAt,'original');assert.equal(contact.fromUid,null);assert.equal(contact.toUid,null);
    const note=h.store.get(pp(target)+'/notifications/'+cid);assert.equal(note.status,'CANCELLED');
    assert.ok(h.store.has(root+'/contactDependencyEvents/CANCEL__'+cid));
    h.writes.length=0;await h.sync();assert.equal(h.writes.length,0);
  });
  for(const mid of ['M01','M07']) test('Contact departure: '+mid+' confirmed proof stays unchanged',async()=>{
    const h=fixture();const cid=h.contact(mid,'a',mid==='M01'?'b':'d','CONFIRMED');const before=plain(h.store.get(cp(cid)));
    h.depart(mid==='M01'?'b':'d');await h.sync();assert.deepEqual(plain(h.store.get(cp(cid))),before);
  });
  test('Contact departure: cancelled M07 cannot be confirmed by a delayed click',async()=>{
    const h=fixture();h.foreign('a');h.foreign('d');const cid=h.contact('M07','a','d');h.depart('a');await h.sync();h.writes.length=0;
    await assert.rejects(h.context.exports.confirmForeignContact({auth:req('d').auth,data:{sessionId:sid,playerId:'d',contactId:cid}}));
    assert.equal(h.store.get(cp(cid)).status,'CANCELLED');assert.equal(h.store.get(pp('d')).score,0);
  });
  test('Contact departure: even without a cleanup event, confirmation rereads the departed requester',async()=>{
    const h=fixture();h.foreign('a');h.foreign('d');const cid=h.contact('M07','a','d');h.depart('a');
    await assert.rejects(h.context.exports.confirmForeignContact({auth:req('d').auth,data:{sessionId:sid,playerId:'d',contactId:cid}}));
    assert.notEqual(h.store.get(cp(cid)).status,'CONFIRMED');assert.equal(h.store.get(pp('d')).score,0);
  });
  test('Contact departure: canceled Family Reunion pair is not silently revived after reinstatement',async()=>{
    const h=fixture();const cid=h.contact('M01','a','b');h.depart('b');await h.sync();const b=h.store.get(pp('b'));
    b.participation=P.transitionParticipation(b.participation,'REINSTATE',501);b.uid='u-b';
    await assert.rejects(h.context.exports.submitFamilyContact(req('b','001')));assert.equal(h.store.get(cp(cid)).status,'CANCELLED');
  });
  test('Contact departure: empty target agency changes to another populated foreign agency',async()=>{
    const h=fixture();h.foreign('a');h.depart('d');await h.sync();
    const p=h.store.get(pp('a'));assert.equal(p.foreignContactTargetAgencyId,'KGB');assert.equal(p.foreignContactAvailability,'READY');
    const notes=[...h.store].filter(([k])=>k.startsWith(pp('a')+'/notifications/CONTACT_M07_TARGET'));
    assert.equal(notes.length,1);assert.match(notes[0][1].message,/KGB/);assert.ok(!notes[0][1].message.includes('K12-845'));
    notes[0][1].read=true;h.writes.length=0;await h.sync();assert.equal(h.writes.length,0);assert.equal(notes[0][1].read,true);
  });
  test('Contact departure: remaining member of the target agency preserves the assignment',async()=>{
    const h=fixture();h.store.set(pp('d2'),{...h.store.get(pp('d')),agentKey:'d2',agentCode:'C02',uid:null});h.depart('d');await h.sync();
    assert.equal(h.store.get(pp('a')).foreignContactTargetAgencyId,'CIA');
  });
  test('Contact departure: no foreign agency means explicit waiting, never the player own agency',async()=>{
    const h=fixture();h.foreign('a');h.depart('d');h.depart('e');await h.sync();const p=h.store.get(pp('a'));
    assert.equal(p.foreignContactAvailability,'WAITING_FOR_FOREIGN_AGENCY');assert.notEqual(p.foreignContactTargetAgencyId,'SIS');assert.equal(p.score,0);
  });
  test('Contact departure: later foreign participant restores a feasible assignment',async()=>{
    const h=fixture();h.foreign('a');h.depart('d');h.depart('e');await h.sync();
    const p=h.store.get(pp('e'));p.participation=P.transitionParticipation(p.participation,'REINSTATE',501);await h.sync();
    assert.equal(h.store.get(pp('a')).foreignContactTargetAgencyId,'KGB');assert.equal(h.store.get(pp('a')).foreignContactAvailability,'READY');
  });
  test('Contact departure: completed M07 keeps its target, reward and validation history',async()=>{
    const h=fixture();h.foreign('a');const p=h.store.get(pp('a'));p.completedMissionIds.push('M07');p.missions.M07.status='COMPLETE';p.score=60;
    h.depart('d');const before=plain(p);await h.sync();assert.deepEqual(plain(h.store.get(pp('a'))),before);
  });
  test('Contact departure: M07 confirmation rewards only participants whose own target agency matches',async()=>{
    const h=fixture();h.foreign('a');h.foreign('d');h.store.get(pp('d')).foreignContactTargetAgencyId='KGB';
    await h.context.exports.requestForeignContact(req('a','C01'));const cid='M07__a__d';
    await h.context.exports.confirmForeignContact({auth:req('d').auth,data:{sessionId:sid,playerId:'d',contactId:cid}});
    assert.equal(h.store.get(pp('a')).score,60);assert.equal(h.store.get(pp('d')).score,0);assert.equal(h.store.get(pp('d')).missions.M07.status,'ACTIVE');
    await h.context.exports.confirmForeignContact({auth:req('d').auth,data:{sessionId:sid,playerId:'d',contactId:cid}});
    assert.equal(h.store.get(pp('a')).score,60);
  });
  test('Contact departure: reciprocal agency targets permit two separate legitimate rewards',async()=>{
    const h=fixture();h.foreign('a');h.foreign('d');await h.context.exports.requestForeignContact(req('a','C01'));
    await h.context.exports.confirmForeignContact({auth:req('d').auth,data:{sessionId:sid,playerId:'d',contactId:'M07__a__d'}});
    assert.equal(h.store.get(pp('a')).score,60);assert.equal(h.store.get(pp('d')).score,60);
  });
  test('Contact departure: unrelated confirmation actor is rejected without a reward',async()=>{
    const h=fixture();h.foreign('a');const cid=h.contact('M07','a','d');
    await assert.rejects(h.context.exports.confirmForeignContact({auth:req('e').auth,data:{sessionId:sid,playerId:'e',contactId:cid}}));
    assert.equal(h.store.get(pp('a')).score,0);assert.equal(h.store.get(cp(cid)).status,'PENDING');
  });
  for(const status of ['READY','PAUSED','FINISHED']) test('Contact departure: no reconciliation during '+status,async()=>{
    const h=fixture();h.contact('M01','a','b');h.depart('b');h.store.get(root).status=status;await h.sync();assert.equal(h.writes.length,0);
  });
  test('Contact departure: old or archived sessions are untouched',async()=>{
    for(const old of [true,false]){const h=fixture();if(old)delete h.store.get(root).participationMode;else h.store.set('runtime/active',{sessionId:'another'});
      await h.sync();assert.equal(h.writes.length,0);}
  });
  test('Contact departure: state changes are reread inside each transaction, never trusted from an event payload',async()=>{
    const h=fixture();const before=plain(h.store.get(pp('d')));h.depart('d');const after=plain(h.store.get(pp('d')));
    await h.context.exports.syncContactDependenciesOnPlayer({params:{sessionId:sid},data:{before:{exists:true,data:()=>before},after:{exists:true,data:()=>after}}});
    assert.equal(h.store.get(pp('a')).foreignContactTargetAgencyId,'KGB');h.writes.length=0;
    await h.context.exports.syncContactDependenciesOnPlayer({params:{sessionId:sid},data:{before:{exists:true,data:()=>before},after:{exists:true,data:()=>after}}});
    assert.equal(h.writes.length,0);
  });
  test('Contact departure: the real departure API reconciles pending contacts and assignments',async()=>{
    const h=fixture();const cid=h.contact('M07','a','d');
    const result=await h.context.exports.leaveSession({...req('d'),data:{sessionId:sid,playerId:'d',expectedRevision:1,confirm:true}});
    assert.equal(result.reconciliationPending,false);assert.equal(h.store.get(cp(cid)).status,'CANCELLED');assert.equal(h.store.get(pp('a')).foreignContactTargetAgencyId,'KGB');
  });
  test('Contact departure: pause cleanup is retried at the actual resume',async()=>{
    const h=fixture();h.store.get(root).status='PAUSED';h.store.get(root).pausedAt=vm.runInContext('Timestamp.now()',h.context);const cid=h.contact('M07','a','d');
    await h.context.exports.leaveSession({...req('d'),data:{sessionId:sid,playerId:'d',expectedRevision:1,confirm:true}});assert.equal(h.store.get(cp(cid)).status,'PENDING');
    await h.context.exports.resumeSession({auth:{uid:'o',token:{organizer:true}},data:{}});assert.equal(h.store.get(cp(cid)).status,'CANCELLED');
  });
  test('Contact departure: every transaction reads before it writes',async()=>{
    const h=fixture();h.contact('M01','a','b');h.depart('b');const original=h.db.runTransaction;
    h.db.runTransaction=fn=>original(async tx=>{let wrote=false;const wrap={...tx,get:r=>{assert.equal(wrote,false);return tx.get(r);}};
      for(const method of ['set','update','delete'])wrap[method]=(...args)=>{wrote=true;return tx[method](...args);};return fn(wrap);});
    await h.sync();
  });
  test('Contact departure: a terminal-only update is not a departure signal',()=>{
    const p={participation:part(),uid:'u'};assert.equal(C.shouldSync(p,{...p,uid:null}),false);
  });
}
