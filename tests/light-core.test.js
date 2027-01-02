'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const c = require('../functions/light/core');
const protocols = Object.fromEntries(c.AGENCIES.map(a=>[a,{approachPhrase:`${a} approach`,confirmationPhrase:`${a} answer`,gesture:`${a} gesture`}]));
function event(n=16){const e=c.createEvent('test-event',{name:'Soirée test'},protocols);for(let i=0;i<n;i++){const {participant:p}=c.register(e,{firstName:'Agent',lastName:String(i),email:`agent${i}@example.test`});c.presence(e,p.id,true);}return e;}
function team(e,a){return c.entries(e).filter(p=>p.agencyId===a);}
test('balanced random distribution at every enrolment, up to capacity',()=>{const e=event(0);for(let i=0;i<200;i++){c.register(e,{firstName:'A',lastName:'B',email:`${i}@example.test`});const counts=c.AGENCIES.map(a=>team(e,a).length);assert.ok(Math.max(...counts)-Math.min(...counts)<=1);}assert.throws(()=>c.register(e,{firstName:'A',lastName:'B',email:'overflow@example.test'}));});
test('duplicate email normalized: same participant and agency',()=>{const e=event();const p=c.entries(e)[0],before=JSON.stringify(p);const r=c.register(e,{email:p.email.toUpperCase()});assert.equal(r.created,false);assert.equal(JSON.stringify(r.participant),before);assert.equal(c.entries(e).length,16);});
test('closed registration still finds an existing record without reassigning',()=>{const e=event();e.registrationOpen=false;assert.equal(c.register(e,{email:c.entries(e)[0].email}).created,false);assert.throws(()=>c.register(e,{firstName:'A',lastName:'B',email:'new@example.test'}));});
test('manual enrolment during running game works with closed form and is present',()=>{const e=event();c.transition(e,'start');e.registrationOpen=false;const {participant:p}=c.register(e,{firstName:'Late',lastName:'Arrival',email:'late@example.test'},Date.now(),true);assert.equal(p.present,true);for(const a of c.AGENCIES){assert.equal(c.boardView(e,a).roster.some(row=>row.id===p.id),true);assert.equal(e.boards[a][p.id],undefined);}});
test('form late enrolment appears present in all boards',()=>{const e=event();c.transition(e,'start');const {participant:p}=c.register(e,{firstName:'Late',lastName:'Form',email:'form@example.test'});assert.ok(p.present);for(const a of c.AGENCIES)assert.ok(c.boardView(e,a).roster.find(x=>x.id===p.id));});
test('nine distinct private signals per team, sealed until opening',()=>{
 const e=event(36);e.revealAt=100;
 for(const agency of c.AGENCIES){
  const seen=new Set();
  for(const p of team(e,agency)){
   const sealed=c.dossier(e,p.id,99);
   assert.ok(sealed.sealed);assert.equal(sealed.protocol,undefined);assert.equal(sealed.clue,undefined);assert.equal(sealed.agencyId,undefined);
   const d=c.dossier(e,p.id,100),clue=d.clue;
   assert.equal(d.participantId,p.id);assert.notEqual(clue.agencyId,agency);
   assert.equal(clue.value,protocols[clue.agencyId][clue.kind]);
   seen.add(clue.value);
   for(const a of c.AGENCIES.filter(a=>a!==agency))for(const v of Object.values(protocols[a])){
    assert.equal(JSON.stringify(d).includes(v),v===clue.value);
    assert.ok(!JSON.stringify(c.boardView(e,agency)).includes(v));
   }
   assert.ok(!JSON.stringify(d).includes('@example.test'));
   c.presence(e,p.id,false);c.presence(e,p.id,true);
   assert.deepEqual(c.dossier(e,p.id,101).clue,clue);
  }
  assert.equal(seen.size,9);
 }
});
test('existing registrations have stable clues and no legacy bonus',()=>{
 const e=event();delete e.clueOffsets;e.doubles=true;e.pointsInfiltration=10;
 for(const p of c.entries(e))delete p.clueSlot;
 const p=c.entries(e)[0],before=c.dossier(e,p.id).clue;
 p.doubleAgent={targetAgencyId:before.agencyId};e.boards[before.agencyId][p.id]=before.agencyId;
 e.participants=Object.fromEntries(Object.entries(e.participants).reverse());
 c.transition(e,'start');c.register(e,{firstName:'New',lastName:'Player',email:'late@example.test'});
 assert.deepEqual(c.dossier(e,p.id).clue,before);assert.equal(c.dossier(e,p.id).doubleAgent,undefined);
 assert.ok(c.score(e).rankings.every(r=>r.points===0));
});
test('only teammates can move or clear my row, even with identical names',()=>{
 const e=event();c.transition(e,'start');const [p,q]=team(e,'CIA');q.lastName=p.lastName;
 c.assign(e,q.id,p.id,'SIS');
 for(const a of [...c.AGENCIES,null])assert.throws(()=>c.assign(e,p.id,p.id,a),{code:'permission-denied'});
 assert.equal(e.boards.CIA[p.id],'SIS');c.assign(e,q.id,p.id,null);assert.equal(e.boards.CIA[p.id],undefined);
});
test('all normal placements, no empty-agency bonus, exact-set bonus rejects intruder',()=>{const e=event(8);for(const p of c.entries(e))e.boards.SIS[p.id]=p.agencyId;let r=c.score(e).rankings.find(r=>r.agencyId==='SIS');assert.equal(r.correct,8);assert.equal(r.complete,3);assert.equal(r.points,17);const intruder=team(e,'KGB')[0];e.boards.SIS[intruder.id]='CIA';r=c.score(e).rankings.find(r=>r.agencyId==='SIS');assert.equal(r.complete,1);team(e,'CIA').forEach(p=>c.presence(e,p.id,false));assert.ok(c.score(e).rankings.find(r=>r.agencyId==='SIS').complete<=2);});
test('removal during play erases hypotheses and excludes all normal scoring',()=>{const e=event();c.transition(e,'start');const p=c.entries(e)[0];for(const a of c.AGENCIES)e.boards[a][p.id]=p.agencyId;c.presence(e,p.id,false);for(const a of c.AGENCIES){assert.equal(e.boards[a][p.id],undefined);assert.equal(c.boardView(e,a).roster.find(row=>row.id===p.id),undefined);}assert.ok(c.score(e).rankings.every(r=>r.correct===0));c.presence(e,p.id,true);assert.ok(c.AGENCIES.every(a=>e.boards[a][p.id]===undefined));});
test('board exposes names and hypotheses only; no author or real agency',()=>{const e=event();c.transition(e,'start');const p=c.entries(e)[0];c.assign(e,team(e,p.agencyId)[1].id,p.id,'KGB');const view=c.boardView(e,p.agencyId);assert.deepEqual(Object.keys(view.roster[0]).sort(),['id','name']);assert.equal(view.assignments[p.id],'KGB');assert.equal(view.protocols,undefined);assert.equal(view.participants,undefined);});
test('write restricted by status, seal, presence, agency validity',()=>{const e=event();const [p,q]=c.entries(e);assert.throws(()=>c.assign(e,p.id,q.id,'CIA'));c.transition(e,'start');e.revealAt=Date.now()+10000;assert.throws(()=>c.assign(e,p.id,q.id,'CIA'));e.revealAt=0;c.presence(e,p.id,false);assert.throws(()=>c.assign(e,p.id,q.id,'CIA'));c.presence(e,p.id,true);c.presence(e,q.id,false);assert.throws(()=>c.assign(e,p.id,q.id,'CIA'));c.presence(e,q.id,true);assert.throws(()=>c.assign(e,p.id,q.id,'BAD'));c.assign(e,p.id,q.id,null);});
test('close idempotent, frozen presence/config/registration/boards',()=>{const e=event();c.transition(e,'start');const p=c.entries(e)[0];c.transition(e,'close');const saved=JSON.stringify(e.result);c.transition(e,'close');assert.equal(JSON.stringify(e.result),saved);assert.throws(()=>c.presence(e,p.id,false));assert.throws(()=>c.configure(e,{pointsCorrect:10}));assert.throws(()=>c.register(e,{firstName:'New',lastName:'One',email:'new@example.test'},Date.now(),true));assert.throws(()=>c.assign(e,p.id,p.id,'CIA'));});
test('reveal only after close and explicit declassification',()=>{const e=event();c.transition(e,'start');assert.deepEqual(c.finalView(e),{closed:false});assert.throws(()=>c.transition(e,'reveal'));c.transition(e,'close');assert.equal(c.finalView(e).infiltrations,undefined);assert.equal(c.finalView(e).roster,undefined);c.transition(e,'reveal');assert.equal(c.finalView(e).infiltrations,undefined);assert.equal(c.finalView(e).roster.length,16);});
test('tie-break by complete enemy agencies then shared rank',()=>{const e=event(4);e.pointsCorrect=0;e.pointsComplete=0;const p=team(e,'CIA')[0];e.boards.SIS[p.id]='CIA';const rows=c.score(e).rankings;assert.equal(rows[0].agencyId,'SIS');assert.equal(rows[0].rank,1);assert.ok(rows.slice(1).every(r=>r.rank===2));});
test('input validation rejects malformed names/email/settings',()=>{assert.throws(()=>c.createEvent('id',{name:''},protocols));const e=event();assert.throws(()=>c.register(e,{firstName:'A',lastName:'B',email:'bad'}));assert.throws(()=>c.configure(e,{pointsCorrect:-1}));assert.throws(()=>c.configure(e,{maxParticipants:501}));assert.throws(()=>c.configure(e,{logoUrl:'javascript:alert(1)'}));});

