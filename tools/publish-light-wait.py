import gzip, hashlib, json, subprocess, requests
from pathlib import Path
from urllib.parse import urlparse
site='spy-party-b48ad'
api='https://firebasehosting.googleapis.com/v1beta1/'
root='projects/'+site+'/sites/'+site
token=subprocess.check_output(['gcloud','auth','print-access-token'],text=True).strip()
def call(path,method='GET',**kw):
    url=path if path.startswith('https://') else api+path
    if urlparse(url).hostname not in ('firebasehosting.googleapis.com','upload-firebasehosting.googleapis.com'):
        raise SystemExit('Unexpected host')
    r=requests.request(method,url,headers={'Authorization':'Bearer '+token,'Content-Type':'application/octet-stream' if 'data' in kw else 'application/json'},timeout=90,**kw)
    r.raise_for_status()
    return r.json() if r.content and 'data' not in kw else {}
def live():
    return call(root+'/channels/live')['release']['version']['name']
path='/light/app.js'
url='https://'+site+'.web.app'+path
data=Path('public/light/app.js').read_bytes()
sha=lambda b:hashlib.sha256(b).hexdigest()
if sha(data)!='b33f4df6ebbc04265c41f9381bf895f888e928001eeab7dd0ff30ce1e6a03fc3': raise SystemExit('Incorrect patch')
old=live()
print('Version initiale',old)
if sha(requests.get(url,timeout=30).content)!='15ad7d09bb50cca7da2af49e6c2d1ac63276214b7e0e79824affeb0bcf9efe67': raise SystemExit('Version en ligne différente')
def files(v):
    out={}
    page=''
    while True:
        res=call(v+'/files',params={'pageToken':page} if page else {})
        for f in res.get('files',[]): out[f['path']]=f['hash']
        page=res.get('nextPageToken')
        if not page:return out
manifest=files(old)
if path not in manifest or '/app.js' not in manifest: raise SystemExit('Incomplete source')
blob=gzip.compress(data,mtime=0)
manifest[path]=sha(blob)
config=call(old).get('config',{})
v=call(root+'/versions','POST',json={'config':config})['name']
res=call(v+':populateFiles','POST',json={'files':manifest})
for h in res.get('uploadRequiredHashes',[]):
    if h!=sha(blob):raise SystemExit('Unexpected upload')
    call(res['uploadUrl']+'/'+h,'POST',data=blob)
call(v,'PATCH',params={'updateMask':'status'},json={'status':'FINALIZED'})
if files(v)!=manifest or call(v).get('config',{})!=config or live()!=old:raise SystemExit('Publication interrompue')
call(root+'/releases','POST',params={'versionName':v},json={'message':'Light - Spy Party, High Noon, Cosa Nostra'})
print('Version publiée',v)
print('Contrôle public OK' if sha(requests.get(url,timeout=30).content)==sha(data) else 'Contrôle public à refaire')
