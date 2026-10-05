import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../public/score-audit.js',import.meta.url),'utf8');
class Node {
  constructor(tag){this.tagName=tag;this.children=[];this.style={};this.textContent='';this.disabled=false;}
  append(...nodes){nodes.forEach(n=>this.appendChild(n));} appendChild(n){this.children.push(n);return n;}
  replaceChildren(...nodes){this.children=[...nodes];} setAttribute(){}
}
function setup(){
  const host=new Node('main'),requests=[];const find=(n,id)=>n.id===id?n:n.children.map(c=>find(c,id)).find(Boolean);
  let sessionId='TEST',identity={uid:'org',projectId:'demo-spy-test'};
  const document={createElement:tag=>new Node(tag),getElementById:id=>find(host,id)||null};
  const data={ok:true,sessionId:'TEST',readOnly:true,allConsistent:true,rows:['SIS','CIA','KGB','SDECE'].map(agencyId=>({agencyId,score:10,personalPoints:50,agencyBonus:-40,difference:0,consistent:true}))};
  let respond=async()=>({data});const context=vm.createContext({document});vm.runInContext(source,context);
  const deps={host,getSessionId:()=>sessionId,getIdentity:()=>identity,call:name=>async input=>{requests.push({name,input});return respond();}};
  const ui=context.SpyScoreAudit.mount(deps);
  return{context,deps,ui,requests,host,data,node:id=>document.getElementById('scoreAudit'+id),respond:fn=>{respond=fn;},session:value=>{sessionId=value;},identity:value=>{identity=value;}};
}
test('Score audit UI: mount has no requests and click only reads a four-agency snapshot',async()=>{
  const h=setup();assert.equal(h.requests.length,0);assert.equal(h.context.SpyScoreAudit.mount(h.deps),null);
  await h.node('Check').onclick();assert.equal(h.requests.length,1);assert.equal(h.requests[0].name,'getAgencyScoreBreakdown');assert.equal(h.requests[0].input.sessionId,'TEST');
  assert.equal(h.node('Content').children[0].children[1].children.length,4);assert.match(h.node('Status').textContent,/aucune correction/);
});
test('Score audit UI: reports inconsistency without adding a repair action or making a write request',async()=>{
  const h=setup();h.data.allConsistent=false;h.data.rows[0].consistent=false;h.data.rows[0].difference=1;
  await h.node('Check').onclick();assert.match(h.node('Status').textContent,/incohérent/);assert.equal(h.requests.length,1);
  assert.equal(source.includes('setDoc'),false);assert.equal(source.includes('updateDoc'),false);
});
test('Score audit UI: changing sessions or signing out clears stale information and blocks late responses',async()=>{
  const h=setup();let resolve;h.respond(()=>new Promise(r=>{resolve=r;}));const pending=h.node('Check').onclick();h.session('NEW');h.ui.contextChanged();resolve({data:h.data});await pending;
  assert.equal(h.node('Content').children.length,0);assert.match(h.node('Status').textContent,/partie a changé/);
  h.identity({uid:null,projectId:'demo-spy-test'});h.ui.contextChanged();assert.equal(h.node('Check').disabled,true);
});
test('Score audit UI: errors, no session and disposal never leave a success or cause repeated reads',async()=>{
  const h=setup();h.session(null);h.ui.contextChanged();await h.node('Check').onclick();assert.equal(h.requests.length,0);
  h.session('TEST');h.ui.contextChanged();h.respond(async()=>{throw new Error('PRIVATE_ERROR');});await h.node('Check').onclick();assert.ok(!h.node('Status').textContent.includes('PRIVATE_ERROR'));
  h.ui.dispose();await h.node('Check').onclick();assert.equal(h.requests.length,1);assert.equal(h.node('Content').children.length,0);
});
test('Score audit UI wiring: dashboard owns the lifecycle and module loads before app',()=>{
  const app=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),html=fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
  assert.ok(app.includes('SpyScoreAudit.mount('));assert.ok(app.includes('scoreAudit?.contextChanged()'));assert.ok(app.includes('scoreAudit?.dispose()'));
  const position=html.indexOf('src="/score-audit.js"');assert.ok(position>0&&position<html.indexOf('src="/app.js"'));
});
