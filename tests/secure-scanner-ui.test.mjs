import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const app=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const helper=fs.readFileSync(new URL('../public/location-qr.js',import.meta.url),'utf8');
function extract(a,b){const start=app.indexOf(a),end=app.indexOf(b,start);assert.ok(start>=0&&end>start);return app.slice(start,end);}
const processSource=extract('async function processScannedLocation(','async function openQrScanner(');
const renderSource=extract('async function renderLocation(','function renderOperationScreen(');
const scannerSource=extract('async function openQrScanner(','async function runOrganizer(');
const closeSource=extract('function closeQrScanner()','async function processScannedLocation(');
const parseSource=extract('function parseLocationQr(','async function processScannedAgent(');
const playerSource=extract('async function runPlayer()','function spyTerminalTestToolsEnabled(');
const TOKEN='L1_'+'12ab'.repeat(16),OTHER='L1_'+'cd34'.repeat(16),ORIGIN='https://demo-spy-qr.web.app';
const url=(token=TOKEN)=>ORIGIN+'/?loc=D02#locationToken='+token;
const plain=v=>JSON.parse(JSON.stringify(v));
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
function setup(href=ORIGIN+'/'){
  const requests=[],operations=[],choices=[],errors=[],loads=[],storageWrites=[],timers=[];
  const nodes=new Map();let confirmRender=0,mediaCalls=0,stopped=0;
  const track={stop(){stopped++;}},stream={getTracks:()=>[track],getVideoTracks:()=>[track]};
  const location=new URL(href);
  const history={state:null,replaceState(_,__,path){location.href=new URL(path,location).href;}};
  let response=async(name,data)=>name==='claimAgent'?{data:{sessionId:'s',playerId:'a',player:{agencyId:'SIS'},missionMeta:{},appConfig:{}}}
    :name==='getScanMissionChoices'?{data:{sessionId:data.sessionId,playerId:data.playerId,locationId:data.locationId,choices:[{missionId:'M05',name:'Safe Route'}]}}
    :{data:{location:{id:data.locationId},operation:{missionId:data.missionId}}};
  let media=async()=>stream,raw=url();
  function node(tag='div'){
    const n={tag,children:[],dataset:{},value:'',textContent:'',readyState:4,videoWidth:800,videoHeight:600,
      appendChild(v){this.children.push(v);},querySelector(){return node('button');},remove(){nodes.delete(this.id);},
      async play(){},click(){},getContext(){return {drawImage(){},getImageData(){return {data:[]};}}}};
    Object.defineProperty(n,'innerHTML',{get(){return this.html||'';},set(value){this.html=value;
      for(const match of value.matchAll(/id="([^"]+)"/g)){const c=node();c.id=match[1];nodes.set(c.id,c);}
    }});return n;
  }
  const document={createElement:node,body:{appendChild(n){nodes.set(n.id,n);}},getElementById:id=>nodes.get(id)||null};
  const stored=new Map([['SPY_AGENT_TOKEN','OwnCaseSensitiveToken'],['SPY_SESSION_ID','s'],['SPY_PLAYER_ID','a']]);
  const localStorage={getItem:k=>stored.get(k)||null,setItem(k,v){storageWrites.push([k,v]);stored.set(k,v);},removeItem:k=>stored.delete(k)};
  const context=vm.createContext({URL,URLSearchParams,location,history,document,localStorage,console:{log(){},warn(){},error(){},info(){}},
    sessionStorage:{clear(){storageWrites.push(['sessionClear']);}},app:{},qrScannerStream:null,qrScannerLoop:null,qrScanGeneration:5,
    locationScanPending:false,locationRenderGeneration:0,currentPlayerSessionId:'s',currentPlayerId:'a',currentPlayer:{agencyId:'SIS'},
    activeAgentToken:'OwnCaseSensitiveToken',tokenFromUrl:null,locationFromUrl:new URL(href).searchParams.get('loc'),
    signInPlayer:async()=>{},stopPlayerListeners(){},applyPlayerVisuals(){},applyMissionMeta(){},applyAppConfig(){},
    renderLoading:text=>loads.push(text),errorText:e=>e.message,renderPlayerError:message=>errors.push(message),renderNoAgent(){errors.push('no agent');},
    renderPlayerTerminal(){confirmRender++;},renderOperationScreen:(...args)=>operations.push(args),missionMessage:m=>errors.push(m),
    playerTerminalUrl:()=>ORIGIN+'/?t=OwnCaseSensitiveToken',esc:v=>String(v),
    SpyScanRouting:{showChoices:args=>choices.push(args)},call:name=>async data=>{requests.push({name,data:plain(data)});return response(name,data);},
    MISSION_META:{M05:{name:'Safe Route',type:'SEQUENCE'},M14:{name:'Infiltration',type:'INFILTRATION'}},
    processScannedAgent:async token=>requests.push({name:'agent-scan',data:{token}}),
    navigator:{mediaDevices:{getUserMedia:async()=>{mediaCalls++;return media();}}},
    BarcodeDetector:class {static async getSupportedFormats(){return ['qr_code'];}async detect(){return [{rawValue:raw}];}},
    setInterval:fn=>{timers.push(fn);return timers.length;},clearInterval(){}
  });
  context.window=context;
  vm.runInContext(helper,context);context.locationQrEntry=context.SpyLocationQr.takeEntry();
  vm.runInContext(closeSource+'\n'+parseSource+'\n'+processSource+'\n'+renderSource+'\n'+scannerSource+'\n'+playerSource,context);
  return {context,nodes,requests,operations,choices,errors,loads,storageWrites,location,timers,
    media:fn=>{media=fn;},raw:value=>{raw=value;},respond:fn=>{response=fn;},stats:()=>({mediaCalls,stopped,confirmRender}),stored};
}
const scanContext=h=>({generation:h.context.qrScanGeneration,sessionId:'s',playerId:'a',missionId:'M05'});
test('Secure scanner: selected mission sends the intact proof once and displays only the location name',async()=>{
  const h=setup();const scan=h.context.parseLocationQr(url());await h.context.processScannedLocation(scan,scanContext(h));
  assert.deepEqual(h.requests,[{name:'scanLocation',data:{sessionId:'s',playerId:'a',locationId:'D02',locationToken:TOKEN,missionId:'M05'}}]);
  assert.equal(h.operations[0][4].missionId,'M05');assert.equal(JSON.stringify({loads:h.loads,operations:h.operations}).includes(TOKEN),false);
});
test('Secure scanner: choose then scan carry exactly the same key without putting it in chooser labels or links',async()=>{
  const h=setup();await h.context.renderLocation('s','a',{},h.context.parseLocationQr(url()));
  assert.equal(h.requests.length,1);assert.equal(h.requests[0].name,'getScanMissionChoices');assert.equal(h.requests[0].data.locationToken,TOKEN);
  assert.equal(JSON.stringify(h.choices).includes(TOKEN),false);await h.choices[0].onSelect('M05');
  assert.equal(h.requests[1].data.locationToken,TOKEN);assert.equal(h.requests[1].data.missionId,'M05');
});
test('Secure scanner: mutating a scan object after opening choices cannot change the pending proof',async()=>{
  const h=setup(),scan={locationId:'D02',locationToken:TOKEN};await h.context.renderLocation('s','a',{},scan);
  scan.locationToken=OTHER;scan.locationId='D03';await h.choices[0].onSelect('M05');
  assert.equal(h.requests[1].data.locationToken,TOKEN);assert.equal(h.requests[1].data.locationId,'D02');
});
test('Secure scanner: proof rejected by the server is never retried as a token-free scan',async()=>{
  const h=setup();h.respond(async()=>{throw new Error('QR invalide ou révoqué');});
  await h.context.renderLocation('s','a',{},h.context.parseLocationQr(url()),'M05');
  assert.equal(h.requests.length,1);assert.equal(h.requests[0].data.locationToken,TOKEN);assert.equal(h.operations.length,0);
});
test('Secure scanner: invalid proof objects fail before a callable request',async()=>{
  const h=setup();await h.context.renderLocation('s','a',{}, {locationId:'D02',locationToken:'bad'},'M05');assert.equal(h.requests.length,0);
});
test('Secure scanner: no proof is synthesized for a legacy QR',async()=>{
  const h=setup();await h.context.processScannedLocation(h.context.parseLocationQr(ORIGIN+'/?loc=D02'),scanContext(h));
  assert.equal(Object.hasOwn(h.requests[0].data,'locationToken'),false);assert.equal(h.requests[0].data.locationId,'D02');
});
test('Secure scanner: stale camera or identity callbacks cannot forward a private proof',async()=>{
  const h=setup();const c=scanContext(h);c.generation--;await h.context.processScannedLocation(h.context.parseLocationQr(url()),c);
  assert.equal(h.requests.length,0);
});
test('Secure scanner: double decoding is limited to one selected-mission request',async()=>{
  const h=setup(),d=deferred();h.respond(()=>d.promise);const c=scanContext(h),scan=h.context.parseLocationQr(url());
  const pending=h.context.processScannedLocation(scan,c);await h.context.processScannedLocation(scan,c);assert.equal(h.requests.length,1);
  d.resolve({data:{operation:{missionId:'M05'},location:{id:'D02'}}});await pending;
});
test('Secure scanner boot: fragment survives only in memory through real runPlayer authentication and choice',async()=>{
  const h=setup(url());assert.equal(h.location.hash,'');await h.context.runPlayer();
  assert.deepEqual(h.requests[0],{name:'claimAgent',data:{token:'OwnCaseSensitiveToken'}});
  assert.equal(h.requests[1].name,'getScanMissionChoices');assert.equal(h.requests[1].data.locationToken,TOKEN);
  assert.equal(h.requests.some(r=>r.name==='scanLocation'),false);assert.equal(JSON.stringify(h.storageWrites).includes(TOKEN),false);
  assert.equal(h.context.locationQrEntry.scan,null);await h.choices[0].onSelect('M05');assert.equal(h.requests[2].data.locationToken,TOKEN);
});
test('Secure scanner boot: malformed incoming proof fails before claiming a card or authenticating',async()=>{
  const h=setup(url(TOKEN+'bad'));let signs=0;h.context.signInPlayer=async()=>{signs++;};await h.context.runPlayer();
  assert.equal(signs,0);assert.equal(h.requests.length,0);assert.equal(h.errors.length,1);assert.equal(h.errors[0].includes(TOKEN),false);
});
test('Secure scanner boot: anonymous new device gets the normal card-identification message without saving the proof',async()=>{
  const h=setup(url());h.stored.clear();await h.context.runPlayer();assert.equal(h.requests.length,0);
  assert.ok(h.errors.includes('no agent'));assert.equal(JSON.stringify(h.storageWrites).includes(TOKEN),false);
});
test('Secure scanner boot: normal terminal entry with no location retains its existing claim flow',async()=>{
  const h=setup();await h.context.runPlayer();assert.equal(h.requests.length,1);assert.equal(h.requests[0].name,'claimAgent');assert.equal(h.stats().confirmRender,1);
});
test('Secure scanner camera: real scanner renders no location input and sends decoder proof plus selected mission',async()=>{
  const h=setup();await h.context.openQrScanner('M05');
  assert.equal(h.nodes.has('qrManualLocation'),false);assert.equal(h.nodes.has('qrManualSubmit'),false);
  assert.equal(h.nodes.get('qrScannerModal').innerHTML.includes('CODE DU POINT'),false);
  await h.timers[0]();assert.equal(h.requests[0].name,'scanLocation');assert.equal(h.requests[0].data.locationToken,TOKEN);
  assert.equal(h.requests[0].data.missionId,'M05');
});
test('Secure scanner camera: denied permission never exposes a manual location fallback',async()=>{
  const h=setup();h.media(async()=>{throw new Error('NotAllowedError');});await h.context.openQrScanner('M05');
  assert.equal(h.nodes.has('qrManualLocation'),false);assert.equal(h.nodes.has('qrManualSubmit'),false);assert.equal(h.requests.length,0);
});
test('Secure scanner camera: no mediaDevices still leaves only the physical-camera guidance',async()=>{
  const h=setup();h.context.navigator.mediaDevices=null;await h.context.openQrScanner('M05');
  assert.equal(h.nodes.has('qrManualLocation'),false);assert.equal(h.requests.length,0);
  assert.match(h.nodes.get('qrScannerModal').innerHTML,/appareil photo habituel/);
});
test('Secure scanner camera: malformed secure QR is refused without an API request or proof text in the status',async()=>{
  const h=setup();h.raw(url(TOKEN+'bad'));await h.context.openQrScanner('M05');await h.timers[0]();
  assert.equal(h.requests.length,0);assert.equal(h.nodes.get('qrScannerStatus').innerHTML.includes(TOKEN),false);
});
test('Secure scanner camera: a permission response arriving after close stops its stream and does not restart detection',async()=>{
  const h=setup(),d=deferred();h.media(()=>d.promise);const pending=h.context.openQrScanner('M05');
  for(let i=0;i<8&&!h.stats().mediaCalls;i++)await Promise.resolve();assert.equal(h.stats().mediaCalls,1);
  h.context.closeQrScanner();let stops=0;d.resolve({getTracks:()=>[{stop(){stops++;}}]});await pending;
  assert.equal(stops,1);assert.equal(h.timers.length,0);assert.equal(h.requests.length,0);
});
test('Secure scanner agent: separate manual card fallback and photo mode remain available without changing token case',async()=>{
  const h=setup();await h.context.openQrScanner('M14');assert.ok(h.nodes.has('qrManualLocation'));assert.ok(h.nodes.has('qrAgentPhotoButton'));
  const own='AbCdAgentOpaqueToken123';h.nodes.get('qrManualLocation').value=own;await h.nodes.get('qrManualSubmit').onclick();
  assert.deepEqual(h.requests[0],{name:'agent-scan',data:{token:own}});
});
test('Secure scanner UI: response forms and lower navigation remain outside this change',()=>{
  for(const id of ['familyTarget','foreignTarget','answer-M11','check-target','check-location','check-time','check-code'])assert.ok(app.includes('id="'+id+'"'));
  assert.ok(!scannerSource.includes('parseLocationQr(manual.value)'));assert.ok(!scannerSource.includes('VALIDER LE POINT'));assert.ok(!scannerSource.includes('Entrez par exemple D01'));
});
