import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../public/gameplay-v2.js',import.meta.url),'utf8');
class Element {
  constructor(tag){this.tagName=tag.toUpperCase();this.children=[];this.value='';this.textContent='';this.hidden=false;this.disabled=false;this.attributes={};}
  append(...values){values.forEach(v=>this.appendChild(v));}
  appendChild(v){v.parentElement=this;this.children.push(v);return v;}
  replaceChildren(...values){this.children=[];this.append(...values);}
  setAttribute(k,v){this.attributes[k]=v;}
  remove(){if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(c=>c!==this);}
}
const plain=v=>JSON.parse(JSON.stringify(v));
const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
function setup(){
  const intelHost=new Element('div'),missionHost=new Element('div'),requests=[],timers=[],traps=[];
  let c={sessionId:'s',playerId:'a',player:{agencyId:'SIS'},session:{status:'RUNNING',gameplayRules:{version:2}}};
  const model={ok:true,sessionId:'s',playerId:'a',version:2,phrasePenalty:50,phraseTolerance:90,
    final:{complete:false,ready:false,gateReady:true,activeCount:2,deliveredCount:1,positions:[1,3],rosterRevision:4,myLetter:{letter:'H',position:1},points:300}};
  let response=async(name)=>({data:name==='getGameplayV2Status'?model:{ok:true,status:'SUCCESS',message:'Transmission confirmée.'}});
  const context=vm.createContext({document:{hidden:false,createElement:tag=>new Element(tag)},Date,
    setInterval:fn=>{timers.push(fn);return timers.length;},clearInterval:i=>{timers[i-1]=null;},
    localStorage:new Proxy({},{get(){traps.push('storage');throw new Error('No storage');}})});
  vm.runInContext(source,context);
  const ui=context.SpyGameplayV2.mount({intelHost,missionHost,getContext:()=>c,call:name=>async data=>{requests.push({name,data:plain(data)});return response(name,data);}});
  const intel=intelHost.children[0],final=missionHost.children[0];
  return {context,ui,intel,final,requests,timers,traps,model,
    state:()=>c,setState:x=>{c=x;},respond:fn=>{response=fn;},
    infoInput:intel.children.find(n=>n.tagName==='TEXTAREA'),agency:intel.children.find(n=>n.tagName==='SELECT'),
    infoButton:intel.children.find(n=>n.tagName==='BUTTON'),
    finalInput:final.children.find(n=>n.tagName==='INPUT'),finalButton:final.children.find(n=>n.tagName==='BUTTON')};
}
test('Gameplay V2 UI: assigned race shows exact names safely, not arbitrary QR directions',()=>{
  const h=setup(),player={courseAssignment:{targets:[{id:'D04',name:'Valise diplomatique'},{id:'D06',name:'<Radio>'}]},missions:{M13:{scannedLocations:['D04']}}};
  const html=h.context.SpyGameplayV2.courseHtml(player,esc);assert.match(html,/Valise diplomatique/);assert.match(html,/&lt;Radio&gt;/);assert.match(html,/✓ /);assert.match(html,/Les autres QR ne comptent pas/);
});
test('Gameplay V2 UI: legacy session hides the new panels and performs no new API request',async()=>{
  const h=setup();h.setState({...h.state(),session:{status:'RUNNING'}});await h.ui.update(true);assert.equal(h.requests.length,0);assert.equal(h.intel.hidden,true);assert.equal(h.final.hidden,true);h.ui.dispose();
});
test('Gameplay V2 UI: current letters, positions and configurable penalties displayed without fetching other agencies protocols',async()=>{
  const h=setup();await h.ui.update(true);assert.equal(h.requests[0].name,'getGameplayV2Status');
  assert.match(h.final.children.map(n=>n.textContent).join(' '),/POSITION 1/);assert.match(h.final.children.map(n=>n.textContent).join(' '),/1 · 3/);
  assert.ok(!h.agency.children.some(n=>n.value==='SIS'));assert.equal(h.finalButton.disabled,true);assert.deepEqual(h.traps,[]);h.ui.dispose();
});
test('Gameplay V2 UI: full phrase sent with target and owner context; double click is blocked while response is pending',async()=>{
  const h=setup();await h.ui.update(true);let resolve;h.respond(()=>new Promise(r=>{resolve=r;}));h.agency.value='CIA';h.infoInput.value='Une phrase complète entendue';
  const pending=h.infoButton.onclick();await h.infoButton.onclick();assert.equal(h.requests.length,2);assert.deepEqual(h.requests[1],{name:'submitCollectedInfo',data:{sessionId:'s',playerId:'a',targetAgencyId:'CIA',phrase:'Une phrase complète entendue'}});
  resolve({data:{ok:true,status:'SUCCESS',message:'CIA perd 50 points.'}});await pending;assert.equal(h.infoInput.value,'');h.ui.dispose();
});
test('Gameplay V2 UI: finale sends password and roster revision, not the previous four Checkmate answers',async()=>{
  const h=setup();h.model.final.ready=true;await h.ui.update(true);h.finalInput.value='HK';await h.finalButton.onclick();
  const sent=h.requests.find(r=>r.name==='submitCheckmate');assert.deepEqual(sent.data,{sessionId:'s',playerId:'a',password:'HK',rosterRevision:4});assert.equal(h.finalInput.value,'');h.ui.dispose();
});
test('Gameplay V2 UI: pause disables both transmissions and closing suppresses a stale result',async()=>{
  const h=setup();await h.ui.update(true);h.setState({...h.state(),session:{...h.state().session,status:'PAUSED'}});await h.ui.update(true);
  assert.equal(h.infoButton.disabled,true);assert.equal(h.finalButton.disabled,true);
  h.setState({...h.state(),session:{...h.state().session,status:'RUNNING'}});await h.ui.update(true);
  let resolve;h.respond(()=>new Promise(r=>{resolve=r;}));h.agency.value='CIA';h.infoInput.value='Une phrase secrète complète';const pending=h.infoButton.onclick();h.ui.dispose();
  resolve({data:{status:'SUCCESS',message:'A stale result'}});await pending;
  assert.ok(!h.intel.children.some(n=>n.textContent==='A stale result'));assert.ok(h.timers.every(t=>t===null));assert.equal(h.finalInput.value,'');
});
test('Gameplay V2 wiring: prior bottom navigation and old rules remain outside the new-mode condition',()=>{
  const app=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8'),html=fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
  assert.ok(app.includes('gameplayControls?.dispose()'));assert.ok(app.includes('SpyGameplayV2.mount('));assert.ok(app.includes('currentSession?.gameplayRules?.version === 2'));
  for(const field of ['check-target','check-location','check-time','check-code'])assert.ok(app.includes(field));
  assert.ok(html.indexOf('src="/gameplay-v2.js"')<html.indexOf('src="/app.js"'));assert.ok(!source.includes('localStorage'));
});
