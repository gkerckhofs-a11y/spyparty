'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const core=require('../functions/light/core');
const createService=require('../functions/light/service');
const clone=x=>x===undefined?undefined:structuredClone(x);
function fakeFirestore(){
 const docs=new Map();let tail=Promise.resolve(), sequence=0;
 const snap=path=>({exists:docs.has(path),id:path.split('/').pop(),data:()=>clone(docs.get(path))});
 const doc=path=>({path,id:path.split('/').pop(),collection:name=>collection(`${path}/${name}`),get:async()=>snap(path)});
 const collection=path=>({doc:id=>doc(`${path}/${id||'auto'+(++sequence)}`),get:async()=>({docs:[...docs.keys()].filter(p=>p.startsWith(path+'/')&&p.split('/').length===path.split('/').length+1).map(snap)})});
 const db={collection,runTransaction:fn=>{const result=tail.then(async()=>{const pending=[];let writing=false;const tx={get:async ref=>{assert.ok(!writing,'Firestore requires reads before writes');return snap(ref.path);},set:(ref,data)=>{writing=true;pending.push(()=>docs.set(ref.path,clone(data)));},create:(ref,data)=>{writing=true;pending.push(()=>{assert.ok(!docs.has(ref.path));docs.set(ref.path,clone(data));});},delete:ref=>{writing=true;pending.push(()=>docs.delete(ref.path));},update:(ref,data)=>{writing=true;pending.push(()=>{const row=clone(docs.get(ref.path));for(const [path,value] of Object.entries(data)){const keys=path.split('.');let obj=row;for(const key of keys.slice(0,-1))obj=obj[key];obj[keys.at(-1)]=value;}docs.set(ref.path,row);});}};const output=await fn(tx);pending.forEach(f=>f());return output;});tail=result.catch(()=>{});return result;}};
 return {db,docs};
}
function fixture(){const {db,docs}=fakeFirestore();const admin={firestore:Object.assign(()=>db,{Timestamp:{fromMillis:x=>x}})};const protocols=Object.fromEntries(core.AGENCIES.map(a=>[a,{approachPhrase:a+' APPROACH',confirmationPhrase:a+' ANSWER',gesture:a+' GESTURE'}]));const api=createService(admin,a=>protocols[a]).lightApi;const org={uid:'org',token:{organizer:true,email:'org@example.test',email_verified:true}};const request=(action,extra={},auth=org)=>api.run({data:{action,eventId:'test',...extra},auth,rawRequest:{ip:'127.0.0.1'}});const event=core.createEvent('test',{name:'Test'},protocols);docs.set('lightEvents/test',event);return {docs,request,org};}
const user=(id,verified=true)=>({uid:id,token:{email:id+'@example.test',email_verified:verified}});
async function signup(f,id){await f.request('register',{participant:{firstName:id,lastName:'Agent',email:id+'@example.test'}},user(id));return Object.values(f.docs.get('lightEvents/test').participants).find(p=>p.uid===id);}
test('unauthenticated user cannot register or inspect organizer state',async()=>{const f=fixture();for(const a of ['register','inspect','create','configure','start','close','reveal','personalLink','add','presence'])await assert.rejects(f.request(a,{},null));});
test('authenticated player cannot invoke organizer mutations or read another dossier',async()=>{const f=fixture();const p=await signup(f,'alice');for(const a of ['inspect','create','configure','start','close','reveal','personalLink','add','presence'])await assert.rejects(f.request(a,{},user('alice')));const d=await f.request('dossier',{participantId:'another'},user('alice'));assert.equal(d.name,'alice Agent');assert.equal(d.agencyId,p.agencyId);await assert.rejects(f.request('dossier',{},user('outsider')));});
test('registration binds only authenticated email, normalized uniqueness survives concurrent requests',async()=>{const f=fixture();await assert.rejects(f.request('register',{participant:{firstName:'X',lastName:'Y',email:'bob@example.test'}},user('alice')));await Promise.all(Array.from({length:10},()=>signup(f,'alice')));assert.equal(Object.keys(f.docs.get('lightEvents/test').participants).length,1);assert.equal([...f.docs.keys()].filter(p=>p.includes('/emails/')).length,1);});
test('100 concurrent enrolments stay balanced, private credentials never returned',async()=>{const f=fixture();await Promise.all(Array.from({length:100},(_,i)=>signup(f,'p'+i)));const state=f.docs.get('lightEvents/test');assert.equal(Object.keys(state.participants).length,100);const counts=core.AGENCIES.map(a=>Object.values(state.participants).filter(p=>p.agencyId===a).length);assert.deepEqual(counts,[25,25,25,25]);assert.ok(Object.values(state.participants).every(p=>p.personalToken===undefined&&p.password===undefined));});
test('manual enrolment claimed only by verified owner, never another account',async()=>{const f=fixture();await f.request('add',{participant:{firstName:'Manual',lastName:'Agent',email:'manual@example.test',present:true}});await assert.rejects(f.request('dossier',{},user('manual',false)));await assert.rejects(f.request('register',{participant:{email:'manual@example.test'}},user('manual',false)));const d=await f.request('dossier',{},user('manual'));assert.equal(d.name,'Manual Agent');const state=f.docs.get('lightEvents/test');const p=Object.values(state.participants)[0];assert.equal(p.uid,'manual');assert.equal(f.docs.get('lightEvents/test/access/manual').agencyId,p.agencyId);await assert.rejects(f.request('dossier',{},user('intruder')));});
test('direct registration is bound to the account, even without inbox access',async()=>{
 const f=fixture(),who=user('new',false);
 await f.request('register',{participant:{firstName:'New',lastName:'Agent',email:'new@example.test'}},who);
 const d=await f.request('dossier',{},who);
 assert.equal(d.name,'New Agent');
 assert.equal(f.docs.get('lightEvents/test/access/new').boundUid,'new');
 await assert.rejects(f.request('dossier',{},{...who,uid:'other'}));
 await assert.rejects(f.request('dossier',{},{...who,token:{email:'other@example.test'}}));
 assert.equal((await f.request('dossier',{},user('new'))).participantId,d.participantId);
});
test('in-person code for manually added participant is temporary, single-use and organizer-only',async()=>{
 const f=fixture(),who=user('manual',false);
 await f.request('add',{participant:{firstName:'Manual',lastName:'Agent',email:who.token.email}});
 const participantId=(await f.request('inspect')).participants[0].id;
 await assert.rejects(f.request('issueClaim',{participantId},who));
 const issue=async()=> (await f.request('issueClaim',{participantId})).code;
 const old=await issue(),code=await issue();
 await assert.rejects(f.request('dossier',{claimCode:old},who));
 await assert.rejects(f.request('dossier',{claimCode:code},user('other',false)));
 assert.equal((await f.request('inspect')).participants[0].claim,undefined);
 f.docs.get('lightEvents/test').participants[participantId].claim.expires=1;
 await assert.rejects(f.request('dossier',{claimCode:code},who));
 const valid=await issue();
 assert.equal((await f.request('dossier',{claimCode:valid},who)).participantId,participantId);
 await assert.rejects(f.request('dossier',{claimCode:valid},{...who,uid:'other'}));
 await assert.rejects(issue());
});
test('agency is inferred server-side; arbitrary agency in request cannot write other board',async()=>{const f=fixture();const p=await signup(f,'alice'),q=await signup(f,'bob');for(const row of [p,q])await f.request('presence',{participantId:row.id,present:true});await f.request('start');await f.request('assign',{participantId:q.id,agencyId:'KGB',boardAgency:'SDECE'},user('alice'));const state=f.docs.get('lightEvents/test');assert.equal(state.boards[p.agencyId][q.id],'KGB');for(const a of core.AGENCIES.filter(a=>a!==p.agencyId))assert.equal(state.boards[a][q.id],undefined);});
test('concurrent writes to different participant rows both survive',async()=>{const f=fixture();const people=[];for(let i=0;i<12;i++){const p=await signup(f,'a'+i);people.push(p);await f.request('presence',{participantId:p.id,present:true});}await f.request('start');const actor=people[0],ally=people.find(p=>p.agencyId===actor.agencyId&&p.id!==actor.id);await Promise.all([f.request('assign',{participantId:ally.id,agencyId:'CIA'},user(actor.uid)),f.request('assign',{participantId:actor.id,agencyId:'KGB'},user(ally.uid))]);const board=f.docs.get('lightEvents/test').boards[actor.agencyId];assert.equal(board[ally.id],'CIA');assert.equal(board[actor.id],'KGB');});
test('removing during play revokes access and mutations; adding publishes unknown rows',async()=>{const f=fixture();const p=await signup(f,'alice');await f.request('presence',{participantId:p.id,present:true});await f.request('start');await f.request('presence',{participantId:p.id,present:false});assert.equal(f.docs.get('lightEvents/test/access/alice').present,false);await assert.rejects(f.request('assign',{participantId:p.id,agencyId:'SIS'},user('alice')));await f.request('registration',{open:false});await f.request('add',{participant:{firstName:'Late',lastName:'Manual',email:'late@example.test'}});const state=f.docs.get('lightEvents/test'),late=Object.values(state.participants).find(x=>x.email==='late@example.test');for(const a of core.AGENCIES){const b=f.docs.get('lightEvents/test/boards/'+a);assert.ok(b.roster.some(x=>x.id===late.id));assert.equal(b.assignments[late.id],undefined);assert.ok(!b.roster.some(x=>x.id===p.id));}});
test('edited address revokes previous access and retains agency',async()=>{const f=fixture();const p=await signup(f,'alice');await f.request('edit',{participantId:p.id,participant:{firstName:'Alice',lastName:'Agent',email:'replacement@example.test'}});assert.equal(f.docs.has('lightEvents/test/access/alice'),false);await assert.rejects(f.request('dossier',{},user('alice')));const d=await f.request('dossier',{},user('replacement'));assert.equal(d.agencyId,p.agencyId);});
test('closure beats late writes and is idempotent; reveal excludes emails',async()=>{const f=fixture();const p=await signup(f,'alice');await f.request('presence',{participantId:p.id,present:true});await f.request('start');await assert.rejects(f.request('assign',{participantId:p.id,agencyId:p.agencyId,actorId:'fake'},user('alice')));await f.request('close');const result=JSON.stringify(f.docs.get('lightEvents/test/public/results'));await f.request('close');assert.equal(JSON.stringify(f.docs.get('lightEvents/test/public/results')),result);await assert.rejects(f.request('assign',{participantId:p.id,agencyId:'CIA'},user('alice')));await assert.rejects(f.request('presence',{participantId:p.id,present:false}));await f.request('reveal');assert.ok(!JSON.stringify(f.docs.get('lightEvents/test/public/results')).includes('@example.test'));});

