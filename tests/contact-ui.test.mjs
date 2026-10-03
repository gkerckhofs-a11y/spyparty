import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const app=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const start=app.indexOf('function personalMissionActionHtml(');
const end=app.indexOf('function personalMissionCard(',start);
assert.ok(start>=0&&end>start);
function render(missionId,state={},player={}) {
  const context=vm.createContext({currentPlayer:player,MISSION_META:{M01:{requiredContacts:2},M07:{}},
    esc:s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'),
    abandonButton:id=>`<button>ABANDONNER ${id}</button>`});
  const fn=vm.runInContext(app.slice(start,end)+'\npersonalMissionActionHtml',context);
  return fn(missionId,state);
}
test('Contact UI: the real M01 action shows its reduced goal',()=>{
  const html=render('M01',{effectiveRequiredContacts:1,requiredContacts:1});
  assert.match(html,/Objectif actuel : 1 contact réciproque/);assert.ok(html.includes('familyTarget'));
});
test('Contact UI: isolated M01 explicitly waits rather than inventing success',()=>{
  const html=render('M01',{effectiveRequiredContacts:1,contactAvailability:'WAITING_FOR_COLLEAGUE'});
  assert.match(html,/Aucun collègue disponible/);assert.match(html,/organisateur/);assert.ok(!html.includes('ABANDONNER'));
});
test('Contact UI: a newly assigned foreign agency is named without revealing a person',()=>{
  const html=render('M07',{}, {foreignContactTargetAgencyId:'KGB',foreignContactAvailability:'READY'});
  assert.match(html,/KGB/);assert.ok(html.includes('foreignTarget'));assert.ok(!html.includes('K12-845'));
});
test('Contact UI: no foreign agency shows waiting and the existing no-point abandonment path',()=>{
  const html=render('M07',{}, {foreignContactTargetAgencyId:'CIA',foreignContactAvailability:'WAITING_FOR_FOREIGN_AGENCY'});
  assert.match(html,/Aucune agence étrangère/);assert.ok(html.includes('ABANDONNER M07'));assert.ok(!html.includes('foreignTarget'));
});
test('Contact UI: fallback Family Reunion retains configured contacts',()=>{
  assert.match(render('M01'),/2 contacts réciproques/);
});
