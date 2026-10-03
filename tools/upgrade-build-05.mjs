import { initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

initializeApp({ projectId: process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT || "spy-party-b48ad" });
const db = getFirestore();

const sequence = {
  M01: { order: 1, prerequisite: [] },
  M03: { order: 2, prerequisite: ["M01"] },
  M13: { order: 3, prerequisite: ["M03"] },
  M04: { order: 4, prerequisite: ["M13"] },
  M07: { order: 5, prerequisite: ["M04"] },
  M14: { order: 6, prerequisite: ["M07"] },
  M05: { order: 7, prerequisite: ["M14"] },
  M15: { order: 8, prerequisite: ["M05"] },
  M06: { order: 9, prerequisite: ["M15"] },
  M08: { order: 10, prerequisite: ["M06"] },
  M09: { order: 11, prerequisite: ["M08"] }
};

const newMissions = {
  M13: {
    name: "Course Express",
    scope: "PERSONAL",
    type: "QR_RACE",
    enabled: true,
    sequenceOrder: 3,
    pointsAgent: 40,
    pointsAgency: 0,
    instruction: "Le réseau bouge. Trouvez et scannez 2 points de terrain différents avant la fin du compte à rebours.",
    icon: "⚡",
    imageUrl: "",
    params: {
      sequenceOrder: 3,
      prerequisite: ["M03"],
      durationMinutes: 5,
      requiredScans: 2,
      allowedLocations: [],
      ordered: false
    }
  },
  M14: {
    name: "Infiltration",
    scope: "PERSONAL",
    type: "INFILTRATION",
    enabled: true,
    sequenceOrder: 6,
    pointsAgent: 30,
    pointsAgency: 80,
    instruction: "Infiltrez une agence adverse : bluffez un agent étranger et scannez discrètement sa carte. Une identité déjà compromise par votre agence ne peut pas être exploitée deux fois.",
    icon: "◉",
    imageUrl: "",
    params: {
      sequenceOrder: 6,
      prerequisite: ["M07"],
      rewardMode: "APPROACH_PHRASE",
      uniqueTargetPerAgency: true
    }
  },
  M15: {
    name: "Triangulation",
    scope: "PERSONAL",
    type: "QR_RACE",
    enabled: true,
    sequenceOrder: 8,
    pointsAgent: 70,
    pointsAgency: 0,
    instruction: "Triangulez le signal : trouvez et scannez 3 points de terrain différents avant la fin du compte à rebours.",
    icon: "△",
    imageUrl: "",
    params: {
      sequenceOrder: 8,
      prerequisite: ["M05"],
      durationMinutes: 7,
      requiredScans: 3,
      allowedLocations: [],
      ordered: false
    }
  }
};

for (const [id, cfg] of Object.entries(sequence)) {
  const ref = db.collection("missionTemplates").doc(id);
  const snap = await ref.get();
  const existing = snap.exists ? snap.data() : {};
  const params = { ...(existing.params || {}), sequenceOrder: cfg.order, prerequisite: cfg.prerequisite };
  await ref.set({ sequenceOrder: cfg.order, params, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  console.log(`✓ ${id} ordre ${cfg.order}`);
}

for (const [id, mission] of Object.entries(newMissions)) {
  const ref = db.collection("missionTemplates").doc(id);
  const snap = await ref.get();
  if (!snap.exists) {
    await ref.set({ ...mission, updatedAt: FieldValue.serverTimestamp() });
    console.log(`✓ ${id} créée`);
  } else {
    const existing = snap.data();
    await ref.set({
      type: mission.type,
      scope: mission.scope,
      enabled: existing.enabled !== false,
      sequenceOrder: mission.sequenceOrder,
      params: { ...mission.params, ...(existing.params || {}), sequenceOrder: mission.sequenceOrder, prerequisite: mission.params.prerequisite },
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    console.log(`✓ ${id} conservée et mise à niveau`);
  }
}

console.log("✅ Firestore prêt pour Mission Flow 0.5");
