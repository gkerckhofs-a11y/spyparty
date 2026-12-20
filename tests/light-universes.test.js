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
