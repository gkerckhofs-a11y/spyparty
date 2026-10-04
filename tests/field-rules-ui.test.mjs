import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const helper=fs.readFileSync(new URL('../public/field-rules-ui.js',import.meta.url),'utf8');
const app=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
function fixture(){const ctx=vm.createContext({});vm.runInContext(helper,ctx);return ctx.SpyFieldUI;}
test('Field UI: assigned destinations are names plus IDs, not two arbitrary QR',()=>{
  const ui=fixture(),html=ui.race({assignedLocations:[{id:'D04',name:'Valise diplomatique'},{id:'D05',name:'Archives'}],scannedLocations:['D04']});
  assert.match(html,/Valise diplomatique/);assert.match(html,/Archives/);assert.match(html,/D04/);assert.match(html,/D05/);assert.match(html,/Les autres QR ne comptent pas/);assert.match(html,/✓/);
  assert.match(ui.race({}),/cours d’attribution/);
});
test('Field UI: final letter is withheld until present and old four-answer form is not in new finale',()=>{
  const ui=fixture(),state={status:'COLLECTING',participantCount:8,finishedCount:1,letterCount:8};
  const locked=ui.finale({},state);assert.match(locked,/Votre lettre sera disponible/);assert.match(locked,/disabled/);
  const ready=ui.finale({finalPieces:[{position:3,letter:'K'}]},{...state,status:'ACTIVE'});
  assert.match(ready,/3 : <strong>K/);assert.match(ready,/field-password/);for(const key of ['check-target','check-location','check-time','check-code'])assert.ok(!ready.includes(key));
  assert.match(ui.finale({}, {...state,status:'COMPLETE'}),/CHECKMATE ACCOMPLI/);
});
test('Field UI: collector requires both phrases and excludes own agency from targets',()=>{
  const html=fixture().collector({agencyId:'SIS'},{collectedIntelPenalty:45});
  for(const id of ['field-approach','field-response','field-target'])assert.ok(html.includes(id));
  assert.ok(!html.includes('value="SIS"'));assert.ok(html.includes('value="CIA"'));assert.match(html,/45 points/);assert.match(html,/Une seule pénalité/);
});
test('Field UI: displayed names and letters are escaped, no raw markup injection',()=>{
  const ui=fixture();assert.ok(!ui.race({assignedLocations:[{id:'D01',name:'<img src=x>'},{id:'D02',name:'Archives'}]}).includes('<img'));
  assert.ok(ui.finale({finalPieces:[{position:1,letter:'<bad>'}]},{}).includes('&lt;bad&gt;'));
});
function actionFixture(){
  const requests=[],messages=[],nodes=new Map();
  for(const [id,value] of Object.entries({'field-target':'CIA','field-approach':'phrase one','field-response':'phrase two','field-password':'AB'}))nodes.set(id,{value});
  nodes.set('field-feedback',{textContent:''});
  let resolve;const ctx=vm.createContext({fieldUiEnabled:()=>true,currentPlayerSessionId:'s',currentPlayerId:'p',currentPlayer:{},fieldActionsPending:new Set(),fieldFinalState:null,
    document:{getElementById:id=>nodes.get(id)},missionMessage:(...args)=>messages.push(args),errorText:e=>e.message,renderMissionBoard:()=>{},
    call:name=>async data=>{requests.push({name,data});return {data:{status:'SUCCESS',message:'done'}};}});
  const start=app.indexOf('async function handleFieldAction(');assert.ok(start>0);
  vm.runInContext(app.slice(start),ctx);return{ctx,requests,messages,nodes};
}
test('Field UI: actual action handlers send only intended input fields to the correct callables',async()=>{
  const h=actionFixture();await h.ctx.handleFieldAction('field-collect',{disabled:false});assert.equal(h.requests[0].name,'submitCollectedProtocols');
  assert.deepEqual(JSON.parse(JSON.stringify(h.requests[0].data)),{sessionId:'s',playerId:'p',targetAgencyId:'CIA',approachPhrase:'phrase one',confirmationPhrase:'phrase two'});
  await h.ctx.handleFieldAction('field-final',{disabled:false});assert.equal(h.requests[1].name,'submitCheckmate');assert.equal(h.requests[1].data.password,'AB');
});
test('Field UI: duplicate clicks are suppressed and late replies cannot write another player screen',async()=>{
  const h=actionFixture();let release;h.ctx.call=name=>data=>{h.requests.push({name,data});return new Promise(r=>{release=r;});};
  const pending=h.ctx.handleFieldAction('field-collect',{disabled:false});await h.ctx.handleFieldAction('field-collect',{disabled:false});assert.equal(h.requests.length,1);
  h.ctx.currentPlayerId='another';release({data:{status:'SUCCESS',message:'old'}});await pending;assert.equal(h.nodes.get('field-feedback').textContent,'');
});
test('Field UI wiring: new helper loads before app; terminal has form, rules and final subscription',()=>{
  const html=fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
  assert.ok(html.indexOf('src="/field-rules-ui.js"')<html.indexOf('src="/app.js"'));
  assert.ok(app.includes('SpyFieldUI.finale('));assert.ok(app.includes('SpyFieldUI.collector('));assert.ok(app.includes('SpyFieldUI.rules('));
  assert.ok(app.includes('collection("fieldFinalPublic")'));assert.ok(app.includes('prepareFieldAccess(sessionId, playerId)'));
});
