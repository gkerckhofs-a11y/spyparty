import { initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

initializeApp({ projectId: "spy-party-b48ad" });
const db = getFirestore();

const personal = [
  "M01","M03","M13","M04","M07",
  "M14","M05","M15","M06","M08","M09"
];

const agency = [
  "M02","M10","M11","M12"
];

for (const id of personal) {
  await db.collection("missionTemplates").doc(id).set({
    scope: "PERSONAL",
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });

  console.log(`✓ ${id} → PERSONAL`);
}

for (const id of agency) {
  await db.collection("missionTemplates").doc(id).set({
    scope: "AGENCY",
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });

  console.log(`✓ ${id} → AGENCY`);
}

// Corrige également les métadonnées de la session active.
const runtime = await db.collection("runtime").doc("active").get();

if (runtime.exists && runtime.data().sessionId) {
  const sessionId = runtime.data().sessionId;
  const ref = db
    .collection("sessions")
    .doc(sessionId)
    .collection("public")
    .doc("missionMeta");

  const snap = await ref.get();

  if (snap.exists) {
    const data = snap.data();
    const missions = { ...(data.missions || {}) };

    for (const id of personal) {
      missions[id] = { ...(missions[id] || {}), scope: "PERSONAL" };
    }

    for (const id of agency) {
      missions[id] = { ...(missions[id] || {}), scope: "AGENCY" };
    }

    await ref.set({
      missions,
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });

    console.log(`✓ session active ${sessionId} corrigée`);
  }
}

console.log("✅ Scopes missions normalisés");
