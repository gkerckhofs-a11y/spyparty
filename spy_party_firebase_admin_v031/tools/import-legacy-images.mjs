import fs from "node:fs";
import path from "node:path";
import admin from "firebase-admin";

const ROOT = path.resolve(process.cwd(), "..");
const DATA_DIR = path.join(ROOT, "data");
const PUBLIC_DIR = path.join(ROOT, "public");
const ASSET_DIR = path.join(PUBLIC_DIR, "assets", "legacy");
const explicit = process.argv[2] ? path.resolve(process.cwd(), process.argv[2]) : "";

function clean(v) {
  return String(v == null ? "" : v).trim();
}

function pick(obj, ...keys) {
  for (const key of keys) {
    if (obj && obj[key] != null && clean(obj[key]) !== "") return obj[key];
  }
  return "";
}

function findSourceFile() {
  if (explicit) {
    if (!fs.existsSync(explicit)) throw new Error(`Fichier introuvable : ${explicit}`);
    return explicit;
  }
  const names = fs.existsSync(DATA_DIR) ? fs.readdirSync(DATA_DIR) : [];
  const raw = names.filter(n => /^spy_party_firebase_export_.*\.json$/i.test(n)).sort().reverse();
  if (raw.length) return path.join(DATA_DIR, raw[0]);
  for (const name of ["master.from-legacy.json", "master.seed.json"]) {
    const p = path.join(DATA_DIR, name);
    if (fs.existsSync(p)) return p;
  }
  throw new Error("Aucun export legacy trouvé dans data/. Passe le chemin du JSON en argument.");
}

function driveId(value) {
  const raw = clean(value);
  if (!raw) return "";
  if (/^[A-Za-z0-9_-]{20,}$/.test(raw)) return raw;
  let m = raw.match(/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]+)/i);
  if (m) return m[1];
  m = raw.match(/[?&]id=([A-Za-z0-9_-]+)/i);
  return m ? m[1] : "";
}

function downloadableUrl(value) {
  const raw = clean(value);
  const id = driveId(raw);
  if (id) return `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w1600`;
  return /^https?:\/\//i.test(raw) ? raw : "";
}

function extFromType(type, source) {
  const t = clean(type).toLowerCase();
  if (t.includes("png")) return ".png";
  if (t.includes("webp")) return ".webp";
  if (t.includes("gif")) return ".gif";
  if (t.includes("svg")) return ".svg";
  if (t.includes("jpeg") || t.includes("jpg")) return ".jpg";
  const ext = path.extname(new URL(source).pathname).toLowerCase();
  return [".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"].includes(ext) ? ext : ".jpg";
}

function safeName(value) {
  return clean(value).replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase() || "image";
}

