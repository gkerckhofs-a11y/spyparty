import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../public/course-express-destinations.js',import.meta.url),'utf8');
const app=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const mode='ASSIGNED_PAIR_V1';
const state=()=>({destinationMode:mode,destinations:[{locationId:'D04',name:'Valise diplomatique'},{locationId:'D02',name:'Central téléphonique'}],scannedLocations:[]});
function setup(){const c=vm.createContext({});vm.runInContext(source,c);return c;}
test('Assigned Course UI: names, codes and separate done/todo status are displayed',()=>{
  const c=setup(),s=state();s.scannedLocations=['D04'];const html=c.SpyCourseDestinations.render(s);
  assert.ok(html.includes('Valise diplomatique'));assert.ok(html.includes('Central téléphonique'));assert.ok(html.includes('D04'));assert.ok(html.includes('D02'));
  assert.equal((html.match(/Lieu validé/g)||[]).length,1);assert.equal((html.match(/À rejoindre et à scanner/g)||[]).length,1);assert.ok(html.includes('ORDRE LIBRE'));
});
test('Assigned Course UI: unknown or duplicate destinations are not advertised as an arbitrary QR task',()=>{
  const c=setup();for(const s of [{},{destinationMode:mode,destinations:[]},{...state(),destinations:[state().destinations[0],state().destinations[0]]}]){
    assert.equal(c.SpyCourseDestinations.valid(s),false);assert.match(c.SpyCourseDestinations.render(s),/pas encore disponibles/);
  }
});
test('Assigned Course UI: catalogue markup is escaped and no dynamic execution or URL is injected',()=>{
  const c=setup(),s=state();s.destinations[0].name='<img src=x onerror=bad()>';const html=c.SpyCourseDestinations.render(s);
  assert.ok(!html.includes('<img'));assert.ok(html.includes('&lt;img'));assert.equal(html.includes('href='),false);
});
test('Assigned Course UI: actual player action block lists the pair and enables its existing mission scanner',()=>{
  const c=setup();Object.assign(c,{MISSION_META:{M13:{type:'QR_RACE',requiredScans:9}},currentSession:{courseExpressMode:mode},
    personalTimedRemainingMsClient:()=>300000,formatCountdown:()=> '05:00',scannerButton:(label,id)=>`<button data-mission="${id}">${label}</button>`,abandonButton:()=>'<button>ABANDON</button>'});
  const a=app.indexOf('function personalMissionActionHtml('),b=app.indexOf('function personalMissionCard(',a);assert.ok(a>=0&&b>a);vm.runInContext(app.slice(a,b),c);
  const html=c.personalMissionActionHtml('M13',state());assert.match(html,/0\/2/);assert.match(html,/Valise diplomatique/);assert.match(html,/data-mission="M13"/);assert.match(html,/MES DEUX LIEUX/);
  const missing=c.personalMissionActionHtml('M13',{scannedLocations:[]});assert.ok(!missing.includes('data-mission="M13"'));assert.match(missing,/pas encore disponibles/);
});
test('Assigned Course UI: existing sessions retain their old instructions; new policy replaces the random-QR wording',()=>{
  const c=setup();assert.equal(c.SpyCourseDestinations.brief({}, {}, 'OLD'), 'OLD');assert.ok(c.SpyCourseDestinations.applies({}, {courseExpressMode:mode}));
  assert.match(c.SpyCourseDestinations.brief(state(),{}),/deux lieux attribués/);assert.match(c.SpyCourseDestinations.brief(state(),{}),/autres points ne comptent pas/);
  const html=fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8');assert.ok(html.indexOf('src="/course-express-destinations.js"')>0);assert.ok(html.indexOf('src="/course-express-destinations.js"')<html.indexOf('src="/app.js"'));
});
