import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const P=require('../functions/lib/participation.js');
export function registerContactMissionsCases({test,assert,load,plain}){
  const sid='contact-v2',root='sessions/'+sid,pp=id=>root+'/players/'+id;
  const active=()=>P.transitionParticipation(P.createParticipation(1),'JOIN',2);
  function fixture(sis=3,cia=2){
    const data={'runtime/active':{sessionId:sid,status:'RUNNING'},[root]:{status:'RUNNING',participationMode:'EXPLICIT_V1',participationSchemaVersion:1,fieldRulesVersion:'FIELD_V2'},
      [root+'/scores/SIS']:{agencyId:'SIS',score:100,personalPoints:60,agencyBonus:40},[root+'/scores/CIA']:{agencyId:'CIA',score:100,personalPoints:60,agencyBonus:40}};
    for(const [agency,count] of [['SIS',sis],['CIA',cia]])for(let i=0;i<count;i++){
      const id=agency+i;data[pp(id)]={id,agentKey:id,uid:'u'+id,agencyId:agency,agentCode:agency==='SIS'?String(i+6).padStart(3,'0'):'C'+String(i+1).padStart(2,'0'),
        participation:active(),score:0,acquiredIntel:[{id:'KEEP',value:'keep'}],foreignContactTargetAgencyId:agency==='SIS'?'CIA':'SIS',
        missionRoute08:['M01','M07','M03','M13'],missions:{M01:{status:'ACTIVE',contacts:[]}},activeMissionIds:['M01'],completedMissionIds:[]};
    }
    const h=load(data);h.stub('refreshMissionConfig',async()=>{});h.stub('syncContactDepartureDependencies',async()=>{});h.stub('syncFullCellForAgency',async()=>{});h.stub('ensurePersonalTimedMissionStarted',async()=>{});
    h.req=(pid,data={})=>({auth:{uid:'u'+pid,token:{}},data:{sessionId:sid,playerId:pid,...data}});
    h.family=(a,b)=>h.context.exports.submitFamilyContact(h.req(a,{targetCode:h.store.get(pp(b)).agentCode}));
    h.foreign=(a,b)=>h.context.exports.requestForeignContact(h.req(a,{targetCode:h.store.get(pp(b)).agentCode}));
    h.confirm=(pid,contactId)=>h.context.exports.confirmForeignContact(h.req(pid,{contactId}));
    h.m07=id=>{const p=h.store.get(pp(id));p.missions.M01.status='COMPLETE';p.completedMissionIds=['M01'];p.missions.M07={status:'ACTIVE'};p.activeMissionIds=['M07'];};
    return h;
  }
  test('Contacts V2: M01 needs reciprocal entries, keeps SIS zeros and pays at the configured goal',async()=>{
    const h=fixture();let r=await h.family('SIS0','SIS1');assert.equal(r.status,'PENDING');assert.equal(h.store.get(pp('SIS0')).score,0);
    await h.family('SIS0','SIS1');assert.equal(h.store.get(pp('SIS0')).score,0);
    r=await h.family('SIS1','SIS0');assert.equal(r.status,'CONFIRMED');assert.deepEqual(plain(h.store.get(pp('SIS0')).missions.M01.contacts),['007']);
    await h.family('SIS0','SIS2');await h.family('SIS2','SIS0');
    assert.equal(h.store.get(pp('SIS0')).score,30);assert.equal(h.store.get(root+'/scores/SIS').score,200);assert.equal(h.store.get(root+'/scores/SIS').agencyBonus,40);
    assert.equal(h.store.get(pp('SIS0')).activeMissionIds[0],'M07');assert.equal(h.store.get(root+'/personalAwards/M01-SIS0').agencyParticipantsAtAward,3);
    assert.deepEqual(plain(h.store.get(pp('SIS0')).acquiredIntel),[{id:'KEEP',value:'keep'}]);
  });
  test('Contacts V2: two-agent cell needs one actual encounter each and credits both in one confirmation',async()=>{
    const h=fixture(2);await h.family('SIS0','SIS1');await h.family('SIS1','SIS0');assert.equal(h.store.get(pp('SIS0')).score,30);assert.equal(h.store.get(pp('SIS1')).score,30);
    assert.equal(h.store.get(root+'/scores/SIS').score,400);assert.equal(h.store.get(root+'/personalAwards/M01-SIS0').agencyPoints,150);
    h.writes.length=0;await h.family('SIS0','SIS1');assert.equal(h.writes.length,0);
  });
  test('Contacts V2: M01 self, foreign agency and stale terminal cannot create a request',async()=>{
    const h=fixture();await assert.rejects(h.family('SIS0','SIS0'));await assert.rejects(h.family('SIS0','CIA0'));
    const req=h.req('SIS0',{targetCode:'007'});req.auth.uid='wrong';await assert.rejects(h.context.exports.submitFamilyContact(req));assert.equal(h.writes.length,0);
  });
  test('Contacts V2: completed colleague can help a new arrival without a second reward',async()=>{
    const h=fixture(2);await h.family('SIS0','SIS1');await h.family('SIS1','SIS0');
    const late={...h.store.get(pp('SIS1')),id:'SIS2',agentKey:'SIS2',agentCode:'008',uid:'uSIS2',score:0,completedMissionIds:[],activeMissionIds:['M01'],missions:{M01:{status:'ACTIVE',contacts:[]}}};
    h.store.set(pp('SIS2'),late);await h.family('SIS2','SIS0');await h.family('SIS0','SIS2');assert.equal(h.store.get(pp('SIS0')).score,30);assert.equal(h.store.get(pp('SIS2')).missions.M01.contacts.length,1);
  });
  test('Contacts V2: foreign receiver confirms and only matching active missions receive a reward',async()=>{
    const h=fixture();h.m07('SIS0');let r=await h.foreign('SIS0','CIA0');assert.equal(r.status,'PENDING');await assert.rejects(h.confirm('SIS0',r.contactId));
    r=await h.confirm('CIA0',r.contactId);assert.equal(r.status,'CONFIRMED');assert.equal(h.store.get(pp('SIS0')).score,40);assert.equal(h.store.get(pp('CIA0')).score,0);
    assert.equal(h.store.get(root+'/scores/SIS').score,100+(40/3)*10);assert.equal(h.store.get(root+'/scores/CIA').score,100);
  });
  test('Contacts V2: reciprocal matching Foreign Contact missions reward each agency using its own count',async()=>{
    const h=fixture();h.m07('SIS0');h.m07('CIA0');const r=await h.foreign('SIS0','CIA0');await h.confirm('CIA0',r.contactId);
    assert.equal(h.store.get(root+'/personalAwards/M07-SIS0').agencyParticipantsAtAward,3);assert.equal(h.store.get(root+'/personalAwards/M07-CIA0').agencyParticipantsAtAward,2);
    assert.equal(h.store.get(root+'/scores/CIA').score,300);h.writes.length=0;await h.confirm('CIA0',r.contactId);assert.equal(h.writes.length,0);
  });
  test('Contacts V2: foreign agency requirement cannot be forged or bypassed',async()=>{
    const h=fixture();h.m07('SIS0');h.store.get(pp('SIS0')).foreignContactTargetAgencyId='KGB';await assert.rejects(h.foreign('SIS0','CIA0'));assert.equal(h.writes.length,0);
  });
  test('Contacts V2: cancelled pair after departure can restart only as a new request',async()=>{
    const h=fixture();h.m07('SIS0');let r=await h.foreign('SIS0','CIA0');const contact=h.store.get(root+'/contacts/'+r.contactId);contact.status='CANCELLED';
    await assert.rejects(h.confirm('CIA0',r.contactId));r=await h.foreign('SIS0','CIA0');assert.equal(r.status,'PENDING');assert.equal(h.store.get(root+'/contacts/'+r.contactId).generation,2);
    await h.confirm('CIA0',r.contactId);assert.equal(h.store.get(pp('SIS0')).score,40);
  });
  test('Contacts V2: departure or pause between request and confirmation leaves scores unchanged',async()=>{
    for(const kind of ['LEFT','PAUSED','OWNER']){const h=fixture();h.m07('SIS0');const r=await h.foreign('SIS0','CIA0');
      if(kind==='LEFT')h.store.get(pp('SIS0')).participation=P.transitionParticipation(active(),'LEAVE',3);
      if(kind==='PAUSED')h.store.get(root).status='PAUSED';if(kind==='OWNER')h.store.get(pp('CIA0')).uid='new-phone';h.writes.length=0;
      await assert.rejects(h.confirm('CIA0',r.contactId));assert.equal(h.writes.length,0);assert.equal(h.store.get(root+'/contacts/'+r.contactId).status,'PENDING');}
  });
  test('Contacts V2: a later matching mission may reuse an already authenticated contact without repaying the requester',async()=>{
    const h=fixture();h.m07('SIS0');const r=await h.foreign('SIS0','CIA0');await h.confirm('CIA0',r.contactId);
    h.m07('CIA0');await h.foreign('CIA0','SIS0');assert.equal(h.store.get(pp('CIA0')).score,40);assert.equal(h.store.get(pp('SIS0')).score,40);
  });
  test('Contacts V2: generic completion helper cannot fabricate M01 or M07 contacts',async()=>{
    const h=fixture();for(const missionId of ['M01','M07'])await assert.rejects(h.h.completePersonalMission(sid,'SIS0',missionId,{contacts:['007','008']},null,{uid:'uSIS0'}));
    assert.equal(h.writes.length,0);
  });
  test('Contacts V2: receipt protects against manually reactivated contact missions',async()=>{
    const h=fixture(2);await h.family('SIS0','SIS1');await h.family('SIS1','SIS0');const p=h.store.get(pp('SIS0'));p.completedMissionIds=[];p.activeMissionIds=['M01'];p.missions.M01.status='ACTIVE';
    h.writes.length=0;await assert.rejects(h.family('SIS0','SIS1'));assert.equal(h.writes.length,0);
  });
  test('Contacts V2: both awards and confirmation roll back if a shared agency total is corrupt',async()=>{
    const h=fixture(2);await h.family('SIS0','SIS1');h.store.get(root+'/scores/SIS').score='100';h.writes.length=0;
    await assert.rejects(h.family('SIS1','SIS0'));assert.equal(h.writes.length,0);assert.equal(h.store.get(pp('SIS0')).score,0);assert.equal(h.store.get(root+'/contacts/M01__SIS0__SIS1').status,'PENDING');
  });
  test('Contacts V2: transaction interruption creates no one-sided confirmation or reward',async()=>{
    const h=fixture(2);await h.family('SIS0','SIS1');h.writes.length=0;const run=h.db.runTransaction;
    h.db.runTransaction=fn=>run(async tx=>{let wrote=false,n=0;const wrapper={...tx,get:r=>{assert.equal(wrote,false);return tx.get(r);}};for(const method of ['set','update'])wrapper[method]=(...args)=>{wrote=true;if(++n===3)throw new Error('ABORT');return tx[method](...args);};return fn(wrapper);});
    await assert.rejects(h.family('SIS1','SIS0'));assert.equal(h.writes.length,0);assert.equal(h.store.get(pp('SIS0')).score,0);
  });
  test('Contacts V2: solitary M01 has an explicit organizer no-points escape, never a fabricated meeting',async()=>{
    const h=fixture(1);const req={auth:{uid:'organizer',token:{organizer:true}},data:{sessionId:sid,playerId:'SIS0',reason:'Aucun collègue présent ce soir'}};
    const r=await h.context.exports.waiveIsolatedFamily(req);assert.equal(r.ok,true);assert.equal(h.store.get(pp('SIS0')).missions.M01.status,'ABANDONED');assert.equal(h.store.get(pp('SIS0')).score,0);assert.equal(h.store.get(root+'/scores/SIS').score,100);
    assert.equal((await h.context.exports.waiveIsolatedFamily(req)).alreadyApplied,true);
    const other=fixture(2);await assert.rejects(other.context.exports.waiveIsolatedFamily(req));
    const unprivileged={...req,auth:{uid:'uSIS0',token:{}}};await assert.rejects(h.context.exports.waiveIsolatedFamily(unprivileged),e=>e.code==='permission-denied');
  });
  test('Contacts V2: departed teammate reconciliation keeps the same weighted rule',async()=>{
    const h=fixture(3),p=h.store.get(pp('SIS0'));p.missions.M01.contacts=['007'];h.store.get(pp('SIS2')).participation=P.transitionParticipation(active(),'LEAVE',3);
    const support=require('../functions/lib/contact-departures.js').createContactSupport({db:h.db,Timestamp:h.context.require('firebase-admin').firestore.Timestamp,
      HttpsError:h.context.require('firebase-functions/v2/https').HttpsError,getMissions:()=>h.h.MISSION,normalizePlayerMissions:h.h.normalizePlayerMissions,withMissionCompletion:h.h.withMissionCompletion});
    await support.sync(sid);assert.equal(h.store.get(pp('SIS0')).score,30);assert.equal(h.store.get(root+'/personalAwards/M01-SIS0').agencyPoints,150);assert.equal(h.store.get(root+'/scores/SIS').score,250);
  });
}
