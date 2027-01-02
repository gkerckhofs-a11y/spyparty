#!/usr/bin/env bash
set -euo pipefail
umask 077
project=spy-party-b48ad
base=https://raw.githubusercontent.com/gkerckhofs-a11y/spyparty/97b3e9db11860c7d67d7fe5f62db3afe71f15435
work=$(mktemp -d "$HOME/spy-direct-XXXXXXXX")
cd "$work"
echo "Dossier privé et sauvegarde des règles : $work"
mkdir -p functions/light tools public/light
for path in firebase.json firestore.rules functions/{package.json,package-lock.json,index.js,light/{core,service,universes}.js} tools/publish-light-wait.py public/light/app.js; do
  curl -fsSL --retry 3 "$base/$path" -o "$path"
done
sha256sum -c <<'HASH'
9d889cdb1236c563ef0ec52dd7d70203cac8ef2a29680eab3fbd604e24e367d8  firebase.json
b6a0b1b5670ef69d7069e83d4c5ee225c021a436851b8f7793b98fa1599c7455  firestore.rules
96be4eaff81abf6f9b24ae02361710d76abc0d4fdd4ce433cca488c550a65e4f  functions/package.json
4c9d13f21a9b4cf770f14c8c5ca34bc14f5844b38f843d961eaf46f408876dda  functions/package-lock.json
29199f875f0172b91d47e5615e50e14a8e472ec00ba403ab09017d563cabdd09  functions/index.js
6e341ac412c6bd505ce9a985f1af3da430dc3193c7c08814e924de05913e95ae  functions/light/core.js
a3576a297f19310811ea149a85050a16722cafd966471b4090783ee88ab027b9  functions/light/service.js
168880ba0deece1c9e8f4d92626ede9916f6233707da291353e2d51685463f61  functions/light/universes.js
c573a5fe86ea247e20ab3489698dff5e6f2cddde0b3757b8604ca032bbb0747d  tools/publish-light-wait.py
c597aa1447a8df081c77435c33f24cc8381fa76cc9ae99d36f2d14455011c25e  public/light/app.js
HASH
url=https://spy-party-b48ad.web.app/light/app.js
curl -fsS "$url" -o current.js
if ! cmp -s current.js public/light/app.js; then
  echo 'b33f4df6ebbc04265c41f9381bf895f888e928001eeab7dd0ff30ce1e6a03fc3  current.js' | sha256sum -c -
fi
node --check public/light/app.js
npm ci --prefix functions --no-audit --no-fund
cat > rules.py <<'PY'
from pathlib import Path
import requests, subprocess, re, sys, json
def get(path):
    token=subprocess.check_output(['gcloud','auth','print-access-token'],text=True).strip()
    r=requests.get('https://firebaserules.googleapis.com/v1/'+path,headers={'Authorization':'Bearer '+token},timeout=40)
    r.raise_for_status()
    return r.json()
def patch(live, expected):
    def board(text):
        start=text.index('match /lightEvents/{eventId}')
        start=text.index('match /boards/{agencyId}',start)
        end=text.index('allow write: if false;',start)
        return text[start:end]
    revised=board(expected)
    old=re.sub(r'&& \(request.auth.token.email_verified == true\s+\|\| [^\n]+boundUid == request.auth.uid\)', '&& request.auth.token.email_verified == true',revised)
    current=board(live)
    norm=lambda s: ' '.join(s.split())
    if norm(current)==norm(revised):return live
    if norm(current)!=norm(old) or live.count(current)!=1:raise SystemExit('Règles Light inattendues. Aucune modification.')
    return live.replace(current,revised,1)
if __name__=='__main__':
    source=get(get('projects/spy-party-b48ad/releases/cloud.firestore')['rulesetName'])['source']['files']
    if len(source)!=1:raise SystemExit('Plusieurs fichiers de règles. Arrêt.')
    live=source[0]['content']
    if len(sys.argv)>1:
        if live!=Path('before.rules').read_text():raise SystemExit('Les règles ont changé entre-temps. Arrêt.')
    else:
        Path('before.rules').write_text(live)
        Path('active.rules').write_text(patch(live,Path('firestore.rules').read_text()))
        Path('rules.json').write_text(json.dumps({'firestore':{'rules':'active.rules'}}))
PY
python3 rules.py
if ! cmp -s before.rules active.rules; then
  python3 rules.py check
  firebase deploy --project "$project" --non-interactive --config rules.json --only firestore:rules
fi
firebase deploy --non-interactive --project "$project" --only functions:lightApi,functions:lightDeliverEmail
curl -fsS -H 'Content-Type: application/json' -d '{"data":{"action":"capabilities"}}' https://us-central1-spy-party-b48ad.cloudfunctions.net/lightApi | python3 -c 'import json,sys; r=json.load(sys.stdin)["result"]; assert r.get("directRegistration") and r.get("universes")==["spy","western","mafia"];print("API Light vérifiée")'
if ! cmp -s current.js public/light/app.js; then
  python3 -u tools/publish-light-wait.py
fi
for i in {1..10}; do
  if curl -fsS "$url" -o live.js && cmp -s live.js public/light/app.js; then
    echo 'Inscription directe publiée sur les trois univers'
    exit 0
  fi
  sleep 4
done
exit 1
