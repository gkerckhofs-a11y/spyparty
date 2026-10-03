import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Pack = require('../functions/lib/location-qr-pack.js');
export function registerSessionCreationCases({ test, assert, load, plain }) {
  const projectId = 'demo-spy-new', org = { uid: 'org', token: { organizer: true } };
  function fixture() {
    const initial = {};
    for (const agency of ['SIS','CIA','KGB','SDECE']) {
      initial['agencies/'+agency] = { name: agency };
      for (let n=1;n<=30;n++) { const id=agency+'-'+n;
        initial['agents/'+id] = {agencyId:agency,agentCode:String(n).padStart(3,'0'),qrToken:'TOKEN-'+id,sortOrder:n};
        initial['intelPool/'+id] = {preferredAgency:agency,intelValue:'INTEL-'+id,sortOrder:n};
      }
    }
    const rows=Pack.IDS.map(locationId=>({locationId,name:'Lieu '+locationId}));
    rows.forEach(row=>{initial['locations/'+row.locationId]={name:row.name,enabled:true};});
    const pack=Pack.preparePack(Pack.makeDescriptor(projectId,rows),'test-set'), manifest=Pack.toManifest(pack);
    initial['locationQrSets/test-set']={schemaVersion:1,enabled:true,projectId,catalogueSha256:manifest.catalogueSha256,manifestSha256:Pack.manifestDigest(manifest)};
    manifest.credentials.forEach(r=>{initial['locationQrSets/test-set/credentials/'+r.locationId]=r;});
    const h=load(initial);h.stub('refreshMissionConfig',async()=>{});h.context.process.env.FIREBASE_CONFIG=JSON.stringify({projectId});
    h.stub('sessionIdNow',()=> 'NEW');
    h.request=(mode='SECURE',expectedSessionId=null,requestId='NS1_'+'12'.repeat(16))=>({auth:org,data:{playerCount:35,randomMissionCount:9,
      ...(mode==='LEGACY'?{}:{participationMode:'EXPLICIT_V1',participantCapacity:40}),
      ...(mode==='SECURE'?{locationQrMode:'OPAQUE_V1',locationQrSetId:'test-set'}:{}),
      newSessionRequest:{id:requestId,mode,projectId,expectedSessionId,confirm:true,experimentalAcknowledged:mode!=='LEGACY'}}});
    h.create=req=>h.context.exports.createSession(req||h.request());h.options=()=>h.context.exports.getNewSessionOptions({auth:org,data:{}});
    h.old=status=>{h.store.set('runtime/active',{sessionId:'OLD',status});h.store.set('sessions/OLD',{status,score:333,private:'keep'});h.store.set('sessions/OLD/players/old',{score:222});};
    return h;
  }
  test('New session: options read installed compatible sets without secrets or writes',async()=>{
    const h=fixture(),r=await h.options();assert.equal(r.current.canCreate,true);assert.equal(r.current.sessionId,null);
    assert.deepEqual(plain(r.qrSets),[{setId:'test-set',locationCount:10}]);assert.equal(h.writes.length,0);
    assert.ok(!JSON.stringify(r).includes('sha256'));assert.ok(!JSON.stringify(r).includes('L1_'));
  });
  for(const kind of ['disabled','incomplete','other-project','hash-changed','catalogue-changed'])test('New session: '+kind+' QR set is not offered',async()=>{
    const h=fixture();if(kind==='disabled')h.store.get('locationQrSets/test-set').enabled=false;
    if(kind==='incomplete')h.store.delete('locationQrSets/test-set/credentials/D10');if(kind==='other-project')h.store.get('locationQrSets/test-set').projectId='another-project';
    if(kind==='hash-changed')h.store.get('locationQrSets/test-set/credentials/D02').sha256='0'.repeat(64);if(kind==='catalogue-changed')h.store.get('locations/D03').name='Renamed';
    assert.equal((await h.options()).qrSets.length,0);assert.equal(h.writes.length,0);
  });
  for(const mode of ['LEGACY','EXPLICIT','SECURE'])test('New session: actual '+mode+' creation persists only the selected policy and remains READY',async()=>{
    const h=fixture(),req=h.request(mode);const result=await h.create(req),s=h.store.get('sessions/NEW');
    assert.equal(s.status,'READY');assert.equal(s.startedAt,null);assert.equal(result.creation.mode,mode);assert.equal(result.alreadyCreated,false);
    assert.equal(s.participationMode,mode==='LEGACY'?undefined:'EXPLICIT_V1');assert.equal(s.locationQrMode,mode==='SECURE'?'OPAQUE_V1':undefined);
    assert.equal(s.locationQrSetId,mode==='SECURE'?'test-set':undefined);assert.equal(h.store.get('runtime/active').sessionId,'NEW');
    if(mode!=='LEGACY'){assert.equal(s.participantCapacity,40);assert.equal(h.store.get('sessions/NEW/players/SIS-1').participation.status,'NOT_JOINED');}
  });
  for(const state of ['READY','RUNNING','PAUSED'])test('New session: '+state+' prevents both modern and legacy create from replacing any live data',async()=>{
    const h=fixture();h.old(state);const before=plain([...h.store]);
    assert.equal((await h.options()).current.canCreate,false);
    await assert.rejects(h.create(h.request('SECURE','OLD')),e=>e.code==='failed-precondition');
    await assert.rejects(h.create({auth:org,data:{playerCount:35,randomMissionCount:9}}),e=>e.code==='failed-precondition');
    assert.deepEqual(plain([...h.store]),before);assert.equal(h.writes.length,0);
  });
  test('New session: a finished session remains fully intact while a new READY reference is published',async()=>{
    const h=fixture();h.old('FINISHED');const before=plain(h.store.get('sessions/OLD'));
    await h.create(h.request('SECURE','OLD'));assert.deepEqual(plain(h.store.get('sessions/OLD')),before);assert.equal(h.store.get('sessions/OLD/players/old').score,222);
    assert.equal(h.writes.some(w=>w.path.startsWith('sessions/OLD')),false);
  });
  test('New session: current-reference drift before creation is refused',async()=>{
    const h=fixture();h.old('FINISHED');await assert.rejects(h.create(h.request('LEGACY',null)),e=>e.code==='failed-precondition');assert.equal(h.writes.length,0);
  });
  test('New session: inconsistent runtime/session states are not repaired by creating over them',async()=>{
    const h=fixture();h.old('RUNNING');h.store.get('runtime/active').status='FINISHED';await assert.rejects(h.options());await assert.rejects(h.create());assert.equal(h.writes.length,0);
  });
  test('New session: idempotent retry returns the recorded session without rebuilding or reinitializing it',async()=>{
    const h=fixture(),r=h.request();const first=await h.create(r);h.store.get('sessions/NEW/players/SIS-1').score=400;
    h.writes.length=0;h.stub('sessionIdNow',()=>{throw new Error('Must not build another session');});
    const retry=await h.create(r);assert.equal(retry.sessionId,first.sessionId);assert.equal(retry.alreadyCreated,true);assert.equal(h.writes.length,0);assert.equal(h.store.get('sessions/NEW/players/SIS-1').score,400);
  });
  test('New session: retry remains read-only even after top departure',async()=>{
    const h=fixture(),r=h.request();await h.create(r);await h.context.exports.startSession({auth:org,data:{}});h.writes.length=0;
    assert.equal((await h.create(r)).alreadyCreated,true);assert.equal(h.store.get('sessions/NEW').status,'RUNNING');assert.equal(h.writes.length,0);
  });
  test('New session: reused request id with changed arguments or organizer cannot create or reveal another result',async()=>{
    const h=fixture(),r=h.request();await h.create(r);h.writes.length=0;
    const changed=h.request();changed.data.playerCount=32;await assert.rejects(h.create(changed),e=>e.code==='already-exists');
    const other=h.request();other.auth={uid:'another-org',token:{organizer:true}};await assert.rejects(h.create(other),e=>e.code==='already-exists');assert.equal(h.writes.length,0);
  });
  test('New session: a distinct second creation is blocked instead of replacing the first READY session',async()=>{
    const h=fixture();await h.create();h.writes.length=0;
    await assert.rejects(h.create(h.request('SECURE',null,'NS1_'+'34'.repeat(16))),e=>e.code==='failed-precondition');assert.equal(h.writes.length,0);
  });
  test('New session: QR revocation during preparation is rechecked before any publication',async()=>{
    const h=fixture();h.stub('sessionIdNow',()=>{h.store.get('locationQrSets/test-set').enabled=false;return 'NEW';});
    await assert.rejects(h.create(),e=>e.code==='failed-precondition');assert.equal(h.writes.length,0);assert.equal(h.store.has('sessions/NEW'),false);
  });
  test('New session: starting a competing prepared game before commit cannot be overwritten',async()=>{
    const h=fixture();h.stub('sessionIdNow',()=>{h.old('RUNNING');return 'NEW';});
    await assert.rejects(h.create(),e=>e.code==='failed-precondition');assert.equal(h.store.get('runtime/active').sessionId,'OLD');assert.equal(h.writes.length,0);
  });
  test('New session: generated session id collision never erases an existing archive',async()=>{
    const h=fixture();h.store.set('sessions/NEW',{status:'FINISHED',important:123});await assert.rejects(h.create(),e=>e.code==='already-exists');assert.equal(h.store.get('sessions/NEW').important,123);assert.equal(h.writes.length,0);
  });
  test('New session: all transaction reads precede writes; simulated mid-commit error leaves no partial session',async()=>{
    const h=fixture(),run=h.db.runTransaction;let triggered=false;
    h.db.runTransaction=fn=>run(async tx=>{let written=false,count=0;const wrap={...tx,get:r=>{assert.equal(written,false);return tx.get(r);}};
      wrap.set=(...args)=>{written=true;if(++count===5){triggered=true;throw new Error('SIMULATED');}return tx.set(...args);};return fn(wrap);});
    await assert.rejects(h.create());assert.equal(triggered,true);assert.equal(h.writes.length,0);assert.equal(h.store.has('runtime/active'),false);
  });
  test('New session: at full capacity the actual creation remains within the bounded atomic write plan',async()=>{
    const h=fixture(),r=h.request();r.data.playerCount=120;r.data.participantCapacity=120;const result=await h.create(r);
    assert.equal(result.playerCount,120);assert.ok(h.writes.length<400);assert.equal(h.store.get('sessions/NEW').activeParticipantCount,0);
  });
  for(const change of [r=>{r.data.newSessionRequest.mode='UNKNOWN';},r=>{r.data.newSessionRequest.experimentalAcknowledged=false;},r=>{r.data.newSessionRequest.confirm=false;},
    r=>{r.data.newSessionRequest.projectId='wrong-project';},r=>{r.data.newSessionRequest.id=['NS1_'+'12'.repeat(16)];},r=>{r.data.locationQrSetId='missing';},r=>{r.data.participantCapacity=10;}]) {
    test('New session: malformed or unconfirmed mode selection has no write '+String(change).slice(0,70),async()=>{
      const h=fixture(),r=h.request();change(r);await assert.rejects(h.create(r));assert.equal(h.writes.length,0);
    });
  }
  test('New session: incompatible mode fields cannot silently choose another policy',async()=>{
    const h=fixture(),r=h.request('LEGACY');r.data.participationMode='EXPLICIT_V1';await assert.rejects(h.create(r));assert.equal(h.writes.length,0);
    const e=h.request('EXPLICIT');e.data.locationQrMode='OPAQUE_V1';await assert.rejects(h.create(e));assert.equal(h.writes.length,0);
  });
  test('New session: non-organizers cannot enumerate private sets or create games',async()=>{
    const h=fixture();for(const auth of [null,{uid:'player',token:{}}]){await assert.rejects(h.context.exports.getNewSessionOptions({auth,data:{}}));const r=h.request();r.auth=auth;await assert.rejects(h.create(r));}assert.equal(h.writes.length,0);
  });
  test('New session: stale max-player settings are rechecked at publication',async()=>{
    const h=fixture();h.stub('sessionIdNow',()=>{h.store.set('config/app',{minPlayers:12,maxPlayers:32});return 'NEW';});await assert.rejects(h.create());assert.equal(h.writes.length,0);
  });
}
