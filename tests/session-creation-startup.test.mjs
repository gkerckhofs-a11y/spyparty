import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
const source=fs.readFileSync(new URL('../public/session-creation.js',import.meta.url),'utf8');
const plain=v=>JSON.parse(JSON.stringify(v));
class Node {constructor(tag){this.tagName=tag;this.children=[];this.value='';this.checked=false;this.disabled=false;this.textContent='';}
 appendChild(n){this.children.push(n);n.parentElement=this;return n;}replaceChildren(...nodes){this.children=[];nodes.forEach(n=>this.appendChild(n));}setAttribute(){}
}
function setup(){
 const host=new Node('div'),createButton=new Node('button'),countInput=new Node('input'),routeInput=new Node('input');countInput.value='35';routeInput.value='9';
 const find=(n,id)=>n.id===id?n:n.children.map(c=>find(c,id)).find(Boolean);const document={createElement:t=>new Node(t),getElementById:id=>find(host,id)||null};
 const requests=[],prompts=[],created=[];let confirm=true,identity={uid:'org',projectId:'demo-spy-new'};
 const options={ok:true,projectId:'demo-spy-new',current:{sessionId:null,status:'NONE',canCreate:true},minPlayers:12,maxPlayers:120,qrSets:[{setId:'test-set',locationCount:10}]};
 let response=async(name,data)=>name==='getNewSessionOptions'?{data:plain(options)}:{data:{ok:true,sessionId:'NEW',playerCount:data.playerCount,alreadyCreated:false,creation:{mode:data.newSessionRequest.mode,locationQrSetId:data.locationQrSetId||null,courseExpressMode:data.courseExpressMode}}};
 const ctx=vm.createContext({document,crypto:webcrypto,confirm:message=>{prompts.push(message);return confirm;}});vm.runInContext(source,ctx);
 const deps={host,createButton,countInput,routeInput,getIdentity:()=>identity,onCreated:r=>created.push(r),call:name=>async data=>{requests.push({name,data:plain(data)});return response(name,data);}};
 const ui=ctx.SpySessionCreation.mount(deps);
 return{ui,ctx,deps,options,requests,prompts,created,createButton,countInput,routeInput,node:id=>document.getElementById('newSession'+id),
 confirm:v=>{confirm=v;},identity:v=>{identity=v;},respond:fn=>{response=fn;},load:()=>document.getElementById('newSessionRefresh').onclick()};
}
async function ready(mode='SECURE'){
 const h=setup();await h.load();h.node('Mode').value=mode;h.node('Mode').onchange();h.node('TestAck').checked=true;
 h.node('QrSet').value='test-set';h.node('QrSet').onchange();h.node('QrAck').checked=true;h.node('QrAck').onchange();return h;
}
const settleStartup = () => new Promise(resolve => setImmediate(resolve));

test('New session startup: metadata loads automatically without a click and never resets, creates or starts a game', async()=>{
 const h=setup();assert.match(h.node('Status').textContent,/Vérification/);await settleStartup();
 assert.deepEqual(h.requests,[{name:'getNewSessionOptions',data:{}}]);assert.equal(h.createButton.disabled,false);
 assert.equal(h.prompts.length,0);assert.equal(h.created.length,0);
});
test('New session startup: an immediate manual check does not duplicate the scheduled metadata read', async()=>{
 const h=setup();await h.load();await settleStartup();assert.equal(h.requests.length,1);assert.equal(h.createButton.disabled,false);
});
for(const state of ['READY','RUNNING','PAUSED'])test('New session startup: automatic check explains '+state+' without stopping or overwriting it',async()=>{
 const h=setup();Object.assign(h.options.current,{sessionId:'OLD',status:state,canCreate:false});await settleStartup();
 assert.equal(h.createButton.disabled,true);assert.match(h.node('Status').textContent,/Stop \/ Terminer/);
 assert.deepEqual(h.requests,[{name:'getNewSessionOptions',data:{}}]);assert.equal(h.prompts.length,0);
});
test('New session startup: failed metadata read stays safe and exposes manual retry without losing the page',async()=>{
 const h=setup();h.respond(async()=>{throw new Error('network');});await settleStartup();
 assert.equal(h.createButton.disabled,true);assert.equal(h.node('Refresh').disabled,false);assert.match(h.node('Status').textContent,/indisponibles/);
 h.respond(async()=>({data:plain(h.options)}));await h.load();assert.equal(h.createButton.disabled,false);assert.equal(h.requests.length,2);
});
test('New session startup: closing the dashboard before the scheduled read cancels it',async()=>{
 const h=setup();h.ui.dispose();await settleStartup();assert.equal(h.requests.length,0);assert.equal(h.createButton.disabled,true);
});
test('New session startup: changing organizer identity cancels the scheduled read',async()=>{
 const h=setup();h.identity({uid:'other',projectId:'demo-spy-new'});await settleStartup();assert.equal(h.requests.length,0);assert.equal(h.createButton.disabled,true);
});
test('New session startup: a confirmed end of the blocking game refreshes metadata but sends no new game automatically',async()=>{
 const h=setup();Object.assign(h.options.current,{sessionId:'OLD',status:'RUNNING',canCreate:false});await settleStartup();
 Object.assign(h.options.current,{status:'FINISHED',canCreate:true});h.ui.observeRuntime({sessionId:'OLD',status:'FINISHED'});
 assert.equal(h.createButton.disabled,true);await settleStartup();assert.equal(h.createButton.disabled,false);
 assert.deepEqual(h.requests.map(r=>r.name),['getNewSessionOptions','getNewSessionOptions']);assert.equal(h.created.length,0);
});
test('New session startup: stop during a pending creation does not replace its idempotent request',async()=>{
 const h=await ready();h.respond(async()=>{throw new Error('network');});await h.createButton.onclick();
 h.ui.observeRuntime({sessionId:'OLD',status:'FINISHED'});await settleStartup();
 assert.equal(h.requests.length,2);assert.equal(h.node('Refresh').disabled,true);assert.match(h.createButton.textContent,/MÊME CRÉATION/);
});
