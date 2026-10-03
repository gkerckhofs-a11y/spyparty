import fs from 'node:fs';
import path from 'node:path';

const source = process.argv[2] || 'data/master.seed.json';
if (!fs.existsSync(source)) {
  console.error(`❌ Fichier introuvable : ${source}`);
  process.exit(1);
}

const data = JSON.parse(fs.readFileSync(source, 'utf8'));
const locations = Array.isArray(data.locations)
  ? data.locations
  : Array.isArray(data.LOCATIONS)
    ? data.LOCATIONS
    : [];

if (!locations.length) {
  console.error('❌ Aucun tableau locations/LOCATIONS trouvé dans le master.');
  process.exit(1);
}

const first = (...values) => values.find(v => String(v ?? '').trim()) ?? '';
const esc = value => `"${String(value ?? '').replaceAll('"','""')}"`;
const baseUrl = 'https://spy-party-b48ad.web.app/';

const rows = locations.map((loc, index) => {
  const id = first(loc.locationId, loc.location_id, loc.id, loc.code, `LOC-${index+1}`);
  const name = first(loc.name, loc.locationName, loc.location_name, loc.title, id);
  const token = first(loc.qrToken, loc.qr_token, loc.token, loc.locationToken, loc.location_token, id);
  const url = `${baseUrl}?loc=${encodeURIComponent(String(token))}`;
  return { id, name, token, url };
});

const out = path.join(path.dirname(source), 'qr-urls-build-08.csv');
const csv = [
  ['location_id','name','token','firebase_url'].map(esc).join(','),
  ...rows.map(r => [r.id,r.name,r.token,r.url].map(esc).join(','))
].join('\n') + '\n';
fs.writeFileSync(out, csv, 'utf8');

console.log(`✅ ${rows.length} URL(s) QR Firebase générées : ${out}`);
rows.forEach(r => console.log(`${r.name} -> ${r.url}`));
