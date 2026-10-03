import { createRequire } from 'node:module';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const P = require('../functions/lib/participation.js');
const F = require('../functions/lib/flash-departures.js');

export function registerFlashDepartureCases({ test, assert, load, plain }) {
  const sid='flash-departure-test', root='sessions/'+sid, mp=root+'/agencyMissions/M11-SIS';
  const sp=root+'/admin/flashM11_SIS', pp=id=>root+'/players/'+id;
  const part=()=>P.transitionParticipation(P.createParticipation(1),'JOIN',2);
  const request=id=>({auth:{uid:'u-'+id,token:{}},data:{sessionId:sid,playerId:id,expectedRevision:1,confirm:true}});
  function fixture(scanned=true) {
    const assignments={}, deliveries={}, codes={}, initial={};
    const ids=['a','b','c','d'];
    ids.forEach((id,i)=>{
      assignments[id]={playerId:id,agentCode:'00'+(i+1),locationId:'D02',locationName:'Poste',scanned,validated:false,attempts:0};
      codes[id]='CODE-'+id;
      deliveries[id]={recipientPlayerId:ids[(i+1)%4],recipientAgentCode:'00'+((i+1)%4+1),code:'CODE-'+ids[(i+1)%4]};
      initial[pp(id)]={agentKey:id,agencyId:'SIS',agentCode:'00'+(i+1),qrToken:'t-'+id,uid:'u-'+id,claimedAt:'first',
        participation:part(),score:321,acquiredIntel:[{id:'KEEP',value:'keep'}],completedMissionIds:['M01'],
        activeMissionIds:['M05'],missions:{M01:{status:'COMPLETE'},M05:{status:'ACTIVE',progressIndex:1}},
        flashM11:{scanned,receivedCode:deliveries[id].code,recipientAgentCode:deliveries[id].recipientAgentCode}};
      initial['agents/'+id]={agencyId:'SIS',agentCode:'00'+(i+1),qrToken:'t-'+id};
    });
    initial['runtime/active']={sessionId:sid,status:'RUNNING'};
    initial[root]={status:'RUNNING',participationMode:'EXPLICIT_V1',participationSchemaVersion:1,totalPausedMs:0,
      registrationRevision:4,activeParticipantCount:4,activeDistribution:{SIS:4,CIA:0,KGB:0,SDECE:0}};
    initial[mp]={missionId:'M11',agencyId:'SIS',status:'ACTIVE',mode:'CODE_EXCHANGE_V2',durationMinutes:15,
      startedGameElapsedMs:0,assignments,requiredParticipants:4,validatedCount:0,scannedCount:scanned?4:0,
      progressValue:'0/4',pointsAwarded:0,startedAt:'original-start',activatedAt:'original-activation'};
    initial[sp]={participantIds:ids,ownCodesByPlayer:codes,deliveriesByPlayer:deliveries,createdAt:'original'};
    initial[root+'/scores/SIS']={score:50,agencyBonus:0,personalPoints:50};
    initial[root+'/agencyMissions/M12-SIS']={status:'LOCKED',progressValue:'0/4'};
    initial[root+'/agencyMissions/M11-CIA']={status:'ACTIVE',untouched:true};
    const h=load(initial);
    h.store.get(root).startedAt=vm.runInContext('Timestamp.fromMillis(900000)',h.context);
    h.stub('refreshMissionConfig',async()=>{}); h.stub('syncFullCellForAgency',async()=>null);
    h.h.MISSION.M11.pointsAgency=100;
    h.h.MISSION.M11.intelReward={id:'TIME',category:'TIME',value:'22:50'};
    h.sync=()=>h.h.syncFlashDepartureDependencies(sid,'SIS');
    h.depart=(id,command='LEAVE')=>{
      const p=h.store.get(pp(id)); p.participation=P.transitionParticipation(p.participation,command,900000); p.uid=null;
    };
    h.relayNotes=()=>[...h.store].filter(([p])=>p.includes('/notifications/M11_RELAY_'));
    return h;
  }
  const stable=h=>plain({codes:h.store.get(sp).ownCodesByPlayer,deliveries:h.store.get(sp).deliveriesByPlayer,
    start:h.store.get(mp).startedAt,elapsed:h.store.get(mp).startedGameElapsedMs,duration:h.store.get(mp).durationMinutes});
  for(const command of ['LEAVE','REMOVE'])test('Flash departure: '+command+' excuses the obligation and reroutes the same code privately',async()=>{
    const h=fixture();const before=stable(h),originalFlash=plain(h.store.get(pp('d')).flashM11);h.depart('a',command);const r=await h.sync();
    assert.equal(r.required,3);assert.equal(h.store.get(mp).assignments.a.excused,true);
    assert.deepEqual(stable(h),before);const relay=h.store.get(sp).reroutesByRecipient.b;
    assert.notEqual(relay.holderPlayerId,'b');assert.notEqual(relay.holderPlayerId,'a');assert.equal(relay.code,'CODE-b');
    assert.equal(h.relayNotes().length,1);assert.equal(h.relayNotes()[0][1].code,'CODE-b');
    assert.deepEqual(plain(h.store.get(pp('d')).flashM11),originalFlash);
    assert.ok(!JSON.stringify(h.store.get(mp)).includes('CODE-'));assert.equal(h.store.get(root+'/scores/SIS').score,50);
  });
  test('Flash departure: repeat sync does not duplicate notifications or reset their read status',async()=>{
    const h=fixture();h.depart('a');await h.sync();const [path,note]=h.relayNotes()[0];note.read=true;h.writes.length=0;
    await h.sync();assert.equal(h.writes.length,0);assert.equal(h.store.get(path).read,true);
  });
  test('Flash departure: a recovered or disconnected terminal is still a participant',async()=>{
    const h=fixture();h.store.get(pp('a')).uid=null;h.writes.length=0;const r=await h.sync();
    assert.equal(r.required,4);assert.equal(h.relayNotes().length,0);assert.equal(h.writes.length,0);
  });
  test('Flash departure: two departures can require another reroute without changing the expected code',async()=>{
    const h=fixture();h.depart('a');await h.sync();const holder=h.store.get(sp).reroutesByRecipient.b.holderPlayerId;
    h.depart(holder);await h.sync();const relay=h.store.get(sp).reroutesByRecipient.b;
    assert.notEqual(relay.holderPlayerId,holder);assert.notEqual(relay.holderPlayerId,'b');assert.equal(relay.revision,2);assert.equal(relay.code,'CODE-b');
  });
  test('Flash departure: pending relay waits for its new holder to scan their assigned post',async()=>{
    const h=fixture(false);h.depart('a');await h.sync();assert.equal(h.relayNotes().length,0);
    const holder=h.store.get(sp).reroutesByRecipient.b.holderPlayerId;
    const result=await h.h.processFlashScan(sid,holder,h.store.get(pp(holder)),'D02');
    assert.equal(result.scanned,true);assert.equal(h.relayNotes().length,1);assert.equal(h.relayNotes()[0][1].code,'CODE-b');
  });
  test('Flash departure: already scanned holders are preferred and can receive supplemental transmissions',async()=>{
    const h=fixture(false);h.store.get(mp).assignments.c.scanned=true;h.depart('a');await h.sync();
    assert.equal(h.store.get(sp).reroutesByRecipient.b.holderPlayerId,'c');assert.equal(h.relayNotes().length,1);
  });
  test('Flash departure: a validated recipient needs no replacement code',async()=>{
    const h=fixture();h.store.get(mp).assignments.b.validated=true;h.depart('a');await h.sync();
    assert.equal(h.relayNotes().length,0);assert.equal(h.store.get(mp).validatedCount,1);
  });
  test('Flash departure: validated departing assignments remain in history but not the new denominator',async()=>{
    const h=fixture();h.store.get(mp).assignments.a.validated=true;h.depart('a');await h.sync();
    assert.equal(h.store.get(mp).assignments.a.validated,true);assert.equal(h.store.get(mp).requiredParticipants,3);
    assert.equal(h.store.get(mp).validatedCount,0);
  });
  test('Flash departure: a late arrival does not join the frozen M11 assignments or become a relay',async()=>{
    const h=fixture();h.store.set(pp('late'),{...h.store.get(pp('a')),participation:part(),uid:'late'});h.depart('a');await h.sync();
    assert.equal(h.store.get(mp).requiredParticipants,3);assert.equal(h.store.get(mp).assignments.late,undefined);
    assert.notEqual(h.store.get(sp).reroutesByRecipient.b.holderPlayerId,'late');
  });
  test('Flash departure: a reinstated excused participant does not reopen the obligation',async()=>{
    const h=fixture();h.depart('a');await h.sync();const p=h.store.get(pp('a'));p.participation=P.transitionParticipation(p.participation,'REINSTATE',900001);
    await h.sync();assert.equal(h.store.get(mp).requiredParticipants,3);assert.equal(h.store.get(mp).assignments.a.excused,true);
  });
  test('Flash departure: complete remaining transmissions award once and unlock Checkmate',async()=>{
    const h=fixture();for(const id of ['b','c','d'])h.store.get(mp).assignments[id].validated=true;h.depart('a');
    const before=stable(h);const r=await h.sync();assert.equal(r.status,'COMPLETE');assert.deepEqual(stable(h),before);
    assert.equal(h.store.get(root+'/scores/SIS').score,150);assert.equal(h.store.get(root+'/agencyAwards/M11-SIS').points,100);
    assert.equal(h.store.get(root+'/agencyMissions/M12-SIS').status,'ACTIVE');assert.equal(h.store.get(pp('b')).score,321);
    assert.ok(h.store.get(pp('b')).acquiredIntel.some(i=>i.id==='TIME'));assert.ok(h.store.get(pp('b')).acquiredIntel.some(i=>i.id==='KEEP'));
    h.writes.length=0;await h.sync();assert.equal(h.writes.length,0);
  });
  for(const count of [0,1])test('Flash departure: '+count+' remaining participants fail safely without a free bonus',async()=>{
    const h=fixture();for(const id of ['a','b','c','d'].slice(count))h.depart(id);
    const before=stable(h);const r=await h.sync();assert.equal(r.status,'FAILED');assert.equal(r.reason,'INSUFFICIENT_ACTIVE_PARTICIPANTS');
    assert.deepEqual(stable(h),before);assert.equal(h.store.get(root+'/scores/SIS').score,50);assert.equal(h.store.get(root+'/agencyMissions/M12-SIS').status,'ACTIVE');
    assert.equal(h.relayNotes().length,0);if(count)assert.ok(h.store.get(pp('a')).acquiredIntel.some(i=>i.id==='TIME'));
  });
  test('Flash departure: expiration wins over a last-second apparent completion',async()=>{
    const h=fixture();for(const a of Object.values(h.store.get(mp).assignments))a.validated=true;
    h.store.get(root).startedAt=vm.runInContext('Timestamp.fromMillis(100000)',h.context);const r=await h.sync();
    assert.equal(r.status,'FAILED');assert.equal(r.reason,'COUNTDOWN_EXPIRED');assert.equal(h.store.get(root+'/scores/SIS').score,50);
  });
  for(const status of ['COMPLETE','FAILED','LOCKED'])test('Flash departure: '+status+' mission is not reopened or rewritten',async()=>{
    const h=fixture();h.store.get(mp).status=status;h.depart('a');await h.sync();assert.equal(h.writes.length,0);
  });
  for(const status of ['READY','PAUSED','FINISHED'])test('Flash departure: '+status+' does not redistribute or advance time',async()=>{
    const h=fixture();h.store.get(root).status=status;h.depart('a');await h.sync();assert.equal(h.writes.length,0);
  });
  test('Flash departure: an archived session ignores delayed events',async()=>{
    const h=fixture();h.store.set('runtime/active',{sessionId:'other'});h.depart('a');await h.sync();assert.equal(h.writes.length,0);
  });
  test('Flash departure: missing or uninitialized participants abort without partial writes',async()=>{
    for(const missing of [true,false]){const h=fixture();if(missing)h.store.delete(pp('a'));else delete h.store.get(pp('a')).participation;
      await assert.rejects(h.sync());assert.equal(h.writes.length,0);}
  });
  test('Flash departure: inconsistent expected codes abort without notifications',async()=>{
    const h=fixture();h.depart('a');h.store.get(sp).deliveriesByPlayer.a.code='WRONG';await assert.rejects(h.sync());assert.equal(h.writes.length,0);
  });
  test('Flash departure: all transaction reads precede writes',async()=>{
    const h=fixture();h.depart('a');const run=h.db.runTransaction;h.db.runTransaction=fn=>run(async tx=>{
      let wrote=false;const wrapped={...tx,get:r=>{assert.equal(wrote,false);return tx.get(r);}};
      for(const key of ['set','update','delete'])wrapped[key]=(...args)=>{wrote=true;return tx[key](...args);};return fn(wrapped);
    });await h.sync();
  });
  test('Flash departure: real leaveSession also repairs the Flash dependencies',async()=>{
    const h=fixture();const r=await h.context.exports.leaveSession(request('a'));
    assert.equal(r.status,'LEFT');assert.equal(r.reconciliationPending,false);assert.equal(h.relayNotes().length,1);
  });
  test('Flash departure: a Full Cell error does not prevent attempting the Flash repair',async()=>{
    const h=fixture();h.stub('syncFullCellForAgency',async()=>{throw new Error('M02 failed');});
    const r=await h.context.exports.leaveSession(request('a'));assert.equal(r.reconciliationPending,true);assert.equal(h.relayNotes().length,1);
  });
  test('Flash departure: leaving during pause is repaired on the real resume handler',async()=>{
    const h=fixture();h.store.get(root).status='PAUSED';h.store.get(root).pausedAt=vm.runInContext('Timestamp.now()',h.context);
    await h.context.exports.leaveSession(request('a'));assert.equal(h.relayNotes().length,0);
    await h.context.exports.resumeSession({auth:{uid:'o',token:{organizer:true}},data:{}});assert.equal(h.relayNotes().length,1);
  });
  test('Flash departure: actual M11 answers exclude excused validated agents from the success count',async()=>{
    const h=fixture();h.store.get(mp).assignments.a.validated=true;h.depart('a');await h.sync();
    const first=await h.context.exports.submitMissionAnswer({...request('b'),data:{...request('b').data,missionId:'M11',answer:'CODE-b'}});
    assert.equal(first.validatedCount,1);assert.equal(first.complete,false);
    await h.context.exports.submitMissionAnswer({...request('c'),data:{...request('c').data,missionId:'M11',answer:'CODE-c'}});
    const last=await h.context.exports.submitMissionAnswer({...request('d'),data:{...request('d').data,missionId:'M11',answer:'CODE-d'}});
    assert.equal(last.complete,true);assert.equal(h.store.get(root+'/scores/SIS').score,150);
  });
  test('Flash departure: a completed M11 no longer intercepts an ordinary personal scan',async()=>{
    const h=fixture();h.store.get(mp).status='COMPLETE';assert.equal(await h.h.processFlashScan(sid,'b',h.store.get(pp('b')),'D02'),null);
  });
  test('Flash departure: a stale scanned-player object cannot act after a departure',async()=>{
    const h=fixture();const old=plain(h.store.get(pp('a')));h.depart('a');await h.sync();
    const r=await h.h.processFlashScan(sid,'a',old,'D02');assert.equal(r,null);
  });
  test('Flash departure: callback reconciles current documents and is idempotent for duplicate events',async()=>{
    const h=fixture();const before=plain(h.store.get(pp('a')));h.depart('a');const after=plain(h.store.get(pp('a')));
    const event={params:{sessionId:sid,playerId:'a'},data:{before:{exists:true,data:()=>before},after:{exists:true,data:()=>after}}};
    await h.context.exports.syncFlashDeparturesOnPlayer(event);assert.equal(h.relayNotes().length,1);h.writes.length=0;
    await h.context.exports.syncFlashDeparturesOnPlayer(event);assert.equal(h.writes.length,0);
  });
  test('Flash departure: no trigger on terminal-only changes or private notifications',()=>{
    const p={agencyId:'SIS',participation:part(),flashM11:{scanned:true},uid:'one'};
    assert.equal(F.shouldSync(p,{...p,uid:'two'}),false);assert.equal(F.shouldSync(p,{...p,acquiredIntel:[1]}),false);
  });
  test('Flash departure: explicit activation selection depends on participation, not UID',()=>{
    const rows=[{id:'a',agencyId:'SIS',participation:part(),uid:null},{id:'b',agencyId:'SIS',participation:P.createParticipation(1),uid:'not-proof'}];
    assert.deepEqual(F.activationPlayers({participationMode:'EXPLICIT_V1',participationSchemaVersion:1},rows).map(p=>p.id),['a']);
    assert.equal(F.activationPlayers({},rows),null);
  });
  test('Flash departure: legacy sessions keep their original path',async()=>{
    const h=fixture();delete h.store.get(root).participationMode;assert.equal((await h.sync()).supported,false);assert.equal(h.writes.length,0);
  });
}
