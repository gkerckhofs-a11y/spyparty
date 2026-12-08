import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../../functions/index.js',import.meta.url));
if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.GCLOUD_PROJECT!=='demo-spy-release-ci')throw new Error('Local demo emulator required; production forbidden.');
const {initializeApp,deleteApp}=require('firebase-admin/app'),{getFirestore,Timestamp,FieldValue}=require('firebase-admin/firestore');
const V3=require('./lib/classic-v3'),P=require('./lib/participation');
let app,db,backend;const sid='v3-real-transactions',root='sessions/'+sid;
before(async()=>{app=initializeApp({projectId:process.env.GCLOUD_PROJECT},'v3-integration');db=getFirestore(app);const register=(...a)=>a.at(-1),admin={initializeApp(){},firestore:Object.assign(()=>db,{Timestamp,FieldValue})};class HttpsError extends Error{constructor(code,msg){super(msg);this.code=code;}}
 const source=fs.readFileSync(new URL('../../functions/index.js',import.meta.url),'utf8');
 const resolve=n=>n==='firebase-admin'?admin:n==='firebase-functions/v2/https'?{onCall:register,HttpsError}:n==='firebase-functions/v2/firestore'?{onDocumentWritten:register,onDocumentCreated:register}:require(n);
 backend=new Function('require','exports',source+'\nreturn {endpoints:exports,MISSION,publicMissionMeta};')(resolve,{});
});
after(async()=>{await db?.terminate();if(app)await deleteApp(app);});
test('V3 Firestore: 69 owners, 68 simultaneous mission scans, no lost rewards and repeat receipt',{timeout:240000},async()=>{
 const manifest=V3.manifest({},backend.MISSION),roster=Object.fromEntries(V3.AGENCIES.map(a=>[a,[]])),batch=db.batch();
 for(let i=0;i<69;i++){const id='p'+i,agencyId=V3.AGENCIES[i%4];roster[agencyId].push(id);batch.set(db.doc(root+'/players/'+id),{uid:'u'+i,agencyId,agentCode:String(i).padStart(3,'0'),score:0,participation:P.transitionParticipation(P.createParticipation(1),'JOIN',2),missionRoute08:['M01','M03','M05'],completedMissionIds:['M01'],activeMissionIds:['M03'],missions:{M01:{status:'COMPLETE'},M03:{status:'ACTIVE'},M05:{status:'LOCKED'}}});}
 batch.set(db.doc('runtime/active'),{sessionId:sid,status:'RUNNING'});
 batch.set(db.doc(root),{sessionId:sid,status:'RUNNING',participationMode:'EXPLICIT_V1',participationSchemaVersion:1,startedAt:Timestamp.now(),totalPausedMs:0,playerCount:69,eligibleCounts:Object.fromEntries(Object.entries(roster).map(([a,ids])=>[a,ids.length])),classicV3:V3.publicManifest(manifest,backend.publicMissionMeta())});
 batch.set(db.doc(root+'/admin/scenarioV3'),{...manifest,eligibleRoster:roster});
 for(const a of V3.AGENCIES){batch.set(db.doc(root+'/scores/'+a),{agencyId:a,score:0,personalPoints:0,agencyBonus:0});for(const m of ['M02','M10','M15','M11','M12'])batch.set(db.doc(root+'/agencyMissions/'+m+'-'+a),{missionId:m,agencyId:a,status:'LOCKED',pointsAwarded:0});}
 for(let i=1;i<=10;i++)batch.set(db.doc('locations/D'+String(i).padStart(2,'0')),{enabled:true,name:'Lieu synthétique '+i});await batch.commit();
 const scan=i=>backend.endpoints.scanLocation({auth:{uid:'u'+i,token:{}},data:{sessionId:sid,playerId:'p'+i,missionId:'M03',locationId:manifest.missions.M03.locationId,operationId:'scan_concurrent_'+i}});
 await scan(0);
 const start=Date.now();const outcomes=await Promise.allSettled(Array.from({length:68},async(_,j)=>{const t=Date.now(),result=await scan(j+1);assert.equal(result.operation.missionId,'M03');return Date.now()-t;}));
 const timings=outcomes.filter(r=>r.status==='fulfilled').map(r=>r.value).sort((a,b)=>a-b);
 const summary={type:'LOCAL_FIRESTORE_REAL_TRANSACTIONS',authentication:'Distinct simulated callable auth contexts; not real phones',identities:69,concurrent:68,success:timings.length,failures:outcomes.filter(r=>r.status==='rejected').map(r=>({code:r.reason.code,message:r.reason.message})),elapsedMs:Date.now()-start,p50Ms:timings[Math.ceil(timings.length*.5)-1],p95Ms:timings[Math.ceil(timings.length*.95)-1]};
 console.log('V3_CONCURRENCY '+JSON.stringify(summary));
 assert.equal(summary.success,68,JSON.stringify(summary.failures));
 const all=await db.collection(root+'/players').get();assert.equal(all.docs.filter(d=>d.data().missions.M03.status==='COMPLETE').length,69);
 const scores=await db.collection(root+'/scores').get();assert.equal(scores.docs.reduce((sum,d)=>sum+d.data().score,0),69*manifest.missions.M03.pointsAgent);
 await scan(0);assert.equal((await db.doc(root+'/scores/SIS').get()).data().score,18*manifest.missions.M03.pointsAgent);
 const report=await backend.endpoints.classicV3Report({auth:{uid:'organizer',token:{organizer:true}},data:{sessionId:sid}});assert.equal(new Set(report.ranking.map(r=>r.adjusted)).size,1);
});
