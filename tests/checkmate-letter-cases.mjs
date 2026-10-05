import { createRequire } from 'node:module';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const G = require('../functions/lib/checkmate-letters.js');
const P = require('../functions/lib/participation.js');
const Totals = require('../functions/lib/score-totals.js');

export function registerCheckmateLetterCases({ test, assert, load, plain }) {
  const projectId='demo-spy-letters', sid='LETTERS', root='sessions/'+sid, agent='SIS-1';
  const org={uid:'org',token:{organizer:true}};
  const active=()=>P.transitionParticipation(P.createParticipation(1),'JOIN',2);
  function prepared() {
    const data={};
    for(const agencyId of ['SIS','CIA','KGB','SDECE']) {
      data['agencies/'+agencyId]={name:agencyId,approachPhrase:'Le cafe '+agencyId+' a encore refroidi ce matin.',confirmationPhrase:'Seulement dans le bureau '+agencyId+' du deuxieme etage.'};
      for(let i=1;i<=30;i++) {const id=agencyId+'-'+i;
        data['agents/'+id]={agencyId,agentCode:agencyId==='SIS'?String(i).padStart(3,'0'):id,qrToken:'TestToken-'+id,sortOrder:i,enabled:true};
        data['intelPool/'+id]={preferredAgency:agencyId,intelValue:'INTEL-'+id,sortOrder:i,enabled:true};}
    }
    for(let i=1;i<=10;i++)data['locations/D'+String(i).padStart(2,'0')]={name:'Lieu '+i,enabled:true};
    const h=load(data);h.context.process.env.FIREBASE_CONFIG=JSON.stringify({projectId});h.stub('refreshMissionConfig',async()=>{});h.stub('sessionIdNow',()=>sid);
    h.stub('ensurePersonalTimedMissionStarted',async()=>{});h.game=vm.runInContext('checkmateLetters',h.context);
    h.createRequest=(policy='TREATED')=>({auth:org,data:{playerCount:12,randomMissionCount:9,participationMode:'EXPLICIT_V1',participantCapacity:120,
      courseExpressMode:'ASSIGNED_PAIR_V1',checkmateLetters:{version:1,completionPolicy:policy},
      newSessionRequest:{id:'NS1_'+'13'.repeat(16),mode:'EXPLICIT',projectId,expectedSessionId:null,confirm:true,experimentalAcknowledged:true}}});
    h.auth=(id=agent)=>({uid:'phone-'+id,token:{}});
    h.req=(extra={},id=agent)=>({auth:h.auth(id),data:{sessionId:sid,playerId:id,...extra}});
    h.join=async(id=agent)=>h.context.exports.claimAgent({auth:h.auth(id),data:{token:'TestToken-'+id}});
    h.status=(id=agent)=>h.context.exports.getCheckmateLettersStatus(h.req({},id));
    h.markActive=id=>Object.assign(h.store.get(root+'/players/'+id),{uid:'phone-'+id,participation:active()});
    h.close=id=>{const p=h.store.get(root+'/players/'+id);p.completedMissionIds=[...h.h.PERSONAL_MISSION_IDS];p.activeMissionIds=[];
      p.missions=Object.fromEntries(h.h.PERSONAL_MISSION_IDS.map(m=>[m,{...(p.missions[m]||{}),status:'COMPLETE'}]));};
    h.password=()=>{const entries=h.store.get(root+'/admin/checkmateLetters').entries;return [...h.store].filter(([key,p])=>key.startsWith(root+'/players/')&&!key.slice((root+'/players/').length).includes('/')&&p.agencyId==='SIS'&&p.participation?.status==='ACTIVE')
      .map(([key])=>entries[key.split('/').at(-1)]).sort((a,b)=>a.position-b.position).map(e=>e.letter).join('');};
    h.final=(password=h.password(),revision=h.store.get(root).registrationRevision)=>h.context.exports.submitCheckmate(h.req({password,rosterRevision:revision}));
    return h;
  }
  async function started(policy='TREATED') {
    const h=prepared();await h.context.exports.createSession(h.createRequest(policy));
    h.markActive(agent);h.markActive('SIS-2');h.markActive('CIA-1');
    h.store.get(root).status='RUNNING';h.store.get(root).startedAt=vm.runInContext('Timestamp.fromMillis(900000)',h.context);
    h.store.get('runtime/active').status='RUNNING';h.context.__now=1000000;vm.runInContext('Date.now=()=>__now;',h.context);
    h.store.get(root+'/agencyMissions/M11-SIS').status='COMPLETE';h.writes.length=0;return h;
  }
  test('Checkmate letters: creation keeps private references apart from the public rule and existing Course Express',async()=>{
    const h=prepared(),r=await h.context.exports.createSession(h.createRequest());
    assert.equal(h.store.get(root).checkmateLetters.completionPolicy,'TREATED');assert.equal(h.store.get(root).courseExpressMode,'ASSIGNED_PAIR_V1');
    assert.deepEqual(plain(r.creation.checkmateLetters),{version:1,completionPolicy:'TREATED'});
    const c=h.store.get(root+'/admin/checkmateConfig'),registry=h.store.get(root+'/admin/checkmateLetters');
    assert.equal(c.points,300);assert.ok(c.personalMissionIds.includes('M01'));assert.equal(Object.keys(registry.entries).length,12);
    assert.ok(!JSON.stringify(r).includes(c.seed));assert.ok(!JSON.stringify(h.store.get(root)).includes(c.seed));
    for(const [path,p]of h.store)if(path.startsWith(root+'/players/')&&!path.slice((root+'/players/').length).includes('/'))assert.equal(p.finalLetter,undefined);
    h.writes.length=0;await h.context.exports.createSession(h.createRequest());assert.equal(h.writes.length,0);
    assert.deepEqual(plain(h.store.get(root+'/admin/checkmateLetters')),plain(registry));
  });
  test('Checkmate letters: policy is explicit, participates in idempotency, and old creation stays historical',async()=>{
    assert.throws(()=>G.settings({version:1}));assert.throws(()=>G.settings({version:1,completionPolicy:'GUESS'}));
    for(const mutate of [r=>delete r.data.checkmateLetters.completionPolicy,r=>{r.data.checkmateLetters.extra=true;},r=>{r.data.newSessionRequest.mode='LEGACY';}]){
      const h=prepared(),r=h.createRequest();mutate(r);await assert.rejects(h.context.exports.createSession(r));assert.equal(h.writes.length,0);}
    const h=prepared();await h.context.exports.createSession(h.createRequest());h.writes.length=0;
    await assert.rejects(h.context.exports.createSession(h.createRequest('SUCCESS_ONLY')));assert.equal(h.writes.length,0);
    const old=prepared(),r=old.createRequest();delete r.data.checkmateLetters;await old.context.exports.createSession(r);
    assert.equal(old.store.get(root).checkmateLetters,undefined);assert.equal(old.store.has(root+'/admin/checkmateConfig'),false);
  });
  test('Checkmate letters: late unprepared admission gets a stable new position, rescans never reroll',async()=>{
    const h=await started();await h.join('SIS-8');const original=plain(h.store.get(root+'/admin/checkmateLetters').entries['SIS-8']);
    assert.equal(original.position,4);assert.equal(h.store.get(root+'/players/SIS-8').participation.status,'ACTIVE');
    await h.join('SIS-8');assert.deepEqual(plain(h.store.get(root+'/admin/checkmateLetters').entries['SIS-8']),original);
    assert.equal(h.store.get(root+'/players/SIS-8').finalLetter,undefined);
  });
  test('Checkmate letters: unopened dossier receives no letter; completed dossier receives only its own and one notification',async()=>{
    const h=await started();let r=await h.status();assert.equal(r.final.myLetter,null);assert.equal(r.final.ready,false);
    h.close(agent);r=await h.status();const own=h.store.get(root+'/admin/checkmateLetters').entries[agent];
    assert.deepEqual(plain(r.final.myLetter),{letter:own.letter,position:own.position});assert.equal(r.final.deliveredCount,1);
    assert.equal(r.final.letters,undefined);assert.equal(r.final.entries,undefined);
    await h.game.syncLetters(sid,'SIS');const path=root+'/players/'+agent+'/notifications/M12_LETTER';assert.ok(h.store.has(path));
    h.store.get(path).read=true;h.writes.length=0;await h.game.syncLetters(sid,'SIS');assert.equal(h.writes.length,0);assert.equal(h.store.get(path).read,true);
    assert.equal(h.store.has(root+'/players/SIS-2/notifications/M12_LETTER'),false);
  });
  test('Checkmate letters: frozen TREATED policy admits failed/abandoned tasks but never bypasses Family Reunion',async()=>{
    const h=await started();h.close(agent);const p=h.store.get(root+'/players/'+agent);p.missions.M13.status='FAILED';p.missions.M03.status='ABANDONED';
    assert.ok((await h.status()).final.myLetter);p.missions.M01.status='FAILED';assert.equal((await h.status()).final.myLetter,null);
    p.missions.M01.status='COMPLETE';delete p.missions.M13;h.h.MISSION.M13.enabled=false;assert.equal((await h.status()).final.myLetter,null);
    const strict=await started('SUCCESS_ONLY');strict.close(agent);strict.store.get(root+'/players/'+agent).missions.M13.status='FAILED';
    assert.equal((await strict.status()).final.myLetter,null);
  });
  test('Checkmate letters: old four-answer input cannot bypass letters, all active dossiers and M11 are required',async()=>{
    const h=await started();await assert.rejects(h.context.exports.submitCheckmate(h.req({target:'CARSON',location:'BERLIN',time:'22:50',code:'ORPHEUS'})));
    h.close(agent);await assert.rejects(h.final());h.close('SIS-2');h.store.get(root+'/agencyMissions/M11-SIS').status='ACTIVE';await assert.rejects(h.final());
    assert.equal(h.store.has(root+'/checkmateAwards/SIS'),false);assert.equal(h.store.get(root+'/scores/SIS').score,0);
  });
  test('Checkmate letters: success pays once, preserves personal dossiers, and stores neither password nor letters in its receipt',async()=>{
    const h=await started();h.close(agent);h.close('SIS-2');const dossier=plain(h.store.get(root+'/players/'+agent));
    assert.equal((await h.status()).final.ready,true);const r=await h.final();assert.equal(r.status,'SUCCESS');assert.equal(h.store.get(root+'/scores/SIS').score,300);
    const receipt=h.store.get(root+'/checkmateAwards/SIS');assert.equal(receipt.password,undefined);assert.equal(receipt.letters,undefined);
    assert.deepEqual(plain(h.store.get(root+'/players/'+agent)),dossier);h.writes.length=0;assert.equal((await h.final()).alreadyComplete,true);assert.equal(h.writes.length,0);
    assert.equal((await h.status()).final.complete,true);
  });
  test('Checkmate letters: negative net bonus after an information penalty or theft remains valid when the final is rewarded',async()=>{
    const h=await started();h.close(agent);h.close('SIS-2');Object.assign(h.store.get(root+'/scores/SIS'),{score:10,personalPoints:500,agencyBonus:-490});
    assert.equal((await h.final()).status,'SUCCESS');const score=h.store.get(root+'/scores/SIS');assert.equal(score.score,310);assert.equal(score.agencyBonus,-190);assert.equal(score.personalPoints,500);Totals.assertScore(score,'SIS');
  });
  test('Checkmate letters: departures skip missing positions, late arrivals add a new requirement without changing earlier letters',async()=>{
    const h=await started();h.close(agent);h.close('SIS-2');const previous=plain(h.store.get(root+'/admin/checkmateLetters').entries),revision=h.store.get(root).registrationRevision;
    h.store.get(root+'/players/SIS-2').participation=P.transitionParticipation(active(),'LEAVE',3);h.store.get(root).registrationRevision++;
    await assert.rejects(h.final(h.password(),revision));let r=await h.status();assert.deepEqual(plain(r.final.positions),[1]);assert.equal(r.final.ready,true);
    await h.join('SIS-8');r=await h.status();assert.equal(r.final.ready,false);assert.deepEqual(plain(r.final.positions),[1,4]);h.close('SIS-8');
    assert.deepEqual(plain(h.store.get(root+'/admin/checkmateLetters').entries[agent]),previous[agent]);assert.equal((await h.final()).status,'SUCCESS');
    await h.join('SIS-9');assert.equal((await h.status()).final.complete,true);h.writes.length=0;assert.equal((await h.final()).alreadyComplete,true);assert.equal(h.writes.length,0);
  });
  test('Checkmate letters: wrong password gives no hint or reward and the agency retry delay applies to all colleagues',async()=>{
    const h=await started();h.close(agent);h.close('SIS-2');const expected=h.password();const wrong=(expected[0]==='A'?'B':'A')+expected.slice(1);
    const r=await h.final(wrong);assert.equal(r.status,'FAIL');assert.equal(h.store.get(root+'/scores/SIS').score,0);
    assert.equal(r.expected,undefined);assert.equal(r.similarity,undefined);await assert.rejects(h.final(),e=>e.code==='resource-exhausted');
    h.context.__now+=3000;assert.equal((await h.final()).status,'SUCCESS');
  });
  test('Checkmate letters: pause, finished, runtime mismatch, stale owner and departed player reject transmission without writes',async()=>{
    for(const kind of ['PAUSED','FINISHED','runtime','owner','LEFT']){const h=await started();h.close(agent);h.close('SIS-2');
      if(['PAUSED','FINISHED'].includes(kind)){h.store.get(root).status=kind;h.store.get('runtime/active').status=kind;}
      if(kind==='runtime')h.store.get('runtime/active').status='PAUSED';if(kind==='owner')h.store.get(root+'/players/'+agent).uid='other-phone';
      if(kind==='LEFT')h.store.get(root+'/players/'+agent).participation=P.transitionParticipation(active(),'LEAVE',3);
      h.writes.length=0;await assert.rejects(h.final());assert.equal(h.writes.length,0);}
  });
  test('Checkmate letters: private registry, score and prior-receipt inconsistencies refuse a bonus instead of rebuilding data',async()=>{
    for(const mutate of [h=>h.store.delete(root+'/admin/checkmateLetters'),h=>{h.store.get(root+'/admin/checkmateLetters').entries[agent].agencyId='CIA';},
      h=>{h.store.get(root+'/scores/SIS').score=10;},h=>{h.store.get(root+'/agencyMissions/M12-SIS').status='COMPLETE';},
      h=>{h.store.set(root+'/events/CHECKMATE_LETTERS__SIS',{type:'CHECKMATE_SUBMISSION'});}]){
      const h=await started();h.close(agent);h.close('SIS-2');const password=h.password();mutate(h);h.writes.length=0;await assert.rejects(h.final(password));assert.equal(h.writes.length,0);}
  });
  test('Checkmate letters: all reads precede writes and an interrupted commit rolls back mission receipt score and event together',async()=>{
    const h=await started();h.close(agent);h.close('SIS-2');const before=plain([...h.store]),run=h.db.runTransaction;
    h.db.runTransaction=fn=>run(async tx=>{let wrote=false,count=0;const wrap={...tx,get:r=>{assert.equal(wrote,false);return tx.get(r);}};
      for(const method of ['set','update'])wrap[method]=(...args)=>{wrote=true;if(++count===3)throw new Error('ABORT');return tx[method](...args);};return fn(wrap);});
    await assert.rejects(h.final());assert.equal(h.writes.length,0);assert.deepEqual(plain([...h.store]),before);
  });
  test('Checkmate letters: transaction retry rechecks membership and does not pay against an obsolete roster',async()=>{
    const h=await started();h.close(agent);h.close('SIS-2');const run=h.db.runTransaction;let first=true;
    h.db.runTransaction=async fn=>{if(first){first=false;await fn({get:r=>r.get(),set(){},update(){}});h.store.get(root).registrationRevision++;}return run(fn);};
    await assert.rejects(h.final());assert.equal(h.writes.length,0);assert.equal(h.store.get(root+'/scores/SIS').score,0);
  });
}
