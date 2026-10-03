import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const app=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const ui=fs.readFileSync(new URL('../public/scan-routing.js',import.meta.url),'utf8');
const locationQrSource=fs.readFileSync(new URL('../public/location-qr.js',import.meta.url),'utf8');
function extract(a,b){const start=app.indexOf(a),end=app.indexOf(b,start);assert.ok(start>=0&&end>start);return app.slice(start,end);}
const processSource=extract('async function processScannedLocation(','async function openQrScanner(');
const renderSource=extract('async function renderLocation(','function renderOperationScreen(');
const plain=v=>JSON.parse(JSON.stringify(v));
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return{promise,resolve};};
function fixture(){
  const requests=[],operations=[],choices=[],errors=[],loads=[];let respond=async(name,data)=>name==='getScanMissionChoices'
    ?{data:{...data,choices:[{missionId:'M05',name:'Safe Route',scope:'PERSONAL'}]}}
    :{data:{location:{id:data.locationId},operation:{missionId:data.missionId}}};
  const context=vm.createContext({console,app:{},qrScanGeneration:5,locationScanPending:false,locationRenderGeneration:0,
    currentPlayerSessionId:'s',currentPlayerId:'a',currentPlayer:{agencyId:'SIS'},activeAgentToken:'token',
    closeQrScanner:()=>{context.qrScanGeneration++;},stopPlayerListeners:()=>{},applyPlayerVisuals:()=>{},
    renderLoading:text=>loads.push(text),errorText:e=>e.message,renderPlayerError:e=>errors.push(e),
    renderOperationScreen:(...args)=>operations.push(args),playerTerminalUrl:()=>'/return',
    SpyScanRouting:{showChoices:options=>choices.push(options)},
    call:name=>async data=>{requests.push({name,data:plain(data)});return respond(name,data);}});
  vm.runInContext(locationQrSource,context);
  vm.runInContext(processSource+'\n'+renderSource,context);
  return{context,requests,operations,choices,errors,loads,respond:fn=>{respond=fn;}};
}
test('Scan UI: mission-button scanner keeps the mission captured on opening',async()=>{
  const h=fixture();await h.context.processScannedLocation('D03',{generation:5,sessionId:'s',playerId:'a',missionId:'M05'});
  assert.deepEqual(h.requests,[{name:'scanLocation',data:{sessionId:'s',playerId:'a',locationId:'D03',missionId:'M05'}}]);
  assert.equal(h.operations[0][4].missionId,'M05');assert.equal(h.choices.length,0);
});
test('Scan UI: callbacks from a closed scanner or another player/session cannot submit',async()=>{
  for(const patch of [{generation:4},{sessionId:'other'},{playerId:'other'}]){
    const h=fixture();await h.context.processScannedLocation('D03',{generation:5,sessionId:'s',playerId:'a',missionId:'M05',...patch});assert.equal(h.requests.length,0);
  }
});
test('Scan UI: double detection submits once while a location call is pending',async()=>{
  const h=fixture(),d=deferred();h.respond(()=>d.promise);const c={generation:5,sessionId:'s',playerId:'a',missionId:'M05'};
  const pending=h.context.processScannedLocation('D03',c);await h.context.processScannedLocation('D03',c);assert.equal(h.requests.length,1);
  d.resolve({data:{location:{id:'D03'},operation:{missionId:'M05'}}});await pending;
});
test('Scan UI: externally opened QR first reads choices and never validates automatically',async()=>{
  const h=fixture();await h.context.renderLocation('s','a',{agencyId:'SIS'},'D03');
  assert.equal(h.requests.length,1);assert.equal(h.requests[0].name,'getScanMissionChoices');assert.equal(h.operations.length,0);
  assert.equal(h.choices.length,1);await h.choices[0].onSelect('M05');
  assert.equal(h.requests[1].name,'scanLocation');assert.equal(h.requests[1].data.missionId,'M05');
});
test('Scan UI: a context-free in-app location uses the same chooser, not a priority guess',async()=>{
  const h=fixture();await h.context.processScannedLocation('D03');assert.equal(h.requests[0].name,'getScanMissionChoices');assert.equal(h.operations.length,0);
});
test('Scan UI: a different mission returned by an outdated backend is not presented as success',async()=>{
  const h=fixture();h.respond(async()=>({data:{operation:{missionId:'M11'}}}));
  await h.context.renderLocation('s','a',{},'D03','M05');assert.equal(h.operations.length,0);assert.match(h.errors[0],/mission choisie/);
});
test('Scan UI: a late response cannot replace a newer operation screen',async()=>{
  const h=fixture(),d=deferred();h.respond(()=>d.promise);const pending=h.context.renderLocation('s','a',{},'D03','M05');
  h.context.locationRenderGeneration++;d.resolve({data:{operation:{missionId:'M05'}}});await pending;assert.equal(h.operations.length,0);
});
test('Scan UI: stale chooser buttons cannot validate after a newer view was opened',async()=>{
  const h=fixture();await h.context.renderLocation('s','a',{},'D03');h.context.locationRenderGeneration++;
  await h.choices[0].onSelect('M05');assert.equal(h.requests.length,1);
});
test('Scan UI: choices for a different identity are rejected instead of rendered',async()=>{
  const h=fixture();h.respond(async()=>({data:{sessionId:'other',playerId:'a',locationId:'D03',choices:[]}}));
  await h.context.renderLocation('s','a',{},'D03');assert.equal(h.choices.length,0);assert.match(h.errors[0],/non confirmé/);
});
test('Scan UI: missing identity prevents in-app location submission',async()=>{
  const h=fixture();h.context.currentPlayer=null;await h.context.processScannedLocation('D03');assert.equal(h.requests.length,0);
});
test('Scan UI: camera decoding forwards the immutable opening context without manual location input',()=>{
  const scanner=extract('async function openQrScanner(','async function runOrganizer(');
  assert.match(scanner,/const scanContext = Object.freeze/);
  assert.equal((scanner.match(/processScannedLocation\(loc, scanContext\)/g)||[]).length,1);
  assert.ok(!scanner.includes("parseLocationQr(manual.value)"));
  assert.ok(!scanner.includes("VALIDER LE POINT"));
});
test('Scan UI: the obsolete window-load validator no longer makes a parallel token-only request',async()=>{
  const old=extract('async function handleDirectLocation08_() {','window.addEventListener("load",');
  const calls=[];const context=vm.createContext({call:(...args)=>calls.push(args)});vm.runInContext(old,context);await context.handleDirectLocation08_();
  assert.equal(calls.length,0);assert.ok(!old.includes('scanLocation'));
});
class Node {
  constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.textContent='';}
  append(...items){this.children.push(...items);} appendChild(item){this.children.push(item);} replaceChildren(...items){this.children=items;}
  setAttribute(){}
}
function chooser(){const context=vm.createContext({document:{createElement:tag=>new Node(tag)}});vm.runInContext(ui,context);return{api:context.SpyScanRouting,host:new Node('main')};}
test('Scan chooser: even one option needs a click before any validation',async()=>{
  const h=chooser(),chosen=[];const controls=h.api.showChoices({host:h.host,locationId:'D03',choices:[{missionId:'M05',name:'Safe Route',scope:'PERSONAL'}],returnUrl:'/return',errorText:e=>e.message,onSelect:id=>chosen.push(id)});
  assert.equal(chosen.length,0);await controls.buttons[0].onclick();assert.deepEqual(chosen,['M05']);
});
test('Scan chooser: simultaneous clicks cannot validate two missions from one QR',async()=>{
  const h=chooser(),d=deferred(),chosen=[];const c=h.api.showChoices({host:h.host,locationId:'D03',choices:[{missionId:'M05',name:'Safe Route'},{missionId:'M11',name:'Flash'}],returnUrl:'/return',errorText:e=>e.message,onSelect:id=>{chosen.push(id);return d.promise;}});
  const p=c.buttons[0].onclick();await c.buttons[1].onclick();assert.deepEqual(chosen,['M05']);d.resolve();await p;
});
test('Scan chooser: zero options gives a return path, not a fabricated mission',()=>{
  const h=chooser();const c=h.api.showChoices({host:h.host,locationId:'D03',choices:[],returnUrl:'/return',onSelect:()=>{throw new Error('Should not run');},errorText:e=>e.message});
  assert.equal(c.buttons.length,0);assert.match(c.status.textContent,/Aucune mission/);
});
test('Scan chooser: mission labels are text, not executable markup',()=>{
  const h=chooser();const c=h.api.showChoices({host:h.host,locationId:'D03',choices:[{missionId:'M05',name:'<img onerror=x>'}],returnUrl:'/return',onSelect:()=>{},errorText:e=>e.message});
  assert.match(c.buttons[0].textContent,/<img/);assert.equal(c.buttons[0].children.length,0);
});
test('Scan UI wiring: chooser loads before app.js; no QR generation or lower navigation change',()=>{
  const html=fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
  assert.ok(html.includes('src="/scan-routing.js"'));assert.ok(html.indexOf('src="/scan-routing.js"')<html.indexOf('src="/app.js"'));
  const links=app.match(/const result = await call\("scanLocation"\)\(\{ sessionId, playerId, \.\.\.scanFields, missionId: selectedMissionId \}\)/g)||[];
  assert.equal(links.length,1);
});


test('Scan UI lifecycle: opening a location disposes the prior terminal callbacks',async()=>{
  const h=fixture();let disposed=0;h.context.disposeDepartureTerminal=()=>{disposed++;};
  await h.context.renderLocation('s','a',{},'D03');assert.equal(disposed,1);
  assert.match(app,/function renderPlayerTerminal\(sessionId, playerId, initialPlayer\) \{\s*if \(typeof locationRenderGeneration !== "undefined"\) locationRenderGeneration\+\+;/);
});
