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
test('New session UI: mounting is read-free, does not activate any mode, and uses existing create button',()=>{
 const h=setup();assert.equal(h.requests.length,0);assert.equal(h.createButton.disabled,true);assert.equal(h.node('Mode').value,'LEGACY');assert.equal(h.ctx.SpySessionCreation.mount(h.deps),null);
});
test('New session UI: reading options only fetches metadata and never creates, installs or starts',async()=>{
 const h=setup();await h.load();assert.deepEqual(h.requests,[{name:'getNewSessionOptions',data:{}}]);assert.equal(h.createButton.disabled,false);assert.equal(h.node('QrSet').value,'');
});
for(const state of ['READY','RUNNING','PAUSED'])test('New session UI: '+state+' session keeps creation blocked',async()=>{
 const h=setup();Object.assign(h.options.current,{sessionId:'OLD',status:state,canCreate:false});await h.load();await h.createButton.onclick();assert.equal(h.requests.length,1);assert.equal(h.createButton.disabled,true);assert.match(h.node('Status').textContent,/bloquée/);
});
test('New session UI: secure mode needs an explicitly chosen set, experimental and printed-QR acknowledgement',async()=>{
 const h=setup();await h.load();h.node('Mode').value='SECURE';h.node('Mode').onchange();assert.equal(h.createButton.disabled,true);
 h.node('TestAck').checked=true;h.node('TestAck').onchange();assert.equal(h.createButton.disabled,true);
 h.node('QrSet').value='test-set';h.node('QrSet').onchange();assert.equal(h.createButton.disabled,true);
 h.node('QrAck').checked=true;h.node('QrAck').onchange();assert.equal(h.createButton.disabled,false);
});
for(const mode of ['LEGACY','EXPLICIT','SECURE'])test('New session UI: '+mode+' sends the exact selected fields to createSession',async()=>{
 const h=await ready(mode);await h.createButton.onclick();const r=h.requests[1];assert.equal(r.name,'createSession');assert.equal(r.data.newSessionRequest.mode,mode);assert.equal(r.data.newSessionRequest.expectedSessionId,null);assert.match(r.data.newSessionRequest.id,/^NS1_[0-9a-f]{32}$/);
 assert.equal(r.data.courseExpressMode,mode==='LEGACY'?undefined:'ASSIGNED_PAIR_V1');assert.equal(r.data.participationMode,mode==='LEGACY'?undefined:'EXPLICIT_V1');assert.equal(r.data.locationQrSetId,mode==='SECURE'?'test-set':undefined);
 assert.equal(h.requests.length,2);assert.equal(h.created.length,1);assert.equal(h.createButton.disabled,true);assert.match(h.prompts[0],/pas démarrée/);
});
test('New session UI: cancelling final confirmation submits nothing',async()=>{
 const h=await ready();h.confirm(false);await h.createButton.onclick();assert.equal(h.requests.length,1);assert.equal(h.created.length,0);
});
test('New session UI: no set available does not downgrade SECURE silently',async()=>{
 const h=setup();h.options.qrSets=[];await h.load();h.node('Mode').value='SECURE';h.node('Mode').onchange();h.node('TestAck').checked=true;h.node('QrAck').checked=true;h.node('QrAck').onchange();await h.createButton.onclick();assert.equal(h.requests.length,1);
});
test('New session UI: invalid count or too-small capacity does not submit',async()=>{
 const h=await ready();h.node('Capacity').value='10';await h.createButton.onclick();assert.equal(h.requests.length,1);assert.equal(h.prompts.length,0);
});
test('New session UI: lost reply preserves immutable original request despite edited inputs or runtime callback',async()=>{
 const h=await ready();h.respond(async()=>{throw new Error('network');});await h.createButton.onclick();const first=h.requests[1].data;
 h.countInput.value='40';h.ui.observeRuntime({sessionId:'NEW',status:'READY'});assert.equal(h.node('Refresh').disabled,true);
 h.respond(async(_,data)=>({data:{ok:true,sessionId:'NEW',alreadyCreated:true,playerCount:data.playerCount,creation:{mode:'SECURE',locationQrSetId:'test-set',courseExpressMode:'ASSIGNED_PAIR_V1'}}}));
 await h.createButton.onclick();assert.deepEqual(h.requests[2].data,first);assert.equal(h.prompts.length,1);assert.match(h.node('Status').textContent,/déjà enregistrée/);
});
test('New session UI: double click issues one creation request',async()=>{
 const h=await ready();let resolve;h.respond(()=>new Promise(r=>{resolve=r;}));const pending=h.createButton.onclick();await h.createButton.onclick();assert.equal(h.requests.length,2);
 resolve({data:{ok:true,sessionId:'NEW',playerCount:35,alreadyCreated:false,creation:{mode:'SECURE',locationQrSetId:'test-set',courseExpressMode:'ASSIGNED_PAIR_V1'}}});await pending;
});
test('New session UI: definite server refusal requires fresh options and confirmation',async()=>{
 const h=await ready();h.respond(async()=>{throw Object.assign(new Error('refused'),{code:'functions/failed-precondition'});});await h.createButton.onclick();assert.equal(h.createButton.disabled,true);assert.equal(h.node('Refresh').disabled,false);assert.equal(h.created.length,0);
});
test('New session UI: stale runtime invalidates a ready form, never changes a live mode',async()=>{
 const h=await ready();h.ui.observeRuntime({sessionId:'OTHER',status:'RUNNING'});await h.createButton.onclick();assert.equal(h.requests.length,1);assert.equal(h.createButton.disabled,true);
});
test('New session UI: logout or disposal prevents late creation response from changing the dashboard',async()=>{
 const h=await ready();let resolve;h.respond(()=>new Promise(r=>{resolve=r;}));const pending=h.createButton.onclick();h.ui.dispose();resolve({data:{ok:true,sessionId:'NEW',playerCount:35,creation:{mode:'SECURE',locationQrSetId:'test-set',courseExpressMode:'ASSIGNED_PAIR_V1'}}});await pending;assert.equal(h.created.length,0);assert.equal(h.createButton.disabled,true);
});
test('New session UI: wrong project response does not enable creation',async()=>{
 const h=setup();h.options.projectId='other-project';await h.load();assert.equal(h.createButton.disabled,true);
});
test('New session UI wiring: old direct create handler is replaced, mode control lifecycle is registered',()=>{
 const app=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),html=fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
 assert.ok(app.includes('SpySessionCreation.mount('));assert.ok(app.includes('sessionCreationPanel?.observeRuntime'));
 assert.ok(!app.includes('document.getElementById("create").onclick = async () =>'));
 assert.ok(html.indexOf('src="/session-creation.js"')<html.indexOf('src="/app.js"'));assert.ok(html.includes('src="/session-creation.js"'));
});
