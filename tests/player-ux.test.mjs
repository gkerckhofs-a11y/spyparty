import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
const source = fs.readFileSync(new URL('../public/collected-info.js', import.meta.url), 'utf8');
const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
class Element {
  constructor(tag) { this.tagName=tag; this.children=[]; this.value=''; this.textContent=''; this.disabled=false; this.hidden=false; this.attributes={}; }
  append(...rows) { rows.forEach(n=>this.appendChild(n)); }
  appendChild(n) { this.children.push(n); n.parentElement=this; return n; }
  setAttribute(k,v) { this.attributes[k]=v; }
  remove() { if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(n=>n!==this); }
}
function form() {
  const host=new Element('div'), calls=[];
  const find=(n,id)=>n.id===id?n:n.children.map(c=>find(c,id)).find(Boolean);
  const document={createElement:t=>new Element(t),getElementById:id=>find(host,id)||null};
  let context={uid:'u',playerId:'p',sessionId:'s',agencyId:'SIS',participation:'ACTIVE',status:'RUNNING',config:undefined};
  let reply=async()=>({data:{ok:true,status:'ACCEPTED',targetAgencyId:'CIA',deductedPoints:40,message:'Phrase reconnue.'}});
  const sandbox=vm.createContext({document,crypto:webcrypto}); vm.runInContext(source,sandbox);
  const control=sandbox.SpyCollectedInfo.mountPlayer({host,getContext:()=>context,call:name=>async data=>{calls.push({name,data:JSON.parse(JSON.stringify(data))});return reply(name,data);}});
  return {calls,control,set:data=>{context={...context,...data};},node:id=>find(host,'collectedInfo'+id),reply:fn=>{reply=fn;}};
}
const enabled={enabled:true,penaltyPoints:40,tolerancePercent:10,cooldownSeconds:15};
test('Player UX: unconfigured phrase fields stay visible and explain organizer activation without submitting',async()=>{
  const h=form(); assert.equal(h.node('Player').hidden,false);assert.ok(h.node('Phrase')); assert.equal(h.node('Phrase').disabled,true);
  assert.match(h.node('Availability').textContent,/n'est pas activée/); assert.match(h.node('Availability').textContent,/avant le top départ/);
  await h.node('Send').onclick();assert.equal(h.calls.length,0);
});
for (const [status,description] of [[undefined,/Chargement/],['READY',/top départ/],['PAUSED',/pause/],['FINISHED',/terminée/]]) {
  test(`Player UX: ${status || 'loading'} explains why visible phrase fields cannot transmit`,async()=>{
    const h=form();h.set({status,config:enabled});h.control.refresh();assert.equal(h.node('Player').hidden,false);
    assert.match(h.node('Availability').textContent,description);assert.equal(h.node('Send').disabled,true);
    await h.node('Send').onclick();assert.equal(h.calls.length,0);
  });
}
test('Player UX: active configured player can send, with no fabricated default setting or local persistence',async()=>{
  const h=form();h.set({config:enabled});h.control.refresh();assert.equal(h.node('Availability').hidden,true);assert.equal(h.node('Phrase').disabled,false);
  h.node('Phrase').value='la phrase adverse complète';h.node('Agency').value='CIA';await h.node('Send').onclick();
  assert.equal(h.calls.length,1);assert.equal(h.calls[0].name,'submitCollectedInfo');assert.equal(h.calls[0].data.targetAgencyId,'CIA');
  assert.equal(h.calls[0].data.phrase,'la phrase adverse complète');assert.equal(h.node('Phrase').value,'');
});
test('Player UX: pause and resume preserve the draft, while late click rechecks the session without a refresh callback',async()=>{
  const h=form();h.set({config:enabled});h.control.refresh();h.node('Phrase').value='ne pas perdre ma phrase';h.node('Agency').value='CIA';
  h.set({status:'PAUSED'});await h.node('Send').onclick();assert.equal(h.calls.length,0);assert.equal(h.node('Phrase').value,'ne pas perdre ma phrase');
  h.set({status:'RUNNING'});h.control.refresh();assert.equal(h.node('Phrase').disabled,false);assert.equal(h.node('Phrase').value,'ne pas perdre ma phrase');
});
test('Player UX: an uncertain transmission retains the exact request across a pause; no second penalty request is invented',async()=>{
  const h=form();h.set({config:enabled});h.control.refresh();h.node('Phrase').value='une phrase adverse';h.node('Agency').value='CIA';
  h.reply(async()=>{throw new Error('network');});await h.node('Send').onclick();const first=h.calls[0].data;
  h.set({status:'PAUSED'});h.control.refresh();await h.node('Send').onclick();assert.equal(h.calls.length,1);
  h.set({status:'RUNNING'});h.control.refresh();await h.node('Send').onclick();assert.deepEqual(h.calls[1].data,first);
});
test('Player UX: identity replacement clears the phrase and ignores an old response',async()=>{
  const h=form();h.set({config:enabled});h.control.refresh();h.node('Phrase').value='private draft';h.node('Agency').value='CIA';
  let resolve;h.reply(()=>new Promise(r=>{resolve=r;}));const pending=h.node('Send').onclick();h.set({uid:'replacement'});h.control.refresh();
  resolve({data:{ok:true,status:'ACCEPTED',targetAgencyId:'CIA',deductedPoints:40,message:'old'}});await pending;assert.equal(h.node('Player'),undefined);
});
function code(name) {
  const marker=`function ${name}(`, start=app.indexOf(marker);assert.ok(start>=0,name);
  const next=app.indexOf('\nfunction ',start+marker.length), asyncNext=app.indexOf('\nasync function ',start+marker.length);
  return app.slice(start,Math.min(...[next,asyncNext].filter(v=>v>=0)));
}
function navigation(rows=[]) {
  const ids={},reads=[],focus=[],scroll=[];
  const panels=['terminal','missions','alerts','rules'].map(name=>({hidden:name!=='terminal',dataset:{panel:name}}));
  const buttons=panels.map(p=>({dataset:{tab:p.dataset.panel},attributes:{},classes:new Set(),setAttribute(k,v){this.attributes[k]=v;},classList:{toggle(k,v){if(v)this.owner.classes.add(k);else this.owner.classes.delete(k);}}}));
  buttons.forEach(b=>{b.classList.owner=b;});ids.notificationBell=buttons[2];ids.notificationCount={hidden:true,textContent:''};
  for(const id of ['notificationsTitle','collectedInfoPlayer','collectedInfoTitle','collectedInfoPhrase'])ids[id]={disabled:false,focus(){focus.push(id);},scrollIntoView(){scroll.push(id);}};
  const context=vm.createContext({document:{getElementById:id=>ids[id]||null,querySelectorAll:selector=>selector==='[data-panel]'?panels:buttons},currentNotifications:rows,
    markNotificationsRead:()=>reads.push('mark'),refreshCollectedInfoPlayer:()=>{},console});
  vm.runInContext(['updateNotificationBadge','switchTab','openPlayerNotifications','openCollectedInfoForm'].map(code).join('\n'),context);
  return {context,ids,buttons,panels,reads,focus,scroll};
}
test('Player UX: notification counter includes unread messages and unconfirmed contacts, not completed requests',()=>{
  const h=navigation([{type:'MESSAGE',read:false},{type:'MESSAGE',read:true},{type:'M01_REQUEST',status:'PENDING',read:true},{type:'M07_REQUEST',status:'CONFIRMED',read:false}]);
  h.context.updateNotificationBadge();assert.equal(h.ids.notificationCount.textContent,'2');assert.equal(h.ids.notificationCount.hidden,false);
  assert.match(h.ids.notificationBell.attributes['aria-label'],/1 message\(s\).*1 demande\(s\)/);assert.ok(h.ids.notificationBell.classes.has('has-notifications'));
  assert.equal(h.reads.length,0);
});
test('Player UX: zero unread messages hides the counter, and large counts show 99+ without losing their accessible total',()=>{
  const h=navigation();h.context.updateNotificationBadge();assert.equal(h.ids.notificationCount.hidden,true);assert.match(h.ids.notificationBell.attributes['aria-label'],/aucun/);
  h.context.currentNotifications=Array.from({length:105},()=>({type:'MESSAGE',read:false}));h.context.updateNotificationBadge();
  assert.equal(h.ids.notificationCount.textContent,'99+');assert.match(h.ids.notificationBell.attributes['aria-label'],/105/);
});
test('Player UX: opening Notifications activates its bottom button, focuses the feed and marks read only intentionally',()=>{
  const h=navigation();h.context.switchTab('missions');assert.equal(h.reads.length,0);h.context.openPlayerNotifications();
  assert.deepEqual(h.panels.map(p=>p.hidden),[true,true,false,true]);assert.equal(h.ids.notificationBell.attributes['aria-pressed'],'true');
  assert.deepEqual(h.reads,['mark']);assert.deepEqual(h.focus,['notificationsTitle']);assert.deepEqual(h.scroll,['notificationsTitle']);
});
test('Player UX: phrase shortcut stays in Missions and focuses the field, or its explanation when disabled',()=>{
  const h=navigation();h.context.openCollectedInfoForm();assert.deepEqual(h.focus,['collectedInfoPhrase']);assert.deepEqual(h.scroll,['collectedInfoPlayer']);
  assert.equal(h.panels[0].hidden,true);assert.equal(h.panels[1].hidden,false);h.ids.collectedInfoPhrase.disabled=true;h.context.openCollectedInfoForm();assert.equal(h.focus.at(-1),'collectedInfoTitle');assert.equal(h.reads.length,0);
});
test('Player UX: actual template has exactly one bell in four bottom buttons and a stable form outside the rerendered dossier',()=>{
  const start=app.indexOf('function renderPlayerTerminal('),end=app.indexOf('\nfunction missionMessage(',start),terminal=app.slice(start,end);
  const nav=terminal.match(/<nav class="bottom-nav"[\s\S]*?<\/nav>/)?.[0];assert.ok(nav);assert.equal((nav.match(/data-tab=/g)||[]).length,4);
  assert.ok(nav.includes('id="notificationBell"'));assert.ok(nav.includes('Notifications'));assert.equal((terminal.match(/id="notificationBell"/g)||[]).length,1);
  assert.ok(terminal.indexOf('id="collectedInfoHost"')>terminal.indexOf('id="player-panel-missions"'));assert.ok(terminal.indexOf('id="collectedInfoHost"')<terminal.indexOf('id="player-panel-rules"'));assert.ok(code('refreshCollectedInfoPlayer').includes('getElementById("collectedInfoHost")'));
  assert.ok(terminal.includes('notificationBell.onclick = openPlayerNotifications'));assert.ok(terminal.includes('collectedInfoShortcut.onclick = openCollectedInfoForm'));
  assert.ok(css.includes('min-height: 64px'));assert.match(css,/#notificationCount\[hidden\]\s*\{\s*display: none !important/);
});
