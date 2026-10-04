import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const P=require('../functions/lib/participation.js');
export function registerContactAwardCases({test,assert,load,plain}){
  const sid='contact-awards',root='sessions/'+sid,pp=id=>root+'/players/'+id;
  function fixture(){
    const data={'runtime/active':{sessionId:sid,status:'RUNNING'},[root]:{status:'RUNNING',participationMode:'EXPLICIT_V1',participationSchemaVersion:1,eventRulesVersion:2,registrationRevision:1}};
    for(const [id,agency,code]of [['a','SIS','001'],['b','SIS','002'],['c','SIS','003'],['d','CIA','C01'],['e','CIA','C02']]){
      data[pp(id)]={agentKey:id,uid:'u'+id,agentCode:code,agencyId:agency,score:0,qrToken:'t'+id,
        participation:P.transitionParticipation(P.createParticipation(1),'JOIN',2),foreignContactTargetAgencyId:agency==='SIS'?'CIA':'SIS',
        missionRoute08:['M01','M07','M05'],missions:{M01:{status:'ACTIVE',contacts:[]}},completedMissionIds:[],activeMissionIds:['M01'],acquiredIntel:[{id:'keep',value:'do not erase'}]};
    }
    for(const agency of ['SIS','CIA','KGB','SDECE'])data[root+'/scores/'+agency]={agencyId:agency,score:0,personalPoints:0,agencyBonus:0};
    const h=load(data);h.stub('refreshMissionConfig',async()=>{});h.stub('ensurePersonalTimedMissionStarted',async()=>{});h.stub('syncFullCellForAgency',async()=>{});
    h.h.MISSION.M01.pointsAgent=30;h.h.MISSION.M07.pointsAgent=40;
    h.req=(id,extra={})=>({auth:{uid:'u'+id,token:{}},data:{sessionId:sid,playerId:id,...extra}});
    h.family=(id,target)=>h.context.exports.submitFamilyContact(h.req(id,{targetCode:h.store.get(pp(target)).agentCode}));
    h.foreign=(id,target)=>h.context.exports.requestForeignContact(h.req(id,{targetCode:h.store.get(pp(target)).agentCode}));
    h.confirm=(id,contactId)=>h.context.exports.confirmForeignContact(h.req(id,{contactId}));
    h.toForeign=id=>{const p=h.store.get(pp(id));p.missions.M01.status='COMPLETE';p.missions.M07={status:'ACTIVE'};p.completedMissionIds=['M01'];p.activeMissionIds=['M07'];};
    h.leave=id=>{const p=h.store.get(pp(id));p.participation=P.transitionParticipation(p.participation,'LEAVE',3);p.uid=null;};
    return h;
  }
  test('Contact awards: three real Family Reunion exchanges retain reciprocity and yield three weighted receipts',async()=>{
    const h=fixture();await h.family('a','b');assert.equal(h.store.get(pp('a')).score,0);await h.family('b','a');assert.equal(h.store.get(pp('a')).score,0);
    for(const pair of [['a','c'],['b','c']]){await h.family(...pair);await h.family(...pair.reverse());}
    for(const id of ['a','b','c']){assert.equal(h.store.get(pp(id)).score,30);const r=h.store.get(root+'/personalAwards/M01-'+id);assert.equal(r.agencyPoints,100);assert.equal(r.agencyParticipantsAtAward,3);}
    assert.equal(h.store.get(root+'/scores/SIS').score,300);assert.equal(h.store.get(root+'/scores/SIS').agencyBonus,0);
    await h.family('b','a');assert.equal(h.store.get(root+'/scores/SIS').score,300);
  });
  test('Contact awards: Foreign Contact confirms and rewards matching targets atomically across two different agencies',async()=>{
    const h=fixture();h.toForeign('a');h.toForeign('d');await h.foreign('a','d');h.writes.length=0;
    await h.confirm('d','M07__a__d');assert.equal(h.store.get(pp('a')).score,40);assert.equal(h.store.get(pp('d')).score,40);
    assert.equal(h.store.get(root+'/scores/SIS').score,(40/3)*10);assert.equal(h.store.get(root+'/scores/CIA').score,200);
    for(const id of ['a','d'])assert.ok(h.store.has(root+'/personalAwards/M07-'+id));
    h.writes.length=0;await h.confirm('d','M07__a__d');assert.equal(h.writes.length,0);
    assert.deepEqual(plain(h.store.get(pp('a')).acquiredIntel),[{id:'keep',value:'do not erase'}]);
  });
  test('Contact awards: a helper whose own target does not match receives no accidental reward',async()=>{
    const h=fixture();h.toForeign('a');h.toForeign('d');h.store.get(pp('d')).foreignContactTargetAgencyId='KGB';
    h.store.set(pp('k'),{...h.store.get(pp('e')),agentKey:'k',agencyId:'KGB',agentCode:'K01',uid:'uk'});
    await h.foreign('a','d');await h.confirm('d','M07__a__d');
    assert.equal(h.store.get(pp('d')).score,0);assert.equal(h.store.has(root+'/personalAwards/M07-d'),false);assert.equal(h.store.get(pp('a')).score,40);
  });
  test('Contact awards: interrupted reciprocal confirmation changes neither contact nor scores',async()=>{
    const h=fixture();h.toForeign('a');h.toForeign('d');await h.foreign('a','d');const before=plain([...h.store]),run=h.db.runTransaction;h.writes.length=0;
    h.db.runTransaction=fn=>run(async tx=>{let wrote=false,count=0;const wrap={...tx,get:r=>{assert.equal(wrote,false);return tx.get(r);}};
      for(const method of ['set','update'])wrap[method]=(...args)=>{wrote=true;if(++count===3)throw new Error('ABORT');return tx[method](...args);};return fn(wrap);});
    await assert.rejects(h.confirm('d','M07__a__d'));assert.equal(h.writes.length,0);assert.deepEqual(plain([...h.store]),before);
  });
  test('Contact awards: new-event singleton closes M01 as a zero-point waiver, not a fabricated meeting',async()=>{
    const h=fixture();h.leave('b');h.leave('c');await h.h.syncContactDepartureDependencies(sid);const p=h.store.get(pp('a'));
    assert.equal(p.missions.M01.status,'COMPLETE');assert.equal(p.missions.M01.completionReason,'SOLO_AGENCY_WAIVER');assert.equal(p.score,0);assert.deepEqual(plain(p.missions.M01.contacts),[]);
    assert.equal(h.store.get(root+'/personalAwards/M01-a').personalPoints,0);assert.equal(p.activeMissionIds[0],'M07');
  });
  test('Contact awards: canceled pairs can be explicitly requested again after rejoin, but a late confirmation cannot revive them',async()=>{
    for(const mid of ['M01','M07']){
      const h=fixture();if(mid==='M07'){h.toForeign('a');h.toForeign('d');}const other=mid==='M01'?'b':'d';
      await(mid==='M01'?h.family('a',other):h.foreign('a',other));const contactId=mid+'__a__'+other;
      h.leave(other);await h.h.syncContactDepartureDependencies(sid);assert.equal(h.store.get(root+'/contacts/'+contactId).status,'CANCELLED');
      if(mid==='M07')await assert.rejects(h.confirm(other,contactId));
      const p=h.store.get(pp(other));p.participation=P.transitionParticipation(p.participation,'REINSTATE',4);p.uid='u'+other;
      await(mid==='M01'?h.family('a',other):h.foreign('a',other));assert.equal(h.store.get(root+'/contacts/'+contactId).status,'PENDING');
      await(mid==='M01'?h.family(other,'a'):h.confirm(other,contactId));assert.equal(h.store.get(root+'/contacts/'+contactId).status,'CONFIRMED');
    }
  });
  test('Contact awards: internal generic helper cannot create M01 or M07 points without a reciprocal confirmation',async()=>{
    const h=fixture();await assert.rejects(h.h.completePersonalMission(sid,'a','M01',{},null,{uid:'ua'}));h.toForeign('a');await assert.rejects(h.h.completePersonalMission(sid,'a','M07',{},null,{uid:'ua'}));assert.equal(h.writes.length,0);
  });
}
