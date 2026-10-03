import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source = fs.readFileSync(new URL('../public/departures.js', import.meta.url), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const deferred = () => { let resolve, reject; const promise = new Promise((a,b) => { resolve=a; reject=b; }); return { promise, resolve, reject }; };

// Deliberately a DOM double, not a browser/accessibility or visual test.
class Element {
  constructor(tag, doc) { this.tagName=tag.toUpperCase(); this.doc=doc; this.children=[]; this.attributes={}; this.value=''; this.disabled=false; this.hidden=false; this.textContent=''; }
  append(...nodes) { nodes.forEach(node => this.appendChild(node)); }
  appendChild(node) { node.parentElement=this; this.children.push(node); return node; }
  replaceChildren(...nodes) { this.children=[]; this.append(...nodes); }
  setAttribute(name,value) { this.attributes[name]=value; }
  focus() { this.doc.focused=this; }
  set innerHTML(value) { this.children=[]; this.html=value; }
  get innerHTML() { return this.html || ''; }
}
function setup() {
  const document = { roots: [], createElement(tag) { return new Element(tag,this); },
    getElementById(id) { const visit = node => node.id===id ? node : node.children.map(visit).find(Boolean); return this.roots.map(visit).find(Boolean) || null; } };
  const host=document.createElement('main'); document.roots.push(host);
  const requests=[], confirmations=[]; let confirmValue=true, respond=async () => ({data:{}}), currentSession='s';
  const root={document,console,confirm(message) { confirmations.push(message); return confirmValue; }};
  const context=vm.createContext(root); vm.runInContext(source,context);
  const state={sessionId:'s',playerId:'b',session:{participationMode:'EXPLICIT_V1',status:'RUNNING'},
    player:{agentCode:'008',participation:{status:'ACTIVE',revision:1}}};
  const exits=[];
  const deps={host,call:name => async data => { requests.push({name,data:plain(data)}); return respond(name,data); },
    getSessionId:()=>currentSession, getContext:()=>state, errorText:e=>e.message, onExit:(message,status)=>exits.push({message,status})};
  return {document,host,api:root.SpyDepartures,requests,confirmations,state,exits,deps,
    respond:fn=>{respond=fn;}, confirm:value=>{confirmValue=value;}, session:value=>{currentSession=value;},
    node:id=>document.getElementById(id)};
}
function roster(sessionId='s',status='RUNNING') {
  return {data:{ok:true,sessionId,status,activeCount:1,players:[
    {playerId:'b',agentCode:'008',agencyId:'SIS',status:'ACTIVE',revision:1},
    {playerId:'a',agentCode:'K12-845',agencyId:'KGB',status:'NOT_JOINED',revision:0},
    {playerId:'c',agentCode:'OSS104',agencyId:'SDECE',status:'REMOVED',revision:2}
  ]}};
}
function result(data,status,extra={}) { return {data:{ok:true,sessionId:data.sessionId,playerId:data.playerId,status,revision:data.expectedRevision+1,...extra}}; }
async function organizer() { const h=setup(); h.respond(async()=>roster()); h.ui=h.api.mountOrganizer(h.deps); await h.node('departureRefresh').onclick(); h.node('departureSelect').value='b'; h.node('departureSelect').onchange(); return h; }
const error = code => Object.assign(new Error('Simulated '+code),{code:'functions/'+code});

test('departure UI: mounting is idempotent and makes no network request',()=>{
  const h=setup(); assert.ok(h.api.mountOrganizer(h.deps)); assert.equal(h.api.mountOrganizer(h.deps),null);
  assert.ok(h.api.mountPlayer(h.deps)); assert.equal(h.api.mountPlayer(h.deps),null); assert.equal(h.requests.length,0);
});
test('departure UI: organizer must load and select before any removal',async()=>{
  const h=setup(); h.api.mountOrganizer(h.deps); assert.equal(h.node('departureRemove').disabled,true);
  h.respond(async()=>roster()); await h.node('departureRefresh').onclick();
  assert.equal(h.requests.length,1); assert.equal(h.requests[0].name,'getParticipationRoster');
  assert.equal(h.node('departureRemove').disabled,true); assert.equal(h.node('departureCounts').textContent,'1 participants actifs');
});
test('departure UI: cancelling confirmation sends no mutation',async()=>{
  const h=await organizer(); h.confirm(false); await h.node('departureRemove').onclick();
  assert.equal(h.requests.length,1); assert.match(h.confirmations[0],/008/);
});
test('departure UI: confirmed removal uses exact player id and revision, never the displayed code',async()=>{
  const h=await organizer(); h.respond(async(_,data)=>result(data,'REMOVED')); await h.node('departureRemove').onclick();
  assert.deepEqual(h.requests[1],{name:'removeParticipant',data:{sessionId:'s',playerId:'b',expectedRevision:1,confirm:true}});
  assert.equal(h.node('departureRemove').disabled,true); assert.match(h.node('departureResult').textContent,/Retrait enregistré/);
});
test('departure UI: a never-joined card can be selected; a removed card cannot',async()=>{
  const h=await organizer(); h.node('departureSelect').value='a'; h.node('departureSelect').onchange(); assert.equal(h.node('departureRemove').disabled,false);
  h.node('departureSelect').value='c'; h.node('departureSelect').onchange(); assert.equal(h.node('departureRemove').disabled,true);
});
test('departure UI: organizer double-click sends one mutation only',async()=>{
  const h=await organizer(); const d=deferred(); h.respond(()=>d.promise); const first=h.node('departureRemove').onclick();
  await h.node('departureRemove').onclick(); assert.equal(h.requests.length,2); d.resolve(result(h.requests[1].data,'REMOVED')); await first;
});
test('departure UI: an uncertain removal retries the original confirmed request',async()=>{
  const h=await organizer(); h.respond(async()=>{throw error('unavailable');}); await h.node('departureRemove').onclick();
  assert.equal(h.node('departureRefresh').disabled,true); assert.match(h.node('departureResult').textContent,/incertain/);
  h.respond(async(_,data)=>result(data,'REMOVED')); await h.node('departureRemove').onclick();
  assert.deepEqual(h.requests[1],h.requests[2]); assert.equal(h.confirmations.length,1);
});
test('departure UI: stale revisions require reloading and a fresh confirmation',async()=>{
  const h=await organizer(); h.respond(async()=>{throw error('failed-precondition');}); await h.node('departureRemove').onclick();
  assert.equal(h.node('departureRemove').disabled,true); assert.equal(h.node('departureRefresh').disabled,false);
  assert.match(h.node('departureResult').textContent,/Actualisez/);
});
test('departure UI: warning distinguishes committed removal from failed Full Cell synchronization',async()=>{
  const h=await organizer(); h.respond(async(_,data)=>result(data,'REMOVED',{reconciliationPending:true})); await h.node('departureRemove').onclick();
  assert.match(h.node('departureResult').textContent,/Retrait enregistré.*Full Cell/); assert.equal(h.node('departureRemove').disabled,true);
});
test('departure UI: finished session roster stays read-only',async()=>{
  const h=setup(); h.respond(async()=>roster('s','FINISHED')); h.api.mountOrganizer(h.deps); await h.node('departureRefresh').onclick();
  h.node('departureSelect').value='b'; h.node('departureSelect').onchange(); await h.node('departureRemove').onclick();
  assert.equal(h.requests.length,1); assert.equal(h.node('departureRemove').disabled,true);
});
test('departure UI: switching session invalidates old selection without a request',async()=>{
  const h=await organizer(); h.session('new'); h.ui.contextChanged(); await h.node('departureRemove').onclick();
  assert.equal(h.requests.length,1); assert.equal(h.node('departureSelect').value,'');
});
test('departure UI: delayed roster response cannot populate a different session',async()=>{
  const h=setup(); const d=deferred(); h.respond(()=>d.promise); const ui=h.api.mountOrganizer(h.deps);
  const pending=h.node('departureRefresh').onclick(); h.session('new'); ui.contextChanged(); d.resolve(roster()); await pending;
  assert.equal(h.node('departureSelect').children.length,1); assert.equal(h.node('departureRemove').disabled,true);
});
test('departure UI: delayed removal response cannot update the next session',async()=>{
  const h=await organizer(); const d=deferred(); h.respond(()=>d.promise); const pending=h.node('departureRemove').onclick();
  h.session('new'); h.ui.contextChanged(); d.resolve(result(h.requests[1].data,'REMOVED')); await pending;
  assert.match(h.node('departureResult').textContent,/session a changé/);
});
test('departure UI: organizer rows use textContent even for markup-like agent codes',async()=>{
  const h=setup(); const r=roster(); r.data.players[0].agentCode='<img src=x onerror=evil()>';
  h.respond(async()=>r); h.api.mountOrganizer(h.deps); await h.node('departureRefresh').onclick();
  const option=h.node('departureSelect').children[1]; assert.match(option.textContent,/<img/); assert.equal(option.children.length,0);
});
test('departure UI: disposed organizer sends nothing',async()=>{
  const h=await organizer(); h.ui.dispose(); await h.node('departureRemove').onclick(); await h.node('departureRefresh').onclick(); assert.equal(h.requests.length,1);
});
for(const [mode,status] of [[undefined,'RUNNING'],['EXPLICIT_V1','FINISHED'],['UNKNOWN','RUNNING']]) {
  test('departure UI: player leave hidden in '+mode+'/'+status,async()=>{
    const h=setup(); h.state.session={participationMode:mode,status}; h.api.mountPlayer(h.deps);
    assert.equal(h.node('departurePlayer').hidden,true); await h.node('departureLeave').onclick(); assert.equal(h.requests.length,0);
  });
}
test('departure UI: the player control is hidden until session state arrives',()=>{
  const h=setup(); h.state.session=null; const ui=h.api.mountPlayer(h.deps); assert.equal(h.node('departurePlayer').hidden,true);
  h.state.session={participationMode:'EXPLICIT_V1',status:'PAUSED'}; ui.refresh(); assert.equal(h.node('departurePlayer').hidden,false);
});
test('departure UI: leave cancelled by the player changes nothing',async()=>{
  const h=setup(); h.confirm(false); h.api.mountPlayer(h.deps); await h.node('departureLeave').onclick(); assert.equal(h.requests.length,0); assert.equal(h.exits.length,0);
});
test('departure UI: successful leave uses its own revision and displays confirmed exit',async()=>{
  const h=setup(); h.respond(async(_,data)=>result(data,'LEFT')); h.api.mountPlayer(h.deps); await h.node('departureLeave').onclick();
  assert.deepEqual(h.requests[0],{name:'leaveSession',data:{sessionId:'s',playerId:'b',expectedRevision:1,confirm:true}});
  assert.equal(h.exits[0].status,'LEFT'); assert.match(h.exits[0].message,/départ est enregistré/);
});
test('departure UI: player double-click cannot send two departures',async()=>{
  const h=setup(); const d=deferred(); h.respond(()=>d.promise); h.api.mountPlayer(h.deps);
  const pending=h.node('departureLeave').onclick(); await h.node('departureLeave').onclick(); assert.equal(h.requests.length,1);
  d.resolve(result(h.requests[0].data,'LEFT')); await pending;
});
test('departure UI: lost-response retry retains the original revision',async()=>{
  const h=setup(); h.respond(async()=>{throw error('unavailable');}); h.api.mountPlayer(h.deps); await h.node('departureLeave').onclick();
  h.state.player.participation.revision=2; h.respond(async(_,data)=>result(data,'LEFT')); await h.node('departureLeave').onclick();
  assert.deepEqual(h.requests[0],h.requests[1]); assert.equal(h.confirmations.length,1);
});
test('departure UI: refused leave does not falsely show a completed departure',async()=>{
  const h=setup(); h.respond(async()=>{throw error('permission-denied');}); h.api.mountPlayer(h.deps); await h.node('departureLeave').onclick();
  assert.equal(h.exits.length,0); assert.match(h.node('departurePlayerResult').textContent,/Contactez/);
});
test('departure UI: mismatched response never confirms somebody else\'s departure',async()=>{
  const h=setup(); h.respond(async(_,data)=>result({...data,playerId:'other'},'LEFT')); h.api.mountPlayer(h.deps); await h.node('departureLeave').onclick();
  assert.equal(h.exits.length,0); assert.match(h.node('departurePlayerResult').textContent,/incertain/);
});
test('departure UI: player sees a committed departure despite reconciliation pending',async()=>{
  const h=setup(); h.respond(async(_,data)=>result(data,'LEFT',{reconciliationPending:true})); h.api.mountPlayer(h.deps); await h.node('departureLeave').onclick();
  assert.match(h.exits[0].message,/enregistré.*Full Cell/);
});
test('departure UI: disposing an old player prevents a late response from closing the next terminal',async()=>{
  const h=setup(); const d=deferred(); h.respond(()=>d.promise); const ui=h.api.mountPlayer(h.deps); const pending=h.node('departureLeave').onclick();
  ui.dispose(); d.resolve(result(h.requests[0].data,'LEFT')); await pending; assert.equal(h.exits.length,0);
});
test('departure UI: inaccessible terminal message is neutral, not a false resignation',()=>{
  const h=setup(); h.api.renderClosed({host:h.host,message:'Contactez l’organisateur.',status:'ACCESS_LOST'});
  assert.equal(h.document.focused.textContent,'Terminal non autorisé'); assert.equal(h.requests.length,0);
});
test('departure UI: confirmed exit screen has no mission or automatic reclaim button',()=>{
  const h=setup(); h.host.appendChild(h.document.createElement('button'));
  h.api.renderClosed({host:h.host,message:'Départ enregistré.',status:'LEFT'});
  assert.equal(h.document.focused.textContent,'Participation terminée'); assert.equal(h.host.children.length,1); assert.equal(h.requests.length,0);
});
test('departure UI: only permission-denied is classified as revoked access, not network failure',()=>{
  const h=setup(); assert.equal(h.api.isPermissionDenied(error('permission-denied')),true);
  assert.equal(h.api.isPermissionDenied(error('unavailable')),false); assert.equal(h.api.isPermissionDenied({}),false);
});
test('departure UI: resume warning preserves success while naming unreconciled agencies',()=>{
  const h=setup(); assert.match(h.api.resumeWarning({fullCellPending:['SIS','KGB']}),/Partie reprise.*SIS, KGB/);
  assert.equal(h.api.resumeWarning({fullCellPending:[]}), ''); assert.equal(h.api.resumeWarning({}), '');
});

test('departure UI wiring: script loads before app and both controls are mounted',()=>{
  const html=fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
  const app=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
  assert.ok(html.indexOf('src="/departures.js"') < html.indexOf('src="/app.js"')); assert.ok(html.includes('src="/departures.js"'));
  assert.ok(app.includes('SpyDepartures.mountOrganizer(')); assert.ok(app.includes('SpyDepartures.mountPlayer('));
  assert.ok(app.includes('SpyDepartures.resumeWarning(')); assert.ok(app.includes('SpyDepartures.isPermissionDenied('));
});


test('departure UI: pending confirmed retry survives access-loss screen before a lost reply',async()=>{
  const h=setup(); const d=deferred(); h.respond(()=>d.promise); const controls=h.api.mountPlayer(h.deps);
  const request=h.node('departureLeave').onclick();
  h.api.renderClosed({host:h.host,message:'Accès modifié',status:'ACCESS_LOST'});
  assert.equal(controls.restorePendingTo(h.host),true);
  d.reject(error('unavailable')); await request;
  assert.equal(h.node('departureLeave').disabled,false);
  h.respond(async(_,data)=>result(data,'LEFT')); await h.node('departureLeave').onclick();
  assert.deepEqual(h.requests[0],h.requests[1]); assert.equal(h.exits[0].status,'LEFT');
  assert.equal(controls.restorePendingTo(h.host),false);
});
test('departure UI: idle or disposed controls never restore a departure button after access loss',()=>{
  const h=setup(); const controls=h.api.mountPlayer(h.deps);
  h.api.renderClosed({host:h.host,message:'Accès modifié',status:'ACCESS_LOST'});
  assert.equal(controls.restorePendingTo(h.host),false); controls.dispose();
  assert.equal(controls.restorePendingTo(h.host),false);
});
