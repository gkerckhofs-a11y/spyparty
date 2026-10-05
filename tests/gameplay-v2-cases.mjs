import { createRequire } from 'node:module';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const G = require('../functions/lib/gameplay-v2.js');
const P = require('../functions/lib/participation.js');

export function registerGameplayV2Cases({ test, assert, load, plain }) {
  const projectId = 'demo-spy-v2', sid = 'V2', root = 'sessions/V2', agent = 'SIS-1';
  const org = { uid: 'org', token: { organizer: true } };
  const active = () => P.transitionParticipation(P.createParticipation(1), 'JOIN', 2);
  function prepared() {
    const data = {};
    for (const agencyId of ['SIS','CIA','KGB','SDECE']) {
      data['agencies/'+agencyId] = { name: agencyId, approachPhrase: 'Le café '+agencyId+' a encore refroidi ce matin.', confirmationPhrase: 'Seulement dans le bureau '+agencyId+' du deuxième étage.' };
      for (let i=1;i<=30;i++) {
        const id = agencyId+'-'+i;
        data['agents/'+id] = {agencyId, agentCode:agencyId==='SIS'?String(i).padStart(3,'0'):id, qrToken:'TestToken-'+id, sortOrder:i, enabled:true};
        data['intelPool/'+id] = {preferredAgency:agencyId, intelValue:'INTEL-'+id, sortOrder:i, enabled:true};
      }
    }
    for (let i=1;i<=10;i++) data['locations/D'+String(i).padStart(2,'0')] = { name:i===4?'Valise diplomatique':'Lieu '+i, enabled:true };
    const h=load(data);h.context.process.env.FIREBASE_CONFIG=JSON.stringify({projectId});h.stub('refreshMissionConfig',async()=>{});h.stub('sessionIdNow',()=>sid);
    h.stub('ensurePersonalTimedMissionStarted',async()=>{});
    h.game=vm.runInContext('gameplayV2',h.context);
    h.createRequest=()=>({auth:org,data:{playerCount:12,randomMissionCount:9,participationMode:'EXPLICIT_V1',participantCapacity:120,
      gameplayV2:{version:2,phrasePenalty:50,phraseTolerance:90},newSessionRequest:{id:'NS1_'+'12'.repeat(16),mode:'EXPLICIT',projectId,expectedSessionId:null,confirm:true,experimentalAcknowledged:true}}});
    h.auth=(id=agent)=>({uid:'phone-'+id,token:{}});
    h.req=(extra={},id=agent)=>({auth:h.auth(id),data:{sessionId:sid,playerId:id,...extra}});
    h.join=async(id=agent)=>h.context.exports.claimAgent({auth:h.auth(id),data:{token:'TestToken-'+id}});
    h.status=(id=agent)=>h.context.exports.getGameplayV2Status(h.req({},id));
    h.markActive=id=>Object.assign(h.store.get(root+'/players/'+id),{uid:'phone-'+id,participation:active()});
    h.close=id=>{const p=h.store.get(root+'/players/'+id);p.completedMissionIds=[...h.h.PERSONAL_MISSION_IDS];p.activeMissionIds=[];
      p.missions=Object.fromEntries(h.h.PERSONAL_MISSION_IDS.map(m=>[m,{...(p.missions[m]||{}),status:'COMPLETE'}]));};
    h.password=()=>{const l=h.store.get(root+'/privateGame/letters').entries;return [...h.store].filter(([key,p])=>key.startsWith(root+'/players/')&&!key.slice((root+'/players/').length).includes('/')&&p.agencyId==='SIS'&&p.participation?.status==='ACTIVE')
      .map(([key])=>l[key.split('/').at(-1)]).sort((a,b)=>a.position-b.position).map(e=>e.letter).join('');};
    h.final=(password=h.password(),revision=h.store.get(root).registrationRevision)=>h.context.exports.submitCheckmate(h.req({password,rosterRevision:revision}));
    h.collect=(phrase,targetAgencyId='CIA')=>h.context.exports.submitCollectedInfo(h.req({phrase,targetAgencyId}));
    return h;
  }
  async function started() {
    const h=prepared();await h.context.exports.createSession(h.createRequest());
    h.markActive(agent);h.markActive('SIS-2');h.markActive('CIA-1');
    h.store.get(root).status='RUNNING';h.store.get(root).startedAt=vm.runInContext('Timestamp.fromMillis(900000)',h.context);
    h.store.get('runtime/active').status='RUNNING';h.context.__now=1000000;vm.runInContext('Date.now=()=>__now;',h.context);
    Object.assign(h.store.get(root+'/scores/CIA'),{score:130,personalPoints:100,agencyBonus:30});
    h.store.get(root+'/agencyMissions/M11-SIS').status='COMPLETE';h.writes.length=0;return h;
  }
  test('Gameplay V2 creation: new rules, two named distinct targets and private letters/config commit together',async()=>{
    const h=prepared(),r=await h.context.exports.createSession(h.createRequest());assert.equal(r.sessionId,sid);assert.equal(h.store.get(root).gameplayRules.version,2);
    const cfg=h.store.get(root+'/privateGame/config');assert.equal(cfg.coursePool.length,10);
    for(const [path,p]of h.store)if(path.startsWith(root+'/players/')&&!path.slice((root+'/players/').length).includes('/')){
      assert.ok(G.validAssignment(p.courseAssignment,p.agentKey));assert.deepEqual(plain(p.courseAssignment),G.assignment(cfg,p.agentKey));assert.equal(p.finalLetter,undefined);
    }
    assert.equal(Object.keys(h.store.get(root+'/privateGame/letters').entries).length,12);
    assert.ok(!JSON.stringify(r).includes(cfg.seed));assert.ok(!JSON.stringify(h.store.get(root)).includes('Le café'));
    const before=plain(h.store.get(root+'/privateGame/letters'));h.writes.length=0;await h.context.exports.createSession(h.createRequest());assert.equal(h.writes.length,0);assert.deepEqual(plain(h.store.get(root+'/privateGame/letters')),before);
  });
  test('Gameplay V2 creation: fewer than two named live places and invalid settings refuse creation without writes',async()=>{
    for(const kind of ['places','penalty','tolerance','legacy']){
      const h=prepared(),r=h.createRequest();if(kind==='places')for(let i=2;i<=10;i++)h.store.delete('locations/D'+String(i).padStart(2,'0'));
      if(kind==='penalty')r.data.gameplayV2.phrasePenalty=-1;if(kind==='tolerance')r.data.gameplayV2.phraseTolerance=20;if(kind==='legacy'){delete r.data.participationMode;r.data.newSessionRequest.mode='LEGACY';delete r.data.participantCapacity;}
      await assert.rejects(h.context.exports.createSession(r));assert.equal(h.writes.length,0);
    }
  });
  test('Gameplay V2 admission: late unprepared card gets its own pair and position atomically, re-scan keeps both',async()=>{
    const h=await started();await h.join('SIS-8');const p=h.store.get(root+'/players/SIS-8'),l=h.store.get(root+'/privateGame/letters').entries['SIS-8'];
    assert.ok(G.validAssignment(p.courseAssignment,'SIS-8'));assert.equal(l.position,4);assert.equal(p.participation.status,'ACTIVE');
    const before=plain(p.courseAssignment);await h.join('SIS-8');assert.deepEqual(plain(h.store.get(root+'/players/SIS-8').courseAssignment),before);assert.deepEqual(plain(h.store.get(root+'/privateGame/letters').entries['SIS-8']),plain(l));
  });
  test('Gameplay V2 race: any other location cannot count, the two assigned targets do, without resetting time',async()=>{
    const h=await started(),p=h.store.get(root+'/players/'+agent),targets=p.courseAssignment.targets.map(t=>t.id),wrong=h.store.get(root+'/privateGame/config').coursePool.find(l=>!targets.includes(l.id)).id;
    p.missionRoute08=['M01','M13'];p.completedMissionIds=['M01'];p.activeMissionIds=['M13'];p.missions.M01.status='COMPLETE';Object.assign(p.missions.M13,{status:'ACTIVE',scannedLocations:[],startedGameElapsedMs:0,startedAt:vm.runInContext('Timestamp.fromMillis(900000)',h.context),durationMinutes:5});
    const scan=loc=>h.context.exports.scanLocation(h.req({missionId:'M13',locationId:loc}));
    await scan(wrong);assert.equal(h.store.get(root+'/players/'+agent).missions.M13.scannedLocations.length,0);
    await scan(targets[1]);await scan(targets[1]);assert.equal(h.store.get(root+'/players/'+agent).missions.M13.scannedLocations.length,1);
    await scan(targets[0]);assert.equal(h.store.get(root+'/players/'+agent).missions.M13.status,'COMPLETE');assert.equal(h.store.get(root+'/players/'+agent).missions.M13.startedGameElapsedMs,0);
    assert.deepEqual([...h.store.get(root+'/personalAwards/M13-'+agent).allowedLocations].sort(),[...targets].sort());
  });
  test('Gameplay V2 phrase: exact, accented and typo-tolerant complete phrases match but substrings or vague phrases do not',()=>{
    const expected='Le café CIA a encore refroidi ce matin.';
    assert.equal(G.similarity('le cafe cia a encore refroidi ce matin',expected),1);
    assert.ok(G.similarity('Le café CIA a encore refrodi ce matin',expected)>=.9);
    assert.ok(G.similarity('café cia',expected)<.9);assert.equal(G.similarity('',expected),0);
  });
  test('Gameplay V2 info: successful disclosure deducts only from target, never transfers, and repeated disclosure pays no second penalty',async()=>{
    const h=await started(),phrase=h.store.get(root+'/privateGame/config').protocols.CIA.approachPhrase;
    const own=plain(h.store.get(root+'/scores/SIS'));let r=await h.collect(phrase);assert.equal(r.status,'SUCCESS');assert.equal(r.deducted,50);assert.equal(h.store.get(root+'/scores/CIA').score,80);
    assert.deepEqual(plain(h.store.get(root+'/scores/SIS')),own);assert.equal(h.store.get(root+'/scores/CIA').personalPoints,100);assert.equal(h.store.get(root+'/scores/CIA').protocolPenalties,50);
    h.store.get(root+'/protocolAttempts/'+agent).atMs-=20000;h.writes.length=0;r=await h.collect(phrase);assert.equal(r.status,'ALREADY_REPORTED');assert.equal(h.writes.length,0);
    const output=h.writes.filter(w=>w.path.includes('events'));assert.ok(!JSON.stringify(output).includes(phrase));
  });
  test('Gameplay V2 info: wrong phrase and cooldown cannot change scores; own agency cannot be attacked',async()=>{
    const h=await started();const before=plain(h.store.get(root+'/scores/CIA'));assert.equal((await h.collect('Une autre phrase complète inconnue')).status,'FAIL');
    await assert.rejects(h.collect('Une deuxième phrase complète'),e=>e.code==='resource-exhausted');assert.deepEqual(plain(h.store.get(root+'/scores/CIA')),before);
    await assert.rejects(h.collect('Une phrase de ma propre agence','SIS'));assert.equal(h.store.get(root+'/scores/SIS').score,0);
  });
  test('Gameplay V2 info: floor at zero and no-score response preserve configured score components',async()=>{
    const h=await started();h.store.get(root+'/scores/CIA').score=12;const phrase=h.store.get(root+'/privateGame/config').protocols.CIA.confirmationPhrase;
    const r=await h.collect(phrase);assert.equal(r.deducted,12);assert.equal(h.store.get(root+'/scores/CIA').score,0);
    h.store.get(root+'/protocolAttempts/'+agent).atMs-=20000;const other=h.store.get(root+'/privateGame/config').protocols.CIA.approachPhrase;
    assert.equal((await h.collect(other)).status,'NO_POINTS');assert.equal(h.store.has(root+'/protocolCompromises/CIA-approachPhrase'),false);
  });
  test('Gameplay V2 finale: unfinished player receives no letter, completed player receives only their own letter and one notification',async()=>{
    const h=await started();let r=await h.status();assert.equal(r.final.myLetter,null);assert.equal(r.final.ready,false);
    h.close(agent);r=await h.status();const own=h.store.get(root+'/privateGame/letters').entries[agent];assert.deepEqual(plain(r.final.myLetter),{letter:own.letter,position:own.position});assert.equal(r.final.deliveredCount,1);
    await h.game.syncLetters(sid,'SIS');const notePath=root+'/players/'+agent+'/notifications/M12_LETTER';assert.ok(h.store.has(notePath));h.store.get(notePath).read=true;h.writes.length=0;await h.game.syncLetters(sid,'SIS');assert.equal(h.writes.length,0);assert.equal(h.store.get(notePath).read,true);
    assert.equal(h.store.has(root+'/players/SIS-2/notifications/M12_LETTER'),false);
  });
  test('Gameplay V2 finale: old four-answer Checkmate cannot bypass letters; previous collectives and all active dossiers are required',async()=>{
    const h=await started();await assert.rejects(h.context.exports.submitCheckmate(h.req({target:'CARSON',location:'BERLIN',time:'22:50',code:'ORPHEUS'})));
    h.close(agent);await assert.rejects(h.final());h.close('SIS-2');h.store.get(root+'/agencyMissions/M11-SIS').status='ACTIVE';await assert.rejects(h.final());
    assert.equal(h.store.has(root+'/finalAwards/SIS'),false);assert.equal(h.store.get(root+'/scores/SIS').score,0);
  });
  test('Gameplay V2 finale: letters assemble to a single bonus, retries never repeat the reward and the password is not logged',async()=>{
    const h=await started();h.close(agent);h.close('SIS-2');const state=await h.status(),password=h.password();assert.equal(state.final.ready,true);
    const result=await h.final(password);assert.equal(result.status,'SUCCESS');assert.equal(h.store.get(root+'/scores/SIS').score,300);assert.equal(h.store.get(root+'/agencyMissions/M12-SIS').status,'COMPLETE');
    const receipt=h.store.get(root+'/finalAwards/SIS');assert.equal(receipt.password,undefined);assert.equal(receipt.letters,undefined);h.writes.length=0;
    assert.equal((await h.final(password)).alreadyComplete,true);assert.equal(h.writes.length,0);assert.equal((await h.status()).final.complete,true);
  });
  test('Gameplay V2 finale: departures and late arrivals adjust required positions without changing delivered letters',async()=>{
    const h=await started();h.close(agent);h.close('SIS-2');const before=plain(h.store.get(root+'/privateGame/letters').entries),oldRevision=h.store.get(root).registrationRevision;
    h.store.get(root+'/players/SIS-2').participation=P.transitionParticipation(h.store.get(root+'/players/SIS-2').participation,'LEAVE',3);h.store.get(root).registrationRevision++;
    await assert.rejects(h.final(h.password(),oldRevision));let r=await h.status();assert.deepEqual(plain(r.final.positions),[1]);assert.equal(r.final.ready,true);
    await h.join('SIS-8');r=await h.status();assert.equal(r.final.ready,false);assert.deepEqual(plain(r.final.positions),[1,4]);h.close('SIS-8');
    assert.deepEqual(plain(h.store.get(root+'/privateGame/letters').entries[agent]),before[agent]);assert.equal((await h.final()).status,'SUCCESS');
  });
  test('Gameplay V2: paused, closed, stale-terminal or inactive participants cannot disclose protocols or submit final passwords',async()=>{
    for(const kind of ['PAUSED','FINISHED','owner','LEFT']){const h=await started();h.close(agent);h.close('SIS-2');
      if(['PAUSED','FINISHED'].includes(kind))h.store.get(root).status=kind;if(kind==='owner')h.store.get(root+'/players/'+agent).uid='other-phone';
      if(kind==='LEFT')h.store.get(root+'/players/'+agent).participation=P.transitionParticipation(active(),'LEAVE',3);
      h.writes.length=0;await assert.rejects(h.collect('Le café CIA a encore refroidi ce matin.'));await assert.rejects(h.final());assert.equal(h.writes.length,0);}
  });
  test('Gameplay V2: transaction abort does not apply a partial penalty or bonus; all reads precede writes',async()=>{
    for(const type of ['penalty','final']){const h=await started();h.close(agent);h.close('SIS-2');const before=plain([...h.store]),run=h.db.runTransaction;
      h.db.runTransaction=fn=>run(async tx=>{let wrote=false,count=0;const wrap={...tx,get:r=>{assert.equal(wrote,false);return tx.get(r);}};
        for(const method of ['set','update'])wrap[method]=(...args)=>{wrote=true;if(++count===2)throw new Error('ABORT');return tx[method](...args);};return fn(wrap);});
      await assert.rejects(type==='penalty'?h.collect('Le café CIA a encore refroidi ce matin.'):h.final());assert.deepEqual(plain([...h.store]),before);assert.equal(h.writes.length,0);}
  });
  test('Gameplay V2 compatibility: old requests keep old session rules; no new private config or assigned targets are invented',async()=>{
    const h=prepared(),r=h.createRequest();delete r.data.gameplayV2;await h.context.exports.createSession(r);
    assert.equal(h.store.get(root).gameplayRules,undefined);assert.equal(h.store.has(root+'/privateGame/config'),false);assert.equal(h.store.get(root+'/players/'+agent).courseAssignment,undefined);
  });
}
