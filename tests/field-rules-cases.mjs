import { createRequire } from 'node:module';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const P = require('../functions/lib/participation.js');
const F = require('../functions/lib/field-rules.js');
export function registerFieldRulesCases({ test, assert, load, plain }) {
  const sid='field-test',root='sessions/'+sid,pp=id=>root+'/players/'+id;
  const active=()=>P.transitionParticipation(P.createParticipation(1),'JOIN',2);
  const phrase={approachPhrase:'Il fait toujours beau dans les dossiers secrets.',confirmationPhrase:'Sauf quand le café renverse les preuves.'};
  function fixture(){
    const data={
      'runtime/active':{sessionId:sid,status:'RUNNING'},
      [root]:{status:'RUNNING',participationMode:'EXPLICIT_V1',participationSchemaVersion:1,fieldRulesVersion:'FIELD_V2',collectedIntelPenalty:30,totalPausedMs:0,registrationRevision:1},
      [root+'/admin/fieldRules']:{schemaVersion:1,protocols:Object.fromEntries(['SIS','CIA','KGB','SDECE'].map(id=>[id,{...phrase}])),finalReward:300},
      [root+'/scores/SIS']:{score:100,personalPoints:70,agencyBonus:30},[root+'/scores/CIA']:{score:90,personalPoints:60,agencyBonus:30}
    };
    for(const [id,agencyId] of [['p1','SIS'],['p2','SIS'],['q1','CIA']]) data[pp(id)]={agentKey:id,agentCode:id==='p1'?'007':id,uid:'u'+id,agencyId,
      fieldRulesVersion:'FIELD_V2',participation:active(),score:10,acquiredIntel:[],completedMissionIds:['M01'],activeMissionIds:['M03'],
      missionRoute08:['M01','M03','M13','M04','M05','M06','M07','M08','M09','M14'],missions:{M01:{status:'COMPLETE'},M03:{status:'ACTIVE'}}};
    for(let i=1;i<=6;i++)data['locations/D0'+i]={name:i===4?'Valise diplomatique':'Poste '+i,enabled:true};
    const h=load(data);h.stub('refreshMissionConfig',async()=>{});h.context.__now=1000000;vm.runInContext('Date.now=()=>__now;',h.context);
    h.store.get(root).startedAt=vm.runInContext('Timestamp.fromMillis(990000)',h.context);
    h.service=vm.runInContext('fieldRules',h.context);
    h.req=(id='p1',data={})=>({auth:{uid:'u'+id,token:{}},data:{sessionId:sid,playerId:id,...data}});
    h.status=id=>h.context.exports.getFieldStatus(h.req(id));
    h.collect=(id='p1',extra={})=>h.context.exports.submitCollectedProtocols(h.req(id,{targetAgencyId:'CIA',...phrase,...extra}));
    h.complete=id=>{const p=h.store.get(pp(id));p.missions=Object.fromEntries(h.h.PERSONAL_MISSION_IDS.map(m=>[m,{status:'COMPLETE'}]));p.completedMissionIds=[...h.h.PERSONAL_MISSION_IDS];p.activeMissionIds=[];};
    h.leave=id=>{const p=h.store.get(pp(id));p.participation=P.transitionParticipation(p.participation,'LEAVE',3);p.uid=null;};
    h.race=id=>{const p=h.store.get(pp(id));p.missionRoute08=['M01','M13'];p.missions={M01:{status:'COMPLETE'},M13:{status:'ACTIVE',scannedLocations:[]}};p.activeMissionIds=['M13'];};
    h.scan=(loc,id='p1')=>h.context.exports.scanLocation(h.req(id,{missionId:'M13',locationId:loc}));
    h.final=(password,id='p1')=>h.context.exports.submitCheckmate(h.req(id,{password}));
    return h;
  }
  test('Field V2: creation is explicit, amount bounded and legacy untouched',()=>{
    assert.deepEqual(F.creationFields({}),{});
    assert.deepEqual(F.creationFields({fieldRulesVersion:'FIELD_V2',participationMode:'EXPLICIT_V1'}),{fieldRulesVersion:'FIELD_V2',collectedIntelPenalty:30});
    for(const data of [{fieldRulesVersion:'FIELD_V2'}, {fieldRulesVersion:'UNKNOWN',participationMode:'EXPLICIT_V1'}, {fieldRulesVersion:'FIELD_V2',participationMode:'EXPLICIT_V1',collectedIntelPenalty:-1}])assert.throws(()=>F.creationFields(data));
  });
  test('Field V2: tolerant phrase comparison ignores accents and punctuation, not missing phrases or large guesses',()=>{
    assert.ok(F.phraseMatches('IL FAIT TOUJOURS BEAU DANS LES DOSSIERS SECRETS',phrase.approachPhrase));
    assert.ok(F.phraseMatches('Il fait toujours beau dans les dosisers secrets.',phrase.approachPhrase));
    assert.ok(F.phraseMatches('Sauf quand le cafe renverse les preuves',phrase.confirmationPhrase));
    assert.equal(F.phraseMatches('Il fait beau',phrase.approachPhrase),false);assert.equal(F.phraseMatches('',''),false);
    assert.equal(F.phraseMatches('x'.repeat(500),phrase.approachPhrase),false);
  });
  test('Field V2: collection penalizes only the other agency once, with a receipt and no phrase leak',async()=>{
    const h=fixture();let r=await h.collect();assert.equal(r.status,'SUCCESS');assert.equal(r.penalty,30);assert.equal(h.store.get(root+'/scores/CIA').score,60);
    assert.equal(h.store.get(root+'/scores/CIA').personalPoints,60);assert.equal(h.store.get(root+'/scores/CIA').agencyBonus,30);assert.equal(h.store.get(root+'/scores/SIS').score,100);
    h.writes.length=0;r=await h.collect('p2');assert.equal(r.status,'ALREADY_COLLECTED');assert.equal(h.writes.length,0);
    const receipt=h.store.get(root+'/collectedProtocols/SIS__CIA');assert.equal(receipt.appliedPenalty,30);assert.ok(!JSON.stringify(receipt).includes(phrase.approachPhrase));
  });
  test('Field V2: wrong pair gives no score and a shared cooldown prevents team brute force',async()=>{
    const h=fixture();const r=await h.collect('p1',{confirmationPhrase:'mauvaise phrase'});assert.equal(r.status,'FAIL');assert.equal(h.store.get(root+'/scores/CIA').score,90);
    await assert.rejects(h.collect('p2'),e=>e.code==='resource-exhausted');assert.equal(h.store.has(root+'/collectedProtocols/SIS__CIA'),false);
  });
  test('Field V2: target already near zero loses only remaining points and never pays the attacker',async()=>{
    const h=fixture();h.store.get(root+'/scores/CIA').score=10;const r=await h.collect();assert.equal(r.penalty,10);assert.equal(h.store.get(root+'/scores/CIA').score,0);assert.equal(h.store.get(pp('p1')).score,10);
  });
  test('Field V2: own agency, unjoined actor, stale owner and paused game cannot submit intelligence',async()=>{
    const h=fixture();await assert.rejects(h.collect('p1',{targetAgencyId:'SIS'}));
    const req=h.req('p1',{targetAgencyId:'CIA',...phrase});req.auth.uid='stranger';await assert.rejects(h.context.exports.submitCollectedProtocols(req),e=>e.code==='permission-denied');
    h.store.get(root).status='PAUSED';await assert.rejects(h.collect());assert.equal(h.writes.length,0);
  });
  test('Field V2: exactly two named race destinations are assigned once and used by the actual scan',async()=>{
    const h=fixture();h.race('p1');await h.status();const assigned=plain(h.store.get(pp('p1')).missions.M13.assignedLocations);assert.equal(assigned.length,2);assert.notEqual(assigned[0].id,assigned[1].id);assert.ok(assigned.every(t=>t.name));
    await h.status();assert.deepEqual(plain(h.store.get(pp('p1')).missions.M13.assignedLocations),assigned);
    const wrong=['D01','D02','D03','D04','D05','D06'].find(id=>!assigned.some(t=>t.id===id));
    let r=await h.scan(wrong);assert.equal(r.operation.missionId,'M13');assert.equal(h.store.get(pp('p1')).missions.M13.scannedLocations.length,0);
    await h.scan(assigned[1].id);r=await h.scan(assigned[0].id);assert.equal(r.operation.screenType,'SUCCESS');assert.equal(h.store.get(pp('p1')).missions.M13.scannedLocations.length,2);
  });
  test('Field V2: a missing or damaged assignment cannot silently allow arbitrary points',async()=>{
    const h=fixture();h.race('p1');h.store.get(pp('p1')).missions.M13.assignedLocations=[{id:'D01',name:'One'}];await assert.rejects(h.status());assert.equal(h.writes.length,0);
    assert.throws(()=>F.assignedRaceMission({},h.store.get(root),h.store.get(pp('p1'))));
  });
  test('Field V2: letters are withheld until personal completion and the final waits for every active member',async()=>{
    const h=fixture();await h.status();assert.deepEqual(plain(h.store.get(pp('p1')).finalPieces||[]),[]);h.complete('p1');let r=await h.status();assert.equal(r.pieces.length,1);assert.equal(r.finalState.finishedCount,1);
    const code=h.store.get(root+'/privateFinals/SIS').password;await assert.rejects(h.final(code));h.complete('p2');r=await h.status();assert.equal(r.finalState.status,'ACTIVE');
    const all=[...h.store.get(pp('p1')).finalPieces,...h.store.get(pp('p2')).finalPieces].sort((a,b)=>a.position-b.position).map(p=>p.letter).join('');assert.equal(all,code);
  });
  test('Field V2: Checkmate awards exactly once without revealing code through public state',async()=>{
    const h=fixture();h.complete('p1');h.complete('p2');await h.status();const code=h.store.get(root+'/privateFinals/SIS').password;
    const before=h.store.get(root+'/scores/SIS').score;let r=await h.final(code);assert.equal(r.status,'SUCCESS');assert.equal(h.store.get(root+'/scores/SIS').score,before+300);
    h.writes.length=0;r=await h.final(code,'p2');assert.equal(r.alreadyComplete,true);assert.equal(h.writes.length,0);
    const publicData=h.store.get(root+'/fieldFinalPublic/SIS');assert.equal(Object.hasOwn(publicData,'password'),false);assert.equal(Object.hasOwn(publicData,'owners'),false);
  });
  test('Field V2: old Checkmate target/city/time/code submission cannot award the old bonus',async()=>{
    const h=fixture();h.complete('p1');h.complete('p2');await h.status();await assert.rejects(h.context.exports.submitCheckmate(h.req('p1',{target:'CARSON',location:'BERLIN',time:'22:50',code:'ORPHEUS'})));
    assert.equal(h.store.get(root+'/scores/SIS').score,100);
  });
  test('Field V2: departing unfinished player frees their letters without changing the password',async()=>{
    const h=fixture();await h.status();const original=h.store.get(root+'/privateFinals/SIS').password;h.complete('p1');h.leave('p2');let r=await h.status();assert.equal(r.pieces.length,2);assert.equal(r.finalState.status,'ACTIVE');
    assert.equal(h.store.get(root+'/privateFinals/SIS').password,original);assert.equal((await h.final(original)).status,'SUCCESS');
  });
  test('Field V2: late arrivals get a shared numbered letter and never regenerate earlier letters',async()=>{
    const h=fixture();await h.status();const code=h.store.get(root+'/privateFinals/SIS').password;
    h.store.set(pp('p3'),{...h.store.get(pp('p2')),uid:'up3',agentKey:'p3'});h.complete('p1');h.complete('p2');h.complete('p3');await h.status();
    assert.equal(h.store.get(pp('p3')).finalPieces.length,1);assert.equal(h.store.get(root+'/privateFinals/SIS').password,code);assert.equal((await h.final(code)).status,'SUCCESS');
  });
  test('Field V2: final remains completed after later arrival; no second reward',async()=>{
    const h=fixture();h.complete('p1');h.complete('p2');await h.status();const code=h.store.get(root+'/privateFinals/SIS').password;await h.final(code);
    const p={...h.store.get(pp('p1')),uid:'up3',agentKey:'p3',missions:{M01:{status:'ACTIVE'}},completedMissionIds:[],activeMissionIds:['M01']};h.store.set(pp('p3'),p);
    await h.status('p3');assert.equal(h.store.get(root+'/fieldFinalPublic/SIS').status,'COMPLETE');assert.equal((await h.final(code)).alreadyComplete,true);assert.equal(h.store.get(root+'/scores/SIS').score,400);
  });
  test('Field V2: abandoned or timed-out steps do not strand the final once the whole dossier is closed',async()=>{
    const h=fixture();h.complete('p1');h.complete('p2');const p=h.store.get(pp('p1'));p.missions.M13.status='FAILED';p.completedMissionIds=p.completedMissionIds.filter(id=>id!=='M13');
    const r=await h.status();assert.equal(r.pieces.length,1);assert.equal(r.finalState.status,'ACTIVE');assert.equal(p.score,10);
  });
  test('Field V2: recovered UID obtains only its own membership, old UID cannot claim it',async()=>{
    const h=fixture();await h.status();assert.deepEqual(plain(h.store.get(root+'/memberships/up1')),{playerId:'p1',agencyId:'SIS'});
    h.store.get(pp('p1')).uid='new-phone';await assert.rejects(h.status(),e=>e.code==='permission-denied');
    const req=h.req();req.auth.uid='new-phone';await h.context.exports.getFieldStatus(req);assert.equal(h.store.get(root+'/memberships/new-phone').playerId,'p1');
  });
  test('Field V2: invalid second final attempt does not change the success eligibility or expose the answer',async()=>{
    const h=fixture();h.complete('p1');h.complete('p2');await h.status();const code=h.store.get(root+'/privateFinals/SIS').password;
    let r=await h.final('ZZZZZ');assert.equal(r.status,'FAIL');assert.ok(!r.message.includes(code));assert.equal(h.store.get(root+'/scores/SIS').score,100);
    await assert.rejects(h.final(code),e=>e.code==='resource-exhausted');
  });
  test('Field V2: metadata-only events and repeated status reads do not create a trigger loop',async()=>{
    const h=fixture();h.complete('p1');await h.status();h.writes.length=0;await h.status();assert.equal(h.writes.length,0);
    const p=h.store.get(pp('p1'));await h.context.exports.syncFieldRulesOnPlayer({params:{sessionId:sid,playerId:'p1'},data:{before:{exists:true,data:()=>p},after:{exists:true,data:()=>({...p,score:999})}}});assert.equal(h.writes.length,0);
  });
  test('Field V2: rollback before final commit preserves scores and prevents a false success',async()=>{
    const h=fixture();h.complete('p1');h.complete('p2');await h.status();const code=h.store.get(root+'/privateFinals/SIS').password;
    const original=h.db.runTransaction;h.db.runTransaction=fn=>original(async tx=>{let writes=0;const wrap={...tx};for(const method of ['set','update'])wrap[method]=(...args)=>{if(++writes===2)throw new Error('INTERRUPTED');return tx[method](...args);};return fn(wrap);});
    await assert.rejects(h.final(code));assert.equal(h.store.get(root+'/scores/SIS').score,100);assert.equal(h.store.has(root+'/fieldAwards/FINAL_SIS'),false);
  });
  test('Field V2: no random race or final changes in prior sessions',async()=>{
    const h=fixture();delete h.store.get(root).fieldRulesVersion;assert.equal((await h.status()).enabled,false);assert.equal(h.writes.length,0);
    assert.equal((await h.service.syncFinal(sid,'SIS')).handled,false);assert.deepEqual(F.assignedRaceMission({requiredScans:3},h.store.get(root),{}),{requiredScans:3});
  });
  test('Field V2: M04 explicitly remains unweighted after the new rule changes',async()=>{
    const h=fixture(),p=h.store.get(pp('p1'));p.missionRoute08=['M01','M04'];p.missions={M01:{status:'COMPLETE'},M04:{status:'ACTIVE'}};p.activeMissionIds=['M04'];
    h.stub('ensurePersonalTimedMissionStarted',async()=>{});await h.h.completePersonalMission(sid,'p1','M04');assert.equal(h.store.get(root+'/scores/SIS').score,130);assert.equal(h.store.has(root+'/personalAwards/M04-p1'),false);
  });
}
