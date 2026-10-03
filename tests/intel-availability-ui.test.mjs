import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const app=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const start=app.indexOf('function personalMissionActionHtml('),end=app.indexOf('function personalMissionCard(',start);
assert.ok(start>=0&&end>start);
function render(mid,objective){
  const context=vm.createContext({currentPlayer:{intelObjectives:{[mid]:objective}},MISSION_META:{M08:{},M09:{}},
    esc:v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'),abandonButton:id=>`<button>ABANDONNER ${id}</button>`});
  const fn=vm.runInContext(app.slice(start,end)+'\npersonalMissionActionHtml',context);
  return fn(mid,{});
}
for(const mid of ['M08','M09'])test('Intel UI: '+mid+' waiting is explicit and does not hide the answer form',()=>{
  const html=render(mid,{hint:'Indice conservé',holderCount:0,availability:'WAITING_FOR_HOLDER'});
  assert.match(html,/Aucun autre détenteur disponible/);assert.match(html,/connaissez déjà le renseignement/);
  assert.ok(html.includes(`id="intel-${mid}"`));assert.ok(html.includes('TRANSMETTRE'));assert.ok(html.includes(`ABANDONNER ${mid}`));
  assert.match(html,/Indice conservé/);
});
test('Intel UI: available information shows count without exposing a person or private answer',()=>{
  const html=render('M08',{hint:'Sept lettres',holderCount:2,availability:'READY'});
  assert.match(html,/2 agents actifs/);assert.ok(!html.includes('Aucun autre détenteur'));assert.ok(!html.includes('ORCHIDÉE'));assert.ok(!html.includes('K12-845'));
});
test('Intel UI: existing legacy objectives with no availability retain their answer form',()=>{
  const html=render('M09',{hint:'Ancien indice',holderCount:3});assert.match(html,/3 agents actifs/);assert.ok(html.includes('intel-M09'));
});
test('Intel UI: objective hints are escaped rather than interpreted as markup',()=>{
  const html=render('M08',{hint:'<img src=x onerror=evil()>',holderCount:1,availability:'READY'});
  assert.ok(!html.includes('<img'));assert.ok(html.includes('&lt;img'));
});
