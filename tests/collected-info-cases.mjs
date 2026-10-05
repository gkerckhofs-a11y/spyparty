import { createRequire } from 'node:module';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const P = require('../functions/lib/participation.js');
const Info = require('../functions/lib/collected-info.js');
const Totals = require('../functions/lib/score-totals.js');

export function registerCollectedInfoCases({ test, assert, load, plain }) {
  const root='sessions/info-test', agencies=['SIS','CIA','KGB','SDECE'];
  const phrases={
    SIS:{approachPhrase:'Mon parapluie préfère les jours de soleil.',confirmationPhrase:'Le facteur confond toujours jeudi et dimanche.'},
    CIA:{approachPhrase:'Le serveur réserve les olives aux diplomates.',confirmationPhrase:'Ma valise réclame encore une semaine de congé.'},
    KGB:{approachPhrase:'Le jardinier collectionne les billets de tram.',confirmationPhrase:'Les pigeons du quartier refusent les pourboires.'},
    SDECE:{approachPhrase:'Le concierge fait sécher son journal au grenier.',confirmationPhrase:'Les chaussettes rayées traversent rarement la place.'}
  };
  const org={uid:'organizer',token:{organizer:true}};
  function fixture() {
    const initial={ [root]:{status:'READY',participationMode:'EXPLICIT_V1',participationSchemaVersion:1,startedAt:null},
      'runtime/active':{sessionId:'info-test',status:'READY'} };
    for (const a of agencies) {
      initial[root+'/scores/'+a]={agencyId:a,score:150,personalPoints:100,agencyBonus:50,keep:'untouched'};
      for(let i=0;i<2;i++) initial[root+'/players/'+a+i]={agencyId:a,uid:a+i,agentCode:a==='SIS'?'00'+i:a+i,
        participation:P.transitionParticipation(P.createParticipation(1),'JOIN',2),recognitionProtocol:{...phrases[a],gesture:'geste original'},
        score:25,acquiredIntel:[{id:'keep',value:'secret'}],missions:{M13:{status:'ACTIVE',durationMinutes:5,startedAt:'keep'}}};
    }
    const h=load(initial);h.context.__now=1000000;vm.runInContext('Date.now=()=>__now',h.context);
    let serial=0;
    h.configure=(extra={})=>h.context.exports.configureCollectedInfo({auth:org,data:{sessionId:'info-test',enabled:true,expectedRevision:0,penaltyPoints:40,tolerancePercent:10,cooldownSeconds:15,...extra}});
    h.start=()=>{h.store.get(root).status='RUNNING';h.store.get('runtime/active').status='RUNNING';h.writes.length=0;};
    h.req=(phrase=phrases.CIA.approachPhrase,agency='CIA',player='SIS0')=>({auth:{uid:player,token:{}},data:{sessionId:'info-test',playerId:player,targetAgencyId:agency,phrase,requestId:'CI1_'+String(++serial).padStart(32,'0')}});
    h.submit=r=>h.context.exports.submitCollectedInfo(r||h.req());h.time=n=>{h.context.__now+=n;};
    h.get=()=>h.context.exports.getCollectedInfoConfig({auth:org,data:{sessionId:'info-test'}});
    return h;
  }
  async function game(){const h=fixture();await h.configure();h.start();return h;}

  test('Collected info: normalization tolerates formatting, bounded typos but not short guesses or numeric changes',()=>{
    assert.equal(Info.normalizePhrase('  ÉTÉ : l’avion! '),Info.normalizePhrase("ete l'avion"));
    const p=Info.normalizePhrase(phrases.CIA.approachPhrase);
    assert.equal(Info.matches(p.replace('OLIVES','OLIVSE'),p,10),true);
    assert.equal(Info.matches(p.replace('OLIVES','OLIVSE'),p,0),false);
    assert.equal(Info.matches('LE SERVEUR',p,15),false);
    assert.equal(Info.matches('BONJUR AMI','BONJOUR AMI',15),false);
    assert.equal(Info.matches('LE TRAIN PART A 22 HEURES DEMAIN','LE TRAIN PART A 23 HEURES DEMAIN',15),false);
  });
  test('Collected info: opt-in has no implicit penalty, private reference remains outside session and response',async()=>{
    const h=fixture();assert.equal((await h.get()).config.enabled,false);await h.configure();
    const cfg=(await h.get()).config;assert.equal(cfg.penaltyPoints,40);assert.equal(cfg.tolerancePercent,10);
    for(const p of Object.values(phrases))assert.ok(!JSON.stringify(h.store.get(root)).includes(Info.normalizePhrase(p.approachPhrase)));
    assert.equal(h.writes.length,2);assert.equal(h.store.get(root+'/scores/CIA').score,150);
    assert.equal(h.store.get(root+'/admin/collectedInfo').phrases.length,8);
  });
  test('Collected info: configuration requires organizer, READY session, complete protocols and explicit numeric settings',async()=>{
    for(const change of [h=>{h.store.get(root).status='RUNNING';h.store.get('runtime/active').status='RUNNING';},
      h=>{delete h.store.get(root+'/players/CIA0').recognitionProtocol;},h=>{h.store.get(root+'/players/SIS0').recognitionProtocol.approachPhrase='different phrase';}]){
      const h=fixture();change(h);await assert.rejects(h.configure());assert.equal(h.writes.length,0);}
    for(const extra of [{penaltyPoints:0},{penaltyPoints:'40'},{tolerancePercent:16},{cooldownSeconds:0},{expectedRevision:9}]){
      const h=fixture();await assert.rejects(h.configure(extra));assert.equal(h.writes.length,0);}
    const h=fixture();await assert.rejects(h.context.exports.configureCollectedInfo({auth:{uid:'SIS0',token:{}},data:{}}));assert.equal(h.writes.length,0);
  });
  test('Collected info: equal agency phrases are refused and disabled config cannot retain private phrases',async()=>{
    const h=fixture();for(let i=0;i<2;i++)h.store.get(root+'/players/CIA'+i).recognitionProtocol.approachPhrase=phrases.SIS.approachPhrase;
    await assert.rejects(h.configure());assert.equal(h.writes.length,0);
    const k=fixture();await k.configure();await k.context.exports.configureCollectedInfo({auth:org,data:{sessionId:'info-test',enabled:false,expectedRevision:1}});
    assert.deepEqual(plain(k.store.get(root+'/admin/collectedInfo').phrases),[]);k.start();await assert.rejects(k.submit());assert.equal(k.writes.length,0);
  });
  test('Collected info: actual success only deducts target agency, preserves both dossiers and sends no secret in notifications',async()=>{
    const h=await game(),source=plain(h.store.get(root+'/players/SIS0')),target=plain(h.store.get(root+'/players/CIA0'));
    const r=await h.submit();assert.equal(r.status,'ACCEPTED');assert.equal(r.deductedPoints,40);
    assert.equal(h.store.get(root+'/scores/CIA').score,110);assert.equal(h.store.get(root+'/scores/CIA').personalPoints,100);
    assert.equal(h.store.get(root+'/scores/CIA').agencyBonus,10);assert.equal(h.store.get(root+'/scores/SIS').score,150);
    assert.deepEqual(plain(h.store.get(root+'/players/SIS0')),source);assert.deepEqual(plain(h.store.get(root+'/players/CIA0')),target);
    Totals.assertScore(h.store.get(root+'/scores/CIA'),'CIA');
    assert.equal(h.writes.filter(w=>w.path.includes('/notifications/')).length,2);
    const written=JSON.stringify(h.writes);assert.ok(!written.includes(phrases.CIA.approachPhrase));assert.ok(!written.includes(Info.normalizePhrase(phrases.CIA.approachPhrase)));
    const notices=h.writes.filter(w=>w.path.includes('/notifications/'));assert.ok(!JSON.stringify(notices).includes('SIS0'));
  });
  test('Collected info: same request retries are read-only; same phrase from a colleague cannot remove points twice',async()=>{
    const h=await game(),req=h.req();await h.submit(req);h.writes.length=0;
    assert.equal((await h.submit(req)).replayed,true);assert.equal(h.writes.length,0);
    const changed=structuredClone(req);changed.data.phrase=phrases.CIA.confirmationPhrase;await assert.rejects(h.submit(changed));assert.equal(h.writes.length,0);
    h.time(16000);const again=await h.submit(h.req(phrases.CIA.approachPhrase,'CIA','SIS1'));
    assert.equal(again.status,'ALREADY_KNOWN');assert.equal(h.store.get(root+'/scores/CIA').score,110);
    assert.equal(h.writes.filter(w=>w.path.includes('/scores/')).length,0);
  });
  test('Collected info: each source agency can discover each separate phrase only once; penalty never becomes a transfer',async()=>{
    const h=await game();await h.submit();h.time(16000);await h.submit(h.req(phrases.CIA.confirmationPhrase));h.time(16000);
    await h.submit(h.req(phrases.CIA.approachPhrase,'CIA','KGB0'));
    assert.equal(h.store.get(root+'/scores/CIA').score,30);assert.equal(h.store.get(root+'/scores/SIS').score,150);assert.equal(h.store.get(root+'/scores/KGB').score,150);
  });
  test('Collected info: misspelling matches within chosen tolerance, wrong agency/gesture/own or ambiguous phrase does not',async()=>{
    const h=await game();const r=await h.submit(h.req(phrases.CIA.approachPhrase.replace('olives','olivse')));assert.equal(r.status,'ACCEPTED');
    for(const [text,agency] of [[phrases.CIA.approachPhrase,'KGB'],[phrases.SIS.approachPhrase,'CIA'],['geste original','CIA'],['Le serveur','CIA']]){
      h.time(16000);const r=await h.submit(h.req(text,agency));assert.equal(r.status,'NOT_RECOGNIZED');assert.equal(r.deductedPoints,0);}
    const j=await game();j.store.get(root+'/admin/collectedInfo').phrases[2].normalized=Info.normalizePhrase(phrases.SIS.approachPhrase);
    const ambiguous=await j.submit(j.req(phrases.SIS.approachPhrase));assert.equal(ambiguous.status,'NOT_RECOGNIZED');
  });
  test('Collected info: low or zero balance is capped and a zero-point discovery cannot drain later earnings',async()=>{
    for(const value of [15,0]){const h=await game();Object.assign(h.store.get(root+'/scores/CIA'),{score:value,personalPoints:100,agencyBonus:value-100});
      assert.equal((await h.submit()).deductedPoints,value);assert.equal(h.store.get(root+'/scores/CIA').score,0);
      h.time(16000);Object.assign(h.store.get(root+'/scores/CIA'),{score:200,agencyBonus:100});await h.submit();assert.equal(h.store.get(root+'/scores/CIA').score,200);}
  });
  test('Collected info: player and agency cooldowns are enforced in the same transaction on correct or wrong guesses',async()=>{
    const h=await game();await h.submit(h.req('une phrase incorrecte suffisamment longue'));
    h.writes.length=0;await assert.rejects(h.submit(),e=>e.code==='resource-exhausted');
    await assert.rejects(h.submit(h.req(phrases.CIA.approachPhrase,'CIA','SIS1')),e=>e.code==='resource-exhausted');assert.equal(h.writes.length,0);
    h.time(2000);assert.equal((await h.submit(h.req(phrases.CIA.approachPhrase,'CIA','SIS1'))).status,'ACCEPTED');
  });
  test('Collected info: paused/finished/archive, ownership and participation changes block scoring',async()=>{
    for(const mutate of [h=>{h.store.get(root).status='PAUSED';h.store.get('runtime/active').status='PAUSED';},
      h=>{h.store.get(root).status='FINISHED';h.store.get('runtime/active').status='FINISHED';},h=>{h.store.get('runtime/active').sessionId='other';},
      h=>{h.store.get(root+'/players/SIS0').uid='other';},h=>{h.store.get(root+'/players/SIS0').participation=P.transitionParticipation(P.transitionParticipation(P.createParticipation(1),'JOIN',2),'LEAVE',3);}]){
      const h=await game();mutate(h);await assert.rejects(h.submit());assert.equal(h.writes.length,0);}
  });
  test('Collected info: empty target agency, changed protocol, missing/inconsistent score refuse deduction rather than repairing totals',async()=>{
    for(const mutate of [h=>{for(let i=0;i<2;i++)h.store.get(root+'/players/CIA'+i).participation=P.createParticipation(1);},
      h=>{h.store.get(root+'/players/CIA0').recognitionProtocol.approachPhrase='un nouveau protocole';},h=>h.store.delete(root+'/scores/CIA'),
      h=>{h.store.get(root+'/scores/CIA').score=123;}]){const h=await game();mutate(h);await assert.rejects(h.submit());assert.equal(h.writes.length,0);}
  });
  test('Collected info: forged score/tolerance parameters and unauthenticated callers cannot submit',async()=>{
    const h=await game();const r=h.req();r.data.penaltyPoints=999;await assert.rejects(h.submit(r));
    await assert.rejects(h.submit({...h.req(),auth:null}));await assert.rejects(h.submit(h.req(phrases.SIS.approachPhrase,'SIS')));assert.equal(h.writes.length,0);
  });
  test('Collected info: interrupted transaction keeps score, claim and notifications unchanged; reads always precede writes',async()=>{
    const h=await game(),before=plain([...h.store]),run=h.db.runTransaction;
    h.db.runTransaction=fn=>run(async tx=>{let written=false,count=0;const wrap={...tx,get(r){assert.equal(written,false);return tx.get(r);}};
      for(const method of ['set','update'])wrap[method]=(...args)=>{written=true;if(++count===5)throw new Error('ABORT');return tx[method](...args);};return fn(wrap);});
    await assert.rejects(h.submit());assert.equal(h.writes.length,0);assert.deepEqual(plain([...h.store]),before);
  });
  test('Collected info: transaction retry uses new target balance and stops if game is paused before commit',async()=>{
    for(const pause of [false,true]){const h=await game(),run=h.db.runTransaction;let first=true;
      h.db.runTransaction=async fn=>{if(first){first=false;await fn({get:r=>r.get(),set(){},update(){}});
        if(pause){h.store.get(root).status='PAUSED';h.store.get('runtime/active').status='PAUSED';}
        else Object.assign(h.store.get(root+'/scores/CIA'),{score:5,personalPoints:100,agencyBonus:-95});}return run(fn);};
      if(pause){await assert.rejects(h.submit());assert.equal(h.writes.length,0);}else{assert.equal((await h.submit()).deductedPoints,5);assert.equal(h.store.get(root+'/scores/CIA').score,0);}}
  });
}