for(const universeId of ['spy','western','mafia'])test(universeId+' uses the same investigation and scores',()=>{
 const e=c.createEvent('test',{name:'Test',universeId},protocols);
 for(let i=0;i<16;i++){
  const p=c.register(e,{firstName:'Test',lastName:String(i),email:i+'@example.test'}).participant;
  c.presence(e,p.id,true);
 }
 c.configure(e,{universeId:'other'});
 c.transition(e,'start');
 assert.equal(c.publicEvent(e).universeId,universeId);
 for(const a of c.AGENCIES){
  const [actor,mate]=team(e,a);
  const d=c.dossier(e,actor.id);
  assert.equal(d.event.universeId,universeId);
  assert.equal(d.clue.value,e.protocols[d.clue.agencyId][d.clue.kind]);
  assert.notEqual(d.clue.agencyId,a);
  assert.ok(d.clue.value);
  assert.equal(d.protocol.approachPhrase===protocols[a].approachPhrase,universeId==='spy');
  assert.ok(!JSON.stringify(c.boardView(e,a)).includes(d.clue.value));
  assert.throws(()=>c.assign(e,actor.id,actor.id,a),{code:'permission-denied'});
  for(const p of c.entries(e))c.assign(e,p.id===actor.id?mate.id:actor.id,p.id,p.agencyId);
 }
 c.transition(e,'close');
 assert.ok(c.finalView(e).rankings.every(r=>r.rank===1&&r.points===25));
 c.transition(e,'reveal');
 assert.equal(c.finalView(e).universeId,universeId);
 assert.equal(c.finalView(e).roster.length,16);
});
test('existing Spy Party records retain identity and unknown universes are refused',()=>{
 const e=event();delete e.universeId;
 assert.equal(c.publicEvent(e).universeId,'spy');
 assert.throws(()=>c.createEvent('bad',{name:'Test',universeId:'unknown'},protocols));
});

test('protocol updates require all twelve distinct signals and reject invalid edits atomically',()=>{
 const e=event(),prior=structuredClone(e);
 for(const val of ['','...','x'.repeat(161),null,42,'  cia APPROACH!! ', 'SIS gesture']){
   const next=structuredClone(protocols);next.KGB.approachPhrase=val;
   assert.throws(()=>c.configure(e,{name:'Invalid',protocols:next,protocolRevision:0}));
   assert.deepEqual(e,prior);
 }
 assert.throws(()=>c.createEvent('bad',{name:'Bad',protocols:{}},protocols));
 delete e.protocolRevision;
 c.configure(e,{protocols,protocolRevision:0});
 assert.equal(e.protocolRevision,1);
 const p=c.entries(e)[0];
 e.revealAt=100;
 assert.equal(c.dossier(e,p.id,99).clue,undefined);
 assert.ok(c.dossier(e,p.id,100).clue);
});
