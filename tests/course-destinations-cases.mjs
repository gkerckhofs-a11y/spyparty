import vm from 'node:vm';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('../functions/lib/participation.js');
const D = require('../functions/lib/course-express-destinations.js');
export function registerCourseDestinationCases({ test, assert, load, plain }) {
  const sid='assigned-course', root='sessions/'+sid, pp=id=>root+'/players/'+id;
  const rows=[{locationId:'D02',name:'Central téléphonique'},{locationId:'D04',name:'Valise diplomatique'},{locationId:'D05',name:'Archives'}];
  const active=()=>P.transitionParticipation(P.createParticipation(1),'JOIN',2);
  function fixture() {
    const initial={'runtime/active':{sessionId:sid,status:'RUNNING'},[root]:{status:'RUNNING',participationMode:'EXPLICIT_V1',participationSchemaVersion:1,totalPausedMs:0,
      courseExpressMode:D.MODE,courseExpressPool:rows},[root+'/scores/SIS']:{agencyId:'SIS',score:0,personalPoints:0,agencyBonus:0}};
    for(const row of rows)initial['locations/'+row.locationId]={name:row.name,enabled:true};
    initial['locations/D06']={name:'Radio clandestine',enabled:true};
    for(let i=0;i<2;i++)initial[pp('p'+i)]={uid:'u'+i,agencyId:'SIS',agentCode:'00'+i,score:0,participation:active(),missionRoute08:['M01','M13','M04'],
      completedMissionIds:['M01'],activeMissionIds:['M13'],missions:{M01:{status:'COMPLETE'},M13:{status:'ACTIVE',scannedLocations:[]},M04:{status:'QUEUED'}},acquiredIntel:[{id:'KEEP',value:'stay'}]};
    const h=load(initial); h.stub('refreshMissionConfig',async()=>{});
    h.context.__time=1000000;vm.runInContext('Date.now=()=>__time;',h.context);
    h.store.get(root).startedAt=vm.runInContext('Timestamp.fromMillis(900000)',h.context);
    Object.assign(h.h.MISSION.M13,{scope:'PERSONAL',type:'QR_RACE',enabled:true,pointsAgent:40,durationMinutes:5,requiredScans:9,allowedLocations:[],ordered:true});
    h.activate=(id='p0')=>vm.runInContext('ensurePersonalTimedMissionStarted',h.context)(sid,id);
    h.scan=(loc,id='p0',extra={})=>h.context.exports.scanLocation({auth:{uid:h.store.get(pp(id)).uid,token:{}},data:{sessionId:sid,playerId:id,missionId:'M13',locationId:loc,...extra}});
    h.state=(id='p0')=>h.store.get(pp(id)).missions.M13;
    return h;
  }
  test('Assigned Course: random draw always selects two distinct named places without mutating its pool',()=>{
    const before=plain(rows);for(let i=0;i<30;i++){const pair=D.choose(rows);assert.equal(pair.length,2);assert.notEqual(pair[0].locationId,pair[1].locationId);for(const r of pair)assert.ok(rows.some(p=>p.locationId===r.locationId&&p.name===r.name));}assert.deepEqual(rows,before);
  });
  test('Assigned Course: real activation stores names and starts the timer once before any scan',async()=>{
    const h=fixture();await h.activate();const s=plain(h.state());assert.equal(s.destinations.length,2);assert.equal(s.destinationMode,D.MODE);assert.equal(s.requiredScans,2);assert.equal(s.startedGameElapsedMs,100000);
    assert.equal(h.writes.length,1);h.writes.length=0;await h.activate();assert.deepEqual(plain(h.state()),s);assert.equal(h.writes.length,0);
  });
  test('Assigned Course: only the two assigned places count, in either order, with a single final prorata reward',async()=>{
    const h=fixture();await h.activate();const pair=plain(h.state().destinations),clock=h.state().startedGameElapsedMs;
    await h.scan('D06','p0',{destinations:[{locationId:'D06',name:'Forged'}],requiredScans:1});assert.deepEqual(plain(h.state().scannedLocations),[]);
    let r=await h.scan(pair[1].locationId);assert.equal(h.store.get(pp('p0')).score,0);assert.equal(r.operation.missionId,'M13');assert.ok(r.operation.instruction.includes(pair[0].name));
    await h.scan(pair[1].locationId);assert.equal(h.state().scannedLocations.length,1);
    r=await h.scan(pair[0].locationId);assert.equal(r.operation.screenType,'SUCCESS');assert.equal(h.store.get(pp('p0')).score,40);assert.equal(h.store.get(root+'/scores/SIS').score,200);
    assert.equal(h.state().startedGameElapsedMs,clock);const receipt=h.store.get(root+'/personalAwards/M13-p0');assert.equal(receipt.destinationMode,D.MODE);assert.deepEqual(plain(receipt.destinations),pair);
    await assert.rejects(h.scan(pair[0].locationId));assert.equal(h.store.get(root+'/scores/SIS').score,200);
  });
  test('Assigned Course: unrelated mission normalization and configuration edits retain the pair, required count and original clock',async()=>{
    const h=fixture();await h.activate();const pair=plain(h.state().destinations);h.h.MISSION.M13.requiredScans=99;h.h.MISSION.M13.durationMinutes=60;h.h.MISSION.M13.allowedLocations=['D06'];
    const normalized=h.h.normalizePlayerMissions(h.store.get(pp('p0')));assert.equal(normalized.missions.M13.requiredScans,2);assert.equal(normalized.missions.M13.durationMinutes,5);assert.deepEqual(plain(normalized.missions.M13.destinations),pair);
    await h.scan(pair[0].locationId);await h.scan(pair[1].locationId);assert.equal(h.state().requiredScans,2);assert.equal(h.state().durationMinutes,5);
  });
  test('Assigned Course: a late participant gets a pair; recovery, departure and return never reroll an existing pair',async()=>{
    const h=fixture();await h.activate();const pair=plain(h.state().destinations);h.store.get(pp('p0')).uid='new-phone';await h.activate();assert.deepEqual(plain(h.state().destinations),pair);
    h.store.get(pp('p0')).participation=P.transitionParticipation(active(),'LEAVE',3);await h.activate();assert.deepEqual(plain(h.state().destinations),pair);
    h.store.get(pp('p0')).participation=P.transitionParticipation(h.store.get(pp('p0')).participation,'REINSTATE',4);await h.activate();assert.deepEqual(plain(h.state().destinations),pair);
    await h.activate('p1');assert.equal(h.state('p1').destinations.length,2);
  });
  test('Assigned Course: READY, PAUSED, FINISHED and nonparticipants do not draw places or start a timer',async()=>{
    for(const status of ['READY','PAUSED','FINISHED']){const h=fixture();h.store.get(root).status=status;await h.activate();assert.equal(h.writes.length,0);assert.equal(h.state().destinations,undefined);}
    const h=fixture();h.store.get(pp('p0')).participation=P.createParticipation(1);await h.activate();assert.equal(h.writes.length,0);
  });
  test('Assigned Course: unavailable pool or missing/partial assignment never falls back to arbitrary QR',async()=>{
    const h=fixture();h.store.get('locations/D04').enabled=false;h.store.get('locations/D05').enabled=false;await assert.rejects(h.activate());assert.equal(h.writes.length,0);assert.equal(h.state().startedAt,undefined);
    const other=fixture();await assert.rejects(other.scan('D02'));assert.equal(other.store.has(root+'/personalAwards/M13-p0'),false);
    await other.activate();other.state().destinations.pop();await assert.rejects(other.scan('D02'));assert.equal(other.store.has(root+'/personalAwards/M13-p0'),false);
  });
  test('Assigned Course: assignment and its initial timer roll back together on failure',async()=>{
    const h=fixture(),run=h.db.runTransaction;h.db.runTransaction=fn=>run(async tx=>{const result=await fn(tx);throw new Error('ABORT');});
    await assert.rejects(h.activate());assert.equal(h.writes.length,0);assert.equal(h.state().destinations,undefined);
  });
  test('Assigned Course: existing known assignment wins when activation callback is retried',async()=>{
    const h=fixture(),run=h.db.runTransaction;let first=true;const pair=[rows[0],rows[1]];
    h.db.runTransaction=async fn=>{if(first){first=false;await fn({get:r=>r.get(),update(){}});Object.assign(h.state(),{destinationMode:D.MODE,destinations:pair,startedGameElapsedMs:100000,startedAt:{ms:1000000},durationMinutes:5});}return run(fn);};
    await h.activate();assert.deepEqual(plain(h.state().destinations),pair);assert.equal(h.writes.length,0);
  });
  test('Assigned Course: wrong or disabled assigned location does not trigger a fresh draw',async()=>{
    const h=fixture();await h.activate();const pair=plain(h.state().destinations);h.store.get('locations/'+pair[0].locationId).enabled=false;await assert.rejects(h.scan(pair[0].locationId));await h.activate();assert.deepEqual(plain(h.state().destinations),pair);
  });
  test('Assigned Course: server rejects unknown or partially defined policies',async()=>{
    for(const setup of [s=>{s.courseExpressMode='UNKNOWN';},s=>{delete s.courseExpressMode;},s=>{s.courseExpressPool=[rows[0]];}]){const h=fixture();setup(h.store.get(root));await assert.rejects(h.activate());assert.equal(h.writes.length,0);}
  });
  test('Assigned Course: the real creation path snapshots two-place policy and its request identity',async()=>{
    const h=fixture();h.store.delete('runtime/active');h.stub('sessionIdNow',()=> 'NEW');
    for(const agency of ['SIS','CIA','KGB','SDECE']){h.store.set('agencies/'+agency,{name:agency});for(let i=1;i<=3;i++){const id=agency+'-'+i;h.store.set('agents/'+id,{agencyId:agency,agentCode:String(i).padStart(3,'0'),qrToken:'token-'+id,sortOrder:i});h.store.set('intelPool/'+id,{preferredAgency:agency,intelValue:'Intel '+id,sortOrder:i});}}
    const req={auth:{uid:'org',token:{organizer:true}},data:{playerCount:12,randomMissionCount:9,participationMode:'EXPLICIT_V1',participantCapacity:12,courseExpressMode:D.MODE,
      newSessionRequest:{id:'NS1_'+'ab'.repeat(16),mode:'EXPLICIT',projectId:'demo-course-pair',expectedSessionId:null,confirm:true,experimentalAcknowledged:true}}};
    h.context.process.env.FIREBASE_CONFIG=JSON.stringify({projectId:'demo-course-pair'});
    const result=await h.context.exports.createSession(req);assert.equal(result.sessionId,'NEW');const session=h.store.get('sessions/NEW');assert.equal(session.courseExpressMode,D.MODE);assert.equal(session.courseExpressPool.length,4);
    h.writes.length=0;assert.equal((await h.context.exports.createSession(req)).alreadyCreated,true);assert.equal(h.writes.length,0);
    const changed=plain(req);delete changed.data.courseExpressMode;await assert.rejects(h.context.exports.createSession(changed),e=>e.code==='already-exists');
  });
  test('Assigned Course: phase policy creation is opt-in for old clients, preserves exact names and requires two eligible points',async()=>{
    const h=fixture(),service=vm.runInContext('courseExpressDestinations',h.context),fields={participationMode:'EXPLICIT_V1',participationSchemaVersion:1};
    assert.deepEqual(plain(await service.creationFields(fields,{})),{});
    h.h.MISSION.M13.allowedLocations=['D04','D05'];const result=await service.creationFields(fields,{courseExpressMode:D.MODE});assert.deepEqual(plain(result.courseExpressPool),[rows[1],rows[2]]);
    h.h.MISSION.M13.allowedLocations=['D04'];await assert.rejects(service.creationFields(fields,{courseExpressMode:D.MODE}));assert.equal(h.writes.length,0);
  });
}
