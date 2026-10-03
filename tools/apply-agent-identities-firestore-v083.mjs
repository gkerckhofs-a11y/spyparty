#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { Firestore } from "@google-cloud/firestore";

const APPLY = process.argv.includes("--apply");
const ROOT = process.cwd();
const MAP_FILE = path.join(ROOT, "data", "agent-identities-v083.json");
const PROJECT =
  process.env.GOOGLE_CLOUD_PROJECT ||
  process.env.GCLOUD_PROJECT ||
  process.env.GCP_PROJECT ||
  "spy-party-b48ad";

function die(msg) {
  console.error("❌ " + msg);
  process.exit(2);
}
function clean(v) { return String(v ?? "").trim(); }
function upper(v) { return clean(v).toUpperCase(); }
function numericSuffix(v) {
  const m = clean(v).match(/(\d+)(?!.*\d)/);
  return m ? Number(m[1]) : 999999999;
}
function pickKey(obj, keys) {
  return keys.find(k => Object.prototype.hasOwnProperty.call(obj, k)) || null;
}

if (!fs.existsSync(MAP_FILE)) die("Mapping absent : " + MAP_FILE);
const mapping = JSON.parse(fs.readFileSync(MAP_FILE, "utf8"));
const expectedByAgency = new Map(
  ["SIS","CIA","KGB","SDECE"].map(agency => [
    agency,
    mapping.filter(x => x.agencyId === agency).sort((a,b)=>a.position-b.position)
  ])
);

const db = new Firestore({ projectId: PROJECT });

console.log(`🔎 Projet Firestore : ${PROJECT}`);
console.log(APPLY ? "⚠️ MODE ÉCRITURE --apply" : "ℹ️ MODE AUDIT uniquement");

const collections = await db.listCollections();
const candidates = [];

for (const col of collections) {
  let snap;
  try {
    snap = await col.limit(300).get();
  } catch {
    continue;
  }
  if (snap.empty) continue;

  const rows = snap.docs.map(d => ({ id: d.id, data: d.data() }));
  const first = rows.find(r => r.data && typeof r.data === "object")?.data || {};
  const agencyKey = pickKey(first, ["agencyId","agency_id","agency"]);
  const codeKey = pickKey(first, ["agentCode","agent_code","code"]);
  const tokenKey = pickKey(first, ["qrToken","qr_token","token"]);
  if (!agencyKey || !codeKey || !tokenKey) continue;

  const agencyRows = rows.filter(r => ["SIS","CIA","KGB","SDECE"].includes(upper(r.data[agencyKey])));
  const counts = Object.fromEntries(
    ["SIS","CIA","KGB","SDECE"].map(a => [a, agencyRows.filter(r => upper(r.data[agencyKey]) === a).length])
  );

  if (Object.values(counts).every(n => n === 30)) {
    candidates.push({
      col,
      rows: agencyRows,
      agencyKey,
      codeKey,
      tokenKey,
      urlKey: pickKey(first, ["qrUrl","qr_url"]) || (codeKey.includes("_") ? "qr_url" : "qrUrl"),
      counts
    });
  }
}

if (candidates.length !== 1) {
  console.error(`❌ Collection agents non identifiée de façon unique (${candidates.length} candidate(s)).`);
  console.error("Collections visibles :", collections.map(c => c.id).join(", "));
  if (candidates.length) {
    console.error("Candidates :", candidates.map(c => c.col.id).join(", "));
  }
  console.error("Aucune écriture effectuée.");
  process.exit(3);
}

const c = candidates[0];
console.log(`✅ Collection agents détectée : ${c.col.id}`);
console.log(`   champs : ${c.agencyKey} / ${c.codeKey} / ${c.tokenKey} / ${c.urlKey}`);
console.log(`   répartition : ${JSON.stringify(c.counts)}`);

const idLooksLikeCode = c.rows.filter(r => clean(r.id) === clean(r.data[c.codeKey])).length;
const idLooksLikeToken = c.rows.filter(r => clean(r.id) === clean(r.data[c.tokenKey])).length;
if (idLooksLikeCode > 10 || idLooksLikeToken > 10) {
  die(
    `Les IDs Firestore semblent dépendre des matricules/tokens ` +
    `(id=code: ${idLooksLikeCode}, id=token: ${idLooksLikeToken}). ` +
    `Migration automatique volontairement bloquée.`
  );
}

const preview = [];
const updates = [];

for (const agency of ["SIS","CIA","KGB","SDECE"]) {
  const rows = c.rows.filter(r => upper(r.data[c.agencyKey]) === agency)
    .sort((a,b) => {
      const d = numericSuffix(a.data[c.codeKey]) - numericSuffix(b.data[c.codeKey]);
      return d || clean(a.data[c.codeKey]).localeCompare(clean(b.data[c.codeKey]));
    });
  const ids = expectedByAgency.get(agency);
  if (rows.length !== 30 || ids.length !== 30) die(`${agency}: incohérence de cardinalité.`);

  rows.forEach((row, i) => {
    const next = ids[i];
    const oldCode = clean(row.data[c.codeKey]);
    const oldToken = clean(row.data[c.tokenKey]);

    preview.push({
      docId: row.id,
      agency,
      oldCode,
      newCode: next.agentCode,
      oldToken,
      newToken: next.qrToken,
      newUrl: next.qrUrl
    });

    const patch = {
      [c.codeKey]: next.agentCode,
      [c.tokenKey]: next.qrToken,
      [c.urlKey]: next.qrUrl
    };

    for (const displayKey of ["displayName","display_name"]) {
      if (Object.prototype.hasOwnProperty.call(row.data, displayKey)) {
        const val = clean(row.data[displayKey]);
        if (upper(val) === upper("Agent " + oldCode)) {
          patch[displayKey] = "Agent " + next.agentCode;
        }
      }
    }

    updates.push({ ref: c.col.doc(row.id), patch });
  });
}

const backupDir = path.join(ROOT, "backups", `agent-qr-v083-${Date.now()}`);
fs.mkdirSync(backupDir, { recursive: true });
fs.writeFileSync(
  path.join(backupDir, "firestore-agents-before.json"),
  JSON.stringify(c.rows.map(r => ({id:r.id, ...r.data})), null, 2),
  "utf8"
);
fs.writeFileSync(
  path.join(backupDir, "migration-preview.json"),
  JSON.stringify(preview, null, 2),
  "utf8"
);

console.log(`✅ Backup / preview : ${backupDir}`);
console.log("Aperçu :");
for (const row of preview.slice(0, 3)) {
  console.log(`   ${row.agency} ${row.oldCode} -> ${row.newCode}`);
}
for (const row of preview.slice(30, 33)) {
  console.log(`   ${row.agency} ${row.oldCode} -> ${row.newCode}`);
}
console.log(`   ... ${preview.length} agents au total`);

if (!APPLY) {
  console.log("");
  console.log("✅ AUDIT TERMINÉ — aucune écriture Firestore.");
  console.log("Pour appliquer après contrôle :");
  console.log("node tools/apply-agent-identities-firestore-v083.mjs --apply");
  process.exit(0);
}

let batch = db.batch();
let inBatch = 0;
let written = 0;

for (const u of updates) {
  batch.update(u.ref, u.patch);
  inBatch++;
  if (inBatch >= 400) {
    await batch.commit();
    written += inBatch;
    batch = db.batch();
    inBatch = 0;
  }
}
if (inBatch) {
  await batch.commit();
  written += inBatch;
}

console.log(`✅ ${written} agents Firestore mis à jour.`);
console.log("⚠️ Crée une NOUVELLE partie avant de tester les nouvelles cartes.");
