import {registerClassicV3Cases} from './classic-v3-cases.mjs';
import test from 'node:test';
import { registerCollectiveSafetyCases } from './collective-safety-cases.mjs';
import { registerCheckmateLetterCases } from './checkmate-letter-cases.mjs';
import { registerCollectedInfoCases } from './collected-info-cases.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { registerRegistrationCases } from './registration-cases.mjs';
import { registerTerminalRecoveryCases } from './terminal-recovery-cases.mjs';
import { registerFullCellCases } from './full-cell-cases.mjs';
import { registerDepartureCases } from './departure-cases.mjs';
import { registerFlashDepartureCases } from './flash-departure-cases.mjs';
import { registerContactDepartureCases } from './contact-departure-cases.mjs';
import { registerIntelAvailabilityCases } from './intel-availability-cases.mjs';
import { registerScanRoutingCases } from './scan-routing-cases.mjs';
import { registerLocationProofCases } from './location-proof-cases.mjs';
import { registerQrProvisioningCases } from './location-qr-provisioning-cases.mjs';
import { registerSessionCreationCases } from './session-creation-cases.mjs';
import { registerDeadDropAwardCases } from './dead-drop-award-cases.mjs';
import { registerNumbersStationAwardCases } from './numbers-station-award-cases.mjs';
import { registerSafeRouteAwardCases } from './safe-route-award-cases.mjs';
import { registerCourseExpressAwardCases } from './course-express-award-cases.mjs';
import { registerIntelMissionAwardCases } from './intel-mission-award-cases.mjs';
import { registerContactMissionAwardCases } from './contact-mission-award-cases.mjs';
import { registerInfiltrationAwardCases } from './infiltration-award-cases.mjs';
import { registerCourseDestinationCases } from './course-destinations-cases.mjs';
const requireBackend = createRequire(new URL('../functions/index.js', import.meta.url));

// Load the ACTUAL backend, not a copy of its algorithms.
// Firebase, Firestore, Auth and function registration are replaced locally.
// No dependency install, service-account key or network connection is required.
const root = path.resolve(import.meta.dirname, '..');
const source = fs.readFileSync(path.join(root, 'functions/index.js'), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));

class TestTimestamp {
  constructor(ms) { this.ms = ms; }
  toMillis() { return this.ms; }
  static now() { return new TestTimestamp(1_000_000); }
  static fromMillis(ms) { return new TestTimestamp(ms); }
}
class TestHttpsError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const copy = value => {
  if (value instanceof TestTimestamp) return new TestTimestamp(value.ms);
  if (Array.isArray(value)) return value.map(copy);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,copy(v)]));
  return value;
};
const merge = (a,b) => {
  const out=copy(a||{});
  for (const [k,v] of Object.entries(b)) out[k] = v && typeof v==='object' && !Array.isArray(v) && !(v instanceof TestTimestamp) ? merge(out[k],v) : copy(v);
  return out;
};

