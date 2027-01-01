#!/usr/bin/env bash
set -euo pipefail
project=spy-party-b48ad
base=https://raw.githubusercontent.com/gkerckhofs-a11y/spyparty/644f7791980b9adddc0bdb1882eeca6fb055e1a2
work=$(mktemp -d)
cd "$work"
echo "Dossier de publication : $work"
mkdir -p functions/light tools public/light
for path in firebase.json functions/{package.json,package-lock.json,index.js,light/{core,service,universes}.js} tools/publish-light-wait.py public/light/app.js; do
  curl -fsSL --retry 3 "$base/$path" -o "$path"
done
sha256sum -c <<'HASH'
9d889cdb1236c563ef0ec52dd7d70203cac8ef2a29680eab3fbd604e24e367d8  firebase.json
96be4eaff81abf6f9b24ae02361710d76abc0d4fdd4ce433cca488c550a65e4f  functions/package.json
4c9d13f21a9b4cf770f14c8c5ca34bc14f5844b38f843d961eaf46f408876dda  functions/package-lock.json
29199f875f0172b91d47e5615e50e14a8e472ec00ba403ab09017d563cabdd09  functions/index.js
6e341ac412c6bd505ce9a985f1af3da430dc3193c7c08814e924de05913e95ae  functions/light/core.js
c1b954c0d82e578e6cdb12865519da67ce9d4471c1ca3a040f8e0699f33d8c24  functions/light/service.js
168880ba0deece1c9e8f4d92626ede9916f6233707da291353e2d51685463f61  functions/light/universes.js
ea79723cb34079cc8fc63286c716dd11a907daefb86d6b7d5da2299e80d3835b  tools/publish-light-wait.py
b33f4df6ebbc04265c41f9381bf895f888e928001eeab7dd0ff30ce1e6a03fc3  public/light/app.js
HASH
url=https://spy-party-b48ad.web.app/light/app.js
curl -fsS "$url" -o current.js
if ! cmp -s current.js public/light/app.js; then
  echo '15ad7d09bb50cca7da2af49e6c2d1ac63276214b7e0e79824affeb0bcf9efe67  current.js' | sha256sum -c -
fi
gcloud auth print-access-token >/dev/null
node --check public/light/app.js
npm ci --prefix functions --no-audit --no-fund
firebase deploy --non-interactive --project "$project" --only functions:lightApi,functions:lightDeliverEmail
if ! cmp -s current.js public/light/app.js; then
  python3 -u tools/publish-light-wait.py
fi
for i in {1..10}; do
  if curl -fsS "$url" -o live.js && cmp -s live.js public/light/app.js; then
    echo 'Spy Party, High Noon et Cosa Nostra : publication vérifiée'
    exit 0
  fi
  sleep 4
done
echo 'Version publique à vérifier'
exit 1
