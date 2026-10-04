import { createRequire } from 'node:module';
const require=createRequire(import.meta.url),P=require('../functions/lib/participation.js');
export function registerInfiltrationAwardCases({test,assert,load,plain}){
 const sid='infil-v2',root='sessions/'+sid,pp=id=>root+'/players/'+id;
 function fixture(){const part=()=>P.transitionParticipation(P.createParticipation(1),'JOIN',2);const data={
  'runtime/active':{sessionId:sid,status:'RUNNING'},[root]:{status:'RUNNING',fieldRulesVersion:'FIELD_V2',participationMode:'EXPLICIT_V1',participationSchemaVersion:1},
  [root+'/scores/SIS']:{score:100,personalPoints:60,agencyBonus:40},[root+'/scores/CIA']:{score:90,personalPoints:60,agencyBonus:30},
  'agents/target':{qrToken:'AbCdCaseSensitiveTarget',enabled:true}};
  for(const [id,agencyId] of [['source','SIS'],['peer','SIS'],['target','CIA']])data[pp(id)]={uid:'u'+id,agentKey:id,agencyId,agentCode:id==='source'?'007':id,participation:part(),score:10,acquiredIntel:[{id:'KEEP',value:'retained'}],
    recognitionProtocol:{approachPhrase:'Phrase de test',confirmationPhrase:'Réponse de test',gesture:'Geste de test'},
    missionRoute08:['M01','M14','M03'],missions:{M01:{status:'COMPLETE'},M14:{status:'ACTIVE'}},completedMissionIds:['M01'],activeMissionIds:['M14']};
  const h=load(data);h.stub('refreshMissionConfig',async()=>{});h.stub('ensurePersonalTimedMissionStarted',async()=>{});
  h.req=(token='AbCdCaseSensitiveTarget')=>({auth:{uid:'usource',token:{}},data:{sessionId:sid,playerId:'source',targetToken:token}});
  h.submit=token=>h.context.exports.submitInfiltration(h.req(token));return h;
 }
 test('Infiltration V2: personal reward weighted, transfer zero-sum, victim earned bonus not negative',async()=>{
  const h=fixture(),r=await h.submit();assert.equal(r.status,'SUCCESS');assert.equal(r.stolenPoints,80);
  assert.equal(h.store.get(pp('source')).score,40);assert.equal(h.store.get(root+'/scores/SIS').score,330);assert.equal(h.store.get(root+'/scores/SIS').personalPoints,210);
  assert.equal(h.store.get(root+'/scores/CIA').score,10);assert.equal(h.store.get(root+'/scores/CIA').agencyBonus,30);assert.equal(h.store.get(root+'/scores/CIA').infiltrationLosses,80);
  assert.equal(h.store.get(root+'/personalAwards/M14-source').agencyPoints,150);assert.equal(h.store.get(pp('source')).acquiredIntel.length,2);
 });
 test('Infiltration V2: repeated submission reuses its receipt and secret without new transfer',async()=>{
  const h=fixture();const first=await h.submit(),receipt=plain(h.store.get(root+'/personalAwards/M14-source'));h.writes.length=0;const second=await h.submit();
  assert.equal(second.alreadyComplete,true);assert.equal(second.intelReward.value,first.intelReward.value);assert.equal(h.writes.length,0);assert.deepEqual(plain(h.store.get(root+'/personalAwards/M14-source')),receipt);
 });
 test('Infiltration V2: depleted victim loses only available score and Checkmate bonus bucket stays usable',async()=>{
  const h=fixture();h.store.get(root+'/scores/CIA').score=12;const r=await h.submit();assert.equal(r.stolenPoints,12);assert.equal(h.store.get(root+'/scores/CIA').score,0);assert.equal(h.store.get(root+'/scores/CIA').agencyBonus,30);
 });
 test('Infiltration V2: token case, ownership, own agency and departed target are protected',async()=>{
  const h=fixture();await assert.rejects(h.submit('ABCDCASESENSITIVETARGET'));const req=h.req();req.auth.uid='stranger';await assert.rejects(h.context.exports.submitInfiltration(req));
  h.store.get(pp('target')).agencyId='SIS';await assert.rejects(h.submit());h.store.get(pp('target')).agencyId='CIA';h.store.get(pp('target')).participation=P.transitionParticipation(h.store.get(pp('target')).participation,'LEAVE',3);
  await assert.rejects(h.submit());assert.equal(h.writes.length,0);
 });
 test('Infiltration V2: second teammate cannot compromise the same identity twice',async()=>{
  const h=fixture();await h.submit();h.writes.length=0;const req=h.req();req.auth.uid='upeer';req.data.playerId='peer';await assert.rejects(h.context.exports.submitInfiltration(req),e=>e.code==='already-exists');assert.equal(h.writes.length,0);
 });
 test('Infiltration V2: paused session or fabricated helper progress cannot award',async()=>{
  const h=fixture();await assert.rejects(h.h.completePersonalMission(sid,'source','M14',{},null,{uid:'usource'}));h.store.get(root).status='PAUSED';await assert.rejects(h.submit());assert.equal(h.writes.length,0);
 });
 test('Infiltration V2: abort discards source gain, target loss, intel and completion together',async()=>{
  const h=fixture(),before=plain([...h.store]),run=h.db.runTransaction;h.db.runTransaction=fn=>run(async tx=>{let wrote=false,n=0;const wrap={...tx,get:r=>{assert.equal(wrote,false);return tx.get(r);}};
   for(const method of ['set','update'])wrap[method]=(...args)=>{wrote=true;if(++n===3)throw new Error('ABORT');return tx[method](...args);};return fn(wrap);});await assert.rejects(h.submit());assert.deepEqual(plain([...h.store]),before);
 });
}