function memoryFirestore(initial={}) {
  const store = new Map(Object.entries(initial).map(([k,v])=>[k,copy(v)]));
  const writes=[];
  let nextId=0;
  const snapshot = ref => ({id:ref.id,ref,exists:store.has(ref.path),data:()=>copy(store.get(ref.path))});
  const write = (kind, ref, data, options={}) => {
    if (kind==='update' && !store.has(ref.path)) throw new Error('Missing mock document: '+ref.path);
    if (kind==='delete') store.delete(ref.path);
    else store.set(ref.path, options.merge||kind==='update' ? merge(store.get(ref.path),data) : copy(data));
    writes.push({kind,path:ref.path,data:copy(data)});
  };
  class Ref {
    constructor(p) {this.path=p;this.id=p.split('/').at(-1);}
    collection(name) {return new Query(this.path+'/'+name);}
    get() {return Promise.resolve(snapshot(this));}
    set(data,options) {write('set',this,data,options);return Promise.resolve();}
    update(data) {write('update',this,data);return Promise.resolve();}
    delete() {write('delete',this);return Promise.resolve();}
  }
  class Query {
    constructor(p,filters=[],count=Infinity) {this.path=p;this.filters=filters;this.count=count;}
    doc(id='mock-'+(++nextId)) {return new Ref(this.path+'/'+id);}
    where(field,op,value) {return new Query(this.path,[...this.filters,[field,op,value]],this.count);}
    limit(count) {return new Query(this.path,this.filters,count);}
    get() {
      const prefix=this.path+'/';
      const rows=[...store].filter(([p,d])=>p.startsWith(prefix)&&!p.slice(prefix.length).includes('/')&&this.filters.every(([f,op,v])=>op==='=='?d[f]===v:op==='in'?v.includes(d[f]):false)).slice(0,this.count);
      const docs=rows.map(([p])=>snapshot(new Ref(p)));
      return Promise.resolve({docs,size:docs.length,empty:docs.length===0,forEach:fn=>docs.forEach(fn)});
    }
  }
  const batch = () => {
    const pending=[];
    const b={set:(r,d,o)=>{pending.push(['set',r,d,o]);return b;},update:(r,d)=>{pending.push(['update',r,d]);return b;},delete:r=>{pending.push(['delete',r]);return b;},commit:async()=>{for(const args of pending)write(...args);}};
    return b;
  };
  const db={collection:p=>new Query(p),doc:p=>new Ref(p),batch,runTransaction:async fn=>{
    const b=batch(); const tx={get:r=>r.get(),set:b.set,update:b.update,delete:b.delete};
    const result=await fn(tx);await b.commit();return result;
  }};
  return {db,store,writes};
}

function load(initial={}) {
  const memory=memoryFirestore(initial);
  const admin={initializeApp:()=>{},firestore:Object.assign(()=>memory.db,{
    Timestamp:TestTimestamp,
    FieldValue:{serverTimestamp:()=>TestTimestamp.now(),arrayUnion:(...values)=>values,increment:n=>({mockIncrement:n})}
  }),auth:()=>{throw new Error('Auth access forbidden in unit tests');}};
  const register=(...args)=>args.at(-1);
  const context=vm.createContext({
    exports:{},console,Buffer,URL,URLSearchParams,
    process:{env:{}},
    require(name){
      if(name==='node:async_hooks'||name==='./lib/classic-v3'||name==='./lib/classic-v3-control'||name==='./lib/scan-operation') return requireBackend(name);
      if(['./lib/agency-access','./lib/registration','./lib/terminal-recovery','./lib/full-cell','./lib/departures','./lib/flash-departures','./lib/contact-departures','./lib/intel-availability','./lib/scan-routing','./lib/location-proof','./lib/location-qr-provisioning','./lib/session-creation','./lib/dead-drop-award','./lib/numbers-station-award','./lib/safe-route-award','./lib/course-express-award','./lib/intel-mission-awards','./lib/contact-mission-awards','./lib/infiltration-award','./lib/checkmate-letters','./lib/collected-info','./lib/course-express-destinations'].includes(name))return requireBackend(name);
      if(name==='firebase-admin')return admin;
      if(name==='crypto'||name==='node:crypto')return crypto;
      if(name==='firebase-functions/v2/https')return {onCall:register,HttpsError:TestHttpsError};
      if(name==='firebase-functions/v2/firestore')return {onDocumentWritten:register,onDocumentCreated:register};
      throw new Error('Unapproved module in test: '+name);
    }
  });
  vm.runInContext(source,context,{filename:'functions/index.js',timeout:3000});
  const h=vm.runInContext('({MISSION,PERSONAL_MISSION_IDS,AGENCY_MISSION_IDS,normalizeToken,canonicalAgentCode,agentCodeAliases,normalizeAnswer,normalizeFinalTime,distributionFor,normalizePlayerMissions,withMissionCompletion,withPersonalMissionExit,personalSequenceIdsForPlayer,gameElapsedMs,publicMissionMeta,buildBalancedMissionRoutes08_,syncFullCellForAgency,syncRendezvousGate09,syncAgencyCollectiveChain,processFlashScan,activateFlashTransmissionForAgency,requireAuth,requireOrganizer,findSessionPlayerByCode,completePersonalMission,syncFlashDepartureDependencies,syncContactDepartureDependencies,syncIntelAvailability})',context);
  function stub(name,fn){context.__replacement=fn;vm.runInContext(name+' = __replacement;',context);delete context.__replacement;}
  stub('logEvent',async()=>{});
  stub('fanoutNotification',async()=>{});
  stub('syncRendezvousGate09',async()=>{});
  stub('syncAgencyCollectiveChain',async()=>{});
  return {h,context,stub,...memory};
}
const activePlayer=(agency='SIS')=>({agencyId:agency,agentCode:'007',uid:'test-user',missions:{M01:{status:'ACTIVE',contacts:[]}},completedMissionIds:[]});

