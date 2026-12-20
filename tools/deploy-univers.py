import os,json,shutil,tempfile,subprocess,secrets
from pathlib import Path
src=Path(__file__).resolve().parents[1]
project='spy-party-b48ad'
site='univers-'+secrets.token_hex(7)
tmp=Path(tempfile.mkdtemp(prefix='univers-'))
print(tmp,flush=True)
os.chdir(tmp)
def run(*a):subprocess.run(a,check=True)
def patch(path,old,new):
 p=Path(path);s=p.read_text()
 if old not in s:raise RuntimeError(old)
 p.write_text(s.replace(old,new))
shutil.copytree(src/'public/light','public/light')
if (src/'public/assets').exists():shutil.copytree(src/'public/assets','public/assets')
shutil.copytree(src/'functions/light','functions/light')
for name in ['package.json','package-lock.json']:
 if (src/'functions'/name).exists():shutil.copy(src/'functions'/name,'functions')
p='functions/light/service.js'
patch(p,"db.collection('lightEvents')","db.collection('universeEvents')")
patch(p,"lightEvents/{eventId}/emails","universeEvents/{eventId}/emails")
patch(p,"'lightRateLimits'","'universeRateLimits'")
patch(p,'const id = `${slug}-','const id = `uv-'+site+'-${slug}-')
patch(p,'const eventId = core.text(data.eventId, 100);',"const eventId = core.text(data.eventId, 100); if(!eventId.startsWith('uv-"+site+"-'))core.fail('Partie externe.');")
patch(p,"const origin = () => process.env.LIGHT_PUBLIC_ORIGIN || `https://${process.env.GCLOUD_PROJECT}.web.app`;","const origin = () => 'https://"+site+".web.app';")
patch(p,"if (action === 'register') {","""if(action==='view'){
 const ref=events.doc(eventId);
 if(['info','results'].includes(data.view))return (await ref.collection('public').doc(data.view).get()).data()||null;
 const state=(await ref.get()).data();
 if(!state)core.fail('Partie inconnue.');
 const user=state.participants[actor(request,state)];
 if(!user.present||Date.now()<state.revealAt||user.agencyId!==data.view)core.fail('Accès refusé.');
 return core.boardView(state,user.agencyId);
}
if (action === 'register') {""")
patch('public/light/app.js','database.doc(','isolatedView(')
patch('public/light/app.js','const call =',"""function isolatedView(path){
 const id=eventId,api=fx.httpsCallable('universApi'),view=path.split('/').pop();
 async function get(){const {data}=await api({action:'view',eventId:id,view});return {exists:!!data,data:()=>data};}
 return {get,onSnapshot(next,error){
 let stopped=false,timer,old;
 async function read(){try{const snap=await get(),key=JSON.stringify(snap.data());
 if(!stopped&&id===eventId&&key!==old){next(snap);old=key;}
 }catch(e){if(!stopped&&error)error(e);}
 if(!stopped&&id===eventId)timer=setTimeout(read,document.hidden?30000:5000);}
 read();return ()=>{stopped=true;clearTimeout(timer)};
 }};
}
const call =""")
patch('public/light/app.js',"'lightApi'","'universApi'")
Path('functions/index.js').write_text("""const admin=require('firebase-admin');
admin.initializeApp();
const defaults={
 SIS:['Excuse me, is this seat taken?','Only if you are expecting someone.','Toucher brièvement la montre.'],
 CIA:['Long flight from Washington?','Longer than expected.','Tapoter deux fois le verre.'],
 KGB:['The winter came early this year.','Only in the West.','Ajuster la manche gauche.'],
 SDECE:['Paris is quiet tonight.','Too quiet for my taste.','Poser deux doigts sur la table.']};
const api=require('./light/service')(admin,id=>{
 const [approachPhrase,confirmationPhrase,gesture]=defaults[id];
 return {approachPhrase,confirmationPhrase,gesture};
});
exports.universApi=api.lightApi;
exports.universMail=api.lightDeliverEmail;
""")
cfg={'hosting':{'site':site,'public':'public','rewrites':[{'source':'/event/**','destination':'/light/index.html'},{'source':'/','destination':'/light/index.html'}],'headers':[{'source':'**','headers':[{'key':'Cache-Control','value':'no-store'},{'key':'Referrer-Policy','value':'no-referrer'}]}]},'functions':{'source':'functions','codebase':'univers','runtime':'nodejs22'}}
Path('firebase.json').write_text(json.dumps(cfg))
for file in [p,'functions/index.js','public/light/app.js']:run('node','--check',file)
if os.environ.get('BUILD_ONLY')=='1':quit()
run('npm','--prefix','functions','ci' if Path('functions/package-lock.json').exists() else 'install','--ignore-scripts')
def fb(*args):run('firebase',*args,'--project',project,'--non-interactive')
fb('hosting:sites:create',site)
fb('deploy','--only','functions:univers')
fb('deploy','--only','hosting')
run('curl','-fsS','https://'+site+'.web.app/light/','-o','check.html')
assert 'light/app.js' in Path('check.html').read_text()
print('Régie https://'+site+'.web.app/light/#org')
