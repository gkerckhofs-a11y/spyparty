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
if sha(data)!='3efa33e7533e99279f70285fe275faa7f9bd46ff09dc4d3f5b9c614e43cc9cc4': raise SystemExit('Incorrect patch')
old=live()
print('Version initiale',old)
if sha(requests.get(url,timeout=30).content)!='c597aa1447a8df081c77435c33f24cc8381fa76cc9ae99d36f2d14455011c25e': raise SystemExit('Version en ligne différente')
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
call(root+'/releases','POST',params={'versionName':v},json={'message':'Light - protocoles de reconnaissance'})
print('Version publiée',v)
print('Contrôle public OK' if sha(requests.get(url,timeout=30).content)==sha(data) else 'Contrôle public à refaire')
