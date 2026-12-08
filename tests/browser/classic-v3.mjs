import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(import.meta.dirname,'../../public');
const server=createServer((req,res)=>{const pathname=new URL(req.url,'http://localhost').pathname;
 if(pathname.startsWith('/__/')){res.writeHead(200,{'Content-Type':'application/javascript'});res.end('');return;}
 const target=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
 if(!target.startsWith(root+'/')||!fs.existsSync(target)||fs.statSync(target).isDirectory()){res.writeHead(404);res.end();return;}
 res.setHeader('Content-Type',target.endsWith('.js')?'application/javascript':target.endsWith('.css')?'text/css':'text/html');res.end(fs.readFileSync(target));
});await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox']});
try{
 const page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://**',route=>route.abort());
 await page.addInitScript(()=>{
  const user={uid:'organizer',isAnonymous:false,email:'test@example.invalid',getIdTokenResult:async()=>({claims:{organizer:true}})};
  const auth={currentUser:user,onAuthStateChanged(){},signOut:async()=>{}};
  window.testCalls=[];
  const snapshot=(key)=>({exists:false,docs:[],size:0,data:()=>({}),forEach(fn){if(key.endsWith('/agencyMissions'))for(const row of [{missionId:'M02',status:'COMPLETE'},{missionId:'M10',status:'READY'}])fn({data:()=>row});}});
  class Ref{constructor(p){this.path=p;}collection(p){return new Ref(this.path+'/'+p);}doc(p){return new Ref(this.path+'/'+p);}where(){return this;}orderBy(){return this;}limit(){return this;}get(){return Promise.resolve(snapshot(this.path));}onSnapshot(next){queueMicrotask(()=>next(snapshot(this.path)));return ()=>{};}}
  const db={collection:p=>new Ref(p)};
  const call=name=>async data=>{window.testCalls.push({name,data});if(name==='classicV3Build')return{data:{version:'classic-3.0.0-rc.1',rulesVersion:'classic-v3-rc1'}};
   if(name==='prepareAgencyMissionAccess')return{data:{ok:true,...data,agencyId:'SIS'}};
   if(name==='getNewSessionOptions')return{data:{ok:true,projectId:'demo-spy-release-ci',current:{sessionId:null,status:'NONE',canCreate:true},minPlayers:12,maxPlayers:120,qrSets:[]}};
   if(name==='getOrganizerSettings')return{data:{app:{},missions:[],agencies:[],locations:[]}};
   return{data:{ok:true}};};
  const app={options:{projectId:'demo-spy-release-ci'},auth:()=>auth,firestore:()=>db,functions:()=>({httpsCallable:call})};
  window.firebase={apps:[app],app:()=>app,initializeApp:()=>app,auth:Object.assign(()=>auth,{GoogleAuthProvider:class{}})};
 });
 await page.goto(`http://127.0.0.1:${server.address().port}/?organizer=1`);
 await page.evaluate(()=>renderOrganizerDashboard());
 await page.getByRole('button',{name:'PRÉPARER',exact:true}).click();
 await page.locator('#newSessionMode').selectOption('EXPLICIT');
 await page.locator('#newSessionClassicPreset').selectOption('GRAND_GROUPE_120');
 assert.ok(await page.locator('#newSessionClassicPreset').isVisible());
 await page.getByRole('button',{name:'ARBITRER',exact:true}).click();
 assert.ok(await page.getByRole('heading',{name:'Intervention de régie'}).isVisible());
 await page.getByRole('button',{name:'CLÔTURER',exact:true}).click();
 assert.ok(await page.getByRole('button',{name:'Révéler le classement final'}).isVisible());
 await page.getByRole('button',{name:'ANIMER',exact:true}).click();
 await page.screenshot({path:'/tmp/classic-v3-regie.png',fullPage:true});
 await page.setViewportSize({width:390,height:844});
 await page.evaluate(()=>{
  renderPlayerTerminal('test','p0',{uid:'organizer',agencyId:'SIS',agentCode:'001',score:0,missionRoute08:['M01','M03'],missions:{M01:{status:'ACTIVE',contacts:[]}}});
  currentSession={status:'RUNNING',classicV3:{missions:{M10:{name:'Rendezvous'},M11:{name:'Flash Transmission'}}}};
  currentPlayer.secretDocuments={M04:{title:'Télégramme Eyes Only',text:'Transmission synthétique du test navigateur.'}};
  currentAgencyMissions={M10:{status:'READY'}};
  renderMissionBoard();switchTab('missions');
 });
 await page.getByRole('button',{name:'Lancer Rendezvous',exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await page.screenshot({path:'/tmp/classic-v3-mobile.png',fullPage:true});
 await page.evaluate(()=>switchTab('terminal'));
 assert.ok(await page.getByRole('heading',{name:'Dossier secret',exact:true}).isVisible());
 assert.ok(await page.getByText('Transmission synthétique du test navigateur.').isVisible());
 // The actual unified QR chooser requires a deliberate mission selection.
 await page.evaluate(()=>{window.qrSelection=[];SpyScanRouting.showChoices({host:document.getElementById('app'),locationId:'D06',choices:[{missionId:'M06',name:'Numbers Station',scope:'PERSONAL'},{missionId:'M15',name:'Triangulation',scope:'AGENCY'}],onSelect:mid=>window.qrSelection.push(mid),returnUrl:'/',errorText:e=>e.message});});
 assert.equal(await page.evaluate(()=>qrSelection.length),0);
 await page.getByRole('button',{name:'Numbers Station — Personnel',exact:true}).click();
 assert.deepEqual(await page.evaluate(()=>qrSelection),['M06']);
 assert.deepEqual(errors,[]);
 console.log('Browser: organizer 4 panels, V3 presets, mobile width 390, private dossier and external QR chooser passed. Firebase calls mocked; camera/devices not tested.');
} finally {await browser.close();await new Promise(r=>server.close(r));}
