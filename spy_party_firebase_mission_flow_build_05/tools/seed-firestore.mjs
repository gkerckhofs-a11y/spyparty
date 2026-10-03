import fs from "node:fs";
import path from "node:path";
import admin from "firebase-admin";

const fileArg = process.argv[2] || "../data/master.seed.json";
const inputPath = path.resolve(process.cwd(), fileArg);

if (!fs.existsSync(inputPath)) {
  throw new Error(`Fichier introuvable : ${inputPath}`);
}

admin.initializeApp({
  credential: admin.credential.applicationDefault()
});

const db = admin.firestore();
const data = JSON.parse(fs.readFileSync(inputPath, "utf8"));

async function setCollection(name, rows) {
  let batch = db.batch();
  let count = 0;

  for (const row of rows) {
    const id = row.id;
    if (!id) throw new Error(`${name}: id manquant`);

    const payload = { ...row };
    delete payload.id;

    batch.set(db.collection(name).doc(id), payload, { merge: true });
    count += 1;

    if (count % 400 === 0) {
      await batch.commit();
      batch = db.batch();
    }
  }

  if (count % 400 !== 0) {
    await batch.commit();
  }

  console.log(`${name}: ${count} documents`);
}

await db.collection("config").doc("app").set(data.config || {}, { merge: true });
await setCollection("agencies", data.agencies || []);
await setCollection("agents", data.agents || []);
await setCollection("intelPool", data.intelPool || []);
await setCollection("locations", data.locations || []);
await setCollection("missionTemplates", data.missionTemplates || []);

console.log("Seed Spy Party terminé.");
process.exit(0);