test('protocol library and full event protocols are organizer-only',async()=>{
 const f=fixture();
 for(const who of [null,user('alice'),{uid:'limited',token:{organizer:true,lightOnly:true}}])
   await assert.rejects(f.request('protocolLibrary',{},who));
 const catalog=await f.request('protocolLibrary');
 assert.deepEqual(Object.keys(catalog).sort(),['mafia','spy','western']);
 const all=[];
 for(const pool of Object.values(catalog)){
  assert.equal(pool.exchanges.length,16);
  assert.equal(pool.gestures.length,16);
  const values=pool.exchanges.flatMap(Object.values).concat(pool.gestures);
  const keys=values.map(v=>v.normalize('NFD').toLowerCase().replace(/[^\p{L}\p{N}]/gu,''));
  assert.equal(new Set(keys).size,48);
  assert.ok(values.every(v=>v.length<=160&&v.trim()));
  all.push(...pool.exchanges.map(x=>x.approachPhrase));
 }
 assert.equal(new Set(all).size,48);
 const p=await signup(f,'alice');
 const orgView=await f.request('inspect');
 assert.deepEqual(orgView.protocols,catalog.spy.defaults);
 for(const row of [await f.request('dossier',{},user('alice')),f.docs.get('lightEvents/test/public/info'),f.docs.get('lightEvents/test/boards/'+p.agencyId)]){
  assert.equal(row.protocols,undefined);
  assert.ok(!JSON.stringify(row).includes(all[0]));
 }
});

