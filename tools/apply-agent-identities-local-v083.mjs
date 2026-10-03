#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const MAP_FILE = path.join(ROOT, "data", "agent-identities-v083.json");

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
function getAgentsContainer(doc) {
  if (Array.isArray(doc.agents)) return { arr: doc.agents, label: "agents" };
  if (Array.isArray(doc.AGENTS)) return { arr: doc.AGENTS, label: "AGENTS" };
  if (doc.sheets && Array.isArray(doc.sheets.AGENTS)) return { arr: doc.sheets.AGENTS, label: "sheets.AGENTS" };
  return null;
}

if (!fs.existsSync(MAP_FILE)) die("Mapping absent : " + MAP_FILE);
const mapping = JSON.parse(fs.readFileSync(MAP_FILE, "utf8"));

const expected = new Map();
for (const agency of ["SIS","CIA","KGB","SDECE"]) {
  expected.set(agency, mapping.filter(x => x.agencyId === agency).sort((a,b)=>a.position-b.position));
  if (expected.get(agency).length !== 30) die(`${agency}: le mapping ne contient pas 30 agents.`);
}

const targets = [
  path.join(ROOT, "data", "master.from-legacy.json"),
  path.join(ROOT, "data", "master.seed.json")
].filter(fs.existsSync);

if (!targets.length) die("Aucun master JSON trouvé dans data/.");

let changedFiles = 0;

for (const file of targets) {
  const doc = JSON.parse(fs.readFileSync(file, "utf8"));
  const container = getAgentsContainer(doc);
  if (!container) {
    console.log(`ℹ️ ${file}: aucune liste agents reconnue, ignoré.`);
    continue;
  }

  const agents = container.arr;
  if (agents.length !== 120) {
    die(`${file}: ${agents.length} agents au lieu de 120. Aucun changement écrit.`);
  }

  const sample = agents[0] || {};
  const agencyKey = pickKey(sample, ["agencyId","agency_id","agency"]);
  const codeKey = pickKey(sample, ["agentCode","agent_code","code"]);
  const tokenKey = pickKey(sample, ["qrToken","qr_token","token"]);
  const urlKeyExisting = pickKey(sample, ["qrUrl","qr_url"]);
  if (!agencyKey || !codeKey || !tokenKey) {
    die(`${file}: schéma agents non reconnu (agency/code/token). Aucun changement écrit.`);
  }
  const urlKey = urlKeyExisting || (codeKey.includes("_") ? "qr_url" : "qrUrl");

  const byAgency = new Map();
  for (const agency of ["SIS","CIA","KGB","SDECE"]) {
    const rows = agents.filter(a => upper(a[agencyKey]) === agency)
      .sort((a,b) => {
        const d = numericSuffix(a[codeKey]) - numericSuffix(b[codeKey]);
        return d || clean(a[codeKey]).localeCompare(clean(b[codeKey]));
      });
    if (rows.length !== 30) {
      die(`${file}: ${agency} contient ${rows.length} agents au lieu de 30. Aucun changement écrit.`);
    }
    byAgency.set(agency, rows);
  }

  const backup = `${file}.before-agent-qr-v083-${Date.now()}`;
  fs.copyFileSync(file, backup);

  for (const agency of ["SIS","CIA","KGB","SDECE"]) {
    const rows = byAgency.get(agency);
    const ids = expected.get(agency);
    rows.forEach((agent, i) => {
      const oldCode = clean(agent[codeKey]);
      const next = ids[i];
      agent[codeKey] = next.agentCode;
      agent[tokenKey] = next.qrToken;
      agent[urlKey] = next.qrUrl;

      // Met à jour un displayName seulement s'il était une simple forme "Agent <ancien code>".
      for (const displayKey of ["displayName","display_name"]) {
        if (Object.prototype.hasOwnProperty.call(agent, displayKey)) {
          const val = clean(agent[displayKey]);
          if (upper(val) === upper("Agent " + oldCode)) {
            agent[displayKey] = "Agent " + next.agentCode;
          }
        }
      }
    });
  }

  fs.writeFileSync(file, JSON.stringify(doc, null, 2) + "\n", "utf8");
  changedFiles++;
  console.log(`✅ ${file}`);
  console.log(`   liste : ${container.label}`);
  console.log(`   champs : ${agencyKey} / ${codeKey} / ${tokenKey} / ${urlKey}`);
  console.log(`   backup : ${backup}`);
}

if (!changedFiles) die("Aucun master modifié.");
console.log("✅ Migration locale agents V0.8.3 terminée.");
console.log("   120 matricules + 120 tokens + 120 URLs directes Firebase.");