test('backend registers callable functions without production access',()=>{
  const {context,writes}=load();assert.equal(typeof context.exports.scanLocation,'function');assert.equal(typeof context.exports.claimAgent,'function');assert.equal(writes.length,0);
});
test('QR tokens preserve case',()=>{const {h}=load();assert.equal(h.normalizeToken('  AbC-xYz  '),'AbC-xYz');});
test('SIS codes and aliases retain leading zeros',()=>{const {h}=load();assert.equal(h.canonicalAgentCode('SIS',7),'007');assert.equal(h.canonicalAgentCode('SIS','008'),'008');assert.ok(h.agentCodeAliases('8').includes('008'));});
test('opaque KGB matricules are not truncated',()=>{const {h}=load();assert.equal(h.canonicalAgentCode('KGB','K12-845'),'K12-845');assert.deepEqual(plain(h.agentCodeAliases('K12-845')),['K12-845']);});
test('answers normalize accents and separators',()=>{const {h}=load();assert.equal(h.normalizeAnswer('  Écho--bleu '),'ECHO BLEU');assert.equal(h.normalizeFinalTime('9h05'),'09:05');});
test('32 and 35 places are balanced over four agencies',()=>{const {h}=load();assert.deepEqual(plain(h.distributionFor(32)),{SIS:8,CIA:8,KGB:8,SDECE:8});assert.deepEqual(plain(h.distributionFor(35)),{SIS:9,CIA:9,KGB:9,SDECE:8});});
test('invalid player counts are rejected',()=>{const {h}=load();for(const n of [0,11,121,32.5,'bad'])assert.throws(()=>h.distributionFor(n),{code:'invalid-argument'});});
test('normalization activates one mission and does not mutate its input',()=>{const {h}=load();const p=activePlayer();const before=plain(p);const n=h.normalizePlayerMissions(p);assert.equal(n.activeMissionIds.length,1);assert.equal(n.activeMissionIds[0],'M01');assert.deepEqual(p,before);});
test('personal sequence excludes M02 M10 M11 M12 and M15',()=>{const {h}=load();const seq=h.personalSequenceIdsForPlayer(activePlayer());assert.equal(seq.length,10);for(const id of h.AGENCY_MISSION_IDS)assert.ok(!seq.includes(id));});
test('completing M01 advances to the next personal mission',()=>{const {h}=load();const p=activePlayer();p.missionRoute08=['M01','M05'];const n=h.withMissionCompletion(p,'M01');assert.equal(n.missions.M01.status,'COMPLETE');assert.equal(n.activeMissionIds[0],'M05');});
test('failed and abandoned personal missions advance without reward',()=>{const {h}=load();for(const status of ['FAILED','ABANDONED']){const n=h.withPersonalMissionExit(activePlayer(),'M01',status);assert.equal(n.missions.M01.status,status);assert.equal(n.missions.M01.pointsAwarded,0);assert.notEqual(n.activeMissionIds[0],'M01');}});
test('Safe Route progress survives normalization',()=>{const {h}=load();const p=activePlayer();p.completedMissionIds=['M01'];p.missionRoute08=['M01','M05'];p.missions.M05={status:'ACTIVE',progressIndex:1};const n=h.normalizePlayerMissions(p);assert.equal(n.missions.M05.progressIndex,1);assert.equal(n.missions.M05.progressValue,'1/3');});
test('Checkmate state does not erase a personal mission during normalization',()=>{const {h}=load();const p=activePlayer();p.completedMissionIds=['M01'];p.missionRoute08=['M01','M05'];p.missions.M05={status:'ACTIVE',progressIndex:1};p.missions.M12={status:'ACTIVE'};assert.equal(h.normalizePlayerMissions(p).activeMissionIds[0],'M05');});
test('paused game clock remains frozen',()=>{const {h}=load();const s={status:'PAUSED',startedAt:TestTimestamp.fromMillis(1000),pausedAt:TestTimestamp.fromMillis(61000),totalPausedMs:10000};assert.equal(h.gameElapsedMs(s,999999),50000);});
test('finished game clock uses endedAt',()=>{const {h}=load();const s={status:'FINISHED',startedAt:TestTimestamp.fromMillis(1000),endedAt:TestTimestamp.fromMillis(121000),totalPausedMs:20000};assert.equal(h.gameElapsedMs(s,999999),100000);});
test('public mission metadata excludes expected answers and intel rewards',()=>{const {h}=load();for(const m of Object.values(h.publicMissionMeta())){for(const k of ['answer','answers','intelReward','ownCodesByPlayer'])assert.equal(k in m,false);}});
test('organizer operations require the organizer claim',()=>{const {h}=load();assert.throws(()=>h.requireAuth({}),{code:'unauthenticated'});assert.throws(()=>h.requireOrganizer({auth:{uid:'u',token:{}}}),{code:'permission-denied'});h.requireOrganizer({auth:{uid:'u',token:{organizer:true}}});});
test('lookup 8 finds stored 008 in a simulated session',async()=>{const {h,db}=load({'sessions/test/players/SIS-14':{agentCode:'008'}});const snap=await h.findSessionPlayerByCode(db.collection('sessions').doc('test'),'8');assert.equal(snap.id,'SIS-14');});
for(const status of ['FAILED','COMPLETE','LOCKED'])test('M11 '+status+' no longer captures personal scans',async()=>{
  const {h,stub,writes}=load({'sessions/test/agencyMissions/M11-SIS':{status,assignments:{p:{locationId:'D02'}}}});
  stub('ensureFlashExpiration',async()=>{throw new Error('Closed M11 must not be expired again');});
  assert.equal(await h.processFlashScan('test','p',{agencyId:'SIS'},'D02'),null);assert.equal(writes.length,0);
});
test('active M11 ignores a QR other than the assigned post',async()=>{const {h,stub,writes}=load({'sessions/test/agencyMissions/M11-SIS':{status:'ACTIVE',assignments:{p:{locationId:'D03'}}}});stub('ensureFlashExpiration',async()=>{throw new Error('Wrong QR captured');});assert.equal(await h.processFlashScan('test','p',{agencyId:'SIS'},'D02'),null);assert.equal(writes.length,0);});
test('active M11 ignores an unassigned player',async()=>{const {h,writes}=load({'sessions/test/agencyMissions/M11-SIS':{status:'ACTIVE',assignments:{}}});assert.equal(await h.processFlashScan('test','p',{agencyId:'SIS'},'D02'),null);assert.equal(writes.length,0);});
for(const count of [12,32,35,40,120])test('actual route generator: unique and balanced missions for '+count+' players',()=>{
  const {h}=load();const players=Array.from({length:count},(_,i)=>({id:'p'+i,agencyId:['SIS','CIA','KGB','SDECE'][i%4],agentCode:String(i)}));
  const a=h.buildBalancedMissionRoutes08_(players,9,'test-routes');const b=h.buildBalancedMissionRoutes08_(players,9,'test-routes');
  assert.deepEqual(plain(a),plain(b));
  for(const r of a.routes){assert.equal(r.missionRoute[0],'M01');assert.equal(r.missionRoute.length,10);assert.equal(new Set(r.missionRoute).size,10);for(const id of h.AGENCY_MISSION_IDS)assert.ok(!r.missionRoute.includes(id));}
  for(const row of a.slotUsage){const v=Object.values(row);assert.ok(Math.max(...v)-Math.min(...v)<=1);}
});
test('Full Cell: repeated synchronization does not award its bonus twice',async()=>{
  const initial={'sessions/test':{status:'RUNNING'},'sessions/test/agencyMissions/M02-SIS':{status:'ACTIVE'},'sessions/test/scores/SIS':{score:0,agencyBonus:0,personalPoints:0}};
  for(let i=0;i<3;i++)initial['sessions/test/players/p'+i]={agencyId:'SIS',uid:'u'+i,completedMissionIds:['M01'],missions:{M01:{status:'COMPLETE',contacts:['a','b']}}};
  const {h,store}=load(initial);await h.syncFullCellForAgency('test','SIS');await h.syncFullCellForAgency('test','SIS');assert.equal(store.get('sessions/test/scores/SIS').score,100);assert.equal(store.get('sessions/test/agencyMissions/M02-SIS').status,'COMPLETE');
});
test('M11 exchanges form a complete cycle; secrets remain outside agencyMissions',async()=>{
  const initial={'sessions/test':{status:'RUNNING',startedAt:TestTimestamp.fromMillis(1)},'sessions/test/agencyMissions/M11-SIS':{status:'LOCKED'}};
  for(let i=0;i<8;i++)initial['sessions/test/players/p'+i]={agencyId:'SIS',agentCode:'00'+i,uid:'u'+i};
  initial['sessions/test/players/absent']={agencyId:'SIS',agentCode:'099',uid:null};
  for(let i=1;i<=3;i++)initial['locations/D0'+i]={name:'Post '+i,enabled:true};
  const {h,store}=load(initial);await h.activateFlashTransmissionForAgency('test','SIS');
  const m=store.get('sessions/test/agencyMissions/M11-SIS');const secret=store.get('sessions/test/admin/flashM11_SIS');
  assert.equal(m.requiredParticipants,8);assert.equal('absent' in m.assignments,false);assert.equal('ownCodesByPlayer' in m,false);
  assert.equal(Object.keys(secret.ownCodesByPlayer).length,8);assert.equal(new Set(Object.values(secret.ownCodesByPlayer)).size,8);
  const recipients=[];
  for(const [holder,d] of Object.entries(secret.deliveriesByPlayer)){assert.notEqual(holder,d.recipientPlayerId);assert.equal(d.code,secret.ownCodesByPlayer[d.recipientPlayerId]);recipients.push(d.recipientPlayerId);}
  assert.equal(new Set(recipients).size,8);
  const before=plain(secret);await h.activateFlashTransmissionForAgency('test','SIS');assert.deepEqual(plain(store.get('sessions/test/admin/flashM11_SIS')),before);
});

