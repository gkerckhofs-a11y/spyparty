import { initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

initializeApp({ projectId: process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT || "spy-party-b48ad" });
const db = getFirestore();

const pools = {
  M08: [
    "ORPHEUS", "VICTOR", "KINGFISHER", "CEDAR", "NORTHSTAR", "NIGHTJAR",
    "MERCURY", "EAGLE", "BLUEBIRD", "HAWK", "AMBER", "LIBERTY",
    "MARBLE", "GREYHOUND", "BELVEDERE", "RENARD", "HIRONDELLE", "TRICOLORE",
    "NIGHTFALL", "RAVEN", "PHOENIX", "SAPPHIRE", "MONARCH", "LANTERN"
  ],
  M09: [
    "VOLGA", "ZARYA", "DNEPR", "SOKOL", "RUBIN", "TUNDRA",
    "SPUTNIK", "MOSKVA", "BERIOZKA", "VOSTOK", "NEVA", "TAIGA",
    "BAIKAL", "URAL", "KREMLIN", "BALTIKA", "SIBIR", "ALMAZ",
    "VIKHR", "ORBITA", "ZVEZDA", "RAKETA", "GRANIT", "KOMETA"
  ]
};

const defaultInstructions = {
  M08: "Retrouvez le mot de passe du courrier qui vous a été assigné. Ce renseignement est détenu par plusieurs agents présents : négociez, échangez ou bluffez pour l'obtenir.",
  M09: "Découvrez le nom de code de l'opération secrète qui vous a été assignée. Ce renseignement circule parmi plusieurs agents présents."
};

for (const id of ["M08", "M09"]) {
  const ref = db.collection("missionTemplates").doc(id);
  const snap = await ref.get();
  const current = snap.exists ? snap.data() : {};
  const params = { ...(current.params || {}) };
  if (params.adaptiveIntel === undefined) params.adaptiveIntel = true;
  if (!params.hintMode) params.hintMode = "LENGTH_INITIAL";
  if (!Array.isArray(params.targetPool) || params.targetPool.length < 2) params.targetPool = pools[id];

  const payload = {
    scope: "PERSONAL",
    params,
    updatedAt: FieldValue.serverTimestamp()
  };

  const oldInstruction = String(current.instruction || "").trim();
  if (!oldInstruction || /Un autre agent possède ce renseignement|opération secrète du KGB/i.test(oldInstruction)) {
    payload.instruction = defaultInstructions[id];
  }

  await ref.set(payload, { merge: true });
  console.log(`✓ ${id} · réseau adaptatif activé · pool ${params.targetPool.length}`);
}

await db.collection("config").doc("app").set({
  intelNetworkVersion: "0.7",
  updatedAt: FieldValue.serverTimestamp()
}, { merge: true });

console.log("✅ Firestore prêt pour Adaptive Intelligence Network 0.7");
console.log("ℹ️ Créez une NOUVELLE session : le réseau est généré au moment de la création de la partie.");
