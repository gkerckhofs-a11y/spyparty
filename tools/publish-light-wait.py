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
if sha(data)!='9b9fa321cae59366ee416dbcf2b3241a1d79376c19e1cc35247d8b10f0298f0c': raise SystemExit('Incorrect patch')
old=live()
print('Version initiale',old)
if sha(requests.get(url,timeout=30).content)!='c1cb3a16862392950c01b3b7353f9faed51e531e5db97ae606748693be715af7': raise SystemExit('Version en ligne différente')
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
call(root+'/releases','POST',params={'versionName':v},json={'message':'Light - attente du lancement'})
print('Version publiée',v)
print('Contrôle public OK' if sha(requests.get(url,timeout=30).content)==sha(data) else 'Contrôle public à refaire')