for(const universeId of ['spy','western','mafia'])test(universeId+' custom creation, editing and restoring keep other events unchanged',async()=>{
 const f=fixture(),pool=(await f.request('protocolLibrary'))[universeId];
 const select=start=>Object.fromEntries(core.AGENCIES.map((id,i)=>[id,{...pool.exchanges[start+i],gesture:pool.gestures[start+i]}]));
 const first=select(0),second=select(4);
 const {id}=await f.request('create',{settings:{name:'Demo',universeId,protocols:first}});
 const {id:other}=await f.request('create',{settings:{name:'Control',universeId}});
 const req=(action,data={},who)=>f.request(action,{eventId:id,...data},who);
 assert.deepEqual((await req('inspect')).protocols,first);
 const who=user('alice',false);
 await req('register',{participant:{email:who.token.email,firstName:'Alice',lastName:'Agent'}},who);
 const before=await req('dossier',{},who);
 const save=(protocols,protocolRevision,auth)=>req('configure',{settings:{protocols,protocolRevision}},auth);
 await assert.rejects(save(second,0,who));
 await req('ready');
 await save(second,0);
 const d=await req('dossier',{},who);
 assert.deepEqual(d.protocol,second[d.agencyId]);
 assert.equal(d.clue.kind,before.clue.kind);
 assert.equal(d.clue.agencyId,before.clue.agencyId);
 assert.equal(d.clue.value,second[d.clue.agencyId][d.clue.kind]);
 assert.notEqual(d.clue.value,before.clue.value);
 assert.equal(f.docs.get('lightEvents/'+id+'/public/info').protocolRevision,1);
 assert.deepEqual((await f.request('inspect',{eventId:other})).protocols,pool.defaults);
 await assert.rejects(save(first,0),{code:'aborted'});
 await save(pool.defaults,1);
 assert.deepEqual((await req('inspect')).protocols,pool.defaults);
 await req('start');await assert.rejects(save(first,2));
 await req('close');await assert.rejects(save(first,2));
 assert.deepEqual((await req('inspect')).protocols,pool.defaults);
});
