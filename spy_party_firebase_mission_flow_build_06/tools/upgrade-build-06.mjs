import { initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

initializeApp({ projectId: process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT || "spy-party-b48ad" });
const db = getFirestore();

await db.collection("config").doc("app").set({
  notifyMissionComplete: true,
  notifyMissionAbandon: true,
  notifyMissionFail: true,
  notifyInfiltration: true,
  notifyShowAgentCode: true,
  notifyShowPoints: true,
  notifyRevealCompromisedAgent: false,
  updatedAt: FieldValue.serverTimestamp()
}, { merge: true });

console.log("✅ Firestore prêt pour Notification Center 0.6");
