import vm from 'node:vm';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('../functions/lib/participation.js');

export function registerScanRoutingCases({ test, assert, load, plain }) {
  const sid='scan-routing-test', root='sessions/'+sid, pp=root+'/players/a';
  const processors={M13:'processQrRaceScan',M15:'processTriangulationScan',M10:'processRendezvousScan',M11:'processFlashScan',M04:'processEyesOnlyTelegramScan',M05:'processSequenceScan'};
  function fixture(personal='M05',explicit=true) {
    const initial={
      'runtime/active':{sessionId:sid,status:'RUNNING'},
      [root]:{status:'RUNNING',totalPausedMs:0,...(explicit?{participationMode:'EXPLICIT_V1',participationSchemaVersion:1}:{})},
      [pp]:{agentKey:'a',uid:'phone',agencyId:'SIS',agentCode:'007',qrToken:'token-a',score:0,
        ...(explicit?{participation:P.transitionParticipation(P.createParticipation(1),'JOIN',2)}:{}),
        missions:{M01:{status:'COMPLETE'},[personal]:{status:'ACTIVE',progressIndex:0,scannedLocations:[],startedGameElapsedMs:0}},
        missionRoute08:['M01',personal],completedMissionIds:['M01'],activeMissionIds:[personal],acquiredIntel:[]},
      [root+'/scores/SIS']:{score:0,personalPoints:0,agencyBonus:0},
      [root+'/agencyMissions/M10-SIS']:{missionId:'M10',agencyId:'SIS',status:'ACTIVE',requiredPlayerIds:['a','b']},
      [root+'/agencyMissions/M15-SIS']:{missionId:'M15',agencyId:'SIS',status:'ACTIVE'},
      [root+'/agencyMissions/M11-SIS']:{missionId:'M11',agencyId:'SIS',status:'ACTIVE',mode:'CODE_EXCHANGE_V2',assignments:{a:{locationId:'D03',scanned:false}}},
      [root+'/agencyMissions/M12-SIS']:{missionId:'M12',agencyId:'SIS',status:'ACTIVE',progressValue:'0/4'}
    };
    for(let n=1;n<=10;n++)initial['locations/D'+String(n).padStart(2,'0')]={name:'Test location '+n,enabled:true};
    const h=load(initial);h.stub('refreshMissionConfig',async()=>{});
    vm.runInContext('Date.now = () => Timestamp.now().toMillis();', h.context);
    h.store.get(root).startedAt=vm.runInContext('Timestamp.fromMillis(999000)',h.context);
    h.store.get(pp).missions[personal].startedAt=vm.runInContext('Timestamp.fromMillis(999000)',h.context);
    h.h.MISSION.M03.locationId='D02';h.h.MISSION.M06.locationId='D06';h.h.MISSION.M10.locationId='D02';
    h.h.MISSION.M05.route=['D02','D03','D04'];
    h.h.MISSION.M13.type='QR_RACE';h.h.MISSION.M13.scope='PERSONAL';h.h.MISSION.M13.enabled=true;
    h.h.MISSION.M13.requiredScans=3;h.h.MISSION.M13.durationMinutes=5;h.h.MISSION.M13.allowedLocations=['D02','D03','D04'];
    h.events=[];h.stub('logEvent',async(_,event)=>h.events.push(plain(event)));
    h.calls=[];
    h.only=id=>{for(const [mid,fn] of Object.entries(processors))if(mid!==id)h.stub(fn,async()=>{h.calls.push(mid);throw new Error('Wrong scan processor '+mid);});};
    h.mock=id=>h.stub(processors[id],async()=>{
      h.calls.push(id);
      return id==='M10'?{active:true,count:1,required:3,windowSeconds:300,participatingCodes:['007']}
        :id==='M11'?{handled:true,scanned:true,validated:false}
        :id==='M15'?{handled:true,count:1,required:3}
        :{handled:true,missionId:id,count:1,required:3,complete:false};
    });
    h.request=(missionId,locationId='D03',extra={})=>({auth:{uid:'phone',token:{}},data:{sessionId:sid,playerId:'a',locationId,...(missionId===undefined?{}:{missionId}),...extra}});
    h.scan=(id,loc,extra)=>h.context.exports.scanLocation(h.request(id,loc,extra));
    return h;
  }
  const collective=h=>plain([...h.store].filter(([p])=>p.includes('/agencyMissions/')));
  for(const status of ['ACTIVE','COMPLETE','FAILED']) test('Scan routing: Safe Route continues at the M11 assigned post while Flash is '+status,async()=>{
    const h=fixture();h.store.get(pp).missions.M05.progressIndex=1;h.store.get(root+'/agencyMissions/M11-SIS').status=status;
    h.only('M05');const before=collective(h);const result=await h.scan('M05','D03');
    assert.equal(result.operation.missionId,'M05');assert.equal(h.store.get(pp).missions.M05.progressIndex,2);
    assert.deepEqual(collective(h),before);assert.deepEqual(h.calls,[]);
  });
  test('Scan routing: Eyes Only receives D03 then D10 without Flash interception',async()=>{
    const h=fixture('M04');h.only('M04');const before=collective(h);
    let result=await h.scan('M04','D03');assert.equal(result.operation.missionId,'M04');
    result=await h.scan('M04','D10');assert.equal(result.operation.missionId,'M04');
    assert.ok(h.store.has(pp+'/notifications/M04_TELEGRAM'));assert.deepEqual(collective(h),before);
  });
  test('Scan routing: Eyes Only cannot skip directly to its second post',async()=>{
    const h=fixture('M04');h.only('M04');const result=await h.scan('M04','D10');
    assert.equal(result.operation.missionId,'M04');assert.equal(h.store.has(pp+'/notifications/M04_TELEGRAM'),false);
    assert.equal(h.store.get(pp).missions.M04.telegramReceivedAt,undefined);
  });
  test('Scan routing: Dead Drop at the rendezvous location completes only the personal mission',async()=>{
    const h=fixture('M03');h.only('M03');const before=collective(h);
    const result=await h.scan('M03','D02');assert.equal(result.operation.missionId,'M03');
    assert.equal(h.store.get(pp).missions.M03.status,'COMPLETE');assert.deepEqual(collective(h),before);
  });
  test('Scan routing: Numbers Station stages its own answer even at a Flash post',async()=>{
    const h=fixture('M06');h.store.get(root+'/agencyMissions/M11-SIS').assignments.a.locationId='D06';h.only('M06');
    const before=collective(h);const result=await h.scan('M06','D06');
    assert.equal(result.operation.missionId,'M06');assert.equal(result.operation.answerEnabled,true);assert.deepEqual(collective(h),before);
  });
  test('Scan routing: Course expresse processes its own QR without touching Triangulation',async()=>{
    const h=fixture('M13');h.only('M13');const before=collective(h);const result=await h.scan('M13','D03');
    assert.equal(result.operation.missionId,'M13');assert.ok(h.store.get(pp).missions.M13.scannedLocations.includes('D03'));
    assert.deepEqual(collective(h),before);
  });
  test('Scan routing: duplicate race QR is not counted twice',async()=>{
    const h=fixture('M13');h.only('M13');await h.scan('M13','D03');await h.scan('M13','D03');
    assert.equal(h.store.get(pp).missions.M13.scannedLocations.length,1);assert.equal(h.store.get(pp).score,0);
  });
  for(const id of ['M10','M15','M11'])test('Scan routing: selecting '+id+' never calls the active personal QR race or another collective processor',async()=>{
    const h=fixture('M13');h.only(id);h.mock(id);const before=plain(h.store.get(pp));
    const result=await h.scan(id,id==='M10'?'D02':'D03');assert.equal(result.operation.missionId,id);
    assert.deepEqual(h.calls,[id]);assert.deepEqual(plain(h.store.get(pp)),before);
  });
  test('Scan routing: M11 scan instructions refer to exchanged notifications, not a code on site',async()=>{
    const h=fixture();h.only('M11');h.mock('M11');const r=await h.scan('M11');
    assert.match(r.operation.instruction,/Alertes/);assert.ok(!r.operation.instruction.includes('présent sur ce poste'));
  });
  test('Scan routing: missing mission is rejected in explicit sessions without processor or log',async()=>{
    const h=fixture();h.only('none');await assert.rejects(h.scan(undefined),e=>e.code==='failed-precondition');
    assert.equal(h.writes.length,0);assert.equal(h.events.length,0);assert.deepEqual(h.calls,[]);
  });
  for(const id of ['M12','M01','M07','M08','M09','M14','M99','m05',42,['M05']]) test('Scan routing: invalid or non-location selection '+JSON.stringify(id)+' cannot fall back',async()=>{
    const h=fixture();h.only('none');await assert.rejects(h.scan(id),e=>e.code==='invalid-argument');assert.equal(h.writes.length,0);assert.equal(h.events.length,0);
  });
  for(const state of ['LOCKED','COMPLETE','FAILED'])test('Scan routing: M11 '+state+' is not replaced by the personal mission',async()=>{
    const h=fixture();h.store.get(root+'/agencyMissions/M11-SIS').status=state;h.only('none');
    await assert.rejects(h.scan('M11'),e=>e.code==='failed-precondition');assert.equal(h.writes.length,0);assert.equal(h.events.length,0);
  });
  test('Scan routing: disabled personal mission cannot use its old scanner',async()=>{
    const h=fixture();h.h.MISSION.M05.enabled=false;h.only('none');await assert.rejects(h.scan('M05'));assert.equal(h.writes.length,0);
  });
  test('Scan routing: a completed personal mission is not silently replaced by the next one',async()=>{
    const h=fixture('M03');h.only('M03');await h.scan('M03','D02');h.writes.length=0;h.events.length=0;
    await assert.rejects(h.scan('M03','D02'),e=>e.code==='failed-precondition');assert.equal(h.writes.length,0);assert.equal(h.events.length,0);
  });
  test('Scan routing: current personal mission cannot be forged by selecting another personal id',async()=>{
    const h=fixture();h.only('none');await assert.rejects(h.scan('M03','D02'));assert.equal(h.writes.length,0);
  });
  test('Scan routing: wrong Flash post cannot validate a different mission at that location',async()=>{
    const h=fixture();h.only('none');await assert.rejects(h.scan('M11','D02'));assert.equal(h.writes.length,0);assert.equal(h.events.length,0);
  });
  test('Scan routing: excused and unassigned M11 participants cannot scan on behalf of a colleague',async()=>{
    for(const excused of [true,false]){const h=fixture();if(excused)h.store.get(root+'/agencyMissions/M11-SIS').assignments.a.excused=true;
      else delete h.store.get(root+'/agencyMissions/M11-SIS').assignments.a;
      h.only('none');await assert.rejects(h.scan('M11'));assert.equal(h.writes.length,0);}
  });
  test('Scan routing: a late unrequired Rendezvous member cannot join the already active cohort',async()=>{
    const h=fixture();h.store.get(root+'/agencyMissions/M10-SIS').requiredPlayerIds=['b'];h.only('none');
    await assert.rejects(h.scan('M10','D02'));assert.equal(h.writes.length,0);
  });
  test('Scan routing: agency is obtained from the owned player, never a supplied agency id',async()=>{
    const h=fixture();h.store.get(root+'/agencyMissions/M15-SIS').status='LOCKED';
    h.store.set(root+'/agencyMissions/M15-CIA',{status:'ACTIVE'});h.only('none');
    await assert.rejects(h.scan('M15','D03',{agencyId:'CIA'}));assert.equal(h.writes.length,0);
  });
  test('Scan routing: raw processor returning nothing never launches another mission',async()=>{
    const h=fixture();h.only('M05');h.stub('processSequenceScan',async()=>null);
    await assert.rejects(h.scan('M05'));assert.deepEqual(h.calls,[]);assert.equal(h.writes.length,0);
  });
  test('Scan routing: the legacy request path without a mission remains available only outside explicit mode',async()=>{
    const h=fixture('M13',false);h.mock('M13');const result=await h.scan(undefined);
    assert.equal(result.operation.missionId,'M13');assert.deepEqual(h.calls,['M13']);
  });
  test('Scan routing: legacy session with a current client still respects explicit selection',async()=>{
    const h=fixture('M05',false);h.only('M05');const result=await h.scan('M05','D02');assert.equal(result.operation.missionId,'M05');assert.deepEqual(h.calls,[]);
  });
  test('Scan choices: the actual endpoint is read-only and exposes no secrets or assignments',async()=>{
    const h=fixture();h.only('none');const r=await h.context.exports.getScanMissionChoices(h.request(undefined));
    assert.deepEqual(plain(r.choices.map(c=>c.missionId)),['M05','M10','M15','M11']);
    for(const row of r.choices)assert.deepEqual(Object.keys(row).sort(),['missionId','name','scope']);
    assert.equal(h.writes.length,0);assert.equal(h.events.length,0);assert.deepEqual(h.calls,[]);
  });
  test('Scan choices: no automatically selected mission when only one is available',async()=>{
    const h=fixture();for(const id of ['M10','M15','M11'])h.store.get(root+'/agencyMissions/'+id+'-SIS').status='LOCKED';
    const r=await h.context.exports.getScanMissionChoices(h.request(undefined));assert.equal(r.choices.length,1);assert.equal(h.writes.length,0);
  });
  for(const status of ['PAUSED','READY','FINISHED'])test('Scan choices: '+status+' is refused without mutation',async()=>{
    const h=fixture();h.store.get(root).status=status;await assert.rejects(h.context.exports.getScanMissionChoices(h.request(undefined)));assert.equal(h.writes.length,0);
  });
  test('Scan choices: unauthenticated, foreign terminal, inactive location and archived session fail closed',async()=>{
    for(const kind of ['auth','uid','location','session']){const h=fixture();const r=h.request(undefined);
      if(kind==='auth')r.auth=null;if(kind==='uid')r.auth.uid='stranger';if(kind==='location')h.store.get('locations/D03').enabled=false;
      if(kind==='session')h.store.set('runtime/active',{sessionId:'other'});
      await assert.rejects(h.context.exports.getScanMissionChoices(r));assert.equal(h.writes.length,0);}
  });
  test('Scan choices: departure or missing explicit participation prevents enumeration',async()=>{
    for(const kind of ['LEFT','REMOVED','missing']){const h=fixture();const p=h.store.get(pp);
      if(kind==='missing')delete p.participation;else p.participation=P.transitionParticipation(p.participation,kind==='LEFT'?'LEAVE':'REMOVE',3);
      await assert.rejects(h.context.exports.getScanMissionChoices(h.request(undefined)));assert.equal(h.writes.length,0);}
  });
  test('Scan routing: selected mission is carried into the scan event',async()=>{
    const h=fixture();h.only('M05');await h.scan('M05','D02');assert.equal(h.events.find(e=>e.type==='LOCATION_SCAN').missionId,'M05');
  });
  test('Scan routing: a genuinely expired selected race fails without touching Flash or Triangulation',async()=>{
    const h=fixture('M13');h.only('M13');const before=collective(h);
    vm.runInContext('Date.now = () => Timestamp.now().toMillis() + 600000;',h.context);
    const r=await h.scan('M13','D03');assert.equal(r.operation.missionId,'M13');
    assert.equal(h.store.get(pp).missions.M13.status,'FAILED');assert.deepEqual(collective(h),before);
    assert.equal(h.store.get(pp).score,0);
  });
  test('Scan routing: Safe Route keeps its index on a wrong-order scan and does not fall through',async()=>{
    const h=fixture('M05');h.only('M05');const before=collective(h);
    const r=await h.scan('M05','D04');assert.equal(r.operation.missionId,'M05');
    assert.equal(h.store.get(pp).missions.M05.progressIndex,0);assert.deepEqual(collective(h),before);
  });

}
