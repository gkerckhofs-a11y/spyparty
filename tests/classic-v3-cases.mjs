import {createRequire} from 'node:module';
import vm from 'node:vm';
const require=createRequire(import.meta.url),V3=require('../functions/lib/classic-v3'),P=require('../functions/lib/participation');
export function registerClassicV3Cases({test,assert,load,plain}) {
 const sid='classic-v3-test',root='sessions/'+sid, active=()=>P.transitionParticipation(P.createParticipation(1),'JOIN',2);
 function fixture(n=69,options={}){
  const h=load(), manifest=V3.manifest(options,h.h.MISSION), stamp=vm.runInContext('Timestamp.fromMillis(900000)',h.context);
  h.context.__time=1000000;vm.runInContext('Date.now=()=>__time;',h.context);
  const roster=Object.fromEntries(V3.AGENCIES.map(a=>[a,[]]));
  for(let i=0;i<n;i++) {const agency=V3.AGENCIES[i%4],id='p'+i;roster[agency].push(id);
   h.store.set(root+'/players/'+id,{agencyId:agency,uid:'u'+i,agentCode:String(i).padStart(3,'0'),participation:active(),score:0,missionRoute08:['M01','M03','M05'],completedMissionIds:['M01'],activeMissionIds:['M03'],missions:{M01:{status:'COMPLETE'},M03:{status:'ACTIVE'},M05:{status:'LOCKED'}},acquiredIntel:[]});
  }
  h.store.set('runtime/active',{sessionId:sid,status:'RUNNING'});
  h.store.set(root,{sessionId:sid,status:'RUNNING',participationMode:'EXPLICIT_V1',participationSchemaVersion:1,startedAt:stamp,totalPausedMs:0,playerCount:n,eligibleCounts:Object.fromEntries(Object.entries(roster).map(([a,ids])=>[a,ids.length])),classicV3:V3.publicManifest(manifest,h.h.publicMissionMeta())});
  h.store.set(root+'/admin/scenarioV3',{...manifest,eligibleRoster:roster});
  for(const a of V3.AGENCIES){h.store.set(root+'/scores/'+a,{agencyId:a,score:0,personalPoints:0,agencyBonus:0});for(const m of ['M02','M10','M15','M11','M12'])h.store.set(root+'/agencyMissions/'+m+'-'+a,{missionId:m,agencyId:a,status:m==='M15'?'COMPLETE':'LOCKED',pointsAwarded:0});}
  for(let i=1;i<=10;i++)h.store.set('locations/D'+String(i).padStart(2,'0'),{name:'Poste '+i,enabled:true});
  h.stub('ensurePersonalTimedMissionStarted',async()=>{});
  h.invoke=(name,data,uid='u0',organizer=false)=>h.context.exports[name]({auth:{uid,token:{organizer}},data:{sessionId:sid,...data}});
  h.run=fn=>V3.context.run({session:h.store.get(root),missions:manifest.missions},fn);
  h.manifest=manifest;h.roster=roster;h.state=(m,a='SIS')=>h.store.get(root+'/agencyMissions/'+m+'-'+a);
  h.prepare=()=>h.run(()=>h.h.activateFlashTransmissionForAgency(sid,'SIS'));
  h.command=(data,uid='org',organizer=true)=>h.invoke('classicV3Command',{agencyId:'SIS',reason:'Recette automatisée',operationId:'command_'+Math.random().toString(16).slice(2),...data},uid,organizer);
  return h;
 }
 test('V3 manifest is private, versioned and immutable after master edits',async()=>{const h=fixture();assert.equal(h.store.get(root).classicV3.missions.M04.answer,undefined);assert.equal(h.store.get(root).eligibleRoster,undefined);assert.equal(h.store.get(root).eligibleCounts.SIS,18);h.h.MISSION.M03.pointsAgent=999;const r=await h.invoke('scanLocation',{playerId:'p0',missionId:'M03',locationId:h.manifest.missions.M03.locationId,operationId:'scan_v3_0001'});assert.equal(r.operation.missionId,'M03');assert.equal(h.store.get(root+'/players/p0').score,h.manifest.missions.M03.pointsAgent);});
 test('V3 actual scans: 69 identities, raw totals and frozen adjusted ranking',async()=>{const h=fixture();for(let i=0;i<69;i++)await h.invoke('scanLocation',{playerId:'p'+i,missionId:'M03',locationId:h.manifest.missions.M03.locationId,operationId:'scan_v3_'+i},'u'+i);const report=(await h.invoke('classicV3Report',{},'org',true));assert.equal(report.players.length,69);assert.equal(report.ranking.reduce((a,r)=>a+r.raw,0),69*h.manifest.missions.M03.pointsAgent);assert.equal(new Set(report.ranking.map(r=>r.adjusted)).size,1);assert.equal(report.ranking.find(r=>r.agencyId==='SIS').eligible,18);});
 test('V3 same scan operation replays the original result without a second score',async()=>{const h=fixture(),data={playerId:'p0',missionId:'M03',locationId:h.manifest.missions.M03.locationId,operationId:'scan_repeat_1'};const a=await h.invoke('scanLocation',data),b=await h.invoke('scanLocation',data);assert.deepEqual(plain(a),plain(b));assert.equal(h.store.get(root+'/scores/SIS').score,h.manifest.missions.M03.pointsAgent);});
 test('V3 explicit scan never starts an available collective mission',async()=>{const h=fixture();h.state('M15').status='AVAILABLE';await h.invoke('scanLocation',{playerId:'p0',missionId:'M03',locationId:h.manifest.missions.M03.locationId,operationId:'scan_target_1'});assert.equal(h.state('M15').status,'AVAILABLE');});
 test('V3 frozen ranking does not change after a departure',async()=>{const h=fixture();await h.invoke('scanLocation',{playerId:'p0',missionId:'M03',locationId:h.manifest.missions.M03.locationId,operationId:'scan_frozen_1'});const a=await h.invoke('classicV3Report',{},'org',true);h.store.get(root+'/players/p4').participation=P.transitionParticipation(active(),'LEAVE',3);const b=await h.invoke('classicV3Report',{},'org',true);assert.deepEqual(a.ranking,b.ranking);});
 for(const n of [68,69,72])test('V3 Flash preparation has no self delivery, missing code or clock for '+n+' players',async()=>{const h=fixture(n);await h.prepare();assert.equal(h.state('M11').status,'READY');assert.equal(h.state('M11').startedGameElapsedMs,null);const secret=h.store.get(root+'/admin/flashM11_SIS'),before=plain(secret);assert.equal(Object.keys(secret.ownCodesByPlayer).length,h.roster.SIS.length);for(const [id,d]of Object.entries(secret.deliveriesByPlayer)){assert.notEqual(id,d.recipientPlayerId);assert.equal(d.code,secret.ownCodesByPlayer[d.recipientPlayerId]);}await h.prepare();assert.deepEqual(plain(h.store.get(root+'/admin/flashM11_SIS')),before);await h.command({missionId:'M11',action:'START'});assert.equal(h.state('M11').status,'ACTIVE');});
 for(const [n,required]of [[68,14],[69,15]])test('V3 Rendezvous starts explicitly with '+required+' required for '+n+' participants',async()=>{const h=fixture(n,{preset:'GRAND_GROUPE_120'});h.state('M10').status='READY';await assert.rejects(h.invoke('scanLocation',{playerId:'p0',missionId:'M10',locationId:'D01',operationId:'scan_m10_refused'}));assert.equal(h.state('M10').status,'READY');await h.command({missionId:'M10',action:'START'});assert.equal(h.state('M10').requiredParticipants,required);assert.equal(h.state('M10').startedGameElapsedMs,100000);});
 test('V3 controls reject foreign agency and players cannot arbitrate',async()=>{const h=fixture();h.state('M10').status='READY';await assert.rejects(h.command({missionId:'M10',action:'START',playerId:'p1'},'u1',false),e=>e.code==='permission-denied');await assert.rejects(h.command({missionId:'M12',action:'OPEN_FINAL',playerId:'p0'},'u0',false),e=>e.code==='permission-denied');});
 test('V3 regie replay logs once and opens Checkmate without bonus',async()=>{const h=fixture(),data={missionId:'M12',action:'OPEN_FINAL',operationId:'same_command_1'};await h.command(data);await h.command(data);assert.equal(h.state('M12').status,'ACTIVE');assert.equal(h.store.get(root+'/scores/SIS').score,0);assert.equal([...h.store.keys()].filter(k=>k.endsWith('REGIE_same_command_1')).length,1);});
 test('V3 finishing freezes scans and separates result reveal',async()=>{const h=fixture();await assert.rejects(h.invoke('classicV3Reveal',{},'org',true));h.store.get(root).status='FINISHED';await assert.rejects(h.invoke('scanLocation',{playerId:'p0',missionId:'M03',locationId:'D01',operationId:'scan_finished_1'}));await h.invoke('classicV3Reveal',{},'org',true);const out=h.store.get(root+'/public/resultsV3');assert.equal(out.ranking.length,4);assert.equal(out.players,undefined);});
 test('V3 cells split 17 and 18 without singleton or self code',async()=>{for(const n of [68,69]){const h=fixture(n,{flashMode:'CELLS'});await h.prepare();const sizes=h.state('M11').cells.map(x=>x.length);assert.deepEqual(plain(sizes),n===68?[4,4,4,5]:[4,4,5,5]);const secret=h.store.get(root+'/admin/flashM11_SIS');for(const cell of h.state('M11').cells)for(const id of cell)assert.ok(cell.includes(secret.deliveriesByPlayer[id].recipientPlayerId));}});
 test('V3 hints disambiguate SIBIR/SOKOL and preserve distinct length initials',()=>{const pool=['SIBIR','SOKOL','OMEGA'],base=v=>`${v.length}:${v[0]}`;assert.notEqual(V3.uniqueHint('SIBIR',pool,base),V3.uniqueHint('SOKOL',pool,base));assert.equal(V3.uniqueHint('OMEGA',pool,base),'5:O');});
 test('V3 rejects a mission pack that removes required Checkmate evidence',()=>{const h=fixture();assert.throws(()=>V3.manifest({personalMissions:['M01','M03']},h.h.MISSION));});
 test('V3 adjusted example keeps collective and transfers unweighted and ties shared',()=>{const roster={SIS:Array(18),CIA:Array(17),KGB:Array(17),SDECE:Array(17)},scores={SIS:{score:8480,personalPoints:7810,agencyBonus:670},CIA:{score:7990,personalPoints:7400,agencyBonus:590},KGB:{score:7990,personalPoints:7480,agencyBonus:510},SDECE:{score:8030,personalPoints:7440,agencyBonus:590}};const rows=V3.ranking(scores,roster);assert.equal(rows.find(r=>r.agencyId==='SIS').adjusted,7810*17/18+670);assert.equal(rows.find(r=>r.agencyId==='CIA').rank,rows.find(r=>r.agencyId==='KGB').rank);});
 test('V3 three completed Flash cells give 75 points and expiry opens Checkmate',async()=>{
   const h=fixture(69,{flashMode:'CELLS'});await h.prepare();await h.command({missionId:'M11',action:'START'});
   const secret=h.store.get(root+'/admin/flashM11_SIS'),cells=plain(h.state('M11').cells);
   for(const ids of cells.slice(0,3))for(const id of ids){h.state('M11').assignments[id].scanned=true;await h.invoke('submitMissionAnswer',{playerId:id,missionId:'M11',answer:secret.ownCodesByPlayer[id]},h.store.get(root+'/players/'+id).uid);}
   assert.equal(h.store.get(root+'/scores/SIS').score,75);assert.equal(h.state('M11').pointsAwarded,75);
   h.store.get(root).startedAt=vm.runInContext('Timestamp.fromMillis(1)',h.context);h.state('M11').startedGameElapsedMs=0;
   await h.invoke('expireFlashTransmission',{playerId:'p0'});
   assert.equal(h.state('M11').status,'FAILED');assert.equal(h.state('M12').status,'ACTIVE');assert.equal(h.store.get(root+'/scores/SIS').score,75);
 });
 test('V3 four agencies complete Flash and Checkmate, retaining personal missions',async()=>{
   const h=fixture();
   for(const agencyId of V3.AGENCIES){await h.run(()=>h.h.activateFlashTransmissionForAgency(sid,agencyId));await h.command({agencyId,missionId:'M11',action:'START'});const state=h.state('M11',agencyId),secret=h.store.get(root+'/admin/flashM11_'+agencyId);
     for(const id of h.roster[agencyId]){h.state('M11',agencyId).assignments[id].scanned=true;await h.invoke('submitMissionAnswer',{playerId:id,missionId:'M11',answer:secret.ownCodesByPlayer[id]},h.store.get(root+'/players/'+id).uid);}
     assert.equal(h.state('M11',agencyId).status,'COMPLETE');const id=h.roster[agencyId][0],uid=h.store.get(root+'/players/'+id).uid;
     const wrong=await h.invoke('submitCheckmate',{playerId:id,target:'WRONG',location:'WRONG',time:'00:00',code:'WRONG'},uid);assert.notEqual(h.state('M12',agencyId).status,'COMPLETE');
     await h.invoke('submitCheckmate',{playerId:id,...h.manifest.missions.M12.answers},uid);await h.invoke('submitCheckmate',{playerId:id,...h.manifest.missions.M12.answers},uid);
     assert.equal(h.state('M12',agencyId).status,'COMPLETE');assert.equal(h.store.get(root+'/scores/'+agencyId).score,400);assert.equal(h.store.get(root+'/players/'+id).missions.M03.status,'ACTIVE');
   }
 });

 test('V3 Course Express assigns destinations without starting; first valid scan starts once',async()=>{
   const h=fixture();const p=h.store.get(root+'/players/p0');p.missionRoute08=['M01','M13','M04'];p.activeMissionIds=['M13'];p.missions={M01:{status:'COMPLETE'},M13:{status:'ACTIVE',scannedLocations:[]},M04:{status:'LOCKED'}};
   const session=h.store.get(root);session.courseExpressMode='ASSIGNED_PAIR_V1';session.courseExpressPool=[{locationId:'D02',name:'Poste 2'},{locationId:'D03',name:'Poste 3'}];
   const T=vm.runInContext('Timestamp',h.context),E=vm.runInContext('HttpsError',h.context);
   const destinations=require('../functions/lib/course-express-destinations').createCourseExpressDestinations({db:h.db,Timestamp:T,HttpsError:E,normalizePlayerMissions:h.h.normalizePlayerMissions,getMission:()=>h.manifest.missions.M13,gameElapsedMs:h.h.gameElapsedMs});
   await h.run(()=>destinations.activate(sid,'p0'));assert.equal(h.store.get(root+'/players/p0').missions.M13.startedGameElapsedMs,null);
   await h.invoke('scanLocation',{playerId:'p0',missionId:'M13',locationId:'D06',operationId:'race_wrong_first'});assert.equal(h.store.get(root+'/players/p0').missions.M13.startedGameElapsedMs,null);
   await h.invoke('scanLocation',{playerId:'p0',missionId:'M13',locationId:'D02',operationId:'race_valid_first'});assert.equal(h.store.get(root+'/players/p0').missions.M13.startedGameElapsedMs,100000);
   h.context.__time+=90000;session.totalPausedMs=90000;
   await h.invoke('scanLocation',{playerId:'p0',missionId:'M13',locationId:'D03',operationId:'race_valid_second'});assert.equal(h.store.get(root+'/players/p0').missions.M13.status,'COMPLETE');assert.equal(h.store.get(root+'/players/p0').missions.M13.startedGameElapsedMs,100000);
 });
 test('V3 refusal of a foreign contact clears the request once and notifies its sender',async()=>{
  const h=fixture();h.store.set(root+'/contacts/contact_1',{sourceMission:'M07',participantIds:['p0','p1'],requestedByPlayerId:'p0',status:'PENDING'});
  await assert.rejects(h.invoke('classicV3RejectContact',{playerId:'p0',contactId:'contact_1'}),e=>e.code==='permission-denied');
  await h.invoke('classicV3RejectContact',{playerId:'p1',contactId:'contact_1'},'u1');await h.invoke('classicV3RejectContact',{playerId:'p1',contactId:'contact_1'},'u1');
  assert.equal(h.store.get(root+'/contacts/contact_1').status,'REJECTED');assert.equal(h.store.get(root+'/players/p0/notifications/DECLINED_contact_1').read,false);assert.equal(h.store.get(root+'/scores/SIS').score,0);
 });

}
