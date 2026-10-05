import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('../functions/lib/participation.js');
const Score = require('../functions/lib/scoring.js');
const Totals = require('../functions/lib/score-totals.js');

export function registerInfiltrationAwardCases({ test, assert, load, plain }) {
  const sid='infiltration-test',root='sessions/'+sid,pp=id=>root+'/players/'+id,rr=id=>root+'/personalAwards/M14-'+id;
  const event=id=>root+'/events/PRORATA_M14__'+id,marker=(agency='SIS',id='t0')=>root+'/infiltrations/M14__'+id+'__BY__'+agency;
  const active=()=>P.transitionParticipation(P.createParticipation(1),'JOIN',2);
  function fixture(count=8,legacy=false) {
    const data={'runtime/active':{sessionId:sid,status:'RUNNING'},
      [root]:{status:'RUNNING',...(legacy?{}:{participationMode:'EXPLICIT_V1',participationSchemaVersion:1}),activeParticipantCount:999,activeDistribution:{SIS:999}},
      [root+'/scores/SIS']:{agencyId:'SIS',score:200,personalPoints:150,agencyBonus:50,keep:'SOURCE'},
      [root+'/scores/CIA']:{agencyId:'CIA',score:250,personalPoints:300,agencyBonus:-50,keep:'TARGET'},
      [root+'/scores/KGB']:{agencyId:'KGB',score:75,personalPoints:25,agencyBonus:50},
      [root+'/scores/SDECE']:{agencyId:'SDECE',score:0,personalPoints:0,agencyBonus:0},
      [root+'/agencyMissions/M11-SIS']:{status:'ACTIVE',assignments:{s0:{locationId:'D04'}}}};
    for(let i=0;i<count;i++) {
      const id='s'+i;data[pp(id)]={agentKey:id,agencyId:'SIS',agentCode:String(i+1).padStart(3,'0'),uid:'u-'+id,participation:active(),score:15,
        missionRoute08:['M01','M13','M14','M04'],activeMissionIds:['M14'],completedMissionIds:['M01','M13'],
        missions:{M01:{status:'COMPLETE',contacts:['008','009']},M13:{status:'COMPLETE',durationMinutes:5,startedGameElapsedMs:1000,startedAt:'OLD'},M14:{status:'ACTIVE'},M04:{status:'LOCKED'}},
        acquiredIntel:[{id:'EARNED',value:'original'}],confidentialIntel:[{id:'OWN',value:'keep'}],claimedAt:'OLD',
        recognitionProtocol:{approachPhrase:'Own protocol',confirmationPhrase:'Own response',gesture:'Own gesture'}};
      data['agents/'+id]={agencyId:'SIS',qrToken:'OwnCaseToken-'+id};
    }
    data[pp('t0')]={agencyId:'CIA',agentCode:'C007',uid:'u-t0',participation:active(),score:77,
      missions:{M01:{status:'COMPLETE'}},acquiredIntel:[{id:'TARGET',value:'untouched'}],
      recognitionProtocol:{approachPhrase:'Le café est déjà froid.',confirmationPhrase:'Au moins il est ponctuel.',gesture:'Toucher sa montre'}};
    data['agents/t0']={agencyId:'CIA',qrToken:'AbC-TargetToken009'};
    const h=load(data);h.stub('refreshMissionConfig',async()=>{});h.stub('ensurePersonalTimedMissionStarted',async()=>{});
    Object.assign(h.h.MISSION.M14,{enabled:true,scope:'PERSONAL',type:'INFILTRATION',pointsAgent:30,pointsAgency:80,uniqueTargetPerAgency:true,rewardMode:'APPROACH_PHRASE'});
    h.h.MISSION.M13.durationMinutes=60;
    h.req=(id='s0',targetToken='AbC-TargetToken009')=>({auth:{uid:'u-'+id,token:{}},data:{sessionId:sid,playerId:id,targetToken}});
    h.submit=(id,token)=>h.context.exports.submitInfiltration(h.req(id,token));
    h.replay=(id='s0',actor={uid:'u-'+id})=>h.h.completePersonalMission(sid,id,'M14',{compromisedPlayerId:'t0'},null,actor);
    h.depart=id=>{const p=h.store.get(pp(id));p.participation=P.transitionParticipation(p.participation,'LEAVE',3);p.uid=null;};
    h.report=()=>h.context.exports.getAgencyScoreBreakdown({auth:{uid:'org',token:{organizer:true}},data:{sessionId:sid}});
    return h;
  }
  test('Infiltration block: actual handler preserves the victim dossier and records gain, intel and conserved transfer together',async()=>{
    const h=fixture(),target=plain(h.store.get(pp('t0'))),other=plain(h.store.get(root+'/scores/KGB')),clock=plain(h.store.get(pp('s0')).missions.M13);
    const r=await h.submit(),s=h.store.get(root+'/scores/SIS'),t=h.store.get(root+'/scores/CIA'),p=h.store.get(pp('s0'));
    assert.equal(r.status,'SUCCESS');assert.equal(r.personalPoints,30);assert.equal(r.agencyPoints,37.5);assert.equal(r.stolenPoints,80);
    assert.equal(p.score,45);assert.equal(s.score,317.5);assert.equal(s.personalPoints,187.5);assert.equal(s.agencyBonus,130);
    assert.equal(t.score,170);assert.equal(t.personalPoints,300);assert.equal(t.agencyBonus,-130);assert.equal(s.score+t.score,200+250+37.5);
    assert.equal(s.keep,'SOURCE');assert.equal(t.keep,'TARGET');assert.equal(p.missions.M14.status,'COMPLETE');assert.equal(p.activeMissionIds[0],'M04');
    assert.deepEqual(plain(p.missions.M13),clock);assert.deepEqual(plain(h.store.get(pp('t0'))),target);assert.deepEqual(plain(h.store.get(root+'/scores/KGB')),other);
    assert.deepEqual(plain(p.confidentialIntel),[{id:'OWN',value:'keep'}]);assert.equal(p.claimedAt,'OLD');assert.equal(p.acquiredIntel.length,2);
    assert.equal(r.intelReward.value,'CIA · Le café est déjà froid.');assert.ok(!JSON.stringify(h.store.get(event('s0'))).includes('Le café'));
    assert.deepEqual(h.writes.map(w=>w.path).sort(),[pp('s0'),root+'/scores/SIS',root+'/scores/CIA',rr('s0'),marker(),event('s0')].sort());
  });
  test('Infiltration block: stolen amount is not weighted, is capped by victim total, and never makes it negative',async()=>{
    for(const available of [0,12.5,250]){const h=fixture();h.store.get(root+'/scores/CIA').score=available;h.store.get(root+'/scores/CIA').agencyBonus=available-300;
      const result=await h.submit();assert.equal(result.stolenPoints,Math.min(80,available));assert.equal(h.store.get(root+'/scores/CIA').score,Math.max(0,available-80));
      assert.equal(h.store.get(root+'/scores/SIS').score,200+37.5+Math.min(80,available));assert.equal((await h.report()).allConsistent,true);}
    const h=fixture();h.h.MISSION.M14.pointsAgency=0;const r=await h.submit();assert.equal(r.stolenPoints,0);assert.equal(h.store.get(root+'/scores/CIA').score,250);
  });
  test('Infiltration block: own membership determines only the earned contribution, not transfer or victim player points',async()=>{
    for(const count of [1,7,10,30,120]){const h=fixture(count);const r=await h.submit();assert.equal(r.agencyPoints,Score.calculatePersonalAward({points:30,activeAgencyParticipants:count}).agencyPoints);assert.equal(r.stolenPoints,80);assert.equal(h.store.get(pp('t0')).score,77);}
    const h=fixture();h.store.get(pp('s1')).uid=null;h.store.get(pp('t0')).uid=null;
    h.store.set(pp('unused'),{...h.store.get(pp('s2')),participation:P.createParticipation(1)});h.store.set(pp('left'),{...h.store.get(pp('s2')),participation:P.transitionParticipation(active(),'LEAVE',3)});
    await h.submit();assert.equal(h.store.get(rr('s0')).agencyParticipantsAtAward,8);
  });
  test('Infiltration block: wrong-case, unknown or ambiguous target QR, self and same-agency cards are refused',async()=>{
    for(const token of ['abc-targettoken009','NO-CARD','OwnCaseToken-s0','OwnCaseToken-s1']){const h=fixture();await assert.rejects(h.submit('s0',token));assert.equal(h.writes.length,0);}
    const h=fixture();h.store.set('agents/duplicate',{qrToken:'AbC-TargetToken009'});await assert.rejects(h.submit());assert.equal(h.writes.length,0);
  });
  test('Infiltration block: unique compromise is per source agency, and disabled uniqueness keeps separate personal receipts',async()=>{
    const h=fixture();await h.submit();h.writes.length=0;await assert.rejects(h.submit('s1'),e=>e.code==='already-exists');assert.equal(h.writes.length,0);
    h.h.MISSION.M14.uniqueTargetPerAgency=false;const first=plain(h.store.get(marker()));await h.submit('s1');assert.deepEqual(plain(h.store.get(marker())),first);assert.ok(h.store.has(rr('s1')));
    h.store.set(pp('k0'),{...h.store.get(pp('s2')),agencyId:'KGB',uid:'u-k0',agentCode:'K12-845'});h.h.MISSION.M14.uniqueTargetPerAgency=true;
    await h.submit('k0');assert.ok(h.store.has(marker('KGB')));assert.equal(h.store.get(root+'/scores/CIA').score,10);
  });
  test('Infiltration block: duplicate successful request returns prior intel and amounts after victim departure and settings change',async()=>{
    const h=fixture();const result=await h.submit(),receipt=plain(h.store.get(rr('s0')));h.depart('s7');h.depart('t0');h.h.MISSION.M14.pointsAgent=900;h.h.MISSION.M14.pointsAgency=1000;
    h.store.get(pp('t0')).recognitionProtocol.approachPhrase='Changed secret';h.writes.length=0;
    const repeated=await h.submit();assert.equal(repeated.alreadyComplete,true);assert.equal(repeated.stolenPoints,80);assert.equal(repeated.agencyPoints,37.5);assert.deepEqual(plain(repeated.intelReward),plain(result.intelReward));
    assert.equal(h.writes.length,0);assert.deepEqual(plain(h.store.get(rr('s0'))),receipt);
  });
  test('Infiltration block: an already identical clue is preserved; missing protocol or contradictory clue blocks the entire award',async()=>{
    const h=fixture();const original={id:'INFIL-SIS-CIA-C007-APPROACH_PHRASE',value:'CIA · Le café est déjà froid.',acquiredAt:'EXISTING'};
    h.store.get(pp('s0')).acquiredIntel.push(original);await h.submit();assert.deepEqual(plain(h.store.get(pp('s0')).acquiredIntel.find(x=>x.id===original.id)),original);assert.equal(h.store.get(rr('s0')).intelGranted,false);
    for(const mutate of [h=>{h.store.get(pp('t0')).recognitionProtocol={};},h=>{h.store.get(pp('s0')).acquiredIntel={broken:true};},h=>{h.store.get(pp('s0')).acquiredIntel=[{...original,value:'contradiction'}];}]){
      const f=fixture();mutate(f);await assert.rejects(f.submit());assert.equal(f.writes.length,0);}
  });
  test('Infiltration block: configurable protocol reward modes keep using the actual existing selector',async()=>{
    for(const [mode,text] of [['CONFIRMATION_PHRASE','ponctuel'],['GESTURE','montre'],['RANDOM_PROTOCOL',null]]){const h=fixture();h.h.MISSION.M14.rewardMode=mode;const result=await h.submit();if(text)assert.match(result.intelReward.value,new RegExp(text));else assert.ok(result.intelReward.value.startsWith('CIA · '));}
  });
  test('Infiltration block: changed owner, departed participant, archived game and stopped/paused games refuse both fresh scans and helper bypass',async()=>{
    for(const mutate of [h=>h.depart('s0'),h=>h.depart('t0'),h=>{h.store.get(pp('s0')).uid='other-phone';},h=>h.store.set('runtime/active',{sessionId:'elsewhere'}),
      ...['READY','PAUSED','FINISHED'].map(status=>h=>{h.store.get(root).status=status;})]){
      const h=fixture();mutate(h);await assert.rejects(h.submit());assert.equal(h.writes.length,0);}
    const h=fixture();await assert.rejects(h.replay());await assert.rejects(h.replay('s0',{}));assert.equal(h.writes.length,0);
  });
  test('Infiltration block: raw failed states, altered receipt or orphan event never generate another reward',async()=>{
    for(const status of ['FAILED','ABANDONED','DISABLED']){const h=fixture(),p=h.store.get(pp('s0'));p.missions.M14.status=status;p.completedMissionIds.push('M14');await assert.rejects(h.submit());assert.equal(h.writes.length,0);}
    for(const mutate of [h=>{h.store.get(rr('s0')).stolenPoints=999;},h=>{h.store.get(pp('s0')).missions.M14.status='ACTIVE';},h=>h.store.delete(event('s0')),h=>h.store.delete(rr('s0'))]){
      const h=fixture();await h.submit();mutate(h);h.writes.length=0;await assert.rejects(h.submit());assert.equal(h.writes.length,0);}
    const h=fixture();h.store.set(event('s0'),{missionId:'M14'});await assert.rejects(h.submit());assert.equal(h.writes.length,0);
  });
  test('Infiltration block: historical completion is not converted and legacy gameplay keeps the raw amount',async()=>{
    const h=fixture(),p=h.store.get(pp('s0'));p.missions.M14.status='COMPLETE';p.completedMissionIds.push('M14');p.activeMissionIds=['M04'];
    assert.equal((await h.submit()).historicalCompletion,true);assert.equal(h.writes.length,0);
    const old=fixture(8,true);await old.submit();assert.equal(old.store.get(pp('s0')).score,45);assert.equal(old.store.get(root+'/scores/SIS').score,310);assert.equal(old.store.has(rr('s0')),false);
  });
  test('Infiltration block: invalid totals or configuration refuse the full transfer rather than clamping or repairing fields',async()=>{
    for(const mutate of [h=>{h.store.get(root+'/scores/CIA').score+=1;},h=>{delete h.store.get(root+'/scores/SIS').agencyBonus;},
      h=>{h.store.get(root+'/scores/CIA').score=-1;},h=>{h.h.MISSION.M14.pointsAgency=-10;},h=>{h.h.MISSION.M14.pointsAgent='30';},
      h=>{h.h.MISSION.M14.pointsAgency=Infinity;},h=>h.store.delete(root+'/scores/CIA'),h=>{delete h.store.get(pp('s7')).participation;},
      h=>{h.store.get(pp('s0')).score=Number.MAX_SAFE_INTEGER;}]){const h=fixture();mutate(h);await assert.rejects(h.submit());assert.equal(h.writes.length,0);}
  });
  test('Infiltration block: zero configured reward and transfer still record a single success without inventing points',async()=>{
    const h=fixture();h.h.MISSION.M14.pointsAgent=0;h.h.MISSION.M14.pointsAgency=0;await h.submit();assert.equal(h.store.get(pp('s0')).score,15);assert.equal(h.store.get(root+'/scores/SIS').score,200);assert.ok(h.store.has(rr('s0')));h.writes.length=0;await h.submit();assert.equal(h.writes.length,0);
  });
  test('Infiltration block: values supplied by the client never control scores, agency identity or protocol',async()=>{
    const h=fixture(),req=h.req();Object.assign(req.data,{pointsAgent:999,stolenPoints:999,agencyId:'KGB',targetAgencyId:'SIS',activeAgencyParticipants:1,intelReward:{value:'FORGED'}});
    await h.context.exports.submitInfiltration(req);assert.equal(h.store.get(rr('s0')).agencyPoints,37.5);assert.equal(h.store.get(rr('s0')).stolenPoints,80);
    assert.equal(h.store.get(root+'/scores/KGB').score,75);assert.ok(!JSON.stringify(h.store.get(pp('s0')).acquiredIntel).includes('FORGED'));
  });
  test('Infiltration block: reads precede writes; interrupted transaction leaves clue, mission, two scores and history unchanged',async()=>{
    const h=fixture(),before=plain([...h.store]),run=h.db.runTransaction;h.db.runTransaction=fn=>run(async tx=>{
      let wrote=false,count=0;const wrapped={...tx,get:r=>{assert.equal(wrote,false);return tx.get(r);}};
      for(const method of ['set','update'])wrapped[method]=(...args)=>{wrote=true;if(++count===4)throw new Error('ABORT');return tx[method](...args);};return fn(wrapped);
    });await assert.rejects(h.submit());assert.equal(h.writes.length,0);assert.deepEqual(plain([...h.store]),before);
  });
  test('Infiltration block: transaction retry uses the changed victim balance and attacker membership, not first-attempt amounts',async()=>{
    const h=fixture(),run=h.db.runTransaction;let once=true;
    h.db.runTransaction=async fn=>{if(once){once=false;await fn({get:r=>r.get(),set(){},update(){}});h.depart('s7');Object.assign(h.store.get(root+'/scores/CIA'),{score:5,agencyBonus:-295});}return run(fn);};
    const result=await h.submit();assert.equal(result.stolenPoints,5);assert.equal(result.agencyPoints,(30/7)*10);assert.equal(h.store.get(root+'/scores/CIA').score,0);assert.equal(h.writes.length,6);
  });
  test('Infiltration block: pause, target departure or another agency member compromise during retry invalidates the pending attempt',async()=>{
    for(const mutate of [h=>{h.store.get(root).status='PAUSED';},h=>h.depart('t0'),h=>h.store.set(marker(),{missionId:'M14',sourceAgencyId:'SIS',targetPlayerId:'t0',sourcePlayerId:'s1'})]){
      const h=fixture(),run=h.db.runTransaction;let once=true;
      h.db.runTransaction=async fn=>{if(once){once=false;await fn({get:r=>r.get(),set(){},update(){}});mutate(h);}return run(fn);};
      await assert.rejects(h.submit());assert.equal(h.writes.length,0);assert.equal(h.store.has(rr('s0')),false);}
  });
  test('Infiltration block: next-mission failure is separate from the already committed result and repeat does not transfer twice',async()=>{
    const h=fixture();h.stub('ensurePersonalTimedMissionStarted',async()=>{throw new Error('TIMER');});const result=await h.submit();assert.equal(result.nextMissionPending,true);assert.equal(result.status,'SUCCESS');
    h.stub('ensurePersonalTimedMissionStarted',async()=>{});h.writes.length=0;assert.equal((await h.submit()).nextMissionPending,false);assert.equal(h.writes.length,0);
  });
  test('Infiltration totals: arithmetic inspection accepts signed net bonus and float precision without inventing absent values',()=>{
    assert.equal(Totals.inspect({score:0.3,personalPoints:0.1,agencyBonus:0.2},'SIS').consistent,true);
    assert.equal(Totals.inspect({score:10,personalPoints:100,agencyBonus:-90},'SIS').consistent,true);
    assert.equal(Totals.inspect({score:10,personalPoints:100,agencyBonus:0},'SIS').consistent,false);
    const missing=Totals.inspect(null,'SIS');assert.equal(missing.score,null);assert.equal(missing.consistent,false);
  });
  test('Infiltration totals: organizer endpoint reads all four rows, diagnoses defects and cannot change any score',async()=>{
    const h=fixture();let result=await h.report();assert.equal(result.allConsistent,true);assert.equal(result.readOnly,true);assert.equal(result.rows.length,4);assert.equal(h.writes.length,0);
    h.store.get(root+'/scores/CIA').score+=1;h.store.delete(root+'/scores/SDECE');const before=plain([...h.store]);result=await h.report();assert.equal(result.allConsistent,false);
    assert.ok(result.rows.find(r=>r.agencyId==='CIA').issues.includes('TOTAL_MISMATCH'));assert.equal(result.rows.find(r=>r.agencyId==='SDECE').score,null);assert.deepEqual(plain([...h.store]),before);
    for(const auth of [null,{uid:'s0',token:{}},{uid:'fake',token:{organizer:'true'}}])await assert.rejects(h.context.exports.getAgencyScoreBreakdown({auth,data:{sessionId:sid}}));
    assert.equal(h.writes.length,0);assert.ok(!JSON.stringify(result).includes('recognitionProtocol'));
  });
  test('Infiltration totals: prior reward, infiltration and later personal reward remain arithmetically consistent; M04 is still unweighted',async()=>{
    const h=fixture();await h.submit();h.h.MISSION.M04.pointsAgent=30;await h.h.completePersonalMission(sid,'s0','M04');
    assert.equal(h.store.get(pp('s0')).score,75);assert.equal(h.store.get(root+'/scores/SIS').score,347.5);assert.equal((await h.report()).allConsistent,true);
    assert.equal(h.store.has(root+'/personalAwards/M04-s0'),false);
  });
}
