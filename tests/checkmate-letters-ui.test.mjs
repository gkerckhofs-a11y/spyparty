import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../public/checkmate-letters.js',import.meta.url),'utf8');
class Element {
  constructor(tag){this.tagName=tag.toUpperCase();this.children=[];this.value='';this.textContent='';this.hidden=false;this.disabled=false;this.attributes={};}
  append(...values){values.forEach(v=>this.appendChild(v));}
  appendChild(v){v.parentElement=this;this.children.push(v);return v;}
  replaceChildren(...values){this.children=[];this.append(...values);}
  setAttribute(k,v){this.attributes[k]=v;}
  remove(){if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(c=>c!==this);}
}
const plain=v=>JSON.parse(JSON.stringify(v));
function setup(){
  const missionHost=new Element('div'),requests=[],timers=[],traps=[];
  let c={uid:'phone-a',sessionId:'s',playerId:'a',player:{agencyId:'SIS',participation:{status:'ACTIVE'}},session:{status:'RUNNING',checkmateLetters:{version:1,completionPolicy:'TREATED'}}};
  const model={ok:true,sessionId:'s',playerId:'a',version:1,completionPolicy:'TREATED',
    final:{complete:false,ready:false,gateReady:true,activeCount:2,deliveredCount:1,positions:[1,3],rosterRevision:4,myLetter:{letter:'H',position:1},points:300}};
  let response=async()=>({data:model});
  const context=vm.createContext({document:{hidden:false,createElement:tag=>new Element(tag)},Date,
    setInterval:fn=>{timers.push(fn);return timers.length;},clearInterval:i=>{timers[i-1]=null;},
    localStorage:new Proxy({},{get(){traps.push('storage');throw new Error('No storage');}})});
  vm.runInContext(source,context);
  const ui=context.SpyCheckmateLetters.mount({missionHost,getContext:()=>c,call:name=>async data=>{requests.push({name,data:plain(data)});return response(name,data);}});
  const card=missionHost.children[0],byId=id=>card.children.find(n=>n.id===id);
  return {ui,context,card,requests,timers,traps,model,state:()=>c,setState:x=>{c=x;},respond:fn=>{response=fn;},
    input:byId('checkmatePassword'),send:byId('checkmateSend'),refresh:byId('checkmateRefresh'),letter:byId('checkmateMyLetter'),result:byId('checkmateResult')};
}
test('Checkmate letters UI: historical session has no extra request or panel',async()=>{
  const h=setup();h.setState({...h.state(),session:{status:'RUNNING'}});await h.ui.update(true);assert.equal(h.card.hidden,true);assert.equal(h.requests.length,0);assert.equal(h.send.disabled,true);h.ui.dispose();
});
test('Checkmate letters UI: only own letter and ordered current positions appear, without secret persistence',async()=>{
  const h=setup();await h.ui.update(true);assert.equal(h.requests[0].name,'getCheckmateLettersStatus');assert.match(h.letter.textContent,/H · POSITION 1/);
  assert.match(h.card.children.map(n=>n.textContent).join(' '),/1 · 3/);assert.equal(h.send.disabled,true);assert.deepEqual(h.traps,[]);h.ui.dispose();
});
test('Checkmate letters UI: password and revision are sent instead of the old four fields and double click is suppressed',async()=>{
  const h=setup();h.model.final.ready=true;await h.ui.update(true);let resolve;
  h.respond((name)=>name==='submitCheckmate'?new Promise(r=>{resolve=r;}):Promise.resolve({data:{...h.model,final:{...h.model.final,ready:false,complete:true}}}));
  h.input.value='H K';const pending=h.send.onclick();await h.send.onclick();assert.equal(h.requests.filter(r=>r.name==='submitCheckmate').length,1);
  assert.deepEqual(h.requests.at(-1).data,{sessionId:'s',playerId:'a',password:'H K',rosterRevision:4});
  resolve({data:{ok:true,status:'SUCCESS',points:300,message:'Checkmate enregistré.'}});await pending;assert.equal(h.input.value,'');assert.equal(h.send.disabled,true);h.ui.dispose();
});
test('Checkmate letters UI: pause or departure disables transmissions and resuming rechecks the server',async()=>{
  const h=setup();h.model.final.ready=true;await h.ui.update(true);h.setState({...h.state(),session:{...h.state().session,status:'PAUSED'}});await h.ui.update(true);
  assert.equal(h.send.disabled,true);assert.equal(h.input.disabled,true);h.setState({...h.state(),session:{...h.state().session,status:'RUNNING'}});await h.ui.update(true);assert.equal(h.send.disabled,false);
  h.setState({...h.state(),player:{...h.state().player,participation:{status:'LEFT'}}});await h.ui.update(true);assert.equal(h.card.hidden,true);assert.equal(h.send.disabled,true);h.ui.dispose();
});
test('Checkmate letters UI: identity change disposes the panel and suppresses a queued private reply',async()=>{
  const h=setup();let resolve;h.respond(()=>new Promise(r=>{resolve=r;}));const pending=h.ui.update(true);
  h.setState({...h.state(),uid:'new-phone'});await h.ui.update(true);resolve({data:h.model});await pending;
  assert.equal(h.letter.textContent,'');assert.equal(h.send.disabled,true);assert.ok(h.timers.every(t=>t===null));assert.equal(h.card.parentElement.children.length,0);
});
test('Checkmate letters UI: malformed status fails closed, and unconfirmed responses never show raw server errors',async()=>{
  const h=setup();h.respond(async()=>({data:{...h.model,final:{...h.model.final,positions:[1,1],ready:true}}}));await h.ui.update(true);assert.equal(h.send.disabled,true);assert.match(h.result.textContent,/indisponible/);
  h.respond(async name=>{if(name==='submitCheckmate')throw new Error('PRIVATE DEBUG DETAIL');return {data:h.model};});h.model.final.ready=true;await h.ui.update(true);h.input.value='HK';await h.send.onclick();
  assert.ok(!h.result.textContent.includes('PRIVATE DEBUG DETAIL'));assert.equal(h.input.value,'HK');h.ui.dispose();
});
test('Checkmate letters UI: alternate completion policy explicitly warns that a failed mission can block the final',async()=>{
  const h=setup();h.model.completionPolicy='SUCCESS_ONLY';await h.ui.update(true);assert.match(h.card.children.map(n=>n.textContent).join(' '),/Un échec ou un abandon peut bloquer/);h.ui.dispose();
});
test('Checkmate letters wiring: old fields stay behind the historical path and new scripts precede app startup',()=>{
  const app=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),html=fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8'),creation=fs.readFileSync(new URL('../public/session-creation.js',import.meta.url),'utf8');
  assert.ok(app.includes('checkmateControls?.dispose()'));assert.ok(app.includes('SpyCheckmateLetters.mount('));assert.ok(app.includes('currentSession?.checkmateLetters?.version === 1'));
  for(const field of ['check-target','check-location','check-time','check-code'])assert.ok(app.includes(field));
  assert.ok(html.indexOf('src="/checkmate-letters.js"')<html.indexOf('src="/app.js"'));
  assert.ok(creation.includes('letters.checked = false'));assert.ok(creation.includes('letterPolicy.value = ""'));assert.ok(creation.includes('data.checkmateLetters = Object.freeze'));
});
