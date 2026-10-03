#!/usr/bin/env bash
set -euo pipefail
cd ~/SPY_PARTY/spy_party_firebase_v01
node tools/apply-agent-identities-local-v083.mjs
echo
echo "===== CONTRÔLE LOCAL ====="
node - <<'NODE'
const fs=require('fs');
const p='data/agent-identities-v083.json';
const d=JSON.parse(fs.readFileSync(p,'utf8'));
for(const a of ['SIS','CIA','KGB','SDECE']){
  const x=d.filter(r=>r.agencyId===a);
  console.log(a, x.length, x[0].agentCode, '->', x[x.length-1].agentCode);
}
console.log('tokens uniques',new Set(d.map(x=>x.qrToken)).size);
console.log('urls uniques',new Set(d.map(x=>x.qrUrl)).size);
NODE
