import { initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

initializeApp({
  projectId: "spy-party-b48ad"
});

const db = getFirestore();

const texts = {
  M08: "Retrouvez le mot de passe du courrier. Un autre agent possède ce renseignement. Négociez, échangez ou bluffez pour l'obtenir.",
  M09: "Découvrez le nom de code de l'opération secrète du KGB. Ce renseignement circule parmi les agents. Négociez, échangez ou bluffez pour l'obtenir.",
  M11: "Une transmission prioritaire sera interceptée plus tard dans la partie. Restez attentifs et rejoignez le Poste d'écoute lorsqu'elle sera disponible.",
  M12: "Reconstituez le dossier final de l'opération : identité de la cible, ville de l'opération, heure du rendez-vous et mot de passe du courrier."
};

for (const [id, instruction] of Object.entries(texts)) {
  await db.collection("missionTemplates").doc(id).set({
    instruction,
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });

  console.log(`✓ ${id} master`);
}

const runtime = await db.collection("runtime").doc("active").get();

if (runtime.exists && runtime.data().sessionId) {
  const sessionId = runtime.data().sessionId;
  const ref = db
    .collection("sessions")
    .doc(sessionId)
    .collection("public")
    .doc("missionMeta");

  const snap = await ref.get();
  const missions = snap.exists ? { ...(snap.data().missions || {}) } : {};

  for (const [id, instruction] of Object.entries(texts)) {
    missions[id] = {
      ...(missions[id] || {}),
      instruction
    };
  }

  await ref.set({
    missions,
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });

  console.log(`✓ session active ${sessionId}`);
}

console.log("✅ Textes joueur Firestore mis à jour");