async function cacheImage(sourceValue, key) {
  const source = downloadableUrl(sourceValue);
  if (!source) return { source: clean(sourceValue), hosted: "", status: "EMPTY" };
  try {
    const response = await fetch(source, {
      redirect: "follow",
      headers: { "User-Agent": "Mozilla/5.0 SpyPartyImageMigration/0.3.1" }
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const type = response.headers.get("content-type") || "";
    if (!type.toLowerCase().startsWith("image/")) {
      throw new Error(`contenu non image (${type || "type inconnu"})`);
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    const ext = extFromType(type, source);
    const filename = `${safeName(key)}${ext}`;
    fs.mkdirSync(ASSET_DIR, { recursive: true });
    fs.writeFileSync(path.join(ASSET_DIR, filename), bytes);
    return {
      source: clean(sourceValue),
      hosted: `/assets/legacy/${filename}`,
      status: "OK",
      bytes: bytes.length,
      contentType: type
    };
  } catch (error) {
    return { source: clean(sourceValue), hosted: "", status: "ERROR", error: error.message };
  }
}

function extractManifest(data) {
  const out = { config: {}, agencies: {}, missions: {}, locations: {} };
  if (data.sheets) {
    const sheets = data.sheets || {};
    const cfg = (sheets.CONFIG || [])[0] || {};
    out.config.gameLogoUrl = clean(pick(cfg, "game_logo_url", "gameLogoUrl"));
    out.config.homeBackgroundUrl = clean(pick(cfg, "home_background_url", "homeBackgroundUrl"));
    out.config.defaultMissionImageUrl = clean(pick(cfg, "default_mission_image_url", "defaultMissionImageUrl"));
    for (const row of sheets.AGENCIES || []) {
      const id = clean(pick(row, "agency_id", "agencyId", "id")).toUpperCase();
      if (!id) continue;
      out.agencies[id] = {
        logoUrl: clean(pick(row, "logo_url", "logoUrl")),
        backgroundUrl: clean(pick(row, "background_url", "backgroundUrl"))
      };
    }
    for (const row of sheets.MISSIONS || []) {
      const id = clean(pick(row, "mission_id", "missionId", "id")).toUpperCase();
      if (id) out.missions[id] = { imageUrl: clean(pick(row, "image_url", "imageUrl", "hero_image_url", "mission_image_url")) };
    }
    for (const row of sheets.LOCATIONS || []) {
      const id = clean(pick(row, "location_id", "locationId", "id")).toUpperCase();
      if (id) out.locations[id] = { imageUrl: clean(pick(row, "image_url", "imageUrl")) };
    }
    return out;
  }

  const cfg = data.config || {};
  out.config.gameLogoUrl = clean(pick(cfg, "gameLogoUrl", "game_logo_url"));
  out.config.homeBackgroundUrl = clean(pick(cfg, "homeBackgroundUrl", "home_background_url"));
  out.config.defaultMissionImageUrl = clean(pick(cfg, "defaultMissionImageUrl", "default_mission_image_url"));
  for (const row of data.agencies || []) {
    const id = clean(row.id).toUpperCase();
    if (id) out.agencies[id] = { logoUrl: clean(row.logoUrl), backgroundUrl: clean(row.backgroundUrl) };
  }
  for (const row of data.missionTemplates || []) {
    const id = clean(row.id).toUpperCase();
    if (!id) continue;
    const legacy = row.legacy || {};
    out.missions[id] = { imageUrl: clean(row.imageUrl || legacy.image_url || legacy.hero_image_url || legacy.mission_image_url) };
  }
  for (const row of data.locations || []) {
    const id = clean(row.id).toUpperCase();
    if (id) out.locations[id] = { imageUrl: clean(row.imageUrl) };
  }
  return out;
}

admin.initializeApp({ credential: admin.credential.applicationDefault() });
const db = admin.firestore();
const sourcePath = findSourceFile();
const sourceData = JSON.parse(fs.readFileSync(sourcePath, "utf8"));
const sourceManifest = extractManifest(sourceData);
const report = { sourceFile: sourcePath, importedAt: new Date().toISOString(), items: [] };

async function migrate(value, key) {
  if (!clean(value)) return "";
  const result = await cacheImage(value, key);
  report.items.push({ key, ...result });
  console.log(`${result.status === "OK" ? "✓" : "!"} ${key}${result.hosted ? ` -> ${result.hosted}` : ""}${result.error ? ` · ${result.error}` : ""}`);
  return result.hosted || clean(value);
}

const configPatch = {};
for (const [field, key] of [
  ["gameLogoUrl", "config-game-logo"],
  ["homeBackgroundUrl", "config-home-background"],
  ["defaultMissionImageUrl", "config-default-mission"]
]) {
  const migrated = await migrate(sourceManifest.config[field], key);
  if (migrated) configPatch[field] = migrated;
}
if (Object.keys(configPatch).length) {
  await db.collection("config").doc("app").set(configPatch, { merge: true });
}

const agencyHosted = {};
for (const [id, row] of Object.entries(sourceManifest.agencies)) {
  const patch = {};
  const logo = await migrate(row.logoUrl, `agency-${id}-logo`);
  const bg = await migrate(row.backgroundUrl, `agency-${id}-background`);
  if (logo) patch.logoUrl = logo;
  if (bg) patch.backgroundUrl = bg;
  if (Object.keys(patch).length) {
    await db.collection("agencies").doc(id).set(patch, { merge: true });
    agencyHosted[id] = patch;
  }
}

const missionHosted = {};
for (const [id, row] of Object.entries(sourceManifest.missions)) {
  const imageUrl = await migrate(row.imageUrl, `mission-${id}`);
  if (imageUrl) {
    await db.collection("missionTemplates").doc(id).set({ imageUrl }, { merge: true });
    missionHosted[id] = imageUrl;
  }
}

for (const [id, row] of Object.entries(sourceManifest.locations)) {
  const imageUrl = await migrate(row.imageUrl, `location-${id}`);
  if (imageUrl) await db.collection("locations").doc(id).set({ imageUrl }, { merge: true });
}

// Répercute immédiatement les visuels dans la partie active.
const runtime = await db.collection("runtime").doc("active").get();
if (runtime.exists && runtime.data().sessionId) {
  const sessionId = runtime.data().sessionId;
  const sessionRef = db.collection("sessions").doc(sessionId);
  if (Object.keys(configPatch).length) {
    await sessionRef.collection("public").doc("appConfig").set(configPatch, { merge: true });
  }
  if (Object.keys(missionHosted).length) {
    const metaRef = sessionRef.collection("public").doc("missionMeta");
    const metaSnap = await metaRef.get();
    const current = metaSnap.exists ? (metaSnap.data().missions || {}) : {};
    const missions = { ...current };
    for (const [id, imageUrl] of Object.entries(missionHosted)) {
      missions[id] = { ...(missions[id] || {}), imageUrl };
    }
    await metaRef.set({ missions, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
  }
  const players = await sessionRef.collection("players").get();
  let batch = db.batch();
  let count = 0;
  for (const doc of players.docs) {
    const agencyId = clean(doc.data().agencyId).toUpperCase();
    const images = agencyHosted[agencyId];
    if (!images) continue;
    batch.update(doc.ref, {
      agencyLogoUrl: clean(images.logoUrl),
      agencyBackgroundUrl: clean(images.backgroundUrl)
    });
    count += 1;
    if (count % 400 === 0) {
      await batch.commit();
      batch = db.batch();
    }
  }
  if (count % 400 !== 0) await batch.commit();
}

fs.mkdirSync(ASSET_DIR, { recursive: true });
fs.writeFileSync(path.join(ASSET_DIR, "manifest.json"), JSON.stringify(report, null, 2), "utf8");
const ok = report.items.filter(x => x.status === "OK").length;
const errors = report.items.filter(x => x.status === "ERROR").length;
console.log(`\nImages migrées : ${ok} · erreurs : ${errors}`);
console.log(`Manifest : public/assets/legacy/manifest.json`);
console.log("Étape suivante : firebase deploy --only hosting,functions");
process.exit(errors ? 2 : 0);
