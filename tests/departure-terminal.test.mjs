import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const app=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const ui=fs.readFileSync(new URL('../public/departures.js',import.meta.url),'utf8');
const marker='function renderPlayerTerminal(sessionId, playerId, initialPlayer) {';
const start=app.indexOf(marker)+marker.length;
const end=app.indexOf('  currentPlayerSessionId = sessionId;',start);
assert.ok(start>=marker.length && end>start,'Exact terminal lifecycle boundaries must exist');
// Execute the actual lifecycle prefix, not a second implementation of the gate.
const lifecycle=app.slice(start,end);
function setup(initialPlayer={participation:{status:'ACTIVE'}}) {
  const screens=[],messages=[],subscriptions=[]; let stops=0,cameras=0,restored=0;
  const ref=()=>({onSnapshot(next,error){subscriptions.push({next,error}); return ()=>{};}});
  const owned=ref();
  const context=vm.createContext({console,app:{},disposeDepartureTerminal:null,
    currentPlayer:{score:10},currentSession:{status:'RUNNING'},currentPlayerSessionId:'s',currentPlayerId:'p',
    currentNotifications:[{value:'x'}],currentAgencyMissions:{M11:{}},currentScores:{SIS:1},
    stopPlayerListeners:()=>{stops++;},closeQrScanner:()=>{cameras++;},
    errorText:e=>e.message,missionMessage:message=>messages.push(message)});
  vm.runInContext(ui,context);
  const actual=context.SpyDepartures;
  context.SpyDepartures={...actual,renderClosed:args=>screens.push(args)};
  const initialize=vm.runInContext(`(function(sessionId,playerId,initialPlayer,owned){
    const playerRef=owned;
    ${lifecycle}
    return {watch,closeTerminal,setControls: value => {departureControls=value;}};
  })`,context);
  const gate=initialize('s','p',initialPlayer,owned);
  gate.setControls({dispose(){},restorePendingTo(){restored++;}});
  return {gate,initialize,context,owned,ref,subscriptions,screens,messages,
    stats:()=>({stops,cameras,restored})};
}
test('departure terminal: an open terminal delivers its actual snapshot callback',()=>{
  const h=setup(); let delivered=0; h.gate.watch(h.owned,()=>delivered++); h.subscriptions[0].next({}); assert.equal(delivered,1);
});
test('departure terminal: closing stops subscriptions and camera, clears memory and suppresses queued callbacks',()=>{
  const h=setup(); let delivered=0; h.gate.watch(h.owned,()=>delivered++); const before=h.stats();
  h.gate.closeTerminal('Départ enregistré','LEFT'); h.subscriptions[0].next({});
  assert.equal(delivered,0); assert.equal(h.stats().stops,before.stops+1); assert.equal(h.stats().cameras,1);
  assert.equal(h.context.currentPlayer,null); assert.equal(h.context.currentSession,null);
  assert.equal(h.screens[0].status,'LEFT'); assert.equal(h.stats().restored,1);
});
test('departure terminal: a player document permission error closes access without claiming resignation',()=>{
  const h=setup(); h.gate.watch(h.owned,()=>{});
  h.subscriptions[0].error({code:'permission-denied',message:'denied'});
  assert.equal(h.screens[0].status,'ACCESS_LOST'); assert.match(h.screens[0].message,/possible/);
});
test('departure terminal: network failure does not remove the player',()=>{
  const h=setup(); h.gate.watch(h.owned,()=>{}); h.subscriptions[0].error({code:'unavailable',message:'network'});
  assert.equal(h.screens.length,0); assert.equal(h.context.currentPlayer.score,10); assert.deepEqual(h.messages,['network']);
});
test('departure terminal: unrelated collection permissions do not claim a player departure',()=>{
  const h=setup(); h.gate.watch(h.ref(),()=>{}); h.subscriptions[0].error({code:'permission-denied',message:'other collection'});
  assert.equal(h.screens.length,0); assert.deepEqual(h.messages,['other collection']);
});
test('departure terminal: old session callback and pending result cannot close a new terminal',()=>{
  const h=setup(); let delivered=0; h.gate.watch(h.owned,()=>delivered++);
  h.initialize('new','new-player',{participation:{status:'ACTIVE'}},h.ref());
  h.gate.closeTerminal('old result','LEFT'); h.subscriptions[0].next({});
  assert.equal(h.screens.length,0); assert.equal(delivered,0);
});
test('departure terminal: legacy document permission errors do not invent explicit participation',()=>{
  const h=setup({uid:'old'}); h.gate.watch(h.owned,()=>{}); h.subscriptions[0].error({code:'permission-denied',message:'legacy'});
  assert.equal(h.screens.length,0);
});
test('departure terminal: wiring routes all eight subscriptions including the final through the gate and stops interval work',()=>{
  const block=app.slice(app.indexOf(marker),app.indexOf('function missionMessage(',start));
  assert.equal((block.match(/\.onSnapshot\(/g)||[]).length,1);
  assert.equal((block.match(/watch\(/g)||[]).length,8);
  assert.match(block,/watch\(sessionRef.collection\("fieldFinalPublic"\)/);
  assert.match(block,/playerTimer = setInterval\(\(\) => \{\s*if \(terminalClosed \|\| superseded\) return;/);
  assert.match(block,/departureControls\?\.restorePendingTo\(app\)/);
});
