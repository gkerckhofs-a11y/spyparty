#!/usr/bin/env bash
set -euo pipefail
umask 077
work=$(mktemp -d)
cd "$work"
project=spy-party-b48ad
base=https://raw.githubusercontent.com/gkerckhofs-a11y/spyparty/d19cb5d9af977bbdc985a0ccf5c80d81dffd7846
mkdir -p functions/light
for path in firebase.json functions/{package.json,package-lock.json,index.js,light/{core,service,universes}.js}; do
  curl -fsSL --retry 3 "$base/$path" -o "$path" &
done
wait
sha256sum -c <<'HASH'
9d889cdb1236c563ef0ec52dd7d70203cac8ef2a29680eab3fbd604e24e367d8  firebase.json
96be4eaff81abf6f9b24ae02361710d76abc0d4fdd4ce433cca488c550a65e4f  functions/package.json
4c9d13f21a9b4cf770f14c8c5ca34bc14f5844b38f843d961eaf46f408876dda  functions/package-lock.json
29199f875f0172b91d47e5615e50e14a8e472ec00ba403ab09017d563cabdd09  functions/index.js
eac1db07d478ef7fc0ce386c8fb5037063f4fee10626586b2a99b5ffa1fd0e75  functions/light/core.js
39c1253a97e012cb52971711e5b050c47a3f12bcc74598daf136390613a78015  functions/light/service.js
b12efecb882a59d19704e89a884813d16417de304cfd34183e7632b97c2d4df5  functions/light/universes.js
HASH
npm ci --prefix functions --no-audit --no-fund
firebase deploy --non-interactive --project "$project" --only functions:lightApi
for i in {1..8}; do
  if curl -fsS -H 'Content-Type: application/json' -d '{"data":{"action":"capabilities"}}' https://us-central1-spy-party-b48ad.cloudfunctions.net/lightApi | python3 -c 'import json,sys; r=json.load(sys.stdin)["result"]; sys.exit(0 if r.get("protocolEditor") and r.get("directRegistration") and r.get("universes")==["spy","western","mafia"] else 1)'; then
    echo 'Protocoles activés sur les trois univers'
    exit 0
  fi
  sleep 4
done
echo 'API à vérifier'
exit 1
