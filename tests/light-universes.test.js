const test=require('node:test'),assert=require('node:assert/strict'),c=require('../functions/light/core');
for(const universeId of ['western','mafia'])test(universeId+' 69 participants',()=>{
 const e=c.createEvent('demo',{name:'Demo',universeId,doubles:true},{});
 assert.equal(c.publicEvent(e).universeId,universeId);
 assert.equal(c.publicEvent(e).protocols,undefined);
 for(let i=0;i<69;i++)c.register(e,{email:i+'@example.test',firstName:'Test',lastName:String(i),present:true},Date.now(),true);
 assert.throws(()=>c.configure(e,{codes:e.protocols}));
 c.transition(e,'start');
 for(const p of c.entries(e)){
 assert.ok(c.dossier(e,p.id).protocol.gesture);
 for(const q of c.entries(e))c.assign(e,p.id,q.id,q.agencyId);
 }
 c.transition(e,'close');
 assert.ok(e.result.rankings.every(r=>r.points===78));
 assert.equal(e.result.infiltrations.length,4);
});
test('legacy',()=>assert.equal(c.publicEvent({participants:{}}).universeId,'spy'));
test('70 sélections, codes privés et verrouillage',()=>{
 const ids=['marshals','outlaws','railroad','ranchers','gamblers','prospectors','bounty','moonshiners'];
 const create=westernFactions=>c.createEvent('demo',{name:'Ville',universeId:'western',westernFactions},{});
 let count=0;
 for(let mask=0;mask<256;mask++){
  const group=ids.filter((_,i)=>mask&(1<<i));
  if(group.length!==4)continue;
  const e=create(group);count++;
  assert.deepEqual(c.publicEvent(e).westernFactions,group);
  assert.equal(new Set(Object.values(e.protocols).map(p=>p.approachPhrase)).size,4);
  assert.equal(c.publicEvent(e).protocols,undefined);
 }
 assert.equal(count,70);
 for(const bad of [[],ids,ids.slice(0,3),['outlaws',...ids.slice(0,3)],['constructor',...ids.slice(0,3)]])assert.throws(()=>create(bad));
 const e=create(ids.slice(0,4));c.configure(e,{westernFactions:ids.slice(4)});
 c.register(e,{email:'a@example.test',firstName:'A',lastName:'B'});
 assert.throws(()=>c.configure(e,{westernFactions:ids.slice(0,4)}));
 assert.deepEqual(e.westernFactions,ids.slice(4));
});
test('Omertà — 70 compositions, codes par famille, confidentialité et verrouillage',()=>{
 const ids=['bellavita','moretti','valenti','damaro','ferraro','lombardi','rinaldi','vitale'];
 const create=mafiaFamilies=>c.createEvent('demo',{name:'Club',universeId:'mafia',mafiaFamilies},{});
 const phrases=new Map();
 let count=0;
 for(let mask=0;mask<256;mask++){
  const group=ids.filter((_,i)=>mask&(1<<i));
  if(group.length!==4)continue;
  const e=create(group);count++;
  assert.deepEqual(c.publicEvent(e).mafiaFamilies,group);
  assert.equal(c.publicEvent(e).protocols,undefined);
  group.forEach((id,i)=>{
   const code=e.protocols[c.AGENCIES[i]];
   if(phrases.has(id))assert.deepEqual(code,phrases.get(id));
   phrases.set(id,code);
  });
 }
 assert.equal(count,70);
 assert.equal(new Set([...phrases.values()].map(p=>p.approachPhrase)).size,8);
 for(const bad of [null,[],ids,ids.slice(0,3),['valenti',...ids.slice(0,3)],['outlaws',...ids.slice(0,3)],['__proto__',...ids.slice(0,3)]])assert.throws(()=>create(bad));
 const e=create();assert.deepEqual(e.mafiaFamilies,ids.slice(0,4));
 c.configure(e,{mafiaFamilies:ids.slice(4)});
 const {participant:p}=c.register(e,{email:'a@example.test',firstName:'A',lastName:'B'});
 assert.deepEqual(c.dossier(e,p.id).protocol,phrases.get(e.mafiaFamilies[c.AGENCIES.indexOf(p.agencyId)]));
 assert.throws(()=>c.configure(e,{mafiaFamilies:ids.slice(0,4)}));
 assert.deepEqual(e.mafiaFamilies,ids.slice(4));
});