// Known gaps: explicit TODOs, not claimed as passing tests or completed fixes.
// Explicit Full Cell absent-slot coverage now executes in full-cell-cases.mjs.
// Legacy sessions intentionally keep the old behavior; they are not migrated.
// Executed coverage: collective-safety-cases.mjs and tests/emulator/*.test.mjs.
// Lot 07: selected-mission routing is covered by executable handler tests.
// Executed coverage: collective-safety-cases.mjs and tests/emulator/*.test.mjs.
// Executed coverage: collective-safety-cases.mjs and tests/emulator/*.test.mjs.

registerRegistrationCases({ test, assert, load, plain });

registerTerminalRecoveryCases({ test, assert, load, plain });

registerFullCellCases({ test, assert, load, plain });

registerDepartureCases({ test, assert, load, plain });

registerFlashDepartureCases({ test, assert, load, plain });

registerContactDepartureCases({ test, assert, load, plain });

registerIntelAvailabilityCases({ test, assert, load, plain });

registerScanRoutingCases({ test, assert, load, plain });

registerLocationProofCases({ test, assert, load, plain });

registerQrProvisioningCases({ test, assert, load, plain });

registerSessionCreationCases({ test, assert, load, plain });

registerDeadDropAwardCases({ test, assert, load, plain });

registerNumbersStationAwardCases({ test, assert, load, plain });

registerSafeRouteAwardCases({ test, assert, load, plain });

registerCourseExpressAwardCases({ test, assert, load, plain });

registerIntelMissionAwardCases({ test, assert, load, plain });

registerContactMissionAwardCases({ test, assert, load, plain });

registerInfiltrationAwardCases({ test, assert, load, plain });

registerCourseDestinationCases({ test, assert, load, plain });

registerCollectedInfoCases({ test, assert, load, plain });

registerCheckmateLetterCases({ test, assert, load, plain });

registerCollectiveSafetyCases({ test, assert, load, plain });

registerClassicV3Cases({test,assert,load,plain});
