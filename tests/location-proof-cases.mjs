import crypto from 'node:crypto';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('../functions/lib/participation.js');
const Q = require('../functions/lib/location-proof.js');
const hash = token => crypto.createHash('sha256').update(token).digest('hex');
// Deliberately predictable UNIT TEST credentials. Never provision these fixtures.
const tokenFor = n => 'L1_' + n.toString(16).padStart(2,'0').repeat(32);
const setPath = 'locationQrSets/unit-test-set';
function seedProofs(h) {
  h.store.set(setPath,{schemaVersion:1,enabled:true});
  for(let n=1;n<=10;n++) {
    const id='D'+String(n).padStart(2,'0');
    h.store.set('locations/'+id,{name:'Lieu '+n,enabled:true});
    h.store.set(setPath+'/credentials/'+id,{schemaVersion:1,enabled:true,locationId:id,sha256:hash(tokenFor(n))});
  }
}

export function registerLocationProofCases({test,assert,load,plain}) {
  const sid='proof-test', root='sessions/'+sid, pp=root+'/players/a';
  const policy={locationQrMode:'OPAQUE_V1',locationQrSetId:'unit-test-set'};
  function fixture(secure=true) {
    const h=load({
      'runtime/active':{sessionId:sid,status:'RUNNING'},
      [root]:{status:'RUNNING',participationMode:'EXPLICIT_V1',participationSchemaVersion:1,totalPausedMs:0,...(secure?policy:{})},
      [pp]:{uid:'phone',agentKey:'a',agencyId:'SIS',agentCode:'007',score:0,acquiredIntel:[],
        participation:P.transitionParticipation(P.createParticipation(1),'JOIN',2),
        completedMissionIds:['M01'],activeMissionIds:['M05'],missionRoute08:['M01','M05'],
        missions:{M01:{status:'COMPLETE'},M05:{status:'ACTIVE',progressIndex:0}}},
      [root+'/scores/SIS']:{score:0,personalPoints:0,agencyBonus:0},
      [root+'/agencyMissions/M11-SIS']:{status:'ACTIVE',assignments:{a:{locationId:'D02'}}},
      [root+'/agencyMissions/M12-SIS']:{status:'ACTIVE',progressValue:'0/4'}
    });
    seedProofs(h);h.stub('refreshMissionConfig',async()=>{});
    h.h.MISSION.M05.route=['D02','D03','D04'];
    h.store.get(root).startedAt=vm.runInContext('Timestamp.fromMillis(999000)',h.context);
    h.events=[];h.calls=[];
    h.stub('logEvent',async(_,data)=>h.events.push(plain(data)));
    for(const fn of ['processQrRaceScan','processRendezvousScan','processTriangulationScan','processFlashScan','processEyesOnlyTelegramScan']) {
      h.stub(fn,async()=>{h.calls.push(fn);throw new Error('Unselected mission called');});
    }
    h.req=(token=tokenFor(2),extra={})=>({auth:{uid:'phone',token:{}},data:{sessionId:sid,playerId:'a',locationId:'D02',missionId:'M05',...(token===undefined?{}:{locationToken:token}),...extra}});
    h.invoke=(endpoint,req=h.req())=>h.context.exports[endpoint](req);
    h.noEffect=()=>{assert.equal(h.writes.length,0);assert.equal(h.events.length,0);assert.deepEqual(h.calls,[]);};
    return h;
  }
  for(const endpoint of ['scanLocation','getScanMissionChoices']) {
    test('QR proof: '+endpoint+' rejects a guessed D02 with no token',async()=>{
      const h=fixture(),r=h.req();delete r.data.locationToken;
      await assert.rejects(h.invoke(endpoint,r),e=>e.code==='permission-denied');h.noEffect();
    });
    for(const kind of ['wrong','hash','truncated','uppercase','blank','object','url']) test('QR proof: '+endpoint+' rejects '+kind+' proof without fallback',async()=>{
      const h=fixture();const variants={wrong:tokenFor(99),hash:hash(tokenFor(2)),truncated:tokenFor(2).slice(0,-1),
        uppercase:tokenFor(2).replace('L1_','l1_'),blank:' ',object:{token:tokenFor(2)},url:'https://example.invalid/?loc=D02&key='+tokenFor(2)};
      await assert.rejects(h.invoke(endpoint,h.req(variants[kind])),e=>e.code==='permission-denied');h.noEffect();
    });
    test('QR proof: '+endpoint+' binds the token to its location, not the location typed by the client',async()=>{
      const h=fixture();await assert.rejects(h.invoke(endpoint,h.req(tokenFor(3))),e=>e.code==='permission-denied');h.noEffect();
    });
    test('QR proof: '+endpoint+' cannot be downgraded by client mode, set, scan flag or forged hash',async()=>{
      const h=fixture(),r=h.req(tokenFor(99),{locationQrMode:'LEGACY',locationQrSetId:'other',scanned:true,sha256:hash(tokenFor(99)),organizer:true});
      await assert.rejects(h.invoke(endpoint,r),e=>e.code==='permission-denied');h.noEffect();
    });
  }
  test('QR proof: genuine proof advances only the selected Safe Route and is absent from response and event',async()=>{
    const h=fixture();const before=plain(h.store.get(root+'/agencyMissions/M11-SIS'));
    const response=await h.invoke('scanLocation');assert.equal(response.operation.missionId,'M05');
    assert.equal(h.store.get(pp).missions.M05.progressIndex,1);assert.deepEqual(plain(h.store.get(root+'/agencyMissions/M11-SIS')),before);
    assert.deepEqual(h.calls,[]);assert.ok(!JSON.stringify(response).includes(tokenFor(2)));assert.ok(!JSON.stringify(h.events).includes(tokenFor(2)));
    assert.ok(!JSON.stringify(response).includes(hash(tokenFor(2))));
  });
  test('QR proof: real choices endpoint validates proof without consuming it or modifying the game',async()=>{
    const h=fixture();const result=await h.invoke('getScanMissionChoices');assert.equal(result.locationId,'D02');h.noEffect();
    assert.ok(result.choices.some(c=>c.missionId==='M05'));assert.ok(!JSON.stringify(result).includes(tokenFor(2)));
    await h.invoke('scanLocation');assert.equal(h.store.get(pp).missions.M05.progressIndex,1);
  });
  test('QR proof: revoked proof after opening choices is checked again on scan',async()=>{
    const h=fixture();await h.invoke('getScanMissionChoices');h.store.get(setPath+'/credentials/D02').enabled=false;
    await assert.rejects(h.invoke('scanLocation'),e=>e.code==='permission-denied');h.noEffect();
  });
  test('QR proof: rotation rejects the old QR and accepts the new proof for the same location',async()=>{
    const h=fixture();h.store.get(setPath+'/credentials/D02').sha256=hash(tokenFor(77));
    await assert.rejects(h.invoke('scanLocation'),e=>e.code==='permission-denied');h.noEffect();
    await h.invoke('scanLocation',h.req(tokenFor(77)));assert.equal(h.store.get(pp).missions.M05.progressIndex,1);
  });
  for(const kind of ['missing-set','disabled-set','bad-set-version','missing-record','disabled-record','bad-record-version','bad-hash','mismatched-record-id']) {
    test('QR proof: '+kind+' fails closed rather than accepting D02 alone',async()=>{
      const h=fixture(),rec=h.store.get(setPath+'/credentials/D02');
      if(kind==='missing-set')h.store.delete(setPath);if(kind==='disabled-set')h.store.get(setPath).enabled=false;
      if(kind==='bad-set-version')h.store.get(setPath).schemaVersion=999;
      if(kind==='missing-record')h.store.delete(setPath+'/credentials/D02');if(kind==='disabled-record')rec.enabled=false;
      if(kind==='bad-record-version')rec.schemaVersion=2;if(kind==='bad-hash')rec.sha256='not-a-hash';if(kind==='mismatched-record-id')rec.locationId='D03';
      await assert.rejects(h.invoke('scanLocation'),e=>e.code==='permission-denied');h.noEffect();
    });
  }
  test('QR proof: proof from a different private set is not accepted for this session',async()=>{
    const h=fixture();h.store.set('locationQrSets/other',{schemaVersion:1,enabled:true});
    h.store.set('locationQrSets/other/credentials/D02',{schemaVersion:1,enabled:true,locationId:'D02',sha256:hash(tokenFor(99))});
    await assert.rejects(h.invoke('scanLocation',h.req(tokenFor(99),{locationQrSetId:'other'})));h.noEffect();
  });
  test('QR proof: changing the authoritative session set invalidates former proofs',async()=>{
    const h=fixture();h.store.set('locationQrSets/other',{schemaVersion:1,enabled:true});
    h.store.set('locationQrSets/other/credentials/D02',{schemaVersion:1,enabled:true,locationId:'D02',sha256:hash(tokenFor(99))});
    h.store.get(root).locationQrSetId='other';await assert.rejects(h.invoke('scanLocation'));h.noEffect();
    await h.invoke('scanLocation',h.req(tokenFor(99)));assert.equal(h.store.get(pp).missions.M05.progressIndex,1);
  });
  for(const invalid of [{locationQrMode:null},{locationQrMode:'LEGACY'},{locationQrSetId:'../other'},{locationQrSetId:''}]) {
    test('QR proof: malformed stored policy '+JSON.stringify(invalid)+' cannot use compatibility fallback',async()=>{
      const h=fixture();Object.assign(h.store.get(root),invalid);await assert.rejects(h.invoke('scanLocation'),e=>e.code==='failed-precondition');h.noEffect();
    });
  }
  test('QR proof: one missing policy field is not treated as a legacy session',async()=>{
    for(const field of ['locationQrMode','locationQrSetId']){const h=fixture();delete h.store.get(root)[field];await assert.rejects(h.invoke('scanLocation'));h.noEffect();}
  });
  test('QR proof: valid token cannot authorize another player or a departed owner',async()=>{
    for(const kind of ['wrong-owner','left','removed']){const h=fixture(),r=h.req();
      if(kind==='wrong-owner')r.auth.uid='stranger';else h.store.get(pp).participation=P.transitionParticipation(h.store.get(pp).participation,kind==='left'?'LEAVE':'REMOVE',3);
      await assert.rejects(h.invoke('scanLocation',r));h.noEffect();}
  });
  test('QR proof: authentication is mandatory even with a correct proof',async()=>{
    const h=fixture(),r=h.req();delete r.auth;await assert.rejects(h.invoke('getScanMissionChoices',r),e=>e.code==='unauthenticated');h.noEffect();
  });
  for(const status of ['READY','PAUSED','FINISHED'])test('QR proof: '+status+' session rejects a genuine proof without state changes',async()=>{
    const h=fixture();h.store.get(root).status=status;await assert.rejects(h.invoke('scanLocation'));h.noEffect();
  });
  test('QR proof: archived session and inactive location cannot be revived with a proof',async()=>{
    for(const archived of [true,false]){const h=fixture();if(archived)h.store.set('runtime/active',{sessionId:'other'});else h.store.get('locations/D02').enabled=false;
      await assert.rejects(h.invoke('scanLocation'));h.noEffect();}
  });
  test('QR proof: the selected mission is still mandatory and must be the current one',async()=>{
    for(const id of [null,'M03','M12']){const h=fixture(),r=h.req();if(id===null)delete r.data.missionId;else r.data.missionId=id;
      await assert.rejects(h.invoke('scanLocation',r));h.noEffect();}
  });
  test('QR proof: secure scans keep route ordering and repeated QR does not advance twice',async()=>{
    const h=fixture();await h.invoke('scanLocation');assert.equal(h.store.get(pp).missions.M05.progressIndex,1);
    await h.invoke('scanLocation');assert.equal(h.store.get(pp).missions.M05.progressIndex,1);
    await h.invoke('scanLocation',h.req(tokenFor(3),{locationId:'D03'}));assert.equal(h.store.get(pp).missions.M05.progressIndex,2);
  });
  test('QR proof: raw master-record secrets are not copied into scan responses',async()=>{
    const h=fixture();Object.assign(h.store.get('locations/D02'),{id:'D99',token:'private-canary',qrToken:'private-canary',sha256:'private-canary',answer:'private-canary'});
    const result=await h.invoke('scanLocation');assert.equal(result.location.id,'D02');assert.ok(!JSON.stringify(result).includes('private-canary'));
  });
  test('QR proof: old sessions remain compatible only while both stored policy fields are absent',async()=>{
    const h=fixture(false),r=h.req();delete r.data.locationToken;await h.invoke('scanLocation',r);assert.equal(h.store.get(pp).missions.M05.progressIndex,1);
  });
  test('QR proof: a secure token on an unprotected session never silently degrades to an ID-only scan',async()=>{
    const h=fixture(false);await assert.rejects(h.invoke('scanLocation'),e=>e.code==='failed-precondition');h.noEffect();
  });
  test('QR proof: a token copied from a real QR remains replayable knowledge, not physical presence',async()=>{
    const h=fixture();await h.invoke('getScanMissionChoices');await h.invoke('getScanMissionChoices');h.noEffect();
  });
  test('QR proof: malformed ids and oversized proofs are refused without reflecting their content',async()=>{
    for(const patch of [{locationId:'../D02'},{locationId:'D02/x'},{locationToken:'SENSITIVE'.repeat(10000)}]) {
      const h=fixture();await assert.rejects(h.invoke('scanLocation',h.req(tokenFor(2),patch)),e=>!e.message.includes('SENSITIVE'));h.noEffect();
    }
  });
  test('QR proof: the choices proof transaction reads before any write',async()=>{
    const h=fixture();const old=h.db.runTransaction;h.db.runTransaction=fn=>old(async tx=>{
      let wrote=false;const wrapped={...tx,get:r=>{assert.equal(wrote,false);return tx.get(r);}};
      for(const method of ['set','update','delete'])wrapped[method]=(...args)=>{wrote=true;return tx[method](...args);};return fn(wrapped);
    });await h.invoke('getScanMissionChoices');h.noEffect();
  });

  function creationFixture() {
    const data={};
    for(const agency of ['SIS','CIA','KGB','SDECE']) {
      data['agencies/'+agency]={name:agency};
      for(let n=1;n<=12;n++) {const id=agency+'-'+n;
        data['agents/'+id]={agencyId:agency,agentCode:id,qrToken:'Test-'+id,sortOrder:n,enabled:true};
        data['intelPool/'+id]={preferredAgency:agency,intelValue:'INTEL-'+id,sortOrder:n,enabled:true};
      }
    }
    const h=load(data);h.stub('sessionIdNow',()=> 'secure-created');seedProofs(h);
    h.create=(extra={},auth={uid:'org',token:{organizer:true}})=>h.context.exports.createSession({auth,data:{playerCount:35,participationMode:'EXPLICIT_V1',...policy,...extra}});
    return h;
  }
  test('QR proof creation: real createSession saves only policy and set id, no private credential',async()=>{
    const h=creationFixture();const before=plain([...h.store].filter(([p])=>p.startsWith('locationQrSets/')));
    const r=await h.create();const session=h.store.get('sessions/secure-created');assert.equal(session.locationQrMode,'OPAQUE_V1');assert.equal(session.locationQrSetId,'unit-test-set');
    assert.deepEqual(plain([...h.store].filter(([p])=>p.startsWith('locationQrSets/'))),before);
    assert.ok(!JSON.stringify(r).includes(tokenFor(2)));assert.ok(!JSON.stringify(h.writes).includes(hash(tokenFor(2))));
  });
  test('QR proof creation: incomplete or disabled private sets are rejected before creating a session',async()=>{
    for(const kind of ['missing','disabled','partial','invalid-hash']) {const h=creationFixture();
      if(kind==='missing')h.store.delete(setPath);if(kind==='disabled')h.store.get(setPath).enabled=false;
      if(kind==='partial')h.store.delete(setPath+'/credentials/D10');if(kind==='invalid-hash')h.store.get(setPath+'/credentials/D02').sha256='wrong';
      await assert.rejects(h.create());assert.equal(h.writes.length,0);
    }
  });
  test('QR proof creation: unknown modes, paths and legacy participation cannot request a protected session',async()=>{
    for(const patch of [{locationQrMode:'UNKNOWN'},{locationQrMode:null},{locationQrSetId:'../x'},{participationMode:undefined}]) {
      const h=creationFixture();await assert.rejects(h.create(patch));assert.equal(h.writes.length,0);
    }
  });
  test('QR proof creation: only the organizer can select a private set',async()=>{
    const h=creationFixture();await assert.rejects(h.create({},{uid:'player',token:{}}),e=>e.code==='permission-denied');assert.equal(h.writes.length,0);
  });
  test('QR proof helper: random preparation returns separate printable proof and hash-only record with no write',()=>{
    const a=Q.createCredential('D02'),b=Q.createCredential('D02');
    assert.match(a.token,/^L1_[0-9a-f]{64}$/);assert.notEqual(a.token,b.token);assert.equal(a.record.sha256,hash(a.token));
    assert.equal(a.record.locationId,'D02');assert.ok(!JSON.stringify(a.record).includes(a.token));
    assert.throws(()=>Q.createCredential('../D02'));assert.throws(()=>Q.createCredential(2));
  });
}
