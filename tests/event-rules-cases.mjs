import {createRequire} from 'node:module';
import vm from 'node:vm';
const require=createRequire(import.meta.url);
const P=require('../functions/lib/participation.js');
const C=require('../functions/lib/event-rules-core.js');
export function registerEventRulesCases({test,assert,load,plain}){
  const sid='event-test',root='sessions/'+sid,pp=id=>root+'/players/'+id;
  const ids=['M01','M03','M04','M05','M06','M07','M08','M09','M13','M14'];
  const protocol={
    SIS:{approachPhrase:'La pluie menace la réception.',confirmationPhrase:'Mon parapluie est resté au vestiaire.'},
    CIA:{approachPhrase:'Ce pianiste connaît trop de refrains.',confirmationPhrase:'Je préfère encore le silence.'},
    KGB:{approachPhrase:'Le dessert voyage en première classe.',confirmationPhrase:'Le café prendra le train suivant.'},
    SDECE:{approachPhrase:'Les rideaux ont besoin de vacances.',confirmationPhrase:'Les fenêtres refusent de partir.'}};
  function fixture(){
    const settings=C.options({version:2}),locations=['D01','D02','D03','D04'].map((id,i)=>({id,name:['Radio','Valise diplomatique','Archives','Central téléphonique'][i]}));
    const init={
      'runtime/active':{sessionId:sid,status:'RUNNING'},
      [root]:{status:'RUNNING',participationMode:'EXPLICIT_V1',participationSchemaVersion:1,eventRulesVersion:2,eventRules:settings,totalPausedMs:0,registrationRevision:1},
      [root+'/privateEventState/rules']:{schemaVersion:2,settings,locations,protocols:protocol,personalIds:ids,finalPoints:300}};
    for(const loc of locations)init['locations/'+loc.id]={name:loc.name,enabled:true};
    for(const agency of C.AGENCIES){init[root+'/scores/'+agency]={agencyId:agency,score:200,personalPoints:100,agencyBonus:100};
      for(let i=0;i<3;i++){const id=agency+i;init[pp(id)]={agentKey:id,uid:'uid-'+id,agencyId:agency,agentCode:String(i+1).padStart(3,'0'),score:0,
        participation:P.transitionParticipation(P.createParticipation(1),'JOIN',2),recognitionProtocol:protocol[agency],
        missionRoute08:['M01','M13',...ids.filter(x=>!['M01','M13'].includes(x))],completedMissionIds:['M01'],activeMissionIds:['M13'],
        missions:Object.fromEntries(ids.map(m=>[m,{status:m==='M01'?'COMPLETE':m==='M13'?'ACTIVE':'LOCKED',...(m==='M13'?{scannedLocations:[],startedGameElapsedMs:0,durationMinutes:5}:{})}]))};}}
    const h=load(init);h.stub('refreshMissionConfig',async()=>{});h.stub('ensurePersonalTimedMissionStarted',async()=>{});
    vm.runInContext('Date.now=()=>1000000;',h.context);h.store.get(root).startedAt=vm.runInContext('Timestamp.fromMillis(900000)',h.context);
    h.request=(id='SIS0',extra={})=>({auth:{uid:'uid-'+id,token:{}},data:{sessionId:sid,playerId:id,...extra}});
    h.state=(id='SIS0')=>h.context.exports.getPlayerEventState(h.request(id));
    h.info=(phrase,target='CIA',id='SIS0')=>h.context.exports.submitCollectedInfo(h.request(id,{phrase,targetAgencyId:target}));
    h.final=(password,id='SIS0')=>h.context.exports.submitCheckmate(h.request(id,{password}));
    h.close=id=>{const p=h.store.get(pp(id));p.missions=Object.fromEntries(ids.map(m=>[m,{...p.missions[m],status:'COMPLETE'}]));p.completedMissionIds=[...ids];p.activeMissionIds=[];};
    h.closeAgency=agency=>{for(const [path,p]of h.store)if(path.startsWith(root+'/players/')&&p.agencyId===agency&&p.participation?.status==='ACTIVE')h.close(path.split('/').at(-1));};
    h.word=agency=>h.store.get(root+'/privateEventState/FINAL-'+agency)?.password;
    h.resetRate=(agencyOrPlayer='SIS0',kind='INFO')=>{const rate=h.store.get(root+'/eventRateLimits/'+kind+'-'+agencyOrPlayer);if(rate)rate.nextAttemptAt=0;};
    return h;
  }
  test('Event rules: tolerant phrase normalization accepts small errors but not fragments or the wrong phrase',()=>{
    const target=protocol.CIA.approachPhrase;
    assert.equal(C.phraseMatches('ce pianiste connait trop de refrains',target,.9),true);
    assert.equal(C.phraseMatches('Ce pianiste connaît trop de refraims',target,.9),true);
    assert.equal(C.phraseMatches('Ce pianiste',target,.9),false);
    assert.equal(C.phraseMatches('Ce pianiste connaît trop de refraims',target,1),false);
    assert.equal(C.phraseMatches('code','corde',.8),false);
    for(const cfg of [{version:3},{version:2,phrasePenalty:-1},{version:2,phraseTolerance:.5}])assert.throws(()=>C.options(cfg));
  });
  test('Event rules: a complete phrase causes one bounded debit per attacking agency, not per submitting player',async()=>{
    const h=fixture();const r=await h.info(protocol.CIA.approachPhrase);assert.equal(r.status,'SUCCESS');assert.equal(r.pointsLost,30);
    assert.equal(h.store.get(root+'/scores/CIA').score,170);assert.equal(h.store.get(root+'/scores/SIS').score,200);
    assert.equal(h.store.get(root+'/scores/CIA').personalPoints,100);assert.equal(h.store.get(root+'/scores/CIA').agencyBonus,100);
    h.writes.length=0;const repeat=await h.info(protocol.CIA.approachPhrase,'CIA','SIS1');assert.equal(repeat.status,'ALREADY_CONFIRMED');assert.equal(h.writes.length,0);
    h.resetRate();await h.info(protocol.CIA.confirmationPhrase);assert.equal(h.store.get(root+'/scores/CIA').score,140);
    assert.ok(!JSON.stringify(h.writes).includes(protocol.CIA.confirmationPhrase));
  });
  test('Event rules: wrong or own-agency information gives no points and attempts are throttled',async()=>{
    const h=fixture();await assert.rejects(h.info(protocol.SIS.approachPhrase,'SIS'));assert.equal(h.writes.length,0);
    assert.equal((await h.info('une phrase tout à fait incorrecte')).status,'FAIL');assert.equal(h.store.get(root+'/scores/CIA').score,200);
    await assert.rejects(h.info(protocol.CIA.approachPhrase),e=>e.code==='resource-exhausted');
    h.resetRate();assert.equal((await h.info('Ce pianiste connait trop de refraims.')).status,'SUCCESS');
  });
  test('Event rules: penalty cannot make a score negative or transfer points to the reporter',async()=>{
    const h=fixture();h.store.get(root+'/scores/CIA').score=7;assert.equal((await h.info(protocol.CIA.approachPhrase)).pointsLost,7);
    assert.equal(h.store.get(root+'/scores/CIA').score,0);assert.equal(h.store.get(pp('SIS0')).score,0);
    h.resetRate();assert.equal((await h.info(protocol.CIA.confirmationPhrase)).pointsLost,0);
    assert.equal(h.store.get(root+'/scores/CIA').infoPenalties,7);
  });
  test('Event rules: assigned race objectives are two distinct named server locations and survive refresh/recovery',async()=>{
    const h=fixture();const first=await h.state();assert.equal(first.courseTargets.length,2);assert.notEqual(first.courseTargets[0].id,first.courseTargets[1].id);
    assert.ok(first.courseTargets.every(t=>typeof t.name==='string'));h.writes.length=0;
    const second=await h.state();assert.deepEqual(plain(second.courseTargets),plain(first.courseTargets));assert.equal(h.writes.length,0);
    h.store.get(pp('SIS0')).uid='recovered';const req=h.request();req.auth.uid='recovered';
    const recovered=await h.context.exports.getPlayerEventState(req);assert.deepEqual(plain(recovered.courseTargets),plain(first.courseTargets));
  });
  test('Event rules: actual M13 scans refuse all other locations and complete only the two assignments',async()=>{
    const h=fixture();h.store.get(pp('SIS0')).courseTargets=[{id:'D02',name:'Valise diplomatique'},{id:'D03',name:'Archives'}];
    h.h.MISSION.M13.allowedLocations=[];h.h.MISSION.M13.requiredScans=1;
    const scan=loc=>h.context.exports.scanLocation(h.request('SIS0',{missionId:'M13',locationId:loc,allowedLocations:[loc]}));
    await scan('D04');assert.equal(h.store.get(pp('SIS0')).missions.M13.scannedLocations.length,0);
    await scan('D02');await scan('D02');assert.equal(h.store.get(pp('SIS0')).missions.M13.scannedLocations.length,1);
    await scan('D03');assert.equal(h.store.get(pp('SIS0')).missions.M13.status,'COMPLETE');
    const receipt=h.store.get(root+'/personalAwards/M13-SIS0');assert.deepEqual(plain(receipt.allowedLocations),['D02','D03']);assert.equal(receipt.requiredScans,2);
  });
  test('Event rules: letters are hidden until the dossier is closed and no public response reveals the whole password',async()=>{
    const h=fixture();const before=await h.state();assert.deepEqual(plain(before.final.fragments),[]);assert.equal(Object.hasOwn(before.final,'password'),false);
    h.close('SIS0');const after=await h.state();assert.equal(after.final.fragments.length,1);assert.equal(after.final.length,3);
    const f=after.final.fragments[0];assert.equal(h.word('SIS')[f.position-1],f.letter);assert.equal(after.final.canSubmit,false);
    assert.equal(h.store.get(pp('SIS0')).finalPassword,undefined);
  });
  test('Event rules: new Checkmate rejects old four-field solutions and requires all active dossiers to be closed',async()=>{
    const h=fixture();await h.state();h.close('SIS0');
    assert.equal((await h.final(h.word('SIS'))).status,'WAITING');
    const old=h.request('SIS0',{target:'CARSON',location:'BERLIN',time:'22:50',code:'ORPHEUS'});
    await assert.rejects(h.context.exports.submitCheckmate(old),e=>e.code==='invalid-argument');assert.equal(h.store.get(root+'/scores/SIS').score,200);
    h.closeAgency('SIS');h.store.get(pp('SIS1')).missions.M13.status='FAILED';h.store.get(pp('SIS2')).missions.M08.status='ABANDONED';
    assert.equal((await h.state()).final.canSubmit,true);
  });
  test('Event rules: final word awards its frozen bonus once and never stores the typed password in a public event',async()=>{
    const h=fixture();await h.state();h.closeAgency('SIS');const word=h.word('SIS');
    const r=await h.final(word.toLowerCase());assert.equal(r.status,'SUCCESS');assert.equal(r.pointsAwarded,300);
    assert.equal(h.store.get(root+'/scores/SIS').score,500);assert.equal(h.store.get(root+'/scores/SIS').agencyBonus,400);
    h.writes.length=0;assert.equal((await h.final(word,'SIS1')).alreadyComplete,true);assert.equal(h.writes.length,0);
    const event=h.store.get(root+'/events/CHECKMATE_LETTERS__SIS');assert.equal(Object.hasOwn(event,'password'),false);
  });
  test('Event rules: wrong collective password preserves letters and score and does not expose a partial match',async()=>{
    const h=fixture();await h.state();h.closeAgency('SIS');const word=h.word('SIS');assert.equal((await h.final('INCORRECT')).status,'FAIL');
    assert.equal(h.word('SIS'),word);assert.equal(h.store.get(root+'/scores/SIS').score,200);await assert.rejects(h.final(word),e=>e.code==='resource-exhausted');
    h.resetRate('SIS','FINAL');assert.equal((await h.final(word)).status,'SUCCESS');
  });
  test('Event rules: departed holders do not strand a letter; completed survivors receive backup positions',async()=>{
    const h=fixture();await h.state();const word=h.word('SIS');h.closeAgency('SIS');
    h.store.get(pp('SIS1')).participation=P.transitionParticipation(h.store.get(pp('SIS1')).participation,'LEAVE',3);
    const a=await h.state('SIS0'),b=await h.state('SIS2');assert.equal(h.word('SIS'),word);
    const fragments=[...a.final.fragments,...b.final.fragments].sort((a,b)=>a.position-b.position);
    assert.equal(fragments.map(f=>f.letter).join(''),word);assert.equal(a.final.activeParticipants,2);assert.equal((await h.final(word)).status,'SUCCESS');
  });
  test('Event rules: late arrival receives a stable duplicate letter and does not reset a completed finale',async()=>{
    const h=fixture();await h.state();const word=h.word('SIS');
    const base=plain(h.store.get(pp('SIS0')));h.store.set(pp('late'),{...base,uid:'uid-late',agentKey:'late',courseTargets:undefined});delete h.store.get(pp('late')).courseTargets;
    const newState=await h.state('late');assert.equal(newState.final.length,3);assert.equal(newState.final.activeParticipants,4);assert.equal(h.word('SIS'),word);
    h.closeAgency('SIS');assert.equal((await h.state('late')).final.fragments.length,1);await h.final(word);
    h.store.set(pp('later'),{...base,uid:'uid-later',agentKey:'later'});assert.equal((await h.state('later')).final.status,'COMPLETE');assert.equal(h.store.get(root+'/scores/SIS').score,500);
  });
  test('Event rules: NOT_JOINED and disconnected ACTIVE cards have different participation semantics',async()=>{
    const h=fixture();h.store.get(pp('SIS1')).uid=null;h.store.get(pp('SIS2')).participation=P.createParticipation(1);
    const s=await h.state();assert.equal(s.final.activeParticipants,2);assert.equal(s.final.length,2);
    h.close('SIS0');assert.equal((await h.state()).final.canSubmit,false);h.close('SIS1');assert.equal((await h.state()).final.canSubmit,true);
  });
  test('Event rules: paused, finished, archived, wrong-owner and departed requests cannot deduct or reward points',async()=>{
    for(const kind of ['PAUSED','FINISHED','archive','uid','LEFT']){
      const h=fixture();await h.state();h.closeAgency('SIS');h.writes.length=0;
      if(['PAUSED','FINISHED'].includes(kind))h.store.get(root).status=kind;
      if(kind==='archive')h.store.set('runtime/active',{sessionId:'other'});
      if(kind==='uid')h.store.get(pp('SIS0')).uid='another-phone';
      if(kind==='LEFT')h.store.get(pp('SIS0')).participation=P.transitionParticipation(h.store.get(pp('SIS0')).participation,'LEAVE',3);
      await assert.rejects(h.info(protocol.CIA.approachPhrase));await assert.rejects(h.final(h.word('SIS')));assert.equal(h.writes.length,0);
    }
  });
  test('Event rules: transaction abortion preserves scores and final state without partial awards',async()=>{
    for(const type of ['info','final']){
      const h=fixture();await h.state();h.closeAgency('SIS');const before=plain([...h.store]),run=h.db.runTransaction;h.writes.length=0;
      h.db.runTransaction=fn=>run(async tx=>{let wrote=false,n=0;const wrap={...tx,get:r=>{assert.equal(wrote,false);return tx.get(r);}};
        for(const method of ['set','update'])wrap[method]=(...args)=>{wrote=true;if(++n===2)throw new Error('ABORT');return tx[method](...args);};return fn(wrap);});
      await assert.rejects(type==='info'?h.info(protocol.CIA.approachPhrase):h.final(h.word('SIS')));assert.equal(h.writes.length,0);assert.deepEqual(plain([...h.store]),before);
    }
  });
  test('Event rules: legacy sessions are never initialized, migrated or silently switched to letters',async()=>{
    const h=fixture();delete h.store.get(root).eventRulesVersion;delete h.store.get(root).eventRules;
    assert.equal((await h.state()).enabled,false);assert.equal(h.writes.length,0);await assert.rejects(h.info(protocol.CIA.approachPhrase));assert.equal(h.writes.length,0);
  });
  test('Event rules: creation freezes named locations and protocols; malformed configurations are refused before writes',async()=>{
    const h=fixture(),service=vm.runInContext('eventRules',h.context);
    assert.equal(await service.prepareCreation({},protocol,ids,300),null);
    const plan=await service.prepareCreation({participationMode:'EXPLICIT_V1',newSessionRequest:{},eventRules:{version:2}},protocol,ids,300);
    assert.equal(plan.session.eventRulesVersion,2);assert.equal(plan.privateRules.locations.length,4);assert.equal(Object.hasOwn(plan.session.eventRules,'protocols'),false);
    await assert.rejects(service.prepareCreation({eventRules:{version:2}},protocol,ids,300));assert.equal(h.writes.length,0);
  });
  test('Event rules: recorded invalid assignment or letter ledger is refused instead of rerolled',async()=>{
    const h=fixture();h.store.get(pp('SIS0')).courseTargets=[{id:'D99',name:'Fake'}];await assert.rejects(h.state());assert.equal(h.writes.length,0);
    const other=fixture();await other.state();other.store.get(root+'/privateEventState/FINAL-SIS').assignments.SIS0=[999];other.writes.length=0;await assert.rejects(other.state());assert.equal(other.writes.length,0);
  });
}
