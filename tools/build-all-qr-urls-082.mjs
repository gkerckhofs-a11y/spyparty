import fs from 'node:fs';
import path from 'node:path';

const source = process.argv[2] || 'data/master.seed.json';
if (!fs.existsSync(source)) {
  console.error(`❌ Fichier introuvable : ${source}`);
  process.exit(1);
}

const data = JSON.parse(fs.readFileSync(source, 'utf8'));
const agents = Array.isArray(data.agents) ? data.agents : Array.isArray(data.AGENTS) ? data.AGENTS : [];
const locations = Array.isArray(data.locations) ? data.locations : Array.isArray(data.LOCATIONS) ? data.LOCATIONS : [];
const baseUrl = 'https://spy-party-b48ad.web.app/';
const first = (...values) => values.find(v => String(v ?? '').trim()) ?? '';
const esc = value => `"${String(value ?? '').replaceAll('"','""')}"`;

if (!agents.length && !locations.length) {
  console.error('❌ Aucun tableau agents/AGENTS ni locations/LOCATIONS trouvé dans le master.');
  process.exit(1);
}

const rows = [];
agents.forEach((agent,index) => {
  const code = first(agent.agentCode, agent.agent_code, agent.code, agent.id, `AGENT-${index+1}`);
  const token = first(agent.qrToken, agent.qr_token, agent.token, agent.agentToken, agent.agent_token);
  if (!token) return;
  rows.push({type:'AGENT', id:code, name:code, token, url:`${baseUrl}?t=${encodeURIComponent(String(token))}`});
});
locations.forEach((loc,index) => {
  const id = first(loc.locationId, loc.location_id, loc.id, loc.code, `LOC-${index+1}`);
  const name = first(loc.name, loc.locationName, loc.location_name, loc.title, id);
  const token = first(loc.qrToken, loc.qr_token, loc.token, loc.locationToken, loc.location_token, id);
  rows.push({type:'LOCATION', id, name, token, url:`${baseUrl}?loc=${encodeURIComponent(String(token))}`});
});

const out = path.join(path.dirname(source), 'qr-urls-build-082.csv');
const csv = [
  ['type','id','name','token','firebase_url'].map(esc).join(','),
  ...rows.map(r => [r.type,r.id,r.name,r.token,r.url].map(esc).join(','))
].join('\n') + '\n';

fs.writeFileSync(out, csv, 'utf8');
console.log(`✅ ${rows.length} URL(s) Firebase générées : ${out}`);
console.log(`   Agents : ${rows.filter(r=>r.type==='AGENT').length}`);
console.log(`   Lieux  : ${rows.filter(r=>r.type==='LOCATION').length}`);
