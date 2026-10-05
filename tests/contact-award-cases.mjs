import { createRequire } from 'node:module';
import vm from 'node:vm';
const require=createRequire(import.meta.url);
const P=require('../functions/lib/participation.js');
export function registerContactAwardCases({test,assert,load,plain}) {
  const sid='contacts-award-test',root='sessions/'+sid,pp=id=>root+'/players/'+id;
  const part=()=>P.transitionParticipation(P.createParticipation(1),'JOIN',2);
  function fixture(v2=true) {
    const data={'runtime/active':{sessionId:sid,status:'RUNNING'},[root]:{status:'RUNNING',participationMode:'EXPLICIT_V1',participationSchemaVersion:1,
      ...(v2?{gameplayRules:{version:2}}:{}),registrationRevision:6,activeParticipantCount:6}};
    for(const [id,agency,code] of [['a','SIS','001'],['b','SIS','002'],['c','CIA','C01'],['d','CIA','C02'],['e','KGB','K12-845'],['f','KGB','K12-846']]) {
      data[pp(id)]={agentKey:id,agencyId:agency,agentCode:code,uid:'u-'+id,participation:part(),score:0,foreignContactTargetAgencyId:agency==='SIS'?'CIA':'SIS',
        missionRoute08:['M01','M07','M04'],activeMissionIds:['M01'],completedMissionIds:[],
        missions:{M01:{status:'ACTIVE',contacts:[]},M07:{status:'LOCKED'},M13:{status:'COMPLETE',durationMinutes:5,startedGameElapsedMs:12345}},
        acquiredIntel:[{id:'KEEP',value:'secret'}]};
    }
    for(const agency of ['SIS','CIA','KGB','SDECE'])data[root+'/scores/'+agency]={agencyId:agency,score:25,personalPoints:100,agencyBonus:0,protocolPenalties:75};
    const h=load(data);h.stub('refreshMissionConfig',async()=>{});h.stub('syncFullCellForAgency',async()=>{});h.stub('ensurePersonalTimedMissionStarted',async()=>{});
    h.h.MISSION.M01.pointsAgent=30;h.h.MISSION.M01.requiredContacts=2;h.h.MISSION.M07.pointsAgent=40;
    h.request=(id,targetCode)=>({auth:{uid:'u-'+id,token:{}},data:{sessionId:sid,playerId:id,targetCode}});
    h.family=(id,targetCode)=>h.context.exports.submitFamilyContact(h.request(id,targetCode));
    h.foreign=(id,targetCode)=>h.context.exports.requestForeignContact(h.request(id,targetCode));
    h.confirm=(id,contactId)=>h.context.exports.confirmForeignContact({auth:{uid:'u-'+id,token:{}},data:{sessionId:sid,playerId:id,contactId}});
    h.ready=id=>{const p=h.store.get(pp(id));p.missions.M01.status='COMPLETE';p.completedMissionIds=['M01'];p.activeMissionIds=['M07'];p.missions.M07={status:'ACTIVE'};};
    h.depart=id=>{const p=h.store.get(pp(id));p.participation=P.transitionParticipation(p.participation,'LEAVE',3);p.uid=null;};
    h.sync=()=>h.h.syncContactDepartureDependencies(sid);
    return h;
  }
  test('Contact awards: M01 reciprocal entry rewards both once at real agency size and preserves prior penalties',async()=>{
    const h=fixture();await h.family('a','002');assert.equal(h.store.get(pp('a')).score,0);assert.equal(h.store.get(pp('b')).score,0);
    const r=await h.family('b','001');assert.equal(r.status,'CONFIRMED');assert.equal(h.store.get(pp('a')).score,30);assert.equal(h.store.get(pp('b')).score,30);
    assert.equal(h.store.get(root+'/scores/SIS').score,325);assert.equal(h.store.get(root+'/scores/SIS').protocolPenalties,75);
    for(const id of ['a','b']) {const receipt=h.store.get(root+'/personalAwards/M01-'+id);assert.equal(receipt.agencyPoints,150);assert.equal(receipt.personalPoints,30);assert.equal(receipt.agencyParticipantsAtAward,2);}
    h.writes.length=0;await h.family('b','001');assert.equal(h.store.get(root+'/scores/SIS').score,325);assert.equal(h.store.get(root+'/personalAwards/M01-a').agencyPoints,150);
  });
  test('Contact awards: M07 confirms first, then awards only participants whose own target matches',async()=>{
    const h=fixture();h.ready('a');h.ready('c');h.store.get(pp('c')).foreignContactTargetAgencyId='KGB';await h.foreign('a','C01');
    assert.equal(h.store.get(pp('a')).score,0);await h.confirm('c','M07__a__c');assert.equal(h.store.get(pp('a')).score,40);assert.equal(h.store.get(pp('c')).score,0);
    assert.equal(h.store.get(root+'/scores/SIS').score,225);assert.equal(h.store.get(root+'/scores/CIA').score,25);assert.equal(h.store.get(root+'/personalAwards/M07-a').agencyPoints,200);
    h.writes.length=0;await h.confirm('c','M07__a__c');assert.equal(h.store.get(root+'/scores/SIS').score,225);
  });
  test('Contact awards: reciprocal M07 targets produce two distinct receipts in the confirmation transaction',async()=>{
    const h=fixture();h.ready('a');h.ready('c');await h.foreign('a','C01');h.writes.length=0;await h.confirm('c','M07__a__c');
    assert.equal(h.store.get(pp('a')).score,40);assert.equal(h.store.get(pp('c')).score,40);
    assert.equal(h.store.get(root+'/personalAwards/M07-a').agencyPoints,200);assert.equal(h.store.get(root+'/personalAwards/M07-c').agencyPoints,200);
    assert.equal(h.store.get(root+'/scores/CIA').protocolPenalties,75);assert.equal(h.store.get(root+'/contacts/M07__a__c').status,'CONFIRMED');
  });
  test('Contact awards: a confirmed encounter can finish the previously ineligible receiver later without a new meeting or second payment',async()=>{
    const h=fixture();h.ready('a');await h.foreign('a','C01');await h.confirm('c','M07__a__c');assert.equal(h.store.has(root+'/personalAwards/M07-c'),false);
    h.ready('c');await h.foreign('c','001');assert.equal(h.store.get(pp('c')).score,40);assert.equal(h.store.get(root+'/personalAwards/M07-c').agencyPoints,200);
    await h.foreign('c','001');assert.equal(h.store.get(pp('c')).score,40);
  });
  test('Contact awards: cancelled V2 pair can be requested again after reinstatement, never confirmed by an old delayed request',async()=>{
    for(const mid of ['M01','M07']) {
      const h=fixture(),target=mid==='M01'?'b':'c',code=mid==='M01'?'002':'C01';if(mid==='M07'){h.ready('a');h.ready('c');}
      await (mid==='M01'?h.family('a',code):h.foreign('a',code));h.depart(target);await h.sync();const cid=mid+'__a__'+target;
      assert.equal(h.store.get(root+'/contacts/'+cid).status,'CANCELLED');
      const p=h.store.get(pp(target));p.participation=P.transitionParticipation(p.participation,'REINSTATE',4);p.uid='u-'+target;
      if(mid==='M07')await assert.rejects(h.confirm(target,cid));
      await (mid==='M01'?h.family('a',code):h.foreign('a',code));assert.equal(h.store.get(root+'/contacts/'+cid).status,'PENDING');
      await (mid==='M01'?h.family(target,'001'):h.confirm(target,cid));assert.equal(h.store.get(root+'/contacts/'+cid).status,'CONFIRMED');
    }
  });
  test('Contact awards: confirmed proof survives source departure and M01 reconciliation grants only one weighted completion',async()=>{
    const h=fixture();h.store.get(pp('a')).missions.M01.contacts=['002'];h.depart('b');await h.sync();assert.equal(h.store.get(pp('a')).score,30);
    assert.equal(h.store.get(root+'/personalAwards/M01-a').agencyParticipantsAtAward,1);assert.equal(h.store.get(root+'/scores/SIS').score,325);
    const receipt=plain(h.store.get(root+'/personalAwards/M01-a'));h.writes.length=0;await h.sync();assert.equal(h.writes.length,0);assert.deepEqual(plain(h.store.get(root+'/personalAwards/M01-a')),receipt);
  });
  test('Contact awards: own confirmation or a departed participant cannot receive points',async()=>{
    const h=fixture();h.ready('a');h.ready('c');await h.foreign('a','C01');await assert.rejects(h.confirm('a','M07__a__c'));
    h.depart('a');await assert.rejects(h.confirm('c','M07__a__c'));assert.equal(h.store.get(pp('c')).score,0);assert.equal(h.store.has(root+'/personalAwards/M07-c'),false);
  });
  test('Contact awards: malformed or reactivated receipt prevents paying again and does not confirm a partial contact',async()=>{
    const h=fixture();h.ready('a');h.ready('c');await h.foreign('a','C01');h.store.set(root+'/personalAwards/M07-a',{schemaVersion:1,missionId:'M07'});
    const before=plain(h.store.get(root+'/scores/SIS'));await assert.rejects(h.confirm('c','M07__a__c'));assert.equal(h.store.get(root+'/contacts/M07__a__c').status,'PENDING');assert.deepEqual(plain(h.store.get(root+'/scores/SIS')),before);
  });
  test('Contact awards: a failure during contact confirmation rolls back both scores and confirmation, all reads precede writes',async()=>{
    const h=fixture();h.ready('a');h.ready('c');await h.foreign('a','C01');h.writes.length=0;const before=plain([...h.store]),run=h.db.runTransaction;
    h.db.runTransaction=fn=>run(async tx=>{let wrote=false,count=0;const wrap={...tx,get:r=>{assert.equal(wrote,false);return tx.get(r);}};
      for(const method of ['set','update'])wrap[method]=(...args)=>{wrote=true;if(++count===3)throw new Error('ABORT');return tx[method](...args);};return fn(wrap);});
    await assert.rejects(h.confirm('c','M07__a__c'));assert.equal(h.writes.length,0);assert.deepEqual(plain([...h.store]),before);
  });
  test('Contact awards: receipts can be retrieved but an internal helper cannot invent reciprocal proof',async()=>{
    const h=fixture();h.ready('a');await assert.rejects(h.h.completePersonalMission(sid,'a','M07',{progressValue:'1/1'},null,{uid:'u-a'}));
    h.ready('c');await h.foreign('a','C01');await h.confirm('c','M07__a__c');h.writes.length=0;
    const r=await h.h.completePersonalMission(sid,'a','M07',{},null,{uid:'u-a'});assert.equal(r.alreadyComplete,true);assert.equal(r.agencyPoints,200);assert.equal(h.writes.length,0);
  });
  test('Contact awards: recorded QR-race details and private intel survive an unrelated contact completion',async()=>{
    const h=fixture();h.h.MISSION.M13.durationMinutes=60;const before=plain(h.store.get(pp('a')).missions.M13);await h.family('a','002');await h.family('b','001');
    assert.equal(h.store.get(pp('a')).missions.M13.durationMinutes,before.durationMinutes);assert.equal(h.store.get(pp('a')).missions.M13.startedGameElapsedMs,before.startedGameElapsedMs);
    assert.deepEqual(plain(h.store.get(pp('a')).acquiredIntel),[{id:'KEEP',value:'secret'}]);
  });
}
