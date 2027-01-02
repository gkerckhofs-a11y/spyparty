"""One-off recovery for an unverified Light account. Run privately in Cloud Shell."""
import sys, subprocess, time, re, json, ssl, smtplib, base64
from email.message import EmailMessage
from urllib.parse import urlparse
import requests

project='spy-party-b48ad'
event,pid,uid,old,new=sys.argv[1:6]
if not (re.fullmatch('[a-z0-9-]+',event) and re.fullmatch('[0-9a-f]{24}',pid)
        and re.fullmatch(r'[a-z0-9.]+@gmail\.com',new) and old!=new):
    sys.exit('Paramètres incorrects')
token=subprocess.check_output(['gcloud','auth','print-access-token'],text=True).strip()
def api(url,body=None,method=None,params=None):
    r=requests.request(method or ('POST' if body else 'GET'),url,json=body,params=params,
        headers={'Authorization':'Bearer '+token,'X-Goog-User-Project':project},timeout=30,allow_redirects=False)
    if r.status_code==409 or (r.status_code==400 and 'FAILED_PRECONDITION' in r.text):return None
    if not r.ok or r.is_redirect:
        error=r.json().get('error',{})
        step=url.split(':')[-1] if url.startswith(auth) else urlparse(url).hostname
        print('Google',r.status_code,step,error.get('status',''))
        for detail in error.get('details',[]):
            for item in [detail.get('reason'),detail.get('metadata',{}).get('permission')]:
                if item and re.fullmatch(r'[A-Za-z0-9_.-]{1,90}',item):print(item)
        msg=error.get('message','')
        if 'quota project' in msg.lower():print('Quota project required')
        for perm in re.findall(r'firebaseauth\.[a-zA-Z.]+|serviceusage\.services\.use',msg):print(perm)
        sys.exit('Requête refusée. Arrêt.')
    return r.json()
auth='https://identitytoolkit.googleapis.com/v1/projects/'+project+'/accounts:'
doc='https://firestore.googleapis.com/v1/projects/'+project+'/databases/(default)/documents/lightEvents/'+event
def account():
    users=api(auth+'lookup',{'localId':[uid],'email':[new]}).get('users',[])
    if not users or any(u['localId']!=uid for u in users):sys.exit('Compte absent ou Gmail déjà utilisé')
    u=users[0]
    if u.get('disabled') or u.get('email') not in [old,new]:sys.exit('Compte modifié ou désactivé')
    return u
def check():
    d=api(doc)
    people=d['fields']['participants']['mapValue']['fields']
    p=people[pid]['mapValue']['fields']
    if p['uid']['stringValue']!=uid or p['email']['stringValue'] not in [old,new]:sys.exit('Identité différente')
    if any(v['mapValue']['fields']['email']['stringValue']==new for k,v in people.items() if k!=pid):sys.exit('Gmail déjà inscrit')
    return d,p
def send():
    secret=api('https://secretmanager.googleapis.com/v1/projects/'+project+'/secrets/LIGHT_MAIL_CONFIG/versions/latest:access')
    cfg=json.loads(base64.b64decode(secret['payload']['data']))
    t=cfg['transport']
    if t['host']!='smtp.mail.ovh.net' or int(t['port'])!=465:sys.exit('Configuration SMTP à vérifier')
    with smtplib.SMTP_SSL(t['host'],465,context=ssl.create_default_context(),timeout=25) as smtp:
        smtp.login(t['auth']['user'],t['auth']['pass'])
        link=api(auth+'sendOobCode',{'requestType':'VERIFY_AND_CHANGE_EMAIL','email':old,'newEmail':new,'returnOobLink':True})['oobLink']
        if urlparse(link).scheme!='https' or urlparse(link).hostname not in (project+'.firebaseapp.com',project+'.web.app'):sys.exit('Domaine inattendu')
        msg=EmailMessage()
        msg['To']=new
        msg['From']=cfg['from']
        msg['Subject']='Spy Party — Confirmez votre nouvelle adresse'
        msg.set_content(f"""Bonjour,

Pour transférer votre accès Spy Party vers cette adresse Gmail, ouvrez ce lien personnel et confirmez le changement :

{link}

Ensuite, reconnectez-vous avec cette adresse Gmail et votre mot de passe habituel :
https://{project}.web.app/light/#dossier/{event}

Votre agence et votre rôle restent inchangés. Ne partagez pas ce lien. Si vous n’avez pas demandé ce changement, ignorez ce message et prévenez l’organisateur.
""")
        smtp.send_message(msg)
def main():
    d,p=check()
    u=account()
    print('Adresse vérifiée :',bool(u.get('emailVerified')),flush=True)
    if '--diagnostic' in sys.argv:return
    if u['email']==old:
        if u.get('emailVerified') or p.get('lastConnection',{}).get('integerValue'):sys.exit('Adresse déjà validée ou accès déjà utilisé. Arrêt pour diagnostic.')
        if d['fields']['status']['stringValue']!='EN JEU' or p['email']['stringValue']!=old:sys.exit('Session ou adresse modifiée')
        if '--wait' not in sys.argv:
            send()
            print('Lien accepté par OVH. Attente du clic pendant 10 minutes.',flush=True)
        for i in range(120):
            time.sleep(5)
            u=account()
            if u['email']==new:break
    if u['email']!=new or not u.get('emailVerified'):sys.exit('Validation en attente. Relancer en mode attente après le clic.')
    for i in range(6):
        d,p=check()
        if p['email']['stringValue']==new:break
        prefix='participants.`'+pid+'`.'
        values={'email':{'stringValue':new},'emailStatus':{'stringValue':'NON ENVOYÉ'},'lastEmailId':{'nullValue':None},'lastEmailQueued':{'integerValue':'0'}}
        body={'fields':{'participants':{'mapValue':{'fields':{pid:{'mapValue':{'fields':values}}}}}}}
        if api(doc,body,'PATCH',{'currentDocument.updateTime':d['updateTime'],'updateMask.fieldPaths':[prefix+k for k in values]}):break
        time.sleep(1)
    if check()[1]['email']['stringValue']!=new:sys.exit('Compte validé, fiche à synchroniser. Relancer en mode attente.')
    print('Gmail vérifié et fiche synchronisée. Même identifiant, agence et rôle conservés.')
try:main()
except Exception as exc:sys.exit('Arrêt : '+type(exc).__name__+' (aucun secret affiché)')
