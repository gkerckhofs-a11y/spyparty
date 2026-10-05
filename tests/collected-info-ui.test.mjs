import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
const source=fs.readFileSync(new URL('../public/collected-info.js',import.meta.url),'utf8');
const plain=v=>JSON.parse(JSON.stringify(v));
class Element{
  constructor(tag){this.tagName=tag;this.children=[];this.value='';this.textContent='';this.checked=false;this.disabled=false;this.hidden=false;}
  append(...rows){rows.forEach(r=>this.appendChild(r));} appendChild(r){this.children.push(r);r.parent=this;return r;}
  setAttribute(){} remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);}
}
function setup(organizer=false){
  const host=new Element('div');const find=(n,id)=>n.id===id?n:n.children.map(c=>find(c,id)).find(Boolean);
  const document={createElement:t=>new Element(t),getElementById:id=>find(host,id)||null};
  let current={uid:'u',sessionId:'s',playerId:organizer?undefined:'p',agencyId:'SIS',status:'RUNNING',participation:'ACTIVE',
    config:{enabled:true,revision:1,penaltyPoints:40,tolerancePercent:10,cooldownSeconds:15}};
  const calls=[];let response=async(name,data)=>name==='getCollectedInfoConfig'?{data:{ok:true,sessionId:'s',status:'READY',config:{enabled:false,revision:0}}}:
    name==='configureCollectedInfo'?{data:{ok:true,sessionId:'s',status:'READY',config:{...data,revision:1}}}:
      {data:{ok:true,status:'ACCEPTED',targetAgencyId:'CIA',deductedPoints:40,message:'Phrase authentifiée.'}};
  const context=vm.createContext({document,crypto:webcrypto,confirm:()=>true});vm.runInContext(source,context);
  const args={host,call:name=>async data=>{calls.push({name,data:plain(data)});return response(name,data);},getContext:()=>current};
  const control=context.SpyCollectedInfo[organizer?'mountOrganizer':'mountPlayer'](args);
  return{control,context,calls,args,node:id=>document.getElementById('collectedInfo'+id),set:v=>{current={...current,...v};},respond:fn=>{response=fn;},host};
}
test('Collected info UI: field is in-page with only opponent choices and no automatic request',async()=>{
  const h=setup();assert.equal(h.calls.length,0);assert.deepEqual(h.node('Agency').children.map(n=>n.value),['','CIA','KGB','SDECE']);
  h.node('Agency').value='CIA';h.node('Phrase').value='phrase complète recueillie';await h.node('Send').onclick();
  assert.equal(h.calls[0].name,'submitCollectedInfo');assert.match(h.calls[0].data.requestId,/^CI1_[0-9a-f]{32}$/);assert.equal(h.node('Phrase').value,'');
});
test('Collected info UI: uncertain reply preserves same request while pause/identity/dispose prevent late actions',async()=>{
  const h=setup();h.node('Agency').value='CIA';h.node('Phrase').value='une phrase connue';h.respond(async()=>{throw new Error('network');});await h.node('Send').onclick();
  const first=h.calls[0];assert.equal(h.node('Phrase').disabled,true);await h.node('Send').onclick();assert.deepEqual(h.calls[1],first);
  h.set({status:'PAUSED'});h.control.refresh();assert.equal(h.node('Send').disabled,true);
  h.set({uid:'other'});h.control.refresh();assert.equal(h.node('Player'),null);
});
test('Collected info UI: double click cannot create two requests and definitive errors reveal no raw server text',async()=>{
  const h=setup();h.node('Agency').value='CIA';h.node('Phrase').value='une phrase complète';let resolve;
  h.respond(()=>new Promise(r=>{resolve=r;}));const pending=h.node('Send').onclick();await h.node('Send').onclick();assert.equal(h.calls.length,1);
  resolve({data:{ok:true,status:'NOT_RECOGNIZED',targetAgencyId:'CIA',deductedPoints:0,message:'Non reconnu'}});await pending;
  h.respond(async()=>{throw Object.assign(new Error('DO_NOT_LEAK'),{code:'functions/resource-exhausted'});});await h.node('Send').onclick();assert.ok(!h.node('Status').textContent.includes('DO_NOT_LEAK'));
});
test('Collected info UI: organizer explicitly selects settings, cannot save before reading or invent a default penalty',async()=>{
  const h=setup(true);assert.equal(h.node('Save').disabled,true);assert.equal(h.calls.length,0);await h.node('Load').onclick();
  h.node('Enabled').checked=true;await h.node('Save').onclick();assert.equal(h.calls.length,1);
  h.node('Points').value='40';h.node('Tolerance').value='10';h.node('Cooldown').value='15';await h.node('Save').onclick();
  assert.deepEqual(h.calls[1],{name:'configureCollectedInfo',data:{sessionId:'s',expectedRevision:0,enabled:true,penaltyPoints:40,tolerancePercent:10,cooldownSeconds:15}});
});
test('Collected info UI: started sessions are read-only and switched context clears the configuration',async()=>{
  const h=setup(true);h.respond(async()=>({data:{ok:true,sessionId:'s',status:'RUNNING',config:{enabled:true,revision:1}}}));await h.node('Load').onclick();assert.equal(h.node('Save').disabled,true);
  h.set({sessionId:'other'});h.control.contextChanged();assert.equal(h.node('Save').disabled,true);h.control.dispose();assert.equal(h.node('Organizer'),null);
});
test('Collected info wiring: references stay server-side and agency masters are no longer readable to ordinary players',()=>{
  const rules=fs.readFileSync(new URL('../firestore.rules',import.meta.url),'utf8');
  assert.match(rules,/match \/agencies\/\{docId\} \{\s*allow read, write: if organizer\(\);\s*\}/);
  const app=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),html=fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
  assert.ok(app.includes('SpyCollectedInfo.mountPlayer('));assert.ok(app.includes('SpyCollectedInfo.mountOrganizer('));
  assert.equal(/collection\(["']agencies["']\)/.test(app),false);
  assert.ok(html.includes('src="/collected-info.js"'));assert.ok(html.indexOf('src="/collected-info.js"')<html.indexOf('src="/app.js"'));
  for(const marker of ['localStorage','sessionStorage','getRandomValues','editDistance','approachPhrase'])if(marker!=='getRandomValues')assert.equal(source.includes(marker),false);
});
