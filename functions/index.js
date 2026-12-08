"use strict";

const admin = require("firebase-admin");
const registration = require("./lib/registration");
const locationProofSupport = require("./lib/location-proof");
const scanSupport = require("./lib/scan-routing");
const intelSupport = require("./lib/intel-availability");
const contactSupport = require("./lib/contact-departures");
const flashDepartures = require("./lib/flash-departures");
const departureSupport = require("./lib/departures");
const fullCell = require("./lib/full-cell");
const crypto = require("crypto");
const { onCall: firebaseOnCall, HttpsError } = require("firebase-functions/v2/https");
const V3 = require("./lib/classic-v3");
function onCall(...args) {
  const handler = args.pop();
  return firebaseOnCall(...args, request => V3.context.run({ missions: null, session: null }, async () => {
    const ctx = V3.context.getStore();
    ctx.uid=request.auth?.uid; ctx.playerId=request.data?.playerId;
    const runtime = await db.collection("runtime").doc("active").get();
    const sid = request.data?.sessionId || (runtime.exists && runtime.data().sessionId);
    if (typeof sid === "string" && sid && !sid.includes("/")) {
      const ss = await db.collection("sessions").doc(sid).get();
      if (ss.exists && ss.data().classicV3) {
        ctx.session = ss.data();
        const config = await db.collection("sessions").doc(sid).collection("admin").doc("scenarioV3").get();
        if (!config.exists) throw new HttpsError("failed-precondition", "Manifeste V3 manquant. Contactez la régie.");
        ctx.missions = config.data().missions;
        ctx.session.eligibleRoster = config.data().eligibleRoster;
      }
    }
    return ctx.session?.classicV3 && handler.name === "scanLocationV3" ? classicScanOperation(request, handler) : handler(request);
  }));
}
const { onDocumentWritten: firebaseOnWritten, onDocumentCreated: firebaseOnCreated } = require("firebase-functions/v2/firestore");
function wrapTrigger(register, args) {
  const handler=args.pop();
  return register(...args, event => V3.context.run({missions:null,session:null}, async()=>{
    const sid=event.params?.sessionId;
    if(sid) {
      const ss=await db.collection("sessions").doc(sid).get();
      if(ss.exists && ss.data().classicV3) {
        const frozen=await db.collection("sessions").doc(sid).collection("admin").doc("scenarioV3").get();
        if(!frozen.exists) throw new Error("Manifeste V3 absent");
        Object.assign(V3.context.getStore(),{session:{...ss.data(),eligibleRoster:frozen.data().eligibleRoster},missions:frozen.data().missions});
      }
    }
    return handler(event);
  }));
}
const onDocumentWritten=(...args)=>wrapTrigger(firebaseOnWritten,args);
const onDocumentCreated=(...args)=>wrapTrigger(firebaseOnCreated,args);

admin.initializeApp();

const db = admin.firestore();
const FieldValue = admin.firestore.FieldValue;
const Timestamp = admin.firestore.Timestamp;

const AGENCY_ORDER = ["SIS", "CIA", "KGB", "SDECE"];

const AGENCY_COLORS = {
  SIS: "#E2C46D",
  CIA: "#7FC6F2",
  KGB: "#F07872",
  SDECE: "#A8C993"
};

const DEFAULT_PROTOCOLS = {
  SIS: {
    approachPhrase: "Excuse me, is this seat taken?",
    confirmationPhrase: "Only if you are expecting someone.",
    gesture: "Toucher brièvement la montre."
  },
  CIA: {
    approachPhrase: "Long flight from Washington?",
    confirmationPhrase: "Longer than expected.",
    gesture: "Tapoter deux fois l'index sur le verre."
  },
  KGB: {
    approachPhrase: "The winter came early this year.",
    confirmationPhrase: "Only in the West.",
    gesture: "Ajuster la manche gauche."
  },
  SDECE: {
    approachPhrase: "Paris is quiet tonight.",
    confirmationPhrase: "Too quiet for my taste.",
    gesture: "Poser brièvement deux doigts sur la table."
  }
};

const FLASH_LOCATION_CODES = Object.freeze({
  D01: "ECHO",
  D02: "COBRA",
  D03: "FALCON",
  D04: "NOVA",
  D05: "SIGMA",
  D06: "VICTOR",
  D07: "KILO",
  D08: "ATLAS",
  D09: "ROMEO",
  D10: "ZULU"
});

const FLASH_LOCATION_IDS = Object.freeze(
  Object.keys(FLASH_LOCATION_CODES)
);

const MISSION_BASE = {
  M01: {
    id: "M01", name: "Family Reunion", scope: "PERSONAL", type: "CONTACT_SAME_AGENCY",
    pointsAgent: 30, pointsAgency: 0, prerequisite: [], sequenceOrder: 1, requiredContacts: 2
  },
  M02: {
    id: "M02", name: "Full Cell", scope: "AGENCY", type: "AUTO_AGENCY",
    pointsAgent: 0, pointsAgency: 100, prerequisite: ["M01"]
  },
  M03: {
    id: "M03", name: "Dead Drop", scope: "PERSONAL", type: "VISIT",
    pointsAgent: 20, pointsAgency: 0, prerequisite: ["M01"], sequenceOrder: 2, locationId: "D01"
  },
  M13: {
    id: "M13", name: "Course Express", scope: "PERSONAL", type: "QR_RACE",
    pointsAgent: 40, pointsAgency: 0, prerequisite: ["M03"], sequenceOrder: 3,
    durationMinutes: 5, requiredScans: 2, allowedLocations: [], ordered: false
  },
  M04: {
    id: "M04", name: "Eyes Only", scope: "PERSONAL", type: "VISIT_ANSWER",
    pointsAgent: 30, pointsAgency: 0, prerequisite: ["M13"], sequenceOrder: 4,
    locationId: "D03", answer: "FALCON"
  },
  M07: {
    id: "M07", name: "Foreign Contact", scope: "PERSONAL", type: "CONTACT_OTHER_AGENCY",
    pointsAgent: 40, pointsAgency: 0, prerequisite: ["M04"], sequenceOrder: 5
  },
  M14: {
    id: "M14", name: "Infiltration", scope: "PERSONAL", type: "INFILTRATION",
    pointsAgent: 30, pointsAgency: 80, prerequisite: ["M07"], sequenceOrder: 6,
    rewardMode: "APPROACH_PHRASE", uniqueTargetPerAgency: true
  },
  M05: {
    id: "M05", name: "Safe Route", scope: "PERSONAL", type: "SEQUENCE",
    pointsAgent: 50, pointsAgency: 0, prerequisite: ["M14"], sequenceOrder: 7,
    route: ["D02", "D05", "D04"]
  },
  M15: {
    id: "M15",
    name: "Triangulation",
    scope: "AGENCY",
    type: "AGENCY_TRIANGULATION",
    pointsAgent: 0,
    pointsAgency: 70,
    prerequisite: ["M10"],
    durationMinutes: 7,
    requiredScans: 3,
    requiredParticipants: 3,
    allowedLocations: [
      "D01", "D02", "D03", "D04", "D05",
      "D06", "D07", "D08", "D09", "D10"
    ]
  },
  M06: {
    id: "M06", name: "Numbers Station", scope: "PERSONAL", type: "VISIT_ANSWER",
    pointsAgent: 50, pointsAgency: 0, prerequisite: ["M05"], sequenceOrder: 9,
    locationId: "D06", answer: "BERLIN",
    intelReward: { id: "I101", name: "Numbers Station", category: "LOCATION", value: "BERLIN", visibility: "AGENT" }
  },
  M08: {
    id: "M08", name: "The Courier", scope: "PERSONAL", type: "INTEL_SUBMIT",
    pointsAgent: 70, pointsAgency: 0, prerequisite: ["M06"], sequenceOrder: 10, answer: "ORPHEUS",
    adaptiveIntel: true, hintMode: "LENGTH_INITIAL",
    targetPool: [
      "ORPHEUS", "VICTOR", "KINGFISHER", "CEDAR", "NORTHSTAR", "NIGHTJAR",
      "MERCURY", "EAGLE", "BLUEBIRD", "HAWK", "AMBER", "LIBERTY",
      "MARBLE", "GREYHOUND", "BELVEDERE", "RENARD", "HIRONDELLE", "TRICOLORE",
      "NIGHTFALL", "RAVEN", "PHOENIX", "SAPPHIRE", "MONARCH", "LANTERN"
    ]
  },
  M09: {
    id: "M09", name: "Loose Lips", scope: "PERSONAL", type: "INTEL_SUBMIT",
    pointsAgent: 80, pointsAgency: 0, prerequisite: ["M08"], sequenceOrder: 11, answer: "VOLGA",
    adaptiveIntel: true, hintMode: "LENGTH_INITIAL",
    targetPool: [
      "VOLGA", "ZARYA", "DNEPR", "SOKOL", "RUBIN", "TUNDRA",
      "SPUTNIK", "MOSKVA", "BERIOZKA", "VOSTOK", "NEVA", "TAIGA",
      "BAIKAL", "URAL", "KREMLIN", "BALTIKA", "SIBIR", "ALMAZ",
      "VIKHR", "ORBITA", "ZVEZDA", "RAKETA", "GRANIT", "KOMETA"
    ]
  },
  M10: {
    id: "M10", name: "Rendezvous", scope: "AGENCY", type: "GROUP_VISIT",
    pointsAgent: 0, pointsAgency: 120, prerequisite: ["M02"], locationId: "D01",
    requiredParticipants: 3, windowSeconds: 300
  },
  M11: {
    id: "M11",
    name: "Flash Transmission",
    scope: "AGENCY",
    type: "DISTRIBUTED_CODE_EXCHANGE",

    pointsAgent: 0,
    pointsAgency: 100,

    prerequisite: ["M15"],

    durationMinutes: 15,

    allowedLocations: [
      "D01", "D02", "D03", "D04", "D05",
      "D06", "D07", "D08", "D09", "D10"
    ],

    intelReward: {
      id: "I102",
      name: "Flash Transmission",
      category: "TIME",
      value: "22:50",
      visibility: "AGENCY"
    }
  },

  M12: {
    id: "M12", name: "Operation Checkmate", scope: "AGENCY", type: "FINAL_SUBMISSION",
    pointsAgent: 0, pointsAgency: 300, prerequisite: ["M11"],
    answers: { target: "CARSON", location: "BERLIN", time: "22:50", code: "ORPHEUS" }
  }
};

const PERSONAL_MISSION_IDS = ["M01", "M03", "M13", "M04", "M07", "M14", "M05", "M06", "M08", "M09"];
const AGENCY_MISSION_IDS = ["M02", "M10", "M15", "M11", "M12"];

const MISSION = new Proxy(MISSION_BASE, {
  get(target, key) { return (V3.context.getStore()?.missions || target)[key]; },
  set(target, key, value) { (V3.context.getStore()?.missions || target)[key] = value; return true; }
});
const MISSION_DEFAULTS = JSON.parse(JSON.stringify(MISSION));
const MISSION_PRESENTATION_DEFAULTS = {
  M01: { icon: "⌁", instruction: "Retrouvez 2 agents de votre agence. Utilisez votre protocole de reconnaissance, puis authentifiez chaque rencontre." },
  M02: { icon: "◎", instruction: "Tous les membres de votre agence doivent terminer Family Reunion. La validation est automatique." },
  M03: { icon: "⌖", instruction: "Trouvez Dead Drop Alpha et scannez son QR code." },
  M13: { icon: "⚡", instruction: "Le réseau bouge. Trouvez et scannez 2 points de terrain différents avant la fin du compte à rebours." },
  M04: { icon: "◈", instruction: "Trouvez le Poste d'écoute et scannez son QR. La transmission interceptée vous indiquera où récupérer le mot de passe." },
  M07: { icon: "◎", instruction: "Rencontrez un agent d'une autre agence et faites authentifier la rencontre." },
  M14: { icon: "◉", instruction: "Infiltrez une agence adverse : bluffez un agent étranger et scannez discrètement sa carte. Une identité déjà compromise par votre agence ne peut pas être exploitée deux fois." },
  M05: { icon: "→", instruction: "Suivez les relais dans l'ordre indiqué par le terminal : Central téléphonique → Archives → Valise diplomatique." },
  M15: { icon: "△", instruction: "Triangulez le signal : trouvez et scannez 3 points de terrain différents avant la fin du compte à rebours." },
  M06: { icon: "◷", instruction: "Trouvez la Radio clandestine, scannez son QR et décodez la transmission." },
  M08: { icon: "◆", instruction: "Retrouvez le mot de passe du courrier qui vous a été assigné. Ce renseignement est détenu par plusieurs agents présents : négociez, échangez ou bluffez pour l'obtenir." },
  M09: { icon: "◆", instruction: "Découvrez le nom de code de l'opération secrète qui vous a été assignée. Ce renseignement circule parmi plusieurs agents présents." },
  M10: { icon: "◉", instruction: "3 agents de votre agence doivent scanner Dead Drop Alpha dans une fenêtre de 2 minutes." },
  M11: { icon: "◷", instruction: "Une transmission prioritaire vient d'être détectée. Rejoignez immédiatement le Poste d'écoute et interceptez-la avant la fin du compte à rebours." },
  M12: { icon: "♜", instruction: "Reconstituez le dossier final de l'opération : identité de la cible, ville de l'opération, heure du rendez-vous et mot de passe du courrier." }
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function missionPrerequisites(value, fallback = []) {
  if (Array.isArray(value)) return value.map(clean).filter(Boolean);
  const raw = clean(value);
  if (!raw) return Array.isArray(fallback) ? [...fallback] : [];
  return raw.split(/[;,]+/).map(clean).filter(Boolean);
}

function mergeMissionTemplate(id, data = {}) {
  const base = clone(MISSION_DEFAULTS[id] || {});
  if (!base.id) return null;
  const presentation = MISSION_PRESENTATION_DEFAULTS[id] || {};
  const params = data.params || {};
  const merged = {
    ...base,
    name: clean(data.name) || base.name,
    scope: base.scope,
    type: clean(data.type).toUpperCase() || base.type,
    enabled: data.enabled !== false,
    sequenceOrder: Number.isFinite(Number(data.sequenceOrder ?? params.sequenceOrder))
      ? Math.max(1, Number(data.sequenceOrder ?? params.sequenceOrder))
      : Number(base.sequenceOrder || 999),
    pointsAgent: Number.isFinite(Number(data.pointsAgent)) ? Number(data.pointsAgent) : Number(base.pointsAgent || 0),
    pointsAgency: Number.isFinite(Number(data.pointsAgency)) ? Number(data.pointsAgency) : Number(base.pointsAgency || 0),
    instruction: clean(data.instruction || data.playerInstruction || data.player_instruction) || presentation.instruction || clean(base.instruction),
    icon: clean(data.icon) || presentation.icon || clean(base.icon) || "◆",
    imageUrl: clean(
      data.imageUrl ||
      data.image_url ||
      (data.legacy && (data.legacy.image_url || data.legacy.imageUrl))
    ),
    prerequisite: missionPrerequisites(params.prerequisite ?? data.prerequisite, base.prerequisite)
  };

  if (id === "M01") {
    merged.requiredContacts = 2;
  }
  if (["M03", "M04", "M06", "M10", "M11"].includes(id)) {
    merged.locationId = clean(params.locationId || base.locationId).toUpperCase();
  }
  if (["M04", "M06", "M08", "M09", "M11"].includes(id)) {
    merged.answer = clean(params.answer || base.answer);
  }
  if (["M08", "M09"].includes(id)) {
    merged.adaptiveIntel = params.adaptiveIntel !== false;
    merged.hintMode = clean(params.hintMode || base.hintMode || "LENGTH_INITIAL").toUpperCase();
    const pool = Array.isArray(params.targetPool)
      ? params.targetPool
      : clean(params.targetPool).split(/[\n,;|]+/);
    merged.targetPool = pool.map(clean).filter(Boolean);
    if (merged.targetPool.length < 2) merged.targetPool = [...(base.targetPool || [])];
  }
  if (id === "M05") {
    const route = Array.isArray(params.route)
      ? params.route
      : clean(params.route).split(/[>,;|]+/);
    merged.route = route.map(v => clean(v).toUpperCase()).filter(Boolean);
    if (!merged.route.length) merged.route = [...(base.route || [])];
  }
  if (id === "M10") {
    merged.requiredParticipants = Math.max(1, Number(params.requiredParticipants || base.requiredParticipants || 3));
    merged.windowSeconds = Math.max(10, Number(params.windowSeconds || base.windowSeconds || 120));
  }
  if (id === "M11") {
    merged.durationMinutes = Math.max(1, Number(params.durationMinutes ?? base.durationMinutes ?? 15));
  }
  if (["M06", "M11"].includes(id)) {
    const fallbackReward = base.intelReward || {};
    const r = params.intelReward || {};
    merged.intelReward = {
      id: clean(r.id) || fallbackReward.id || (id === "M06" ? "I101" : "I102"),
      name: clean(r.name) || fallbackReward.name || (id === "M06" ? "Numbers Station" : "Flash Transmission"),
      category: clean(r.category || r.type) || fallbackReward.category || (id === "M06" ? "LOCATION" : "TIME"),
      value: clean(r.value) || fallbackReward.value || (id === "M06" ? "BERLIN" : "22:50"),
      visibility: clean(r.visibility).toUpperCase() || fallbackReward.visibility || (id === "M06" ? "AGENT" : "AGENCY")
    };
  }
  if (id === "M12") {
    const answers = params.answers || {};
    merged.answers = {
      target: clean(answers.target) || base.answers.target,
      location: clean(answers.location) || base.answers.location,
      time: clean(answers.time) || base.answers.time,
      code: clean(answers.code) || base.answers.code
    };
  }
  if (merged.type === "QR_RACE") {
    merged.durationMinutes = Math.max(1, Number(params.durationMinutes ?? base.durationMinutes ?? 5));
    merged.requiredScans = Math.max(1, Number(params.requiredScans ?? base.requiredScans ?? 2));
    const allowed = Array.isArray(params.allowedLocations)
      ? params.allowedLocations
      : clean(params.allowedLocations).split(/[>,;|]+/);
    merged.allowedLocations = allowed.map(v => clean(v).toUpperCase()).filter(Boolean);
    merged.ordered = params.ordered === true || clean(params.ordered).toUpperCase() === "TRUE";
  }
  if (merged.type === "INFILTRATION") {
    merged.rewardMode = clean(params.rewardMode || base.rewardMode || "APPROACH_PHRASE").toUpperCase();
    merged.uniqueTargetPerAgency = params.uniqueTargetPerAgency !== false;
  }

  merged.answerPrompt = clean(params.answerPrompt || data.answerPrompt);
  merged.transmission = clean(params.transmission || data.transmission);
  merged.decoderHint = clean(params.decoderHint || data.decoderHint);
  return merged;
}

async function refreshMissionConfig() {
  const ctx = V3.context.getStore();
  if (ctx?.session?.classicV3 && ctx.missions) return MISSION;
  if (ctx) ctx.missions = {};
  const snap = await db.collection("missionTemplates").get();
  const rows = {};
  snap.forEach(doc => { rows[doc.id] = doc.data(); });
  Object.keys(MISSION_DEFAULTS).forEach(id => {
    const merged = mergeMissionTemplate(id, rows[id] || {});
    if (merged) MISSION[id] = merged;
  });
  return MISSION;
}

function publicMissionMeta() {
  const out = {};
  for (const id of Object.keys(MISSION)) {
    const m = MISSION[id];
    out[id] = {
      id,
      name: m.name,
      scope: m.scope,
      type: m.type,
      enabled: m.enabled !== false,
      points: m.scope === "AGENCY" ? Number(m.pointsAgency || 0) : Number(m.pointsAgent || 0),
      pointsAgent: Number(m.pointsAgent || 0),
      pointsAgency: Number(m.pointsAgency || 0),
      sequenceOrder: Number(m.sequenceOrder || 999),
      instruction: clean(m.instruction),
      icon: clean(m.icon) || "◆",
      imageUrl: clean(m.imageUrl),
      prerequisite: Array.isArray(m.prerequisite) ? m.prerequisite : [],
      requiredContacts: Number(m.requiredContacts || 0),
      locationId: clean(m.locationId),
      route: Array.isArray(m.route) ? m.route : [],
      requiredParticipants: Number(m.requiredParticipants || 0),
      windowSeconds: Number(m.windowSeconds || 0),
      durationMinutes: Number(m.durationMinutes || 0),
      requiredScans: Number(m.requiredScans || 0),
      allowedLocations: Array.isArray(m.allowedLocations) ? m.allowedLocations : [],
      ordered: m.ordered === true,
      rewardMode: clean(m.rewardMode),
      uniqueTargetPerAgency: m.uniqueTargetPerAgency !== false,
      adaptiveIntel: m.adaptiveIntel !== false && ["M08", "M09"].includes(id),
      hintMode: clean(m.hintMode),
      answerPrompt: clean(m.answerPrompt),
      transmission: clean(m.transmission),
      decoderHint: clean(m.decoderHint)
    };
  }
  return out;
}

function publicAppConfig(data = {}) {
  return {
    productName: clean(data.productName) || "Spy Party",
    era: clean(data.era) || "1964",
    maxActivePersonalMissions: Math.max(1, Number(data.maxActivePersonalMissions || 3)),
    gameLogoUrl: clean(data.gameLogoUrl || data.game_logo_url),
    homeBackgroundUrl: clean(data.homeBackgroundUrl || data.home_background_url),
    defaultMissionImageUrl: clean(data.defaultMissionImageUrl || data.default_mission_image_url)
  };
}

async function publishMissionMetaToActiveSession() {
  const runtime = await db.collection("runtime").doc("active").get();
  if (!runtime.exists || !runtime.data().sessionId) return;
  await db.collection("sessions").doc(runtime.data().sessionId)
    .collection("public").doc("missionMeta")
    .set({ missions: publicMissionMeta(), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
}

async function applyMissionConfigToActiveSession() {
  const runtime = await db.collection("runtime").doc("active").get();
  if (!runtime.exists || !runtime.data().sessionId) return;

  const sessionRef = db.collection("sessions").doc(runtime.data().sessionId);
  const [playersSnap, sessionSnap] = await Promise.all([
    sessionRef.collection("players").get(),
    sessionRef.get()
  ]);

  let batch = db.batch();
  let writes = 0;
  for (const doc of playersSnap.docs) {
    const player = doc.data();
    const normalized = normalizePlayerMissions(player);
    batch.update(doc.ref, {
      missions: normalized.missions,
      completedMissionIds: normalized.completedMissionIds,
      activeMissionIds: normalized.activeMissionIds
    });
    writes += 1;
  }

  const distribution = sessionSnap.exists ? (sessionSnap.data().distribution || {}) : {};
  for (const agencyId of AGENCY_ORDER) {
    const agencyCount = Number(distribution[agencyId] || 0);
    const m10Ref = sessionRef.collection("agencyMissions").doc(`M10-${agencyId}`);
    const m15Ref = sessionRef.collection("agencyMissions").doc(`M15-${agencyId}`);
    const m11Ref = sessionRef.collection("agencyMissions").doc(`M11-${agencyId}`);
    const required = Math.max(1, Math.min(Number(MISSION.M10.requiredParticipants || 3), Math.max(1, agencyCount)));
    batch.set(m10Ref, {
      requiredParticipants: required,
      windowSeconds: Number(MISSION.M10.windowSeconds || 120),
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    batch.set(m15Ref, {
      durationMinutes: Number(MISSION.M15.durationMinutes ?? 7),
      requiredScans: Number(MISSION.M15.requiredScans ?? 3),
      requiredParticipants: Math.max(
        1,
        Math.min(
          Number(MISSION.M15.requiredParticipants || MISSION.M15.requiredScans || 3),
          Math.max(1, agencyCount)
        )
      ),
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });

    batch.set(m11Ref, {
      durationMinutes: Number(MISSION.M11.durationMinutes ?? 15),
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    writes += 3;
  }

  if (writes) await batch.commit();
}

function clean(value) {
  return String(value == null ? "" : value).trim();
}

function normalizeToken(value) {
  // Les tokens QR sont opaques et sensibles à la casse.
  // Ne jamais les normaliser en majuscules/minuscules.
  return clean(value);
}

function canonicalAgentCode(agencyId, value) {
  const raw = clean(value).toUpperCase();
  const agency = clean(agencyId).toUpperCase();
  if (agency === "SIS") {
    const match = raw.match(/^0*(\d+)$/);
    if (match) return String(Number(match[1])).padStart(3, "0");
  }
  if (agency === "CIA") {
    const match = raw.match(/^C0*(\d+)$/);
    if (match) return `C${String(Number(match[1])).padStart(2, "0")}`;
  }
  if (agency === "KGB") {
    const match = raw.match(/^K0*(\d+)$/);
    if (match) return `K${String(Number(match[1])).padStart(2, "0")}`;
  }
  if (agency === "SDECE") {
    const match = raw.match(/^OSS0*(\d+)$/);
    if (match) return `OSS${String(Number(match[1]))}`;
  }
  return raw;
}

function agentCodeAliases(value) {
  const raw = clean(value).toUpperCase();
  const aliases = new Set([raw]);
  let match = raw.match(/^0*(\d+)$/);
  if (match) {
    const n = String(Number(match[1]));
    aliases.add(n);
    aliases.add(n.padStart(2, "0"));
    aliases.add(n.padStart(3, "0"));
  }
  match = raw.match(/^([A-Z]+)0*(\d+)$/);
  if (match) {
    const prefix = match[1];
    const n = String(Number(match[2]));
    aliases.add(`${prefix}${n}`);
    aliases.add(`${prefix}${n.padStart(2, "0")}`);
    aliases.add(`${prefix}${n.padStart(3, "0")}`);
  }
  return [...aliases].filter(Boolean).slice(0, 10);
}

async function findSessionPlayerByCode(sessionRef, value) {
  const aliases = agentCodeAliases(value);
  const snap = await sessionRef.collection("players")
    .where("agentCode", "in", aliases)
    .limit(1)
    .get();
  return snap.empty ? null : snap.docs[0];
}

function normalizeAnswer(value) {
  return clean(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ")
    .toUpperCase();
}

function normalizeFinalTime(value) {
  const raw = clean(value).replace(/\s+/g, "");
  const match = raw.match(/^(\d{1,2})[:hH](\d{2})$/);
  if (!match) return normalizeAnswer(raw);
  return `${String(Number(match[1])).padStart(2, "0")}:${match[2]}`;
}

function requireAuth(request) {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Authentification requise.");
  }
}

function requireOrganizer(request) {
  requireAuth(request);
  if (request.auth.token.organizer !== true) {
    throw new HttpsError("permission-denied", "Accès organisateur requis.");
  }
}

function distributionFor(playerCount, minPlayers = 12, maxPlayers = 120) {
  const count = Number(playerCount);
  const min = Math.max(12, Number(minPlayers || 12));
  const max = Math.max(min, Math.min(120, Number(maxPlayers || 120)));
  if (!Number.isInteger(count) || count < min || count > max) {
    throw new HttpsError(
      "invalid-argument",
      `Le nombre de joueurs doit être un entier entre ${min} et ${max}.`
    );
  }

  const base = Math.floor(count / AGENCY_ORDER.length);
  const remainder = count % AGENCY_ORDER.length;
  const result = {};

  AGENCY_ORDER.forEach((agencyId, index) => {
    result[agencyId] = base + (index < remainder ? 1 : 0);
  });

  return result;
}

function sessionIdNow() {
  const d = new Date();
  const pad = value => String(value).padStart(2, "0");
  return [
    "SPY",
    d.getUTCFullYear(),
    pad(d.getUTCMonth() + 1),
    pad(d.getUTCDate()),
    "-",
    pad(d.getUTCHours()),
    pad(d.getUTCMinutes()),
    pad(d.getUTCSeconds()),
    "-",
    crypto.randomBytes(2).toString("hex").toUpperCase()
  ].join("");
}

function unique(values) {
  return Array.from(new Set((values || []).filter(Boolean)));
}

function timestampMs(value) {
  if (!value) return 0;
  if (typeof value.toMillis === "function") return value.toMillis();
  if (value instanceof Date) return value.getTime();
  const d = new Date(value);
  return Number.isFinite(d.getTime()) ? d.getTime() : 0;
}

function gameElapsedMs(session, nowMs = Date.now()) {
  const started = timestampMs(session.startedAt);
  if (!started) return 0;

  let end = nowMs;
  if (session.status === "PAUSED") {
    end = timestampMs(session.pausedAt) || nowMs;
  } else if (session.status === "FINISHED") {
    end = timestampMs(session.endedAt) || nowMs;
  }

  return Math.max(0, end - started - Number(session.totalPausedMs || 0));
}

function personalTimedRemainingMs(session, state, mission) {
  if (!session || !state || !mission || mission.type !== "QR_RACE") return 0;
  const durationMs = Math.max(1, Number(state.durationMinutes || mission.durationMinutes || 5)) * 60 * 1000;
  if (state.startedGameElapsedMs === undefined || state.startedGameElapsedMs === null) return durationMs;
  const startedGameElapsedMs = Number(state.startedGameElapsedMs || 0);
  return Math.max(0, durationMs - Math.max(0, gameElapsedMs(session) - startedGameElapsedMs));
}

async function ensurePersonalTimedMissionStarted(sessionId, playerId) {
  // Assigned destinations and their first timer are persisted in one transaction.
  if (await courseExpressDestinations.activate(sessionId, playerId)) return null;
  const sessionRef = db.collection("sessions").doc(sessionId);
  const playerRef = sessionRef.collection("players").doc(playerId);
  let activated = null;

  await db.runTransaction(async tx => {
    const [sessionSnap, playerSnap] = await Promise.all([tx.get(sessionRef), tx.get(playerRef)]);
    if (!sessionSnap.exists || !playerSnap.exists) return;
    const session = sessionSnap.data();
    const player = playerSnap.data();
    const normalized = normalizePlayerMissions(player);
    const missionId = normalized.activeMissionIds[0] || "";
    const mission = MISSION[missionId];
    if (!mission || mission.type !== "QR_RACE") return;
    if (session.classicV3) return;
    const state = normalized.missions[missionId] || {};
    if (state.status !== "ACTIVE" || state.startedGameElapsedMs !== undefined && state.startedGameElapsedMs !== null) return;

    const startedGameElapsedMs = gameElapsedMs(session);
    const nextState = {
      ...state,
      startedAt: Timestamp.now(),
      startedGameElapsedMs,
      durationMinutes: Math.max(1, Number(mission.durationMinutes || 5)),
      requiredScans: Math.max(1, Number(mission.requiredScans || 2)),
      scannedLocations: Array.isArray(state.scannedLocations) ? state.scannedLocations : []
    };
    tx.update(playerRef, {
      missions: { ...normalized.missions, [missionId]: nextState },
      activeMissionIds: normalized.activeMissionIds,
      completedMissionIds: normalized.completedMissionIds
    });
    activated = { missionId, startedGameElapsedMs };
  });

  return activated;
}

async function expirePersonalTimedMissionIfNeeded(sessionId, playerId, expectedMissionId = "") {
  const sessionRef = db.collection("sessions").doc(sessionId);
  const playerRef = sessionRef.collection("players").doc(playerId);
  let result = { expired: false };

  await db.runTransaction(async tx => {
    const [sessionSnap, playerSnap] = await Promise.all([tx.get(sessionRef), tx.get(playerRef)]);
    if (!sessionSnap.exists || !playerSnap.exists) return;
    const session = sessionSnap.data();
    const player = playerSnap.data();
    const normalized = normalizePlayerMissions(player);
    const missionId = normalized.activeMissionIds[0] || "";
    const mission = MISSION[missionId];
    const state = normalized.missions[missionId] || {};
    if (!mission || mission.type !== "QR_RACE" || state.status !== "ACTIVE") return;
    if (expectedMissionId && missionId !== expectedMissionId) return;
    if (state.startedGameElapsedMs === undefined || state.startedGameElapsedMs === null) return;
    if (session.status === "PAUSED") return;

    const remainingMs = personalTimedRemainingMs(session, state, mission);
    if (remainingMs > 0) {
      result = { expired: false, missionId, remainingMs };
      return;
    }

    const now = Timestamp.now();
    const next = withPersonalMissionExit(
      { ...player, ...normalized },
      missionId,
      "FAILED",
      { failedAt: now, failureReason: "COUNTDOWN_EXPIRED" }
    );
    tx.update(playerRef, {
      missions: next.missions,
      completedMissionIds: next.completedMissionIds,
      activeMissionIds: next.activeMissionIds
    });
    result = { expired: true, missionId, nextMissionId: next.activeMissionIds[0] || "", remainingMs: 0 };
  });

  if (result.expired) {
    await logEvent(sessionId, { type: "MISSION_FAILED", missionId: result.missionId, playerId, reason: "COUNTDOWN_EXPIRED" });
    await ensurePersonalTimedMissionStarted(sessionId, playerId);
  }
  return result;
}

function missionInitialProgress(missionId) {
  if (missionId === "M01") return `0/${Math.max(1, Number(MISSION.M01.requiredContacts || 2))}`;
  if (missionId === "M04") return "0/3";
  if (missionId === "M06") return "0/2";
  if (missionId === "M05") return `0/${Math.max(1, (MISSION.M05.route || []).length)}`;
  const mission = MISSION[missionId];
  if (mission && mission.type === "QR_RACE") {
    return `0/${Math.max(1, Number(mission.requiredScans || 2))}`;
  }
  return "0/1";
}

function prerequisitesSatisfied(completedMissionIds, missionId) {
  const mission = MISSION[missionId];
  if (!mission) return false;
  const completed = new Set(completedMissionIds || []);
  return (mission.prerequisite || []).every(id => completed.has(id));
}

function personalSequenceIds() {
  return PERSONAL_MISSION_IDS
    .filter(id => MISSION[id] && MISSION[id].enabled !== false)
    .slice()
    .sort((a, b) => {
      const ao = Number(MISSION[a].sequenceOrder || 999);
      const bo = Number(MISSION[b].sequenceOrder || 999);
      return ao - bo || PERSONAL_MISSION_IDS.indexOf(a) - PERSONAL_MISSION_IDS.indexOf(b);
    });
}

function personalSequenceIdsForPlayer(player) {
  const fallback = personalSequenceIds();

  const rawRoute =
    player && Array.isArray(player.missionRoute08)
      ? player.missionRoute08
      : [];

  const allowed = PERSONAL_MISSION_IDS.filter(id =>
    MISSION[id] &&
    MISSION[id].scope === "PERSONAL" &&
    MISSION[id].enabled !== false
  );

  if (!rawRoute.length) {
    return fallback;
  }

  const allowedSet = new Set(allowed);
  const seen = new Set();
  const sequence = [];

  for (const value of rawRoute) {
    const missionId = clean(value).toUpperCase();

    if (!allowedSet.has(missionId)) continue;
    if (seen.has(missionId)) continue;

    seen.add(missionId);
    sequence.push(missionId);
  }

  // Sécurité pour les anciennes sessions :
  // aucune mission personnelle ne peut disparaître.
  for (const missionId of allowed) {
    if (!seen.has(missionId)) {
      seen.add(missionId);
      sequence.push(missionId);
    }
  }

  // Family Reunion reste toujours première.
  if (sequence.includes("M01")) {
    return [
      "M01",
      ...sequence.filter(id => id !== "M01")
    ];
  }

  return ["M01", ...sequence];
}

function terminalPersonalStatus(status) {
  return ["COMPLETE", "ABANDONED", "FAILED"].includes(clean(status).toUpperCase());
}

function normalizePlayerMissions(player) {
  const source = player.missions || {};
  const completed = new Set(player.completedMissionIds || []);
  const sequence = personalSequenceIdsForPlayer(player);
  const missions = {};

  // Preserve explicit terminal results first.
  for (const missionId of PERSONAL_MISSION_IDS) {
    const previous = source[missionId] || {};
    const mission = MISSION[missionId];
    let status = clean(previous.status).toUpperCase();

    if (completed.has(missionId)) status = "COMPLETE";
    if (mission && mission.enabled === false) status = "DISABLED";

    missions[missionId] = {
      ...previous,
      status,
      progressValue: previous.progressValue || missionInitialProgress(missionId)
    };
  }

  // Exactly one personal mission is active: the first enabled mission
  // that has not already ended. Every following mission stays queued.
  let activeMissionId = "";
  for (const missionId of sequence) {
    const row = missions[missionId] || {};
    if (terminalPersonalStatus(row.status)) continue;
    activeMissionId = missionId;
    break;
  }

  for (const missionId of sequence) {
    const row = missions[missionId] || {};
    if (terminalPersonalStatus(row.status)) continue;

    missions[missionId] = {
      ...row,
      status: missionId === activeMissionId ? "ACTIVE" : "QUEUED"
    };
  }

  // Disabled missions never block the sequence.
  for (const missionId of PERSONAL_MISSION_IDS) {
    if (MISSION[missionId] && MISSION[missionId].enabled === false) {
      missions[missionId] = {
        ...(missions[missionId] || {}),
        status: "DISABLED"
      };
    }
  }

  const m01 = missions.M01 || {};
  if (MISSION.M01 && MISSION.M01.enabled !== false) {
    const contacts = Array.isArray(m01.contacts) ? m01.contacts : [];
    const required = contactSupport.storedFamilyRequirement(player, MISSION.M01.requiredContacts);
    missions.M01 = {
      ...m01,
      requiredContacts: required,
      progressValue: `${Math.min(contacts.length, required)}/${required}`
    };
  }

  const m05 = missions.M05 || {};
  if (MISSION.M05 && MISSION.M05.enabled !== false && !terminalPersonalStatus(m05.status)) {
    const total = Math.max(1, (MISSION.M05.route || []).length);
    const index = Math.max(0, Number(m05.progressIndex || 0));
    missions.M05 = {
      ...m05,
      progressIndex: Math.min(index, total),
      progressValue: `${Math.min(index, total)}/${total}`
    };
  }

  for (const missionId of PERSONAL_MISSION_IDS) {
    const mission = MISSION[missionId];
    if (!mission || mission.type !== "QR_RACE") continue;
    const row = missions[missionId] || {};
    const scans = Array.isArray(row.scannedLocations) ? row.scannedLocations : [];
    if (missionId === "M13" && row.destinationMode === "ASSIGNED_PAIR_V1") {
      missions[missionId] = {
        ...row, scannedLocations: scans, requiredScans: 2,
        durationMinutes: row.durationMinutes ?? Math.max(1, Number(mission.durationMinutes || 5)),
        progressValue: `${Math.min(scans.length, 2)}/2`
      };
      continue;
    }
    const required = Math.max(1, Number(mission.requiredScans || 2));
    missions[missionId] = {
      ...row,
      scannedLocations: scans,
      requiredScans: required,
      durationMinutes: Math.max(1, Number(mission.durationMinutes || 5)),
      progressValue: `${Math.min(scans.length, required)}/${required}`
    };
  }

  return {
    missions,
    completedMissionIds: Array.from(completed),
    activeMissionIds: activeMissionId ? [activeMissionId] : []
  };
}

function withMissionCompletion(player, missionId, patch = {}) {
  const normalized = normalizePlayerMissions(player);
  const completed = new Set(normalized.completedMissionIds);
  completed.add(missionId);

  const missions = {
    ...normalized.missions,
    [missionId]: {
      ...(normalized.missions[missionId] || {}),
      ...patch,
      status: "COMPLETE",
      completedAt: patch.completedAt || Timestamp.now()
    }
  };

  return normalizePlayerMissions({
    ...player,
    missions,
    completedMissionIds: Array.from(completed),
    activeMissionIds: []
  });
}

function withPersonalMissionExit(player, missionId, status, patch = {}) {
  const normalized = normalizePlayerMissions(player);
  const current = normalized.missions[missionId] || {};
  const nextStatus = clean(status).toUpperCase();
  if (!["ABANDONED", "FAILED"].includes(nextStatus)) {
    throw new Error("Statut de sortie de mission invalide.");
  }

  const missions = {
    ...normalized.missions,
    [missionId]: {
      ...current,
      ...patch,
      status: nextStatus,
      pointsAwarded: 0
    }
  };

  return normalizePlayerMissions({
    ...player,
    missions,
    completedMissionIds: normalized.completedMissionIds,
    activeMissionIds: []
  });
}

function recognitionProtocolFor(agencyId, agency = {}) {
  const fallback = DEFAULT_PROTOCOLS[agencyId] || {};
  return {
    approachPhrase: clean(agency.approachPhrase || agency.approach_phrase) || fallback.approachPhrase || "",
    confirmationPhrase: clean(agency.confirmationPhrase || agency.confirmation_phrase) || fallback.confirmationPhrase || "",
    gesture: clean(agency.gesture) || fallback.gesture || ""
  };
}

async function getActiveSession(sessionId, requireRunning = false) {
  const runtimeSnap = await db.collection("runtime").doc("active").get();
  if (!runtimeSnap.exists || runtimeSnap.data().sessionId !== sessionId) {
    throw new HttpsError("failed-precondition", "Cette session n'est plus active.");
  }

  const sessionRef = db.collection("sessions").doc(sessionId);
  const sessionSnap = await sessionRef.get();
  if (!sessionSnap.exists) {
    throw new HttpsError("not-found", "Session introuvable.");
  }

  const session = sessionSnap.data();
  if (requireRunning && session.status !== "RUNNING") {
    throw new HttpsError(
      "failed-precondition",
      session.status === "PAUSED" ? "La partie est en pause." : "La partie n'est pas en cours."
    );
  }

  return { sessionRef, session };
}

async function getOwnedPlayer(sessionId, playerId, uid) {
  const ref = db.collection("sessions").doc(sessionId).collection("players").doc(playerId);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new HttpsError("not-found", "Agent introuvable.");
  }
  const player = snap.data();
  if (player.uid !== uid) {
    throw new HttpsError("permission-denied", "Ce terminal ne correspond pas à cet agent.");
  }
  return { ref, player };
}


const NOTIFICATION_DEFAULTS = {
  notifyMissionComplete: true,
  notifyMissionAbandon: true,
  notifyMissionFail: true,
  notifyInfiltration: true,
  notifyShowAgentCode: true,
  notifyShowPoints: true,
  notifyRevealCompromisedAgent: false
};

function normalizeNotificationSettings(data = {}) {
  const out = {};
  Object.entries(NOTIFICATION_DEFAULTS).forEach(([key, fallback]) => {
    out[key] = data[key] === undefined ? fallback : data[key] !== false;
  });
  return out;
}

async function getNotificationSettings() {
  try {
    const snap = await db.collection("config").doc("app").get();
    return normalizeNotificationSettings(snap.exists ? snap.data() : {});
  } catch (error) {
    console.error("Notification settings failed", error);
    return { ...NOTIFICATION_DEFAULTS };
  }
}

function notificationDocPayload(payload = {}) {
  return {
    type: clean(payload.type) || "FEED",
    category: clean(payload.category) || "ACTIVITY",
    priority: ["INFO", "IMPORTANT", "URGENT"].includes(clean(payload.priority).toUpperCase())
      ? clean(payload.priority).toUpperCase()
      : "INFO",
    title: clean(payload.title) || "TRANSMISSION",
    message: clean(payload.message),
    status: clean(payload.status) || "INFO",
    read: payload.read === true,
    sourceEventId: clean(payload.sourceEventId),
    sourceType: clean(payload.sourceType),
    missionId: clean(payload.missionId),
    agentCode: clean(payload.agentCode),
    agencyId: clean(payload.agencyId),
    targetAgencyId: clean(payload.targetAgencyId),
    createdAt: payload.createdAt || Timestamp.now()
  };
}

async function playerDocsForAudience(sessionId, audience = {}) {
  const sessionRef = db.collection("sessions").doc(sessionId);
  const mode = clean(audience.mode).toUpperCase() || "ALL";

  if (mode === "PLAYER") {
    const agentCode = canonicalAgentCode(clean(audience.agentCode));
    if (!agentCode) return [];
    const doc = await findSessionPlayerByCode(sessionRef, agentCode);
    return doc ? [doc] : [];
  }

  if (mode === "AGENCY") {
    const agencyId = clean(audience.agencyId).toUpperCase();
    if (!agencyId) return [];
    const snap = await sessionRef.collection("players").where("agencyId", "==", agencyId).get();
    return snap.docs;
  }

  const snap = await sessionRef.collection("players").get();
  return snap.docs;
}

async function fanoutNotification(sessionId, audience, payload, deterministicKey = "") {
  const docs = await playerDocsForAudience(sessionId, audience);
  if (!docs.length) return 0;

  const base = notificationDocPayload(payload);
  let batch = db.batch();
  let writes = 0;
  let total = 0;

  for (const doc of docs) {
    const ref = deterministicKey
      ? doc.ref.collection("notifications").doc(`${deterministicKey}__${doc.id}`)
      : doc.ref.collection("notifications").doc();
    batch.set(ref, { ...base, playerId: doc.id }, { merge: true });
    writes += 1;
    total += 1;
    if (writes >= 400) {
      await batch.commit();
      batch = db.batch();
      writes = 0;
    }
  }

  if (writes) await batch.commit();
  return total;
}

function eventMissionName(missionId) {
  const mission = MISSION[clean(missionId).toUpperCase()];
  return mission && mission.name ? mission.name : clean(missionId) || "Mission";
}

async function playerIdentityForEvent(sessionId, data = {}) {
  const playerId = clean(data.playerId);
  if (!playerId) {
    return {
      playerId: "",
      agencyId: clean(data.agencyId).toUpperCase(),
      agentCode: clean(data.agentCode)
    };
  }
  try {
    const snap = await db.collection("sessions").doc(sessionId).collection("players").doc(playerId).get();
    if (!snap.exists) throw new Error("player missing");
    const player = snap.data();
    return {
      playerId,
      agencyId: clean(data.agencyId || player.agencyId).toUpperCase(),
      agentCode: clean(data.agentCode || player.agentCode)
    };
  } catch (_) {
    return {
      playerId,
      agencyId: clean(data.agencyId).toUpperCase(),
      agentCode: clean(data.agentCode)
    };
  }
}

async function logEvent(sessionId, data) {
  try {
    await db.collection("sessions").doc(sessionId).collection("events").add({
      ...data,
      createdAt: FieldValue.serverTimestamp()
    });
  } catch (error) {
    console.error("Event log failed", error);
  }
}

async function completePersonalMission(sessionId, playerId, missionId, patch = {}, intelReward = null, actor = {}) {
  if (missionId === "M14") {
    const previous = await infiltrationAward.replay({ sessionId, playerId, actorUid: actor.uid });
    if (previous.handled) return finishInfiltrationOutcome(previous, sessionId, playerId);
  }
  if (["M01", "M07"].includes(missionId)) {
    const s = await db.collection("sessions").doc(sessionId).get();
    if (s.exists && Object.hasOwn(s.data(), "participationMode")) {
      return contactMissionAwards.replay({ sessionId, playerId, missionId, actorUid: actor.uid });
    }
  }
  // Shared M08/M09 validation: no direct payment from caller-supplied progress.
  if (["M08", "M09"].includes(missionId)) {
    const resolved = await submitIntelMissionAward({ sessionId, playerId, missionId,
      actorUid: actor.uid, answer: patch.lastInput });
    if (resolved.handled) return resolved;
  }
  // M13: retrieve a prior outcome only; do not fabricate visits or bypass time.
  if (missionId === "M13") {
    const previous = await courseExpressAward.replay({ sessionId, playerId, actorUid: actor.uid });
    if (previous.handled) return finishCourseExpressOutcome(previous, sessionId, playerId);
  }
  // M05 can only be completed by its ordered scan transaction. This entry may
  // recover an existing receipt, never trust caller-supplied route progress.
  if (missionId === "M05") {
    const previous = await safeRouteAward.replay({ sessionId, playerId, actorUid: actor.uid });
    if (previous.handled) return finishSafeRouteOutcome(previous, sessionId, playerId);
  }
  const mission = MISSION[missionId];
  if (!mission || mission.scope !== "PERSONAL") {
    throw new HttpsError("invalid-argument", "Mission personnelle inconnue.");
  }

  // Lot 09b: no generic M06 payment without its recorded visit and answer.
  if (missionId === "M06") {
    const resolved = await submitNumbersStationAnswer({ sessionId, playerId, actorUid: actor.uid, answer: patch.lastInput });
    if (resolved.handled) return resolved;
  }
  // Lot 09a: M03 keeps its existing atomic award path.
  if (missionId === "M03") {
    const awarded = await deadDropAward.complete({ sessionId, playerId,
      actorUid: actor.uid, locationId: patch.lastLocation });
    if (awarded.handled) {
      if (awarded.award) {
        try {
          await ensurePersonalTimedMissionStarted(sessionId, playerId);
          awarded.nextMissionPending = false;
        } catch (_) {
          // The atomic award already committed; never report it as unpaid.
          awarded.nextMissionPending = true;
        }
      }
      return awarded;
    }
  }
  const sessionRef = db.collection("sessions").doc(sessionId);
  const playerRef = sessionRef.collection("players").doc(playerId);
  let result = null;

  await db.runTransaction(async tx => {
    await assertV3Running(tx, sessionRef);
    const playerSnap = await tx.get(playerRef);
    if (!playerSnap.exists) {
      throw new HttpsError("not-found", "Agent introuvable.");
    }

    const player = playerSnap.data();
    departureSupport.assertActiveIfInitialized(player, HttpsError);
    const normalized = normalizePlayerMissions(player);
    const current = normalized.missions[missionId] || {};

    if (current.status === "COMPLETE") {
      result = { completed: false, alreadyComplete: true, player };
      return;
    }

    if (current.status !== "ACTIVE") {
      throw new HttpsError("failed-precondition", "Cette mission n'est pas active.");
    }

    const scoreRef = sessionRef.collection("scores").doc(player.agencyId);
    const scoreSnap = await tx.get(scoreRef);
    const score = scoreSnap.exists ? scoreSnap.data() : {};
    const now = Timestamp.now();

    const completedState = withMissionCompletion(
      {
        ...player,
        ...normalized
      },
      missionId,
      {
        ...patch,
        completedAt: now
      }
    );

    const acquiredIntel = Array.isArray(player.acquiredIntel)
      ? [...player.acquiredIntel]
      : [];

    if (intelReward && !acquiredIntel.some(item => item && item.id === intelReward.id)) {
      acquiredIntel.push({
        ...intelReward,
        sourceMission: missionId,
        acquiredAt: now
      });
    }

    if (V3.context.getStore()?.session?.classicV3) tx.set(sessionRef.collection("personalAwards").doc(`${missionId}-${playerId}`), {missionId,playerId,agencyId:player.agencyId,kind:"PERSONAL",policyVersion:V3.POLICY,rawPoints:Number(mission.pointsAgent||0),personalPoints:Number(mission.pointsAgent||0),agencyPoints:Number(mission.pointsAgent||0),completedAt:now});
    tx.update(playerRef, {
      missions: completedState.missions,
      completedMissionIds: completedState.completedMissionIds,
      activeMissionIds: completedState.activeMissionIds,
      acquiredIntel,
      score: Number(player.score || 0) + Number(mission.pointsAgent || 0)
    });

    tx.set(
      scoreRef,
      {
        agencyId: player.agencyId,
        score: Number(score.score || 0) + Number(mission.pointsAgent || 0),
        personalPoints: Number(score.personalPoints || 0) + Number(mission.pointsAgent || 0),
        agencyBonus: Number(score.agencyBonus || 0),
        updatedAt: now
      },
      { merge: true }
    );

    result = {
      completed: true,
      points: Number(mission.pointsAgent || 0),
      agencyId: player.agencyId,
      agentCode: player.agentCode
    };
  });

  if (result && result.completed) {
    await logEvent(sessionId, {
      type: "MISSION_COMPLETE",
      missionId,
      playerId,
      agencyId: result.agencyId,
      agentCode: result.agentCode,
      pointsAgent: result.points
    });
    await ensurePersonalTimedMissionStarted(sessionId, playerId);
  }

  return result;
}

async function syncFullCellForAgency(sessionId, agencyId) {
  if (MISSION.M02.enabled === false) return null;
  const fullCellSession = await db.collection("sessions").doc(sessionId).get();
  if (fullCellSession.exists && registration.hasExplicitMode(fullCellSession.data())) {
    return fullCell.sync({ db, sessionId, agencyId, mission: MISSION.M02, Timestamp, HttpsError });
  }
  const sessionRef = db.collection("sessions").doc(sessionId);
  const playersSnap = await sessionRef.collection("players").where("agencyId", "==", agencyId).get();
  const players = playersSnap.docs.map(doc => doc.data());
  const total = players.length;
  const completedCount = players.filter(player => {
    const state = normalizePlayerMissions(player).missions.M01;
    return state && state.status === "COMPLETE";
  }).length;

  if (!total) return null;

  const missionRef = sessionRef.collection("agencyMissions").doc(`M02-${agencyId}`);
  const scoreRef = sessionRef.collection("scores").doc(agencyId);
  const m10Ref = sessionRef.collection("agencyMissions").doc(`M10-${agencyId}`);
  let result = null;

  await db.runTransaction(async tx => {
    const [missionSnap, scoreSnap, m10Snap] = await Promise.all([
      tx.get(missionRef),
      tx.get(scoreRef),
      tx.get(m10Ref)
    ]);

    const state = missionSnap.exists ? missionSnap.data() : {};
    if (state.status === "COMPLETE") {
      result = { complete: true, alreadyComplete: true, completedCount: state.completedCount, total: state.totalAgents };
      return;
    }
    const score = scoreSnap.exists ? scoreSnap.data() : {};
    const complete = completedCount >= total;
    const wasComplete = state.status === "COMPLETE";
    const now = Timestamp.now();

    tx.set(
      missionRef,
      {
        missionId: "M02",
        agencyId,
        status: complete ? "COMPLETE" : "ACTIVE",
        progressValue: `${Math.min(completedCount, total)}/${total}`,
        completedCount,
        totalAgents: total,
        startedAt: state.startedAt || now,
        completedAt: complete ? (state.completedAt || now) : null,
        pointsAwarded: complete ? Number(MISSION.M02.pointsAgency) : 0
      },
      { merge: true }
    );

    if (complete && !wasComplete) {
      tx.set(
        scoreRef,
        {
          agencyId,
          score: Number(score.score || 0) + MISSION.M02.pointsAgency,
          personalPoints: Number(score.personalPoints || 0),
          agencyBonus: Number(score.agencyBonus || 0) + MISSION.M02.pointsAgency,
          updatedAt: now
        },
        { merge: true }
      );

      /*
       * M10 NE DOIT PLUS ETRE ACTIVEE ICI.
       *
       * Full Cell valide uniquement M02.
       * L'ouverture de Rendezvous est désormais exclusivement
       * gérée par syncRendezvousGate09 :
       * - quorum normal
       * - fallback temporel
       * - minimum requiredParticipants
       */

    }

    result = { complete, completedCount, total };
  });

  if (result && result.complete && !result.alreadyComplete) {
    await logEvent(sessionId, {
      type: "AGENCY_MISSION_SYNC",
      missionId: "M02",
      agencyId,
      progressValue: `${result.completedCount}/${result.total}`
    });
  }

  /*
   * Maintient systématiquement les métadonnées M10 à jour.
   * Avant le quorum, M10 reste LOCKED.
   */
  if (result) {
    await syncRendezvousGate09(
      sessionId,
      agencyId
    );
  }

  return result;
}

async function processRendezvousScan(
  sessionId,
  playerId,
  player,
  locationId
) {
  if (locationId !== MISSION.M10.locationId) {
    return null;
  }

  await syncRendezvousGate09(
    sessionId,
    player.agencyId
  );

  const sessionRef =
    db.collection("sessions").doc(sessionId);

  const missionRef =
    sessionRef.collection("agencyMissions")
      .doc(`M10-${player.agencyId}`);

  const scoreRef =
    sessionRef.collection("scores")
      .doc(player.agencyId);

  const triangulationRef =
    sessionRef.collection("agencyMissions")
      .doc(`M15-${player.agencyId}`);

  /*
   * Au PREMIER scan uniquement :
   * on photographie les agents réellement claimés.
   */
  const agencyPlayersSnap =
    await sessionRef.collection("players")
      .where("agencyId", "==", player.agencyId)
      .get();

  const claimedPlayers =
    agencyPlayersSnap.docs
      .map(doc => ({
        id: doc.id,
        ...doc.data()
      }))
      .filter(row => clean(row.uid));

  if (
    !claimedPlayers.some(row => row.id === playerId)
  ) {
    claimedPlayers.push({
      id: playerId,
      ...player
    });
  }

  const currentClaimedIds =
    claimedPlayers.map(row => row.id);

  const currentClaimedCodes = {};

  for (const row of claimedPlayers) {
    currentClaimedCodes[row.id] =
      row.agentCode || row.id;
  }

  let result = null;

  await db.runTransaction(async tx => {
    await assertV3Running(tx, sessionRef);

    const [
      sessionSnap,
      missionSnap,
      scoreSnap,
      triangulationSnap
    ] = await Promise.all([
      tx.get(sessionRef),
      tx.get(missionRef),
      tx.get(scoreRef),
      tx.get(triangulationRef)
    ]);

    if (
      !sessionSnap.exists ||
      !missionSnap.exists
    ) {
      return;
    }

    const session =
      sessionSnap.data() || {};

    const state =
      missionSnap.data() || {};

    const status =
      clean(state.status).toUpperCase();

    const now =
      Timestamp.now();

    const windowSeconds = Number(state.windowSeconds || 300);

    if (status === "COMPLETE") {
      result = {
        active: true,
        complete: true,
        failed: false,
        count:
          Number(state.requiredParticipants || 0),
        required:
          Number(state.requiredParticipants || 0),
        windowSeconds,
        remainingMs: 0,
        participatingCodes:
          Object.values(
            state.presenceCodes || {}
          ).filter(Boolean)
      };
      return;
    }

    if (status === "FAILED") {
      result = {
        active: false,
        complete: false,
        failed: true
      };
      return;
    }

    if (
      !["AVAILABLE", "ACTIVE"].includes(status)
    ) {
      result = {
        active: false,
        locked: true
      };
      return;
    }

    let requiredPlayerIds =
      Array.isArray(state.requiredPlayerIds)
        ? [...state.requiredPlayerIds]
        : [];

    let requiredAgentCodes =
      Array.isArray(state.requiredAgentCodes)
        ? [...state.requiredAgentCodes]
        : [];

    let presenceByPlayer = {
      ...(state.presenceByPlayer || {})
    };

    let presenceCodes = {
      ...(state.presenceCodes || {})
    };

    let startedAt =
      state.startedAt || null;

    let startedGameElapsedMs =
      state.startedGameElapsedMs;

    /*
     * PREMIER SCAN :
     * la liste de l'agence est figée ici.
     */
    if (status === "AVAILABLE") {

      requiredPlayerIds =
        [...new Set(currentClaimedIds)];

      if (!requiredPlayerIds.length) {
        requiredPlayerIds = [playerId];
      }

      requiredAgentCodes =
        requiredPlayerIds.map(id =>
          currentClaimedCodes[id] || id
        );

      presenceByPlayer = {};
      presenceCodes = {};

      startedAt = now;

      startedGameElapsedMs =
        gameElapsedMs(
          session,
          now.toMillis()
        );
    }

    const required = session.classicV3 ? Number(state.requiredParticipants) : requiredPlayerIds.length;

    if (!requiredPlayerIds.includes(playerId)) {
      result = {
        active: true,
        complete: false,
        failed: false,
        notRequired: true,
        count:
          Object.keys(presenceByPlayer).length,
        required,
        windowSeconds,
        participatingCodes:
          Object.values(presenceCodes)
            .filter(Boolean)
      };
      return;
    }

    const elapsedSinceStart =
      Math.max(
        0,
        gameElapsedMs(
          session,
          now.toMillis()
        ) -
        Number(startedGameElapsedMs || 0)
      );

    const remainingMs =
      Math.max(
        0,
        windowSeconds * 1000 -
        elapsedSinceStart
      );

    /*
     * DÉLAI DÉPASSÉ :
     * M10 = FAILED
     * 0 point
     * M15 devient disponible.
     */
    if (
      remainingMs <= 0 &&
      status === "ACTIVE"
    ) {

      tx.set(missionRef, {
        status: "FAILED",
        failedAt: now,
        failureReason:
          "RENDEZVOUS_TIMEOUT",
        pointsAwarded: 0,
        remainingMs: 0,
        updatedAt: now
      }, { merge: true });

      const triangulation =
        triangulationSnap.exists
          ? triangulationSnap.data()
          : {};

      if (
        !["ACTIVE", "COMPLETE", "FAILED"]
          .includes(
            clean(
              triangulation.status
            ).toUpperCase()
          )
      ) {
        tx.set(triangulationRef, {
          missionId: "M15",
          agencyId: player.agencyId,
          status: "AVAILABLE",
          activatedAt: now,
          startedAt: null,
          startedGameElapsedMs: null,
          durationMinutes:
            Number(
              MISSION.M15.durationMinutes || 7
            ),
          requiredScans:
            Number(
              MISSION.M15.requiredScans || 3
            ),
          progressValue: "0/3",
          scannedLocations: [],
          participatingPlayerIds: [],
          pointsAwarded: 0,
          updatedAt: now
        }, { merge: true });
      }

      result = {
        active: true,
        complete: false,
        failed: true,
        count:
          Object.keys(presenceByPlayer)
            .length,
        required,
        windowSeconds,
        remainingMs: 0,
        participatingCodes:
          Object.values(presenceCodes)
            .filter(Boolean)
      };

      return;
    }

    if (!presenceByPlayer[playerId]) {
      presenceByPlayer[playerId] = true;
      presenceCodes[playerId] =
        player.agentCode || playerId;
    }

    const count =
      requiredPlayerIds.filter(
        id => presenceByPlayer[id]
      ).length;

    const complete =
      required > 0 &&
      count >= required;

    const wasComplete =
      status === "COMPLETE";

    tx.set(missionRef, {
      missionId: "M10",
      agencyId: player.agencyId,

      status:
        complete
          ? "COMPLETE"
          : "ACTIVE",

      windowSeconds,

      requiredParticipants: required,
      requiredPlayerIds,
      requiredAgentCodes,

      presenceByPlayer,
      presenceCodes,

      progressValue:
        `${count}/${required}`,

      startedAt,
      startedGameElapsedMs,

      firstScannerPlayerId:
        state.firstScannerPlayerId ||
        playerId,

      firstScannerAgentCode:
        state.firstScannerAgentCode ||
        player.agentCode ||
        playerId,

      completedAt:
        complete
          ? (state.completedAt || now)
          : null,

      pointsAwarded:
        complete
          ? MISSION.M10.pointsAgency
          : 0,

      updatedAt: now
    }, { merge: true });

    if (
      complete &&
      !wasComplete
    ) {

      const score =
        scoreSnap.exists
          ? scoreSnap.data()
          : {};

      if(V3.context.getStore()?.session?.classicV3) tx.set(sessionRef.collection("agencyAwards").doc(`M10-${player.agencyId}`),{missionId:"M10",agencyId:player.agencyId,points:Number(MISSION.M10.pointsAgency||0),completedAt:now});
      tx.set(scoreRef, {
        agencyId: player.agencyId,

        score:
          Number(score.score || 0) +
          Number(
            MISSION.M10.pointsAgency || 0
          ),

        personalPoints:
          Number(
            score.personalPoints || 0
          ),

        agencyBonus:
          Number(
            score.agencyBonus || 0
          ) +
          Number(
            MISSION.M10.pointsAgency || 0
          ),

        updatedAt: now
      }, { merge: true });

      /*
       * SUCCÈS aussi :
       * on passe ensuite à M15.
       */
      const triangulation =
        triangulationSnap.exists
          ? triangulationSnap.data()
          : {};

      if (
        !["ACTIVE", "COMPLETE", "FAILED"]
          .includes(
            clean(
              triangulation.status
            ).toUpperCase()
          )
      ) {
        tx.set(triangulationRef, {
          missionId: "M15",
          agencyId: player.agencyId,
          status: "AVAILABLE",
          activatedAt: now,
          startedAt: null,
          startedGameElapsedMs: null,
          durationMinutes:
            Number(
              MISSION.M15.durationMinutes || 7
            ),
          requiredScans:
            Number(
              MISSION.M15.requiredScans || 3
            ),
          progressValue: "0/3",
          scannedLocations: [],
          participatingPlayerIds: [],
          pointsAwarded: 0,
          updatedAt: now
        }, { merge: true });
      }
    }

    const finalRemainingMs =
      complete
        ? 0
        : Math.max(
            0,
            windowSeconds * 1000 -
            Math.max(
              0,
              gameElapsedMs(
                session,
                now.toMillis()
              ) -
              Number(
                startedGameElapsedMs || 0
              )
            )
          );

    result = {
      active: true,
      complete,
      failed: false,
      count,
      required,
      windowSeconds,
      remainingMs:
        finalRemainingMs,
      participatingCodes:
        Object.values(presenceCodes)
          .filter(Boolean)
    };
  });

  if (result) {
    await logEvent(sessionId, {
      type:
        result.failed
          ? "RENDEZVOUS_FAILED"
          : "RENDEZVOUS_SCAN",

      missionId: "M10",
      playerId,
      agencyId: player.agencyId,
      agentCode: player.agentCode,
      locationId,

      progressValue:
        result.required
          ? `${result.count || 0}/${result.required}`
          : ""
    });
  }

  return result;
}



// ============================================================================
// BUILD 0.9 — RENDEZVOUS GRANDE JAUGE
// ============================================================================

function playerReadyForRendezvous09(player) {
  if (
    !player ||
    !Array.isArray(player.missionRoute08) ||
    !player.missionRoute08.length
  ) {
    return false;
  }

  const missions =
    player.missions || {};

  /*
   * COMPLETE / ABANDONED / FAILED sont des étapes terminées.
   * Un joueur ayant abandonné une mission continue donc
   * d'avancer dans son parcours sans bloquer toute son agence.
   */
  return player.missionRoute08.every(
    missionId => {
      const state =
        missions[missionId] || {};

      return terminalPersonalStatus(
        state.status
      );
    }
  );
}


async function collectiveSessionInTransaction(tx, sessionRef) {
  const [session, runtime] = await Promise.all([
    tx.get(sessionRef), tx.get(db.collection("runtime").doc("active"))
  ]);
  if (!session.exists || session.data().status !== "RUNNING") return null;
  if (registration.hasExplicitMode(session.data()) &&
      (!runtime.exists || runtime.data().sessionId !== sessionRef.id || runtime.data().status !== "RUNNING")) return null;
  return session.data();
}

async function syncRendezvousGate09(sessionId, agencyId) {
  const sessionRef = db.collection("sessions").doc(sessionId);
  const m02Ref = sessionRef.collection("agencyMissions").doc(`M02-${agencyId}`);
  const m10Ref = sessionRef.collection("agencyMissions").doc(`M10-${agencyId}`);
  return db.runTransaction(async tx => {
    const session = await collectiveSessionInTransaction(tx, sessionRef);
    if (!session) return { ready: false, reason: "NOT_RUNNING" };
    const [m02Snap, m10Snap] = await Promise.all([tx.get(m02Ref), tx.get(m10Ref)]);
    if (!m02Snap.exists || !m10Snap.exists) return { ready: false, reason: "STATE_MISSING" };
    const m02 = m02Snap.data(), m10 = m10Snap.data();
    const status = clean(m10.status).toUpperCase();
    if (clean(m02.status).toUpperCase() !== "COMPLETE") return { ready: false, reason: "FULL_CELL_PENDING", status };
    if (["READY", "AVAILABLE", "ACTIVE", "COMPLETE", "FAILED", "DISABLED"].includes(status)) return { ready: true, status };
    if (status !== "LOCKED") return { ready: false, reason: "INCOMPATIBLE_STATE", status };
    const now = Timestamp.now();
    tx.update(m10Ref, {
      missionId: "M10", agencyId, status: session.classicV3 ? "READY" : "AVAILABLE", windowSeconds: session.classicV3?.missions?.M10?.windowSeconds || 300,
      requiredParticipants: 0, requiredPlayerIds: [], requiredAgentCodes: [],
      presenceByPlayer: {}, presenceCodes: {}, progressValue: "0/?",
      activatedAt: m10.activatedAt || now, startedAt: null,
      startedGameElapsedMs: null, pointsAwarded: 0, updatedAt: now
    });
    return { ready: true, status: "AVAILABLE" };
  });
}


/*
 * Dès qu'un joueur passe de
 * "parcours non terminé"
 * à
 * "parcours terminé",
 * on recalcule le quorum.
 */
exports.syncRendezvousGateOnPlayer09 =
  onDocumentWritten(
    {
      document:
        "sessions/{sessionId}/players/{playerId}",

      region:
        "europe-west1"
    },
    async event => {
      const before =
        event.data &&
        event.data.before &&
        event.data.before.exists
          ? event.data.before.data()
          : null;

      const after =
        event.data &&
        event.data.after &&
        event.data.after.exists
          ? event.data.after.data()
          : null;

      if (
        !after ||
        !after.agencyId
      ) {
        return;
      }

      // Participation / M01 changes only, never a terminal or heartbeat change.
      // Re-read current documents; duplicate or out-of-order events are harmless
      // to the Full Cell award receipt. The other collective handlers are unchanged.
      if (fullCell.shouldSyncPlayer(before, after)) {
        await syncFullCellForAgency(event.params.sessionId, after.agencyId);
      }

      const beforeReady =
        playerReadyForRendezvous09(
          before
        );

      const afterReady =
        playerReadyForRendezvous09(
          after
        );

      /*
       * Evite de recalculer l'agence
       * à chaque minuscule changement du joueur.
       */
      if (
        beforeReady ===
        afterReady
      ) {
        return;
      }

      await syncRendezvousGate09(
        event.params.sessionId,
        after.agencyId
      );
    }
  );


/*
 * Quand Full Cell change d'état,
 * le gate est recalculé.
 */
exports.syncRendezvousGateOnAgency09 =
  onDocumentWritten(
    {
      document:
        "sessions/{sessionId}/agencyMissions/{missionDocId}",

      region:
        "europe-west1"
    },

    async event => {

      const after =
        event.data &&
        event.data.after &&
        event.data.after.exists
          ? event.data.after.data()
          : null;

      if (
        !after ||
        !after.agencyId
      ) {
        return;
      }

      const missionId =
        clean(after.missionId)
          .toUpperCase();

      /*
       * Full Cell garde sa logique propre
       * pour ouvrir Rendez-vous.
       */
      if (missionId === "M02") {

        await syncRendezvousGate09(
          event.params.sessionId,
          after.agencyId
        );
      }

      /*
       * Toute modification dans la chaîne
       * collective recalcule la suite.
       */
      if (
        [
          "M02",
          "M10",
          "M15",
          "M11",
          "M12"
        ].includes(missionId)
      ) {

        await syncAgencyCollectiveChain(
          event.params.sessionId,
          after.agencyId
        );
      }
    }
  );


exports.syncMyRendezvousGate09 =
  onCall(async request => {
    requireAuth(request);
  await departures.guard(request);

    const sessionId =
      clean(
        request.data &&
        request.data.sessionId
      );

    const playerId =
      clean(
        request.data &&
        request.data.playerId
      );

    if (
      !sessionId ||
      !playerId
    ) {
      throw new HttpsError(
        "invalid-argument",
        "Session ou agent manquant."
      );
    }

    await getActiveSession(
      sessionId,
      false
    );

    const { player } =
      await getOwnedPlayer(
        sessionId,
        playerId,
        request.auth.uid
      );

    const result =
      await syncRendezvousGate09(
        sessionId,
        player.agencyId
      );

    return {
      ok: true,
      ...result
    };
  });



async function processTriangulationScan(
  sessionId,
  playerId,
  player,
  locationId
) {
  const mission = MISSION.M15;

  if (!mission || mission.enabled === false) {
    return null;
  }

  const sessionRef =
    db.collection("sessions").doc(sessionId);

  const missionRef =
    sessionRef
      .collection("agencyMissions")
      .doc(`M15-${player.agencyId}`);

  const scoreRef =
    sessionRef
      .collection("scores")
      .doc(player.agencyId);

  const flashRef =
    sessionRef
      .collection("agencyMissions")
      .doc(`M11-${player.agencyId}`);

  let result = null;

  await db.runTransaction(async tx => {
    await assertV3Running(tx, sessionRef);
    const [
      sessionSnap,
      missionSnap,
      scoreSnap,
      flashSnap
    ] = await Promise.all([
      tx.get(sessionRef),
      tx.get(missionRef),
      tx.get(scoreRef),
      tx.get(flashRef)
    ]);

    if (!sessionSnap.exists || !missionSnap.exists) {
      return;
    }

    const session = sessionSnap.data();
    const state = missionSnap.data();
    const status =
      clean(state.status).toUpperCase();

    if (status === "COMPLETE") {
      return;
    }

    if (!["AVAILABLE", "ACTIVE"].includes(status)) {
      return;
    }

    const allowed =
      Array.isArray(mission.allowedLocations)
        ? mission.allowedLocations.map(v => clean(v).toUpperCase())
        : [];

    if (
      allowed.length &&
      !allowed.includes(locationId)
    ) {
      result = {
        handled: true,
        rejected: true,
        count: Object.keys(state.participantsByPlayer || {}).length,
        required: Number(state.requiredParticipants || mission.requiredParticipants || 3)
      };
      return;
    }

    if(session.classicV3 && status === "FAILED") {result={handled:true,expired:true};return;}
    const now = Timestamp.now();

    const durationMinutes =
      Math.max(
        1,
        Number(
          state.durationMinutes ||
          mission.durationMinutes ||
          7
        )
      );

    const durationMs =
      durationMinutes * 60 * 1000;

    let startedGameElapsedMs =
      state.startedGameElapsedMs;

    let expired = false;

    if (
      status === "ACTIVE" &&
      startedGameElapsedMs !== null &&
      startedGameElapsedMs !== undefined &&
      session.status !== "PAUSED"
    ) {
      const elapsed =
        Math.max(
          0,
          gameElapsedMs(session) -
          Number(startedGameElapsedMs || 0)
        );

      expired = elapsed >= durationMs;
    }

    const newAttempt =
      status === "AVAILABLE" ||
      expired ||
      startedGameElapsedMs === null ||
      startedGameElapsedMs === undefined;

    let participantsByPlayer =
      newAttempt
        ? {}
        : { ...(state.participantsByPlayer || {}) };

    let participantCodes =
      newAttempt
        ? {}
        : { ...(state.participantCodes || {}) };

    let scannedLocations =
      newAttempt
        ? []
        : Array.isArray(state.scannedLocations)
          ? [...state.scannedLocations]
          : [];

    if (!newAttempt && participantsByPlayer[playerId]) {
      result = {
        handled: true,
        duplicateAgent: true,
        count: Object.keys(participantsByPlayer).length,
        required: Number(state.requiredParticipants || mission.requiredParticipants || 3),
        scannedLocations
      };
      return;
    }

    if (!newAttempt && scannedLocations.includes(locationId)) {
      result = {
        handled: true,
        duplicateLocation: true,
        count: Object.keys(participantsByPlayer).length,
        required: Number(state.requiredParticipants || mission.requiredParticipants || 3),
        scannedLocations
      };
      return;
    }

    if (newAttempt) {
      startedGameElapsedMs =
        gameElapsedMs(
          session,
          now.toMillis()
        );
    }

    participantsByPlayer[playerId] = true;
    participantCodes[playerId] =
      player.agentCode || playerId;

    scannedLocations.push(locationId);

    const required =
      Math.max(
        1,
        Number(
          state.requiredParticipants ||
          mission.requiredParticipants ||
          mission.requiredScans ||
          3
        )
      );

    const count =
      Object.keys(participantsByPlayer).length;

    const complete =
      count >= required &&
      scannedLocations.length >= required;

    tx.set(
      missionRef,
      {
        missionId: "M15",
        agencyId: player.agencyId,
        status: complete
          ? "COMPLETE"
          : "ACTIVE",

        progressValue:
          `${Math.min(count, required)}/${required}`,

        requiredParticipants: required,
        requiredScans: required,
        durationMinutes,

        participantsByPlayer,
        participantCodes,
        scannedLocations,

        startedAt:
          newAttempt
            ? now
            : (state.startedAt || now),

        startedGameElapsedMs,

        attemptNumber:
          Number(state.attemptNumber || 0) +
          (newAttempt ? 1 : 0),

        lastLocation: locationId,

        pointsAwarded:
          complete
            ? Number(mission.pointsAgency || 70)
            : Number(state.pointsAwarded || 0),

        completedAt:
          complete
            ? now
            : null
      },
      { merge: true }
    );

    if (complete) {
      const score =
        scoreSnap.exists
          ? scoreSnap.data()
          : {};

      const points =
        Number(mission.pointsAgency || 70);

      if(V3.context.getStore()?.session?.classicV3) tx.set(sessionRef.collection("agencyAwards").doc(`M15-${player.agencyId}`),{missionId:"M15",agencyId:player.agencyId,points:Number(MISSION.M15.pointsAgency||0),completedAt:now});
      tx.set(
        scoreRef,
        {
          agencyId: player.agencyId,
          score:
            Number(score.score || 0) +
            points,

          personalPoints:
            Number(score.personalPoints || 0),

          agencyBonus:
            Number(score.agencyBonus || 0) +
            points,

          updatedAt: now
        },
        { merge: true }
      );

      // Flash Transmission démarre maintenant,
      // seulement après Triangulation.
      if (MISSION.M11.enabled !== false) {
        const flash =
          flashSnap.exists
            ? flashSnap.data()
            : {};

        if (
          !["ACTIVE", "READY", "COMPLETE", "FAILED"].includes(
            clean(flash.status).toUpperCase()
          )
        ) {
          tx.set(
            flashRef,
            {
              missionId: "M11",
              agencyId: player.agencyId,
              status: "PREPARING",
              startedAt: null,
              startedGameElapsedMs: null,
              durationMinutes:
                Number(
                  MISSION.M11.durationMinutes ||
                  15
                ),
              progressValue: "0/2",
              scanned: false,
              attempts:
                Number(flash.attempts || 0),
              pointsAwarded: 0,
              completedAt: null,
              failedAt: null
            },
            { merge: true }
          );
        }
      }
    }

    const elapsedAfter =
      Math.max(
        0,
        gameElapsedMs(session) -
        Number(startedGameElapsedMs || 0)
      );

    result = {
      handled: true,
      complete,
      restarted: newAttempt && expired,
      started: newAttempt,
      count: Math.min(count, required),
      required,
      durationMinutes,
      remainingMs:
        complete
          ? 0
          : Math.max(
              0,
              durationMs - elapsedAfter
            ),
      participantCodes:
        Object.values(participantCodes),
      scannedLocations
    };
  });

  if (result && result.handled) {
    await logEvent(
      sessionId,
      {
        type: "TRIANGULATION_SCAN",
        missionId: "M15",
        playerId,
        agencyId: player.agencyId,
        agentCode: player.agentCode,
        locationId,
        complete:
          result.complete === true,
        progressValue:
          `${result.count || 0}/${result.required || 3}`,
        restarted:
          result.restarted === true
      }
    );
  }

  return result;
}




const FLASH_EXCHANGE_WORDS = [
  "ORBIT", "FALCON", "COBRA", "ECHO",
  "NOVA", "VIPER", "DELTA", "RAVEN",
  "SIGMA", "TANGO", "VECTOR", "NIGHT",
  "EMBER", "ATLAS", "MERCURY", "PHANTOM"
];

function flashExchangeShuffle(values) {
  const out = [...values];

  for (let i = out.length - 1; i > 0; i -= 1) {
    const j =
      Math.floor(
        Math.random() * (i + 1)
      );

    [out[i], out[j]] =
      [out[j], out[i]];
  }

  return out;
}


function generateFlashExchangeCode(usedCodes) {
  for (
    let attempt = 0;
    attempt < 1000;
    attempt += 1
  ) {
    const word =
      FLASH_EXCHANGE_WORDS[
        Math.floor(
          Math.random() *
          FLASH_EXCHANGE_WORDS.length
        )
      ];

    const number =
      10 +
      Math.floor(
        Math.random() * 90
      );

    const code =
      `${word}-${number}`;

    if (!usedCodes.has(code)) {
      usedCodes.add(code);
      return code;
    }
  }

  throw new Error(
    "Impossible de générer un code Flash unique."
  );
}


async function activateFlashTransmissionForAgency(
  sessionId,
  agencyId
) {
  const sessionRef =
    db.collection("sessions")
      .doc(sessionId);

  const m11Ref =
    sessionRef
      .collection("agencyMissions")
      .doc(`M11-${agencyId}`);

  const secretRef =
    sessionRef
      .collection("admin")
      .doc(`flashM11_${agencyId}`);

  // The roster, clock, assignment and private codes share one transaction.
  // Concurrent activations re-read the winner instead of replacing its codes.
  return db.runTransaction(async tx => {
  const [sessionSnap, m11Snap, secretSnap, runtimeSnap, gateSnap, eventSnap, scenarioSnap] = await Promise.all([
    tx.get(sessionRef), tx.get(m11Ref), tx.get(secretRef),
    tx.get(db.collection("runtime").doc("active")),
    tx.get(sessionRef.collection("agencyMissions").doc(`M15-${agencyId}`)),
    tx.get(sessionRef.collection("events").doc(`FLASH_EXCHANGE_ACTIVATED__${agencyId}`)),
    tx.get(sessionRef.collection("admin").doc("scenarioV3"))
  ]);

  if (!sessionSnap.exists) {
    return {
      activated: false,
      reason: "SESSION_MISSING"
    };
  }

  const activationSession = {...sessionSnap.data(), eligibleRoster: scenarioSnap.exists ? scenarioSnap.data().eligibleRoster : null};
  if (activationSession.status !== "RUNNING") return { activated: false, reason: "NOT_RUNNING" };
  if (registration.hasExplicitMode(activationSession) &&
      (!runtimeSnap.exists || runtimeSnap.data().sessionId !== sessionId || runtimeSnap.data().status !== "RUNNING")) {
    return { activated: false, reason: "INACTIVE_SESSION" };
  }
  if (!m11Snap.exists) return { activated: false, reason: "STATE_MISSING" };

  const current =
    m11Snap.exists
      ? m11Snap.data()
      : {};

  const currentStatus =
    clean(
      current.status
    ).toUpperCase();

  if (
    (currentStatus === "ACTIVE" && !activationSession.classicV3) || ((currentStatus === "ACTIVE" || currentStatus === "READY") && secretSnap.exists && Object.keys(current.assignments || {}).length > 0)
  ) {
    return {
      activated: false,
      alreadyActive: true
    };
  }

  if (
    ["COMPLETE", "FAILED", "DISABLED"]
      .includes(currentStatus)
  ) {
    return {
      activated: false,
      terminal: true
    };
  }

  if (secretSnap.exists || eventSnap.exists) {
    throw new HttpsError("failed-precondition", "Échange M11 déjà enregistré avec un état incompatible. Aucun code recréé.");
  }
  if (registration.hasExplicitMode(activationSession) &&
      (!gateSnap.exists || !["COMPLETE", "FAILED"].includes(gateSnap.data().status))) {
    return { activated: false, reason: "M15_PENDING" };
  }
  const [playersSnap, locationsSnap] = await Promise.all([
    tx.get(sessionRef.collection("players").where("agencyId", "==", agencyId).limit(121)),
    tx.get(db.collection("locations"))
  ]);
  if (playersSnap.size > 120) throw new HttpsError("failed-precondition", "Effectif M11 hors capacité.");

  const allPlayers =
    playersSnap.docs.map(doc => ({
      ...doc.data(),
      id: doc.id
    }));

  const explicitPlayers = flashDepartures.activationPlayers(sessionSnap.data(), allPlayers);

  const claimedPlayers =
    allPlayers.filter(
      player => clean(player.uid)
    );

  const players =
    (
      explicitPlayers !== null
        ? explicitPlayers
        : claimedPlayers.length >= 2
          ? claimedPlayers
          : allPlayers
    )
      .filter(p => !activationSession.classicV3 || activationSession.eligibleRoster?.[agencyId]?.includes(p.id))
      .sort(
        (a, b) =>
          String(
            a.agentCode || a.id
          ).localeCompare(
            String(
              b.agentCode || b.id
            ),
            undefined,
            { numeric: true }
          )
      );

  if (players.length < 2) {
    return {
      activated: false,
      reason: "NOT_ENOUGH_PLAYERS"
    };
  }

  const locationMap = {};

  locationsSnap.docs.forEach(doc => {
    locationMap[doc.id] = {
      ...doc.data(),
      id: doc.id
    };
  });

  const locations =
    FLASH_LOCATION_IDS
      .map(id => locationMap[id])
      .filter(
        row =>
          row &&
          row.enabled !== false
      );

  if (!locations.length) {
    throw new Error(
      "Aucun lieu Flash actif."
    );
  }

  const assignedLocations = [];
  let locationCycle = [];

  players.forEach(
    (player, index) => {
      if (
        index % locations.length === 0
      ) {
        locationCycle =
          flashExchangeShuffle(
            locations
          );
      }

      assignedLocations.push(
        locationCycle[
          index % locations.length
        ]
      );
    }
  );

  const usedCodes =
    new Set();

  const ownCodesByPlayer = {};

  players.forEach(player => {
    ownCodesByPlayer[player.id] =
      generateFlashExchangeCode(
        usedCodes
      );
  });

  /*
   * Cycle fermé aléatoire :
   * chacun reçoit le code d'un autre agent.
   */
  const cycle =
    flashExchangeShuffle(
      players.map(
        player => player.id
      )
    );

  const playersById =
    Object.fromEntries(
      players.map(
        player => [
          player.id,
          player
        ]
      )
    );

  const deliveriesByPlayer = {};
  const cells = activationSession.classicV3?.flashMode === "CELLS" ? V3.cellGroups(cycle) : null;
  for (const exchangeCycle of cells || [cycle]) exchangeCycle.forEach(
    (holderId, index) => {
      const recipientId =
        exchangeCycle[
          (index + 1) %
          exchangeCycle.length
        ];

      const recipient =
        playersById[
          recipientId
        ];

      deliveriesByPlayer[
        holderId
      ] = {
        recipientPlayerId:
          recipientId,

        recipientAgentCode:
          recipient.agentCode ||
          recipientId,

        code:
          ownCodesByPlayer[
            recipientId
          ]
      };
    }
  );

  const assignments = {};

  players.forEach(
    (player, index) => {
      const location =
        assignedLocations[index];

      assignments[player.id] = {
        playerId:
          player.id,

        agentCode:
          player.agentCode ||
          player.id,

        locationId:
          location.id,

        locationName:
          clean(location.name) ||
          location.id,

        scanned:
          false,

        validated:
          false,

        attempts:
          0
      };
    }
  );

  const now =
    Timestamp.now();

  const session =
    sessionSnap.data() || {};

  const batch = tx;

  batch.set(
    m11Ref,
    {
      missionId:
        "M11",

      agencyId,

      mode:
        "CODE_EXCHANGE_V2",

      status:
        activationSession.classicV3 ? "READY" : "ACTIVE",

      durationMinutes:
        Number(MISSION.M11.durationMinutes || 15),

      startedAt:
        activationSession.classicV3 ? null : now,

      startedGameElapsedMs:
        activationSession.classicV3 ? null : gameElapsedMs(
          session,
          now.toMillis()
        ),

      assignments,
      ...(cells ? { cells, completedCells: [] } : {}),

      requiredParticipants:
        players.length,

      scannedCount:
        0,

      validatedCount:
        0,

      progressValue:
        `0/${players.length}`,

      pointsAwarded:
        0,

      completedAt:
        null,

      failedAt:
        null,

      activatedAt:
        now,

      updatedAt:
        now
    },
    { merge: true }
  );

  /*
   * Les codes attendus restent côté serveur.
   */
  batch.set(
    secretRef,
    {
      missionId:
        "M11",

      agencyId,

      version:
        2,

      participantIds:
        players.map(
          player => player.id
        ),

      ownCodesByPlayer,

      deliveriesByPlayer,

      createdAt:
        now
    }
  );

  players.forEach(
    (player, index) => {
      const location =
        assignedLocations[index];

      batch.set(
        sessionRef
          .collection("players")
          .doc(player.id),

        {
          flashM11: {
            active:
              true,

            locationId:
              location.id,

            locationName:
              clean(location.name) ||
              location.id,

            scanned:
              false,

            validated:
              false,

            receivedCode:
              "",

            recipientAgentCode:
              "",

            updatedAt:
              now
          }
        },

        { merge: true }
      );
    }
  );

  tx.set(sessionRef.collection("events").doc(`FLASH_EXCHANGE_ACTIVATED__${agencyId}`), {
    type: "FLASH_EXCHANGE_ACTIVATED", missionId: "M11", agencyId,
    requiredParticipants: players.length, createdAt: now
  });

  return {
    activated: true,
    agencyId,
    requiredParticipants:
      players.length
  };
  });
}


/*
 * Chaîne collective unique :
 *
 * M10 terminal
 *    ↓
 * M15
 *    ↓
 * M11
 *    ↓
 * M12
 *
 * COMPLETE ou FAILED font avancer.
 */
async function syncAgencyCollectiveChain(sessionId, agencyId) {
  const sessionRef = db.collection("sessions").doc(sessionId);
  const ref = id => sessionRef.collection("agencyMissions").doc(`${id}-${agencyId}`);
  const terminal = status => ["COMPLETE", "FAILED"].includes(clean(status).toUpperCase());
  const transition = await db.runTransaction(async tx => {
    if (!await collectiveSessionInTransaction(tx, sessionRef)) return { ignored: true };
    const [m10Snap, m15Snap] = await Promise.all([tx.get(ref("M10")), tx.get(ref("M15"))]);
    if (!m10Snap.exists || !m15Snap.exists) return { ignored: true };
    const m10 = m10Snap.data(), m15 = m15Snap.data();
    if (terminal(m10.status) && m15.status === "LOCKED") {
      const now = Timestamp.now();
      tx.update(ref("M15"), {
        missionId: "M15", agencyId, status: "AVAILABLE",
        durationMinutes: Number(MISSION.M15.durationMinutes || 7),
        requiredScans: Number(MISSION.M15.requiredScans || 3),
        progressValue: "0/3", startedAt: null, startedGameElapsedMs: null,
        pointsAwarded: 0, activatedAt: now, updatedAt: now
      });
    }
    return { activateFlash: terminal(m15.status) };
  });
  if (transition.ignored) return { ok: true, agencyId, ignored: true };
  if (transition.activateFlash) await activateFlashTransmissionForAgency(sessionId, agencyId);
  // Re-read both ends of the final gate. A late event must never overwrite a
  // successful Checkmate committed after the first part of this function.
  await db.runTransaction(async tx => {
    if (!await collectiveSessionInTransaction(tx, sessionRef)) return;
    const [m11Snap, m12Snap] = await Promise.all([tx.get(ref("M11")), tx.get(ref("M12"))]);
    if (!m11Snap.exists || !m12Snap.exists) return;
    const m11 = m11Snap.data(), m12 = m12Snap.data();
    if (!terminal(m11.status) || !["LOCKED", "AVAILABLE"].includes(m12.status)) return;
    const now = Timestamp.now();
    tx.update(ref("M12"), {
      missionId: "M12", agencyId, status: "ACTIVE",
      progressValue: m12.progressValue || "0/4", startedAt: m12.startedAt || now,
      pointsAwarded: Number(m12.pointsAwarded || 0), updatedAt: now
    });
  });
  return { ok: true, agencyId };
}


function flashRemainingMs(session, state) {
  if (!session || !state || clean(state.status).toUpperCase() !== "ACTIVE") return 0;
  const durationMs = Math.max(1, Number(state.durationMinutes || MISSION.M11.durationMinutes || 15)) * 60 * 1000;
  const startedGameElapsedMs = Number(state.startedGameElapsedMs || 0);
  const elapsedSinceActivation = Math.max(0, gameElapsedMs(session) - startedGameElapsedMs);
  return Math.max(0, durationMs - elapsedSinceActivation);
}

async function ensureFlashExpiration(
  sessionId,
  agencyId
) {
  const reconciled = await syncFlashDepartureDependencies(sessionId, agencyId);
  if (reconciled.supported) return reconciled;


  const sessionRef =
    db.collection("sessions")
      .doc(sessionId);

  const missionRef =
    sessionRef
      .collection("agencyMissions")
      .doc(`M11-${agencyId}`);

  const checkmateRef =
    sessionRef
      .collection("agencyMissions")
      .doc(`M12-${agencyId}`);


  let result = {
    expired: false,
    newlyExpired: false,
    remainingMs: 0,
    status: "LOCKED"
  };


  await db.runTransaction(
    async tx => {

      const [
        sessionSnap,
        missionSnap,
        checkmateSnap
      ] = await Promise.all([

        tx.get(sessionRef),

        tx.get(missionRef),

        tx.get(checkmateRef)
      ]);


      if (
        !sessionSnap.exists ||
        !missionSnap.exists
      ) {
        return;
      }


      const session =
        sessionSnap.data() || {};

      const state =
        missionSnap.data() || {};

      const status =
        clean(
          state.status
        ).toUpperCase();


      /*
       * Une M11 déjà FAILED reste FAILED.
       * Le renseignement sera tout de même
       * vérifié/libéré après la transaction.
       */
      if (status !== "ACTIVE") {

        result = {
          expired:
            status === "FAILED",

          newlyExpired:
            false,

          remainingMs:
            0,

          status
        };

        return;
      }


      const remainingMs =
        flashRemainingMs(
          session,
          state
        );


      if (
        remainingMs > 0 ||
        session.status === "PAUSED"
      ) {

        result = {
          expired: false,
          newlyExpired: false,
          remainingMs,
          status: "ACTIVE"
        };

        return;
      }


      const assignments =
        state.assignments || {};


      const required =
        Math.max(
          1,
          Number(
            state.requiredParticipants ||
            Object.keys(
              assignments
            ).length ||
            1
          )
        );


      const validatedCount =
        Object.values(
          assignments
        ).filter(
          row =>
            row &&
            row.validated === true
        ).length;


      const now =
        Timestamp.now();


      tx.set(
        missionRef,
        {
          status:
            "FAILED",

          failedAt:
            now,

          failureReason:
            "COUNTDOWN_EXPIRED",

          validatedCount,

          progressValue:
            `${validatedCount}/${required}`,

          pointsAwarded:
            0,

          updatedAt:
            now
        },
        { merge: true }
      );


      /*
       * L'échec ne bloque jamais Checkmate.
       */
      if (
        MISSION.M12.enabled !== false
      ) {

        const checkmate =
          checkmateSnap.exists
            ? checkmateSnap.data()
            : {};


        if (
          clean(
            checkmate.status
          ).toUpperCase() !==
            "COMPLETE"
        ) {

          tx.set(
            checkmateRef,
            {
              missionId:
                "M12",

              agencyId,

              status:
                "ACTIVE",

              startedAt:
                checkmate.startedAt ||
                now,

              progressValue:
                checkmate.progressValue ||
                "0/4",

              updatedAt:
                now
            },
            { merge: true }
          );
        }
      }


      result = {
        expired: true,
        newlyExpired: true,
        remainingMs: 0,
        status: "FAILED"
      };
    }
  );


  /*
   * Même en cas d'échec, l'heure nécessaire
   * à Checkmate doit rester accessible.
   *
   * Le payload ne contient volontairement
   * pas de timestamp : arrayUnion reste
   * idempotent si cette fonction est rappelée.
   */
  if (
    result.expired &&
    MISSION.M11.intelReward
  ) {

    const reward =
      MISSION.M11.intelReward || {};

    const value =
      clean(
        reward.value
      );


    if (value) {

      const payload = {

        id:
          clean(reward.id) ||
          "I102",

        name:
          clean(reward.name) ||
          "Flash Transmission",

        category:
          clean(reward.category) ||
          "TIME",

        value,

        visibility:
          clean(reward.visibility) ||
          "AGENCY",

        sourceMission:
          "M11"
      };


      const playersSnap =
        await sessionRef
          .collection("players")
          .where(
            "agencyId",
            "==",
            agencyId
          )
          .get();


      if (!playersSnap.empty) {

        const batch =
          db.batch();


        playersSnap.forEach(doc => {

          batch.update(
            doc.ref,
            {
              acquiredIntel:
                FieldValue.arrayUnion(
                  payload
                )
            }
          );
        });


        await batch.commit();
      }
    }
  }


  if (result.newlyExpired) {

    await logEvent(
      sessionId,
      {
        type:
          "AGENCY_MISSION_FAILED",

        missionId:
          "M11",

        agencyId,

        reason:
          "COUNTDOWN_EXPIRED",

        checkmateIntelReleased:
          true
      }
    );
  }


  return result;
}

async function processFlashScan(
  sessionId,
  playerId,
  player,
  locationId
) {
  await syncFlashDepartureDependencies(sessionId, player.agencyId);

  const sessionRef =
    db.collection("sessions")
      .doc(sessionId);

  const missionRef =
    sessionRef
      .collection("agencyMissions")
      .doc(`M11-${player.agencyId}`);

  const secretRef =
    sessionRef
      .collection("admin")
      .doc(`flashM11_${player.agencyId}`);

  const playerRef =
    sessionRef
      .collection("players")
      .doc(playerId);

  const notificationRef =
    playerRef
      .collection("notifications")
      .doc(`M11_CODE_${player.agencyId}`);

  await syncAgencyCollectiveChain(
    sessionId,
    player.agencyId
  );

  /*
   * HOTFIX LIVE :
   * Flash Transmission ne doit jamais intercepter
   * les scans des missions personnelles.
   *
   * On ne traite M11 que si :
   * - M11 est encore ACTIVE
   * - ce joueur possède une affectation
   * - le QR scanné est SON poste M11
   */
  const flashGateSnap =
    await missionRef.get();

  if (!flashGateSnap.exists) {
    return null;
  }

  const flashGateState =
    flashGateSnap.data() || {};

  const flashGateStatus =
    clean(flashGateState.status).toUpperCase();

  if (flashGateStatus !== "ACTIVE") {
    return null;
  }

  const flashGateAssignments =
    flashGateState.assignments || {};

  const flashGateAssignment =
    flashGateAssignments[playerId] || null;

  if (!flashGateAssignment || flashGateAssignment.excused === true) {
    return null;
  }

  const flashGateLocation =
    clean(
      flashGateAssignment.locationId
    ).toUpperCase();

  if (
    !flashGateLocation ||
    flashGateLocation !==
      clean(locationId).toUpperCase()
  ) {
    return null;
  }

  const expiration =
    await ensureFlashExpiration(
      sessionId,
      player.agencyId
    );

  if (expiration.expired) {
    return {
      handled: true,
      active: false,
      expired: true
    };
  }

  let result = null;

  await db.runTransaction(
    async tx => {
      await flashDepartures.assertActor({ tx, sessionRef, playerId, player, HttpsError });
      const [
        missionSnap,
        secretSnap
      ] = await Promise.all([
        tx.get(missionRef),
        tx.get(secretRef)
      ]);

      if (!missionSnap.exists) {
        return;
      }

      const state =
        missionSnap.data() || {};

      const status =
        clean(
          state.status
        ).toUpperCase();

      if (status !== "ACTIVE") {
        result = {
          handled: false,
          active: false,
          locked: true
        };

        return;
      }

      const assignments = {
        ...(state.assignments || {})
      };

      const assignment =
        assignments[playerId];

      if (!assignment) {
        result = {
          handled: true,
          active: true,
          unassigned: true
        };

        return;
      }

      if (
        clean(locationId)
          .toUpperCase() !==
        clean(
          assignment.locationId
        ).toUpperCase()
      ) {
        result = {
          handled: true,
          active: true,
          wrongLocation: true,

          expectedLocationId:
            assignment.locationId,

          expectedLocationName:
            assignment.locationName
        };

        return;
      }

      if (!secretSnap.exists) {
        throw new HttpsError(
          "internal",
          "Distribution secrète Flash introuvable."
        );
      }

      const secret =
        secretSnap.data() || {};

      const delivery =
        (
          secret.deliveriesByPlayer ||
          {}
        )[playerId];

      if (!delivery) {
        throw new HttpsError(
          "internal",
          "Aucun code Flash n'est attribué à cet agent."
        );
      }

      const now =
        Timestamp.now();

      const firstScan =
        assignment.scanned !== true;

      assignments[playerId] = {
        ...assignment,

        scanned:
          true,

        scannedAt:
          assignment.scannedAt ||
          now
      };

      const scannedCount =
        Object.values(
          assignments
        ).filter(
          row =>
            row && row.excused !== true &&
            row.scanned
        ).length;

      tx.set(
        missionRef,
        {
          assignments,
          scannedCount,
          updatedAt:
            now
        },
        { merge: true }
      );

      /*
       * On mémorise le flash reçu
       * sur le terminal de cet agent.
       */
      tx.set(
        playerRef,
        {
          flashM11: {
            active:
              true,

            locationId:
              assignment.locationId,

            locationName:
              assignment.locationName,

            scanned:
              true,

            scannedAt:
              assignment.scannedAt ||
              now,

            validated:
              assignment.validated ===
              true,

            receivedCode:
              delivery.code,

            recipientAgentCode:
              delivery.recipientAgentCode,

            updatedAt:
              now
          }
        },
        { merge: true }
      );

      /*
       * Notification visible dans Alertes.
       */
      if (firstScan) {
        tx.set(
          notificationRef,
          {
            type:
              "M11_CODE",

            category:
              "MISSION",

            priority:
              "URGENT",

            status:
              "NEW",

            title:
              "FLASH INTERCEPTÉ",

            missionId:
              "M11",

            code:
              delivery.code,

            recipientAgentCode:
              delivery.recipientAgentCode,

            message:
              `Code ${delivery.code} — à transmettre à l'Agent ${delivery.recipientAgentCode}.`,

            read:
              false,

            createdAt:
              now
          }
        );
      }

      result = {
        handled:
          true,

        active:
          true,

        scanned:
          true,

        newlyScanned:
          firstScan,

        validated:
          assignment.validated ===
          true,

        receivedCode:
          delivery.code,

        recipientAgentCode:
          delivery.recipientAgentCode,

        scannedCount,

        validatedCount:
          Number(
            state.validatedCount ||
            0
          ),

        required:
          Number(
            state.requiredParticipants ||
            Object.keys(
              assignments
            ).length
          )
      };
    }
  );

  if (
    result &&
    result.newlyScanned
  ) {
    await logEvent(
      sessionId,
      {
        type:
          "FLASH_CODE_DELIVERED",

        missionId:
          "M11",

        playerId,

        agencyId:
          player.agencyId,

        agentCode:
          player.agentCode,

        locationId,

        recipientAgentCode:
          result.recipientAgentCode
      }
    );
  }

  await syncFlashDepartureDependencies(sessionId, player.agencyId);
  return result;
}

exports.expirePersonalTimedMission = onCall(async request => {
  await refreshMissionConfig();
  requireAuth(request);
  await departures.guard(request);
  const sessionId = clean(request.data && request.data.sessionId);
  const playerId = clean(request.data && request.data.playerId);
  const missionId = clean(request.data && request.data.missionId).toUpperCase();
  if (!sessionId || !playerId || !missionId) {
    throw new HttpsError("invalid-argument", "Session, agent ou mission manquant.");
  }
  await getActiveSession(sessionId, false);
  const { player } = await getOwnedPlayer(sessionId, playerId, request.auth.uid);
  const active = normalizePlayerMissions(player).activeMissionIds[0] || "";
  if (active !== missionId) return { ok: true, expired: false, missionId, changed: false };
  const result = await expirePersonalTimedMissionIfNeeded(sessionId, playerId, missionId);
  return { ok: true, ...result };
});


async function ensureRendezvousExpiration(
  sessionId,
  agencyId
) {
  const sessionRef =
    db.collection("sessions").doc(sessionId);

  const m10Ref =
    sessionRef.collection("agencyMissions")
      .doc(`M10-${agencyId}`);

  const m15Ref =
    sessionRef.collection("agencyMissions")
      .doc(`M15-${agencyId}`);

  let result = {
    expired: false,
    changed: false
  };

  await db.runTransaction(async tx => {

    const [
      sessionSnap,
      m10Snap,
      m15Snap
    ] = await Promise.all([
      tx.get(sessionRef),
      tx.get(m10Ref),
      tx.get(m15Ref)
    ]);

    if (
      !sessionSnap.exists ||
      !m10Snap.exists
    ) {
      return;
    }

    const session =
      sessionSnap.data() || {};

    const m10 =
      m10Snap.data() || {};

    if (
      clean(m10.status).toUpperCase() !==
      "ACTIVE"
    ) {
      return;
    }

    if (
      m10.startedGameElapsedMs === null ||
      m10.startedGameElapsedMs === undefined
    ) {
      return;
    }

    const durationMs =
      Number(m10.windowSeconds || 300) * 1000;

    const remainingMs =
      Math.max(
        0,
        durationMs -
        Math.max(
          0,
          gameElapsedMs(session) -
          Number(
            m10.startedGameElapsedMs || 0
          )
        )
      );

    if (remainingMs > 0) {
      result = {
        expired: false,
        changed: false,
        remainingMs
      };
      return;
    }

    const now =
      Timestamp.now();

    tx.set(m10Ref, {
      status: "FAILED",
      failedAt: now,
      failureReason:
        "RENDEZVOUS_TIMEOUT",
      pointsAwarded: 0,
      remainingMs: 0,
      updatedAt: now
    }, { merge: true });

    const m15 =
      m15Snap.exists
        ? m15Snap.data()
        : {};

    if (
      !["ACTIVE", "COMPLETE", "FAILED"]
        .includes(
          clean(m15.status)
            .toUpperCase()
        )
    ) {
      tx.set(m15Ref, {
        missionId: "M15",
        agencyId,
        status: "AVAILABLE",
        activatedAt: now,
        startedAt: null,
        startedGameElapsedMs: null,
        durationMinutes:
          Number(
            MISSION.M15.durationMinutes || 7
          ),
        requiredScans:
          Number(
            MISSION.M15.requiredScans || 3
          ),
        progressValue: "0/3",
        scannedLocations: [],
        participatingPlayerIds: [],
        pointsAwarded: 0,
        updatedAt: now
      }, { merge: true });
    }

    result = {
      expired: true,
      changed: true,
      remainingMs: 0
    };
  });

  return result;
}

exports.expireRendezvous = onCall(
  async request => {

    await refreshMissionConfig();
    requireAuth(request);
  await departures.guard(request);

    const sessionId =
      clean(
        request.data &&
        request.data.sessionId
      );

    const playerId =
      clean(
        request.data &&
        request.data.playerId
      );

    if (!sessionId || !playerId) {
      throw new HttpsError(
        "invalid-argument",
        "Session ou agent manquant."
      );
    }

    const { player } =
      await getOwnedPlayer(
        sessionId,
        playerId,
        request.auth.uid
      );

    const result =
      await ensureRendezvousExpiration(
        sessionId,
        player.agencyId
      );

    return {
      ok: true,
      ...result
    };
  }
);


async function ensureTriangulationExpiration(
  sessionId,
  agencyId
) {
  const sessionRef =
    db.collection("sessions").doc(sessionId);

  const missionRef =
    sessionRef
      .collection("agencyMissions")
      .doc(`M15-${agencyId}`);

  let result = {
    expired: false,
    status: "LOCKED",
    remainingMs: 0
  };

  await db.runTransaction(async tx => {

    const [
      sessionSnap,
      missionSnap
    ] = await Promise.all([
      tx.get(sessionRef),
      tx.get(missionRef)
    ]);

    if (
      !sessionSnap.exists ||
      !missionSnap.exists
    ) {
      return;
    }

    const session =
      sessionSnap.data() || {};

    const state =
      missionSnap.data() || {};

    const status =
      clean(state.status)
        .toUpperCase();

    if (status !== "ACTIVE") {

      result = {
        expired:
          status === "FAILED",

        status,
        remainingMs: 0
      };

      return;
    }

    const durationMs =
      Math.max(
        1,
        Number(
          state.durationMinutes ||
          7
        )
      ) *
      60 *
      1000;

    const started =
      Number(
        state.startedGameElapsedMs ||
        0
      );

    const elapsed =
      Math.max(
        0,
        gameElapsedMs(session) -
        started
      );

    const remainingMs =
      Math.max(
        0,
        durationMs - elapsed
      );

    if (
      remainingMs > 0 ||
      session.status === "PAUSED"
    ) {

      result = {
        expired: false,
        status: "ACTIVE",
        remainingMs
      };

      return;
    }

    const now = Timestamp.now();

    tx.set(
      missionRef,
      {
        status: "FAILED",

        failedAt: now,

        failureReason:
          "COUNTDOWN_EXPIRED",

        pointsAwarded: 0,

        remainingMs: 0,

        updatedAt: now
      },
      { merge: true }
    );

    result = {
      expired: true,
      status: "FAILED",
      remainingMs: 0
    };
  });

  if (result.expired) {

    await logEvent(
      sessionId,
      {
        type:
          "AGENCY_MISSION_FAILED",

        missionId:
          "M15",

        agencyId,

        reason:
          "COUNTDOWN_EXPIRED"
      }
    );

    if (
      typeof syncAgencyCollectiveChain ===
      "function"
    ) {
      await syncAgencyCollectiveChain(
        sessionId,
        agencyId
      );
    }
  }

  return result;
}


exports.expireTriangulation =
  onCall(async request => {

    await refreshMissionConfig();

    requireAuth(request);
  await departures.guard(request);

    const sessionId =
      clean(
        request.data &&
        request.data.sessionId
      );

    const playerId =
      clean(
        request.data &&
        request.data.playerId
      );

    if (
      !sessionId ||
      !playerId
    ) {
      throw new HttpsError(
        "invalid-argument",
        "Session ou agent manquant."
      );
    }

    const { player } =
      await getOwnedPlayer(
        sessionId,
        playerId,
        request.auth.uid
      );

    const result =
      await ensureTriangulationExpiration(
        sessionId,
        player.agencyId
      );

    return {
      ok: true,
      ...result
    };
  });

exports.expireFlashTransmission = onCall(async request => {
  await refreshMissionConfig();
  requireAuth(request);
  await departures.guard(request);
  const sessionId = clean(request.data && request.data.sessionId);
  const playerId = clean(request.data && request.data.playerId);
  if (!sessionId || !playerId) {
    throw new HttpsError("invalid-argument", "Session ou agent manquant.");
  }

  const { player } = await getOwnedPlayer(sessionId, playerId, request.auth.uid);
  const result = await ensureFlashExpiration(sessionId, player.agencyId);
  return { ok: true, ...result };
});

async function awardAgencyIntelToPlayers(sessionId, agencyId, intelReward, missionId) {
  const sessionRef = db.collection("sessions").doc(sessionId);
  const playersSnap = await sessionRef.collection("players").where("agencyId", "==", agencyId).get();
  if (playersSnap.empty) return;

  const batch = db.batch();
  const acquiredAt = Timestamp.now();
  const payload = {
    ...intelReward,
    sourceMission: missionId,
    acquiredAt
  };

  playersSnap.forEach(doc => {
    batch.update(doc.ref, {
      acquiredIntel: FieldValue.arrayUnion(payload)
    });
  });

  await batch.commit();
}

function operationBase(missionId, location, extra = {}) {
  const mission = MISSION[missionId] || { id: missionId, name: missionId };
  return {
    missionId,
    title: mission.name,
    locationId: location ? location.id || location.locationId || "" : "",
    locationName: location ? location.name || "" : "",
    screenType: "INFO",
    tone: "pending",
    classification: "OPÉRATION",
    stateLabel: "",
    message: "",
    instruction: "",
    prompt: "",
    answerEnabled: false,
    canAcceptMissionId: "",
    transmission: "",
    decoderHint: "",
    imageUrl: clean(
      (extra && extra.imageUrl) ||
      mission.imageUrl ||
      (location && (location.imageUrl || location.image_url))
    ),
    ...extra
  };
}


function missionAdminPayload(m) {
  return {
    id: m.id,
    name: m.name,
    scope: m.scope,
    type: m.type,
    enabled: m.enabled !== false,
    pointsAgent: Number(m.pointsAgent || 0),
    pointsAgency: Number(m.pointsAgency || 0),
    sequenceOrder: Number(m.sequenceOrder || 999),
    instruction: clean(m.instruction),
    icon: clean(m.icon) || "◆",
    imageUrl: clean(m.imageUrl),
    prerequisite: Array.isArray(m.prerequisite) ? m.prerequisite : [],
    requiredContacts: Number(m.requiredContacts || 0),
    locationId: clean(m.locationId),
    route: Array.isArray(m.route) ? m.route : [],
    answer: clean(m.answer),
    answerPrompt: clean(m.answerPrompt),
    requiredParticipants: Number(m.requiredParticipants || 0),
    windowSeconds: Number(m.windowSeconds || 0),
    durationMinutes: Number(m.durationMinutes || 0),
    requiredScans: Number(m.requiredScans || 0),
    allowedLocations: Array.isArray(m.allowedLocations) ? m.allowedLocations : [],
    ordered: m.ordered === true,
    rewardMode: clean(m.rewardMode),
    uniqueTargetPerAgency: m.uniqueTargetPerAgency !== false,
    adaptiveIntel: m.adaptiveIntel !== false && ["M08", "M09"].includes(m.id),
    hintMode: clean(m.hintMode),
    targetPool: Array.isArray(m.targetPool) ? [...m.targetPool] : [],
    transmission: clean(m.transmission),
    decoderHint: clean(m.decoderHint),
    intelReward: m.intelReward ? clone(m.intelReward) : null,
    answers: m.answers ? clone(m.answers) : null
  };
}

exports.getOrganizerSettings = onCall(async request => {
  requireOrganizer(request);
  await refreshMissionConfig();

  const [configSnap, agenciesSnap, locationsSnap] = await Promise.all([
    db.collection("config").doc("app").get(),
    db.collection("agencies").get(),
    db.collection("locations").get()
  ]);

  const config = configSnap.exists ? configSnap.data() : {};
  const agencies = AGENCY_ORDER.map(id => {
    const doc = agenciesSnap.docs.find(row => row.id === id);
    const data = doc ? doc.data() : {};
    const protocol = recognitionProtocolFor(id, data);
    return {
      id,
      name: clean(data.name) || id,
      color: clean(data.color) || AGENCY_COLORS[id],
      logoUrl: clean(data.logoUrl || data.logo_url),
      backgroundUrl: clean(data.backgroundUrl || data.background_url),
      approachPhrase: protocol.approachPhrase,
      confirmationPhrase: protocol.confirmationPhrase,
      gesture: protocol.gesture
    };
  });

  const locations = locationsSnap.docs
    .map(doc => ({ id: doc.id, ...doc.data() }))
    .sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));

  return {
    ok: true,
    config: {
      productName: clean(config.productName) || "Spy Party",
      era: clean(config.era) || "1964",
      minPlayers: Number(config.minPlayers || 12),
      maxPlayers: Number(config.maxPlayers || 120),
      maxActivePersonalMissions: Number(config.maxActivePersonalMissions || 3),
      gameLogoUrl: clean(config.gameLogoUrl || config.game_logo_url),
      homeBackgroundUrl: clean(config.homeBackgroundUrl || config.home_background_url),
      defaultMissionImageUrl: clean(config.defaultMissionImageUrl || config.default_mission_image_url),
      ...normalizeNotificationSettings(config)
    },
    agencies,
    missions: Object.keys(MISSION).sort().map(id => missionAdminPayload(MISSION[id])),
    locations: locations.map(row => ({
      id: row.id,
      name: clean(row.name) || row.id,
      enabled: row.enabled !== false,
      imageUrl: clean(row.imageUrl || row.image_url),
      notes: clean(row.notes)
    }))
  };
});



exports.getOrganizerAgentTestData =
  onCall(async request => {

    requireOrganizer(request);

    const requestedSessionId =
      clean(
        request.data &&
        request.data.sessionId
      );

    let sessionId =
      requestedSessionId;

    if (!sessionId) {
      const runtime =
        await db.collection("runtime")
          .doc("active")
          .get();

      sessionId =
        runtime.exists
          ? clean(runtime.data().sessionId)
          : "";
    }

    if (!sessionId) {
      return {
        ok: true,
        sessionId: "",
        agents: []
      };
    }

    const sessionRef =
      db.collection("sessions")
        .doc(sessionId);

    const [
      playersSnap,
      objectivesSnap
    ] = await Promise.all([
      sessionRef
        .collection("players")
        .get(),

      sessionRef
        .collection("privateIntelObjectives")
        .get()
    ]);

    const objectivesByPlayer =
      new Map();

    objectivesSnap.forEach(doc => {
      objectivesByPlayer.set(
        doc.id,
        doc.data() || {}
      );
    });

    const agents =
      playersSnap.docs.map(doc => {

        const player =
          doc.data() || {};

        const intel =
          Array.isArray(
            player.confidentialIntel
          )
            ? player.confidentialIntel
            : [];

        const legacy =
          intel.find(item =>
            item &&
            item.source === "LEGACY"
          ) || {};

        const password =
          intel.find(item =>
            item &&
            item.category ===
              "COURIER_PASSWORD"
          ) || {};

        const operation =
          intel.find(item =>
            item &&
            item.category ===
              "OPERATION_CODE"
          ) || {};

        const objectives =
          objectivesByPlayer.get(doc.id) ||
          {};

        const m08 =
          objectives.M08 || {};

        const m09 =
          objectives.M09 || {};

        return {
          playerId: doc.id,

          agencyId:
            clean(player.agencyId),

          agentCode:
            clean(player.agentCode),

          connected:
            Boolean(player.uid),

          confidentialIntel:
            clean(
              player.secretIntelValue ||
              legacy.value
            ),

          heldCourierPassword:
            clean(password.value),

          expectedCourierPassword:
            clean(m08.answer),

          heldOperationCode:
            clean(operation.value),

          expectedOperationCode:
            clean(m09.answer),

          activeMissionIds:
            Array.isArray(
              player.activeMissionIds
            )
              ? player.activeMissionIds
              : []
        };
      });

    agents.sort((a, b) =>
      a.agencyId.localeCompare(
        b.agencyId
      ) ||
      a.agentCode.localeCompare(
        b.agentCode,
        undefined,
        { numeric: true }
      )
    );

    return {
      ok: true,
      sessionId,
      agents
    };
  });


exports.getIntelNetworkStatus = onCall(async request => {
  requireOrganizer(request);
  const runtime = await db.collection("runtime").doc("active").get();
  if (!runtime.exists || !runtime.data().sessionId) {
    return { ok: true, sessionId: "", playerCount: 0, missions: {} };
  }
  const sessionId = runtime.data().sessionId;
  const snap = await db.collection("sessions").doc(sessionId).collection("admin").doc("intelNetwork").get();
  if (!snap.exists) {
    return { ok: true, sessionId, playerCount: Number(runtime.data().playerCount || 0), missions: {}, legacySession: true };
  }
  return { ok: true, sessionId, ...snap.data() };
});

exports.saveAppSettings = onCall(async request => {
  requireOrganizer(request);
  const data = request.data || {};
  const minPlayers = Math.max(12, Math.min(120, Number(data.minPlayers || 12)));
  const maxPlayers = Math.max(minPlayers, Math.min(120, Number(data.maxPlayers || 120)));
  const maxActive = Math.max(1, Math.min(12, Number(data.maxActivePersonalMissions || 3)));

  await db.collection("config").doc("app").set({
    productName: clean(data.productName) || "Spy Party",
    era: clean(data.era) || "1964",
    minPlayers,
    maxPlayers,
    maxActivePersonalMissions: maxActive,
    gameLogoUrl: clean(data.gameLogoUrl),
    homeBackgroundUrl: clean(data.homeBackgroundUrl),
    defaultMissionImageUrl: clean(data.defaultMissionImageUrl),
    notifyMissionComplete: data.notifyMissionComplete !== false,
    notifyMissionAbandon: data.notifyMissionAbandon !== false,
    notifyMissionFail: data.notifyMissionFail !== false,
    notifyInfiltration: data.notifyInfiltration !== false,
    notifyShowAgentCode: data.notifyShowAgentCode !== false,
    notifyShowPoints: data.notifyShowPoints !== false,
    notifyRevealCompromisedAgent: data.notifyRevealCompromisedAgent === true,
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });

  const runtime = await db.collection("runtime").doc("active").get();
  if (runtime.exists && runtime.data().sessionId) {
    const sessionRef = db.collection("sessions").doc(runtime.data().sessionId);
    await Promise.all([
      sessionRef.set({ maxActivePersonalMissions: maxActive }, { merge: true }),
      sessionRef.collection("public").doc("appConfig").set({
        ...publicAppConfig({
          productName: clean(data.productName) || "Spy Party",
          era: clean(data.era) || "1964",
          maxActivePersonalMissions: maxActive,
          gameLogoUrl: clean(data.gameLogoUrl),
          homeBackgroundUrl: clean(data.homeBackgroundUrl),
          defaultMissionImageUrl: clean(data.defaultMissionImageUrl)
        }),
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true })
    ]);
  }

  return { ok: true };
});

exports.saveAgencySettings = onCall(async request => {
  requireOrganizer(request);
  const data = request.data || {};
  const id = clean(data.id).toUpperCase();
  if (!AGENCY_ORDER.includes(id)) {
    throw new HttpsError("invalid-argument", "Agence inconnue.");
  }

  const payload = {
    name: clean(data.name) || id,
    color: clean(data.color) || AGENCY_COLORS[id],
    logoUrl: clean(data.logoUrl),
    backgroundUrl: clean(data.backgroundUrl),
    approachPhrase: clean(data.approachPhrase),
    confirmationPhrase: clean(data.confirmationPhrase),
    gesture: clean(data.gesture),
    updatedAt: FieldValue.serverTimestamp()
  };
  await db.collection("agencies").doc(id).set(payload, { merge: true });

  if (data.applyToActiveSession === true) {
    const runtime = await db.collection("runtime").doc("active").get();
    if (runtime.exists && runtime.data().sessionId) {
      const players = await db.collection("sessions").doc(runtime.data().sessionId)
        .collection("players").where("agencyId", "==", id).get();
      let batch = db.batch();
      let count = 0;
      for (const doc of players.docs) {
        batch.update(doc.ref, {
          agencyName: payload.name,
          agencyColor: payload.color,
          agencyLogoUrl: payload.logoUrl,
          agencyBackgroundUrl: payload.backgroundUrl,
          recognitionProtocol: recognitionProtocolFor(id, payload)
        });
        count += 1;
        if (count % 400 === 0) {
          await batch.commit();
          batch = db.batch();
        }
      }
      if (count % 400 !== 0) await batch.commit();
    }
  }

  return { ok: true, agencyId: id };
});

exports.saveLocationSettings = onCall(async request => {
  requireOrganizer(request);
  const data = request.data || {};
  const id = clean(data.id).toUpperCase();
  if (!/^D\d{2}$/.test(id)) {
    throw new HttpsError("invalid-argument", "Identifiant de lieu invalide.");
  }
  await db.collection("locations").doc(id).set({
    name: clean(data.name) || id,
    enabled: data.enabled !== false,
    imageUrl: clean(data.imageUrl),
    notes: clean(data.notes),
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });
  return { ok: true, locationId: id };
});

exports.saveMissionSettings = onCall(async request => {
  requireOrganizer(request);
  const data = request.data || {};
  const id = clean(data.id).toUpperCase();
  if (!MISSION_DEFAULTS[id]) {
    throw new HttpsError("invalid-argument", "Mission inconnue.");
  }

  const current = MISSION_DEFAULTS[id];
  const params = {};
  if (current.scope === "PERSONAL") {
    params.sequenceOrder = Math.max(1, Number(data.sequenceOrder || current.sequenceOrder || 999));
    params.prerequisite = clean(data.prerequisite)
      ? clean(data.prerequisite).split(/[;,]+/).map(clean).filter(Boolean)
      : [];
  } else if (Array.isArray(current.prerequisite) && current.prerequisite.length) {
    params.prerequisite = [...current.prerequisite];
  }

  if (id === "M01") params.requiredContacts = 2;
  if (["M03", "M04", "M06", "M10", "M11"].includes(id)) params.locationId = clean(data.locationId || current.locationId).toUpperCase();
  if (["M04", "M06", "M08", "M09", "M11"].includes(id)) params.answer = clean(data.answer || current.answer);
  if (id === "M05") {
    const route = Array.isArray(data.route) ? data.route : clean(data.route).split(/[>,;|]+/);
    params.route = route.map(v => clean(v).toUpperCase()).filter(Boolean);
  }
  if (id === "M10") {
    params.requiredParticipants = Math.max(1, Number(data.requiredParticipants || current.requiredParticipants || 3));
    params.windowSeconds = Math.max(10, Number(data.windowSeconds || current.windowSeconds || 120));
  }
  if (id === "M11") params.durationMinutes = Math.max(1, Number(data.durationMinutes ?? current.durationMinutes ?? 15));
  if (current.type === "QR_RACE") {
    params.durationMinutes = Math.max(1, Number(data.durationMinutes ?? current.durationMinutes ?? 5));
    params.requiredScans = Math.max(1, Number(data.requiredScans ?? current.requiredScans ?? 2));
    const allowed = Array.isArray(data.allowedLocations)
      ? data.allowedLocations
      : clean(data.allowedLocations).split(/[>,;|]+/);
    params.allowedLocations = allowed.map(v => clean(v).toUpperCase()).filter(Boolean);
    params.ordered = data.ordered === true;
  }
  if (current.type === "INFILTRATION") {
    params.rewardMode = clean(data.rewardMode || current.rewardMode || "APPROACH_PHRASE").toUpperCase();
    params.uniqueTargetPerAgency = data.uniqueTargetPerAgency !== false;
  }
  if (["M08", "M09"].includes(id)) {
    params.adaptiveIntel = data.adaptiveIntel !== false;
    params.hintMode = clean(data.hintMode || current.hintMode || "LENGTH_INITIAL").toUpperCase();
    const pool = Array.isArray(data.targetPool)
      ? data.targetPool
      : clean(data.targetPool).split(/[\n,;|]+/);
    params.targetPool = uniqueStrings(pool);
    if (params.targetPool.length < 2) params.targetPool = [...(current.targetPool || [])];
  }
  if (["M04", "M06", "M11"].includes(id)) params.answerPrompt = clean(data.answerPrompt);
  if (["M06", "M11"].includes(id)) {
    params.transmission = clean(data.transmission);
    params.decoderHint = clean(data.decoderHint);
    const reward = data.intelReward || {};
    const fallbackReward = current.intelReward || {};
    params.intelReward = {
      id: clean(reward.id) || fallbackReward.id,
      name: clean(reward.name) || fallbackReward.name,
      type: clean(reward.category || reward.type) || fallbackReward.category,
      value: clean(reward.value) || fallbackReward.value,
      visibility: clean(reward.visibility).toUpperCase() || fallbackReward.visibility
    };
  }
  if (id === "M12") {
    const a = data.answers || {};
    params.answers = {
      target: clean(a.target) || current.answers.target,
      location: clean(a.location) || current.answers.location,
      time: clean(a.time) || current.answers.time,
      code: clean(a.code) || current.answers.code
    };
  }

  await db.collection("missionTemplates").doc(id).set({
    name: clean(data.name) || current.name,
    scope: current.scope,
    type: current.type,
    enabled: data.enabled !== false,
    sequenceOrder: current.scope === "PERSONAL"
      ? Math.max(1, Number(data.sequenceOrder || current.sequenceOrder || 999))
      : Number(current.sequenceOrder || 999),
    pointsAgent: Math.max(0, Number(data.pointsAgent ?? current.pointsAgent ?? 0)),
    pointsAgency: Math.max(0, Number(data.pointsAgency ?? current.pointsAgency ?? 0)),
    instruction: clean(data.instruction),
    icon: clean(data.icon) || "◆",
    imageUrl: clean(data.imageUrl),
    params,
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });

  await refreshMissionConfig();
  await publishMissionMetaToActiveSession();
  await applyMissionConfigToActiveSession();
  return { ok: true, missionId: id, mission: missionAdminPayload(MISSION[id]) };
});


function intelNetworkProfile(playerCount) {
  const n = Math.max(1, Number(playerCount || 1));
  if (n <= 19) return { targetCount: 4, label: "petite cellule" };
  if (n <= 29) return { targetCount: 6, label: "cellule moyenne" };
  if (n <= 49) return { targetCount: 10, label: "grande cellule" };
  if (n <= 79) return { targetCount: 14, label: "réseau étendu" };
  return { targetCount: 20, label: "réseau massif" };
}

function uniqueStrings(values) {
  const seen = new Set();
  const out = [];
  for (const value of values || []) {
    const v = clean(value).toUpperCase();
    if (!v || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
  }
  return out;
}

function shuffled(values) {
  const out = [...values];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function interleaveSelectedByAgency(selected) {
  const queues = {};
  for (const agencyId of AGENCY_ORDER) {
    queues[agencyId] = selected.filter(row => row.agencyId === agencyId);
  }
  const out = [];
  let index = 0;
  while (out.length < selected.length) {
    let added = false;
    for (const agencyId of AGENCY_ORDER) {
      if (queues[agencyId][index]) {
        out.push(queues[agencyId][index]);
        added = true;
      }
    }
    if (!added) break;
    index += 1;
  }
  return out;
}

function intelHint(value, mode = "LENGTH_INITIAL") {
  const raw = clean(value).toUpperCase();
  const letters = Array.from(raw).filter(ch => /[A-ZÀ-ÖØ-Ý]/i.test(ch)).length;
  const first = raw.replace(/^[^A-ZÀ-ÖØ-Ý0-9]+/i, "").charAt(0) || "?";
  const normalizedMode = clean(mode).toUpperCase();
  if (normalizedMode === "LENGTH") return `${letters} lettre${letters > 1 ? "s" : ""}`;
  if (normalizedMode === "INITIAL") return `commence par ${first}`;
  if (normalizedMode === "NONE") return "Aucun indice supplémentaire";
  return `${letters} lettre${letters > 1 ? "s" : ""} · commence par ${first}`;
}

function buildAdaptiveIntelNetwork(selected, missionId, mission, offsetSeed = 1) {
  const ordered = interleaveSelectedByAgency(selected);
  const profile = intelNetworkProfile(ordered.length);
  const configuredPool = uniqueStrings(mission.targetPool || []);
  const fallback = uniqueStrings((MISSION_DEFAULTS[missionId] && MISSION_DEFAULTS[missionId].targetPool) || []);
  const sourcePool = configuredPool.length >= 2 ? configuredPool : fallback;
  const maxTargets = Math.max(2, Math.min(profile.targetCount, sourcePool.length, Math.floor(ordered.length / 2)));
  const targets = shuffled(sourcePool).slice(0, maxTargets);

  if (targets.length < 2) {
    throw new HttpsError("failed-precondition", `${mission.name}: le pool adaptatif doit contenir au moins 2 renseignements.`);
  }

  const byPlayer = {};
  const targetRows = {};
  targets.forEach(value => {
    targetRows[value] = { value, holders: [], seekers: [] };
  });

  // Chaque joueur reçoit exactement un renseignement de ce réseau.
  ordered.forEach((item, index) => {
    const value = targets[index % targets.length];
    const code = canonicalAgentCode(item.agencyId, item.agent.agentCode);
    byPlayer[item.agent.id] = byPlayer[item.agent.id] || {};
    byPlayer[item.agent.id].secret = value;
    targetRows[value].holders.push({ playerId: item.agent.id, agentCode: code, agencyId: item.agencyId });
  });

  // Les recherches sont équilibrées et jamais dirigées vers son propre secret.
  ordered.forEach((item, index) => {
    const ownValue = byPlayer[item.agent.id].secret;
    let shift = Math.max(1, Number(offsetSeed || 1)) % targets.length;
    if (!shift) shift = 1;
    let targetValue = targets[(index + shift) % targets.length];
    if (targetValue === ownValue) targetValue = targets[(index + shift + 1) % targets.length];
    const code = canonicalAgentCode(item.agencyId, item.agent.agentCode);
    const holderCount = targetRows[targetValue].holders.length;
    const objective = {
      answer: targetValue,
      hint: V3.uniqueHint(targetValue, targets, value => intelHint(value, mission.hintMode)),
      holderCount,
      targetType: missionId === "M08" ? "COURIER_PASSWORD" : "OPERATION_CODE"
    };
    byPlayer[item.agent.id].objective = objective;
    targetRows[targetValue].seekers.push({ playerId: item.agent.id, agentCode: code, agencyId: item.agencyId });
  });

  const rows = Object.values(targetRows);
  const holderCounts = rows.map(row => row.holders.length);
  const seekerCounts = rows.map(row => row.seekers.length);
  return {
    missionId,
    missionName: mission.name,
    profile,
    targetCount: targets.length,
    minHolders: Math.min(...holderCounts),
    maxHolders: Math.max(...holderCounts),
    maxSeekers: Math.max(...seekerCounts),
    byPlayer,
    targets: rows
  };
}

function safeIntelNetworkSummary(network) {
  return {
    missionId: network.missionId,
    missionName: network.missionName,
    targetCount: network.targetCount,
    minHolders: network.minHolders,
    maxHolders: network.maxHolders,
    maxSeekers: network.maxSeekers,
    profileLabel: network.profile.label
  };
}

exports.createSession = onCall(async request => {
  Object.assign(V3.context.getStore(), {session:null,missions:null});
  await refreshMissionConfig();
  requireOrganizer(request);
  const creationContext = await sessionCreation.preflight(request);
  let classicManifest = null;
  if (request.data?.classicV3) {
    if (request.data.checkmateLetters !== undefined) throw new HttpsError("invalid-argument", "Classic V3 utilise les quatre preuves Checkmate, pas la variante lettres.");
    if (request.data.participationMode !== "EXPLICIT_V1") throw new HttpsError("invalid-argument", "V3 exige une participation explicite.");
    try { classicManifest = V3.manifest(request.data.classicV3, MISSION); }
    catch (error) { throw new HttpsError("invalid-argument", error.message); }
    V3.context.getStore().missions = classicManifest.missions;
  }
  if (creationContext.result) return creationContext.result;
  const playerCount = Number(request.data && request.data.playerCount);
  const configSnap = await db.collection("config").doc("app").get();
  const appConfig = configSnap.exists ? configSnap.data() : {};
  // Lot 03b: opt-in only; existing/default sessions keep the legacy flow.
  let registrationFields;
  try {
    registrationFields = registration.creationFields(classicManifest ? {...request.data, participantCapacity: Number(request.data.playerCount)} : (request.data || {}), Timestamp.now().toMillis(), appConfig);
  } catch (_) {
    throw new HttpsError("invalid-argument", "Mode ou capacité d'inscription non pris en charge.");
  }


  // Opt-in only; no migration and no public/private QR credential generation here.
  Object.assign(registrationFields.session, await locationProof.creationFields(request.data || {}));
  Object.assign(registrationFields.session, await courseExpressDestinations.creationFields(registrationFields.session, request.data || {}));

  const distribution = distributionFor(
    playerCount,
    appConfig.minPlayers || 12,
    appConfig.maxPlayers || 120
  );

  const [agentsSnap, intelSnap, agenciesSnap, classicLocations] = await Promise.all([
    db.collection("agents").get(),
    db.collection("intelPool").get(),
    db.collection("agencies").get(),
    db.collection("locations").get()
  ]);
  if(classicManifest) {
    const active=new Set(classicLocations.docs.filter(d=>d.data().enabled!==false&&clean(d.data().name)).map(d=>d.id));
    if(FLASH_LOCATION_IDS.some(id=>!active.has(id)))throw new HttpsError("failed-precondition","Les dix postes D01 à D10 doivent être actifs et nommés avant la création V3.");
  }

  const agents = agentsSnap.docs
    .map(doc => ({ id: doc.id, ...doc.data() }))
    .filter(row => row.enabled !== false);

  const intelPool = intelSnap.docs
    .map(doc => ({ id: doc.id, ...doc.data() }))
    .filter(row => row.enabled !== false);

  const agencyMap = {};
  agenciesSnap.forEach(doc => {
    agencyMap[doc.id] = { id: doc.id, ...doc.data() };
  });

  const selected = [];

  for (const agencyId of AGENCY_ORDER) {
    const needed = distribution[agencyId];
    const stock = agents
      .filter(row => row.agencyId === agencyId)
      .sort((a, b) => Number(a.sortOrder || 999) - Number(b.sortOrder || 999));
    const intel = intelPool
      .filter(row => row.preferredAgency === agencyId)
      .sort((a, b) => Number(a.sortOrder || 999) - Number(b.sortOrder || 999));

    if (stock.length < needed) {
      throw new HttpsError(
        "failed-precondition",
        `${agencyId}: seulement ${stock.length} agents disponibles pour ${needed} demandés.`
      );
    }

    if (intel.length < needed) {
      throw new HttpsError(
        "failed-precondition",
        `${agencyId}: seulement ${intel.length} renseignements disponibles pour ${needed} agents.`
      );
    }

    for (let i = 0; i < needed; i += 1) {
      selected.push({ agencyId, agent: stock[i], intel: intel[i] });
    }
  }

  const adaptiveNetworks = {};
  if (MISSION.M08.adaptiveIntel !== false) {
    adaptiveNetworks.M08 = buildAdaptiveIntelNetwork(selected, "M08", MISSION.M08, 1);
  }
  if (MISSION.M09.adaptiveIntel !== false) {
    adaptiveNetworks.M09 = buildAdaptiveIntelNetwork(selected, "M09", MISSION.M09, 2);
  }

  const checkmateSetup = checkmateLetters.prepareCreation(request.data || {}, selected);
  const sessionId = sessionIdNow();
  const sessionRef = db.collection("sessions").doc(sessionId);
  const batch = sessionCreation.draft(creationContext, sessionRef, request);
  const now = FieldValue.serverTimestamp();

  // BUILD 0.8.3 — les parcours personnels sont créés
  // directement avec la session. Le front n'est plus responsable
  // de l'attribution des routes.
  const routePlayers08 = selected.map(item => ({
    id: item.agent.id,
    ref: sessionRef.collection("players").doc(item.agent.id),
    agentCode: canonicalAgentCode(
      item.agencyId,
      item.agent.agentCode
    ),
    agencyId: item.agencyId
  }));

  const routePlan08 = buildBalancedMissionRoutes08_(
    routePlayers08,
    request.data && request.data.randomMissionCount,
    sessionId
  );

  const routeByPlayer08 = new Map(
    routePlan08.routes.map(route => [route.id, route])
  );

  const routeSettings08 = {
    routeVersion: RANDOM_ROUTE_BUILD_08,
    randomMissionCount08: routePlan08.randomMissionCount,
    randomMissionPool08: RANDOM_ROUTE_POOL_08.slice(),
    fixedFirstMission08: RANDOM_ROUTE_FIXED_FIRST_08,
    personalFinalState081: RANDOM_ROUTE_FINAL_STATE_081,
    collectiveMissionIds08: RANDOM_ROUTE_COLLECTIVE_08.slice(),
    missionDistribution08: routePlan08.usage,
    missionSlotDistribution082: routePlan08.slotUsage,
    routeStep082: routePlan08.step,
    routesAssignedAt08: now
  };

  if (classicManifest) batch.set(sessionRef.collection("admin").doc("scenarioV3"), classicManifest);
  batch.set(sessionRef, {
    ...(classicManifest ? { classicV3: V3.publicManifest(classicManifest, publicMissionMeta()), buildVersion: V3.VERSION } : {}),
    sessionId,
    ...registrationFields.session,
    ...(checkmateSetup ? { checkmateLetters: checkmateSetup.rule } : {}),
    status: "READY",
    playerCount,
    distribution,
    missionFlowMode: "SEQUENTIAL",
    ...routeSettings08,
    createdAt: now,
    startedAt: null,
    pausedAt: null,
    totalPausedMs: 0,
    endedAt: null,
    schemaVersion: "0.7-adaptive-intel",
    intelNetworkSummary: Object.fromEntries(
      Object.entries(adaptiveNetworks).map(([id, network]) => [id, safeIntelNetworkSummary(network)])
    )
  });

  for (const agencyId of AGENCY_ORDER) {
    batch.set(sessionRef.collection("scores").doc(agencyId), {
      agencyId,
      score: 0,
      personalPoints: 0,
      agencyBonus: 0,
      updatedAt: now
    });

    const agencyCount = distribution[agencyId];
    const rendezvousRequired = Math.max(1, Math.min(MISSION.M10.requiredParticipants, agencyCount));

    batch.set(sessionRef.collection("agencyMissions").doc(`M02-${agencyId}`), {
      missionId: "M02",
      agencyId,
      status: "ACTIVE",
      progressValue: `0/${agencyCount}`,
      completedCount: 0,
      totalAgents: agencyCount,
      pointsAwarded: 0,
      startedAt: now,
      completedAt: null
    });

    batch.set(sessionRef.collection("agencyMissions").doc(`M10-${agencyId}`), {
      missionId: "M10",
      agencyId,
      status: "LOCKED",
      progressValue: "0/?",
      requiredParticipants: 0,
      windowSeconds: 300,
      presenceByPlayer: {},
      presenceCodes: {},
      pointsAwarded: 0,

      // M10 est d'abord disponible, puis le chrono démarre
      // seulement lorsque le premier agent scanne le rendez-vous.
      activatedAt: null,
      startedAt: null,
      startedGameElapsedMs: null,
      attemptNumber: 0,

      completedAt: null
    });

    batch.set(sessionRef.collection("agencyMissions").doc(`M15-${agencyId}`), {
      missionId: "M15",
      agencyId,
      status: "LOCKED",
      progressValue: "0/3",
      requiredScans: 3,
      requiredParticipants: Math.max(1, Math.min(3, agencyCount)),
      durationMinutes: Number(MISSION.M15.durationMinutes || 7),
      participantsByPlayer: {},
      participantCodes: {},
      scannedLocations: [],
      startedAt: null,
      startedGameElapsedMs: null,
      attemptNumber: 0,
      pointsAwarded: 0,
      completedAt: null
    });

    batch.set(sessionRef.collection("agencyMissions").doc(`M11-${agencyId}`), {
      missionId: "M11",
      agencyId,
      status: "LOCKED",
      progressValue: "0/2",
      durationMinutes: Number(MISSION.M11.durationMinutes || 15),
      startedGameElapsedMs: null,
      scanned: false,
      attempts: 0,
      pointsAwarded: 0,
      startedAt: null,
      completedAt: null
    });

    batch.set(sessionRef.collection("agencyMissions").doc(`M12-${agencyId}`), {
      missionId: "M12",
      agencyId,
      status: "LOCKED",
      progressValue: "0/4",
      attempts: 0,
      pointsAwarded: 0,
      startedAt: null,
      completedAt: null
    });
  }

  const foreignContactTargetCounters = {};

  for (const item of selected) {
    const agent = item.agent;
    const intel = item.intel;
    const agency = agencyMap[item.agencyId] || {};

    const sourceAgencyIndex =
      AGENCY_ORDER.indexOf(item.agencyId);

    const foreignTargetAgencies = [];

    for (
      let step = 1;
      step < AGENCY_ORDER.length;
      step++
    ) {
      foreignTargetAgencies.push(
        AGENCY_ORDER[
          (sourceAgencyIndex + step) %
          AGENCY_ORDER.length
        ]
      );
    }

    const foreignIndex =
      Number(
        foreignContactTargetCounters[item.agencyId] || 0
      );

    const foreignContactTargetAgencyId =
      foreignTargetAgencies[
        foreignIndex %
        foreignTargetAgencies.length
      ] || "";

    foreignContactTargetCounters[item.agencyId] =
      foreignIndex + 1;

    const playerRoute08 = routeByPlayer08.get(agent.id);

    if (!playerRoute08) {
      throw new HttpsError(
        "internal",
        `Parcours aléatoire introuvable pour l'agent ${agent.id}.`
      );
    }

    const basePlayer = {
      routeVersion: RANDOM_ROUTE_BUILD_08,
      randomMissionCount08: routePlan08.randomMissionCount,
      randomMissionIds08: playerRoute08.randomMissionIds,
      missionRoute08: playerRoute08.missionRoute,
      completedMissionIds: [],
      activeMissionIds: ["M01"],
      missions: {
        M01: {
          status: "ACTIVE",
          progressValue: `0/${Math.max(1, Number(MISSION.M01.requiredContacts || 2))}`,
          requiredContacts: Math.max(1, Number(MISSION.M01.requiredContacts || 2)),
          contacts: [],
          startedAt: null,
          completedAt: null
        }
      }
    };

    const normalized = normalizePlayerMissions(basePlayer);

    batch.set(sessionRef.collection("players").doc(agent.id), {
      agentKey: agent.id,
      ...registrationFields.player,
      agencyId: item.agencyId,
      agencyName: agency.name || item.agencyId,
      foreignContactTargetAgencyId,
      agencyColor: AGENCY_COLORS[item.agencyId] || agency.color || "#D6B15E",
      agencyLogoUrl: clean(agency.logoUrl || agency.logo_url),
      agencyBackgroundUrl: clean(agency.backgroundUrl || agency.background_url),
      recognitionProtocol: recognitionProtocolFor(item.agencyId, agency),
      agentCode: canonicalAgentCode(item.agencyId, agent.agentCode),
      qrToken: agent.qrToken,
      uid: null,
      claimedAt: null,

      routeVersion: RANDOM_ROUTE_BUILD_08,
      randomMissionCount08: routePlan08.randomMissionCount,
      randomMissionIds08: playerRoute08.randomMissionIds,
      missionRoute08: playerRoute08.missionRoute,
      routeAssignedAt08: now,

      secretIntelId: intel.id,
      secretIntelValue: intel.intelValue,
      secretIntelCategory: intel.category || "INTEL",
      confidentialIntel: [
        {
          id: `LEGACY-${intel.id}`,
          label: "RENSEIGNEMENT CONFIDENTIEL",
          category: intel.category || "INTEL",
          value: intel.intelValue,
          source: "LEGACY"
        },
        ...(adaptiveNetworks.M08 ? [{
          id: `M08-${adaptiveNetworks.M08.byPlayer[agent.id].secret}`,
          label: "MOT DE PASSE INTERCEPTÉ",
          category: "COURIER_PASSWORD",
          value: adaptiveNetworks.M08.byPlayer[agent.id].secret,
          source: "M08_NETWORK"
        }] : []),
        ...(adaptiveNetworks.M09 ? [{
          id: `M09-${adaptiveNetworks.M09.byPlayer[agent.id].secret}`,
          label: "NOM D'OPÉRATION INTERCEPTÉ",
          category: "OPERATION_CODE",
          value: adaptiveNetworks.M09.byPlayer[agent.id].secret,
          source: "M09_NETWORK"
        }] : [])
      ],
      intelObjectives: {
        ...(adaptiveNetworks.M08 ? { M08: {
          hint: adaptiveNetworks.M08.byPlayer[agent.id].objective.hint,
          holderCount: adaptiveNetworks.M08.byPlayer[agent.id].objective.holderCount,
          targetType: adaptiveNetworks.M08.byPlayer[agent.id].objective.targetType
        } } : {}),
        ...(adaptiveNetworks.M09 ? { M09: {
          hint: adaptiveNetworks.M09.byPlayer[agent.id].objective.hint,
          holderCount: adaptiveNetworks.M09.byPlayer[agent.id].objective.holderCount,
          targetType: adaptiveNetworks.M09.byPlayer[agent.id].objective.targetType
        } } : {})
      },
      score: 0,
      state: "READY",
      completedMissionIds: normalized.completedMissionIds,
      activeMissionIds: normalized.activeMissionIds,
      missions: normalized.missions,
      acquiredIntel: [],
      createdAt: now
    });

    batch.set(sessionRef.collection("privateIntelObjectives").doc(agent.id), {
      playerId: agent.id,
      M08: adaptiveNetworks.M08 ? adaptiveNetworks.M08.byPlayer[agent.id].objective : null,
      M09: adaptiveNetworks.M09 ? adaptiveNetworks.M09.byPlayer[agent.id].objective : null,
      createdAt: now
    });
  }

  if (checkmateSetup) {
    batch.set(sessionRef.collection("admin").doc("checkmateConfig"), checkmateSetup.config);
    batch.set(sessionRef.collection("admin").doc("checkmateLetters"), checkmateSetup.registry);
  }
  batch.set(sessionRef.collection("public").doc("appConfig"), {
    ...publicAppConfig(appConfig),
    updatedAt: now
  });

  batch.set(sessionRef.collection("public").doc("missionMeta"), {
    missions: publicMissionMeta(),
    updatedAt: now
  });

  batch.set(sessionRef.collection("admin").doc("intelNetwork"), {
    playerCount,
    createdAt: now,
    missions: Object.fromEntries(Object.entries(adaptiveNetworks).map(([id, network]) => [id, {
      ...safeIntelNetworkSummary(network),
      targets: network.targets
    }]))
  });

  batch.set(sessionRef.collection("public").doc("intelNetwork"), {
    playerCount,
    missions: Object.fromEntries(Object.entries(adaptiveNetworks).map(([id, network]) => [id, safeIntelNetworkSummary(network)])),
    updatedAt: now
  });

  batch.set(db.collection("runtime").doc("active"), {
    ...routeSettings08,
    sessionId,
    status: "READY",
    playerCount,
    distribution,
    updatedAt: now
  });

  const creationResult = {
    ok: true,
    sessionId,
    playerCount,
    distribution,
    intelNetworkSummary: Object.fromEntries(
      Object.entries(adaptiveNetworks).map(([id, network]) => [id, safeIntelNetworkSummary(network)])
    ),
    cards: AGENCY_ORDER.map(agencyId => ({
      agencyId,
      agents: selected
        .filter(item => item.agencyId === agencyId)
        .map(item => canonicalAgentCode(item.agencyId, item.agent.agentCode))
    }))
  };
  return batch.commit(creationResult);
});

exports.startSession = onCall(async request => {
  requireOrganizer(request);

  const runtimeRef = db.collection("runtime").doc("active");
  let sessionId = "";

  await db.runTransaction(async tx => {
    const runtimeSnap = await tx.get(runtimeRef);
    if (!runtimeSnap.exists || !runtimeSnap.data().sessionId) {
      throw new HttpsError("failed-precondition", "Aucune partie préparée.");
    }

    sessionId = runtimeSnap.data().sessionId;
    const sessionRef = db.collection("sessions").doc(sessionId);
    const sessionSnap = await tx.get(sessionRef);
    if (!sessionSnap.exists) {
      throw new HttpsError("not-found", "La session active n'existe plus.");
    }

    const session = sessionSnap.data();
    if (session.status === "RUNNING") return;
    if (session.status === "PAUSED") {
      throw new HttpsError("failed-precondition", "La partie est en pause. Utilisez Reprendre.");
    }
    if (session.status === "FINISHED") {
      throw new HttpsError("failed-precondition", "Cette partie est déjà terminée.");
    }

    const now = Timestamp.now();
    let eligibleRoster = null;
    if (session.classicV3) {
      const players = await tx.get(sessionRef.collection("players"));
      eligibleRoster = Object.fromEntries(AGENCY_ORDER.map(a => [a, players.docs.filter(d => d.data().agencyId === a && d.data().participation?.status === "ACTIVE").map(d => d.id).sort()]));
      if (Object.values(eligibleRoster).some(ids => ids.length < 2)) throw new HttpsError("failed-precondition", "Activez au moins deux cartes par agence avant le départ.");
      if (Object.values(eligibleRoster).flat().length !== session.playerCount) throw new HttpsError("failed-precondition", "Toutes les cartes prévues doivent être activées avant de figer les effectifs.");
    }
    await fullCell.prepareAtStart({ tx, sessionRef, session, now, HttpsError });
    if(eligibleRoster) tx.set(sessionRef.collection("admin").doc("scenarioV3"),{eligibleRoster},{merge:true});
    tx.update(sessionRef, {
      status: "RUNNING",
      ...(eligibleRoster ? { eligibleCounts:Object.fromEntries(Object.entries(eligibleRoster).map(([id,ids])=>[id,ids.length])), rosterLockedAt: now } : {}),
      startedAt: session.startedAt || now,
      pausedAt: null,
      totalPausedMs: Number(session.totalPausedMs || 0)
    });
    tx.set(runtimeRef, { status: "RUNNING", updatedAt: now }, { merge: true });
  });

  return { ok: true, sessionId, status: "RUNNING" };
});

exports.pauseSession = onCall(async request => {
  requireOrganizer(request);
  const runtimeRef = db.collection("runtime").doc("active");
  let sessionId = "";

  await db.runTransaction(async tx => {
    const runtimeSnap = await tx.get(runtimeRef);
    if (!runtimeSnap.exists || !runtimeSnap.data().sessionId) {
      throw new HttpsError("failed-precondition", "Aucune partie active.");
    }
    sessionId = runtimeSnap.data().sessionId;
    const sessionRef = db.collection("sessions").doc(sessionId);
    const sessionSnap = await tx.get(sessionRef);
    if (!sessionSnap.exists || sessionSnap.data().status !== "RUNNING") {
      throw new HttpsError("failed-precondition", "Seule une partie en cours peut être mise en pause.");
    }
    const now = Timestamp.now();
    tx.update(sessionRef, { status: "PAUSED", pausedAt: now });
    tx.set(runtimeRef, { status: "PAUSED", updatedAt: now }, { merge: true });
  });

  return { ok: true, sessionId, status: "PAUSED" };
});

exports.resumeSession = onCall(async request => {
  requireOrganizer(request);
  const runtimeRef = db.collection("runtime").doc("active");
  let sessionId = "";

  await db.runTransaction(async tx => {
    const runtimeSnap = await tx.get(runtimeRef);
    if (!runtimeSnap.exists || !runtimeSnap.data().sessionId) {
      throw new HttpsError("failed-precondition", "Aucune partie active.");
    }
    sessionId = runtimeSnap.data().sessionId;
    const sessionRef = db.collection("sessions").doc(sessionId);
    const sessionSnap = await tx.get(sessionRef);
    if (!sessionSnap.exists || sessionSnap.data().status !== "PAUSED") {
      throw new HttpsError("failed-precondition", "La partie n'est pas en pause.");
    }

    const session = sessionSnap.data();
    const now = Timestamp.now();
    const extraPauseMs = session.pausedAt
      ? Math.max(0, now.toMillis() - timestampMs(session.pausedAt))
      : 0;

    tx.update(sessionRef, {
      status: "RUNNING",
      pausedAt: null,
      totalPausedMs: Number(session.totalPausedMs || 0) + extraPauseMs
    });
    tx.set(runtimeRef, { status: "RUNNING", updatedAt: now }, { merge: true });
  });

  const fullCellPending = await departures.afterResume(sessionId);
  return { ok: true, sessionId, status: "RUNNING", fullCellPending };
});

exports.stopSession = onCall(async request => {
  requireOrganizer(request);
  const runtimeRef = db.collection("runtime").doc("active");
  let sessionId = "";

  await db.runTransaction(async tx => {
    const runtimeSnap = await tx.get(runtimeRef);
    if (!runtimeSnap.exists || !runtimeSnap.data().sessionId) {
      throw new HttpsError("failed-precondition", "Aucune partie active.");
    }

    sessionId = runtimeSnap.data().sessionId;
    const sessionRef = db.collection("sessions").doc(sessionId);
    const sessionSnap = await tx.get(sessionRef);
    if (!sessionSnap.exists) {
      throw new HttpsError("not-found", "Session introuvable.");
    }

    const session = sessionSnap.data();
    if (session.status === "FINISHED") return;

    const now = Timestamp.now();
    let totalPausedMs = Number(session.totalPausedMs || 0);
    if (session.status === "PAUSED" && session.pausedAt) {
      totalPausedMs += Math.max(0, now.toMillis() - timestampMs(session.pausedAt));
    }

    tx.update(sessionRef, {
      status: "FINISHED",
      pausedAt: null,
      totalPausedMs,
      endedAt: now
    });
    tx.set(runtimeRef, { status: "FINISHED", updatedAt: now }, { merge: true });
  });

  const sessionRef = db.collection("sessions").doc(sessionId);
  const scoresSnap = await sessionRef.collection("scores").get();
  const finalScores = {};
  scoresSnap.forEach(doc => {
    finalScores[doc.id] = Number(doc.data().score || 0);
  });
  await sessionRef.set({ finalScores }, { merge: true });

  return { ok: true, sessionId, status: "FINISHED", finalScores };
});

exports.claimAgent = onCall(async request => {
  await refreshMissionConfig();
  requireAuth(request);

  const token =
    normalizeToken(
      request.data &&
      request.data.token
    );

  if (!token) {
    throw new HttpsError(
      "invalid-argument",
      "Token agent manquant."
    );
  }

  const runtimeSnap =
    await db
      .collection("runtime")
      .doc("active")
      .get();

  if (
    !runtimeSnap.exists ||
    !runtimeSnap.data().sessionId
  ) {
    throw new HttpsError(
      "failed-precondition",
      "Aucune partie active."
    );
  }

  const sessionId =
    runtimeSnap.data().sessionId;

  const sessionRef =
    db.collection("sessions")
      .doc(sessionId);

  const sessionSnap =
    await sessionRef.get();

  if (!sessionSnap.exists) {
    throw new HttpsError(
      "not-found",
      "La session active n'existe plus."
    );
  }

  const session =
    sessionSnap.data() || {};

  const agentQuery =
    await db
      .collection("agents")
      .where("qrToken", "==", token)
      .limit(1)
      .get();

  if (agentQuery.empty) {
    throw new HttpsError(
      "not-found",
      "Carte agent inconnue."
    );
  }

  const agentDoc =
    agentQuery.docs[0];

  const agent =
    agentDoc.data() || {};

  if (agent.enabled === false) {
    throw new HttpsError(
      "failed-precondition",
      "Cette carte agent est désactivée."
    );
  }

  const agencyId =
    clean(
      agent.agencyId ||
      agent.agency_id ||
      agent.agency
    ).toUpperCase();

  if (!AGENCY_ORDER.includes(agencyId)) {
    throw new HttpsError(
      "failed-precondition",
      "Agence inconnue pour cette carte."
    );
  }

  const playersRef =
    sessionRef.collection("players");

  const playerRef =
    playersRef.doc(agentDoc.id);

  let player = null;
  let playerId = agentDoc.id;
  let dynamicallyAssigned = false;


  // ========================================================
  // CAS 1
  // La carte possède déjà une place dans cette session.
  // ========================================================

  const directSnap =
    await playerRef.get();

  if (registration.hasExplicitMode(session)) {
    player = await registration.claimPreparedParticipant({
      db, sessionId, playerId, uid: request.auth.uid, token, Timestamp, HttpsError,
      normalizePlayerMissions, canonicalAgentCode, prepareGameplay: checkmateLetters.prepareAdmission
    });
  } else if (directSnap.exists) {

    await db.runTransaction(
      async tx => {

        const snap =
          await tx.get(playerRef);

        if (!snap.exists) {
          throw new HttpsError(
            "aborted",
            "La place de cet agent vient de changer. Rescannez la carte."
          );
        }

        const data =
          snap.data();

        if (
          data.uid &&
          data.uid !== request.auth.uid
        ) {
          throw new HttpsError(
            "already-exists",
            "Cette carte a déjà été activée sur un autre terminal."
          );
        }

        const normalized =
          normalizePlayerMissions(data);

        const patch = {
          uid:
            request.auth.uid,

          claimedAt:
            data.claimedAt ||
            Timestamp.now(),

          missions:
            normalized.missions,

          completedMissionIds:
            normalized.completedMissionIds,

          activeMissionIds:
            normalized.activeMissionIds
        };

        tx.update(
          playerRef,
          patch
        );

        player = {
          ...data,
          ...patch
        };
      }
    );

  } else {

    // ======================================================
    // CAS 2
    // Cette carte n'était pas présélectionnée.
    //
    // Elle prend une place encore libre de la même agence.
    // Le parcours, l'intel et les objectifs restent attachés
    // à la place afin de préserver l'équilibrage.
    // ======================================================

    const quota =
      Number(
        session.distribution &&
        session.distribution[agencyId] ||
        0
      );

    if (quota <= 0) {
      throw new HttpsError(
        "failed-precondition",
        `Aucune place n'est prévue pour l'agence ${agencyId}.`
      );
    }

    const agencyPlayersSnap =
      await playersRef
        .where(
          "agencyId",
          "==",
          agencyId
        )
        .get();

    const freeSlots =
      agencyPlayersSnap.docs
        .filter(doc => {
          const row =
            doc.data() || {};

          return !row.uid;
        })
        .sort((a, b) =>
          String(a.id).localeCompare(
            String(b.id),
            undefined,
            { numeric: true }
          )
        );

    if (!freeSlots.length) {
      throw new HttpsError(
        "resource-exhausted",
        `Toutes les places de l'agence ${agencyId} sont déjà attribuées.`
      );
    }

    let assigned = false;

    for (const slotDoc of freeSlots) {

      if (assigned) break;

      const slotRef =
        slotDoc.ref;

      try {

        await db.runTransaction(
          async tx => {

            const [
              targetSnap,
              slotSnap
            ] =
              await Promise.all([
                tx.get(playerRef),
                tx.get(slotRef)
              ]);

            /*
             * Entre la requête et la transaction,
             * la carte a peut-être déjà été installée.
             */
            if (targetSnap.exists) {

              const existing =
                targetSnap.data();

              if (
                existing.uid &&
                existing.uid !== request.auth.uid
              ) {
                throw new HttpsError(
                  "already-exists",
                  "Cette carte a déjà été activée sur un autre terminal."
                );
              }

              const normalized =
                normalizePlayerMissions(
                  existing
                );

              const patch = {
                uid:
                  request.auth.uid,

                claimedAt:
                  existing.claimedAt ||
                  Timestamp.now(),

                missions:
                  normalized.missions,

                completedMissionIds:
                  normalized.completedMissionIds,

                activeMissionIds:
                  normalized.activeMissionIds
              };

              tx.update(
                playerRef,
                patch
              );

              player = {
                ...existing,
                ...patch
              };

              assigned = true;
              return;
            }

            /*
             * Quelqu'un a peut-être pris cette place
             * quelques millisecondes avant nous.
             */
            if (
              !slotSnap.exists ||
              slotSnap.data().uid
            ) {
              throw new Error(
                "SPY_SLOT_TAKEN"
              );
            }

            const slot =
              slotSnap.data();

            const now =
              Timestamp.now();

            /*
             * On remplace uniquement l'identité physique
             * de la carte.
             *
             * Tout ce qui appartient à la place
             * (route aléatoire, intel, objectifs, etc.)
             * est conservé.
             */
            const migrated = {
              ...slot,

              agentKey:
                agentDoc.id,

              agencyId,

              agentCode:
                canonicalAgentCode(
                  agencyId,
                  agent.agentCode ||
                  agent.agent_code ||
                  agentDoc.id
                ),

              qrToken:
                agent.qrToken ||
                token,

              uid:
                request.auth.uid,

              claimedAt:
                now,

              rosterAssignedByScan:
                true,

              rosterSlotId:
                slotRef.id,

              rosterAssignedAt:
                now
            };

            const normalized =
              normalizePlayerMissions(
                migrated
              );

            migrated.missions =
              normalized.missions;

            migrated.completedMissionIds =
              normalized.completedMissionIds;

            migrated.activeMissionIds =
              normalized.activeMissionIds;

            tx.set(
              playerRef,
              migrated
            );

            tx.delete(
              slotRef
            );

            player =
              migrated;

            dynamicallyAssigned =
              true;

            assigned =
              true;
          }
        );

      } catch (error) {

        if (
          error &&
          error.message ===
            "SPY_SLOT_TAKEN"
        ) {
          continue;
        }

        throw error;
      }
    }

    if (!assigned || !player) {
      throw new HttpsError(
        "resource-exhausted",
        `Toutes les places de l'agence ${agencyId} viennent d'être attribuées. Rescannez votre carte si nécessaire.`
      );
    }
  }


  // Explicit registration/reopening never starts or rewrites a mission timer.
  if (!registration.hasExplicitMode(session)) {
    await ensurePersonalTimedMissionStarted(sessionId, playerId);
  }

  const freshPlayerSnap =
    await playerRef.get();

  if (freshPlayerSnap.exists) {
    player =
      freshPlayerSnap.data();
  }

  if (dynamicallyAssigned) {
    await logEvent(
      sessionId,
      {
        type:
          "DYNAMIC_ROSTER_CLAIM",

        playerId,

        agencyId,

        agentCode:
          player.agentCode
      }
    );
  }

  const appConfigSnap =
    await db
      .collection("config")
      .doc("app")
      .get();

  const appConfig =
    publicAppConfig(
      appConfigSnap.exists
        ? appConfigSnap.data()
        : {}
    );

  return {
    ok: true,

    sessionId,

    playerId,

    player,

    missionMeta:
      publicMissionMeta(),

    appConfig
  };
});

exports.releaseMyAgent = onCall(async request => {
  requireAuth(request);
  await departures.guard(request);
  const sessionId = clean(request.data && request.data.sessionId);
  const playerId = clean(request.data && request.data.playerId);
  if (!sessionId || !playerId) {
    throw new HttpsError("invalid-argument", "Session ou agent manquant.");
  }

  const ref = db.collection("sessions").doc(sessionId).collection("players").doc(playerId);
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError("not-found", "Agent introuvable.");
    if (snap.data().uid !== request.auth.uid) {
      throw new HttpsError("permission-denied", "Ce terminal ne possède pas cette carte.");
    }
    tx.update(ref, { uid: null, claimedAt: null });
  });
  return { ok: true };
});

exports.acceptMission = onCall(async request => {
  await refreshMissionConfig();
  requireAuth(request);
  await departures.guard(request);

  // BUILD 0.8 — filtre le parcours personnel sans toucher aux missions collectives.
  const missionId08 = normalizeMission08_(request.data && request.data.missionId);
  const token08 = normalizeToken(request.data && request.data.token);
  await assertMissionRoute08_(request, token08, missionId08);
  const sessionId = clean(request.data && request.data.sessionId);
  const playerId = clean(request.data && request.data.playerId);
  if (!sessionId || !playerId) {
    throw new HttpsError("invalid-argument", "Session ou agent manquant.");
  }
  await getActiveSession(sessionId, true);
  const { player } = await getOwnedPlayer(sessionId, playerId, request.auth.uid);
  const normalized = normalizePlayerMissions(player);
  return {
    ok: true,
    automatic: true,
    activeMissionId: normalized.activeMissionIds[0] || "",
    message: "Les missions sont maintenant attribuées automatiquement par le terminal."
  };
});

exports.abandonMission = onCall(async request => {
  await refreshMissionConfig();
  requireAuth(request);
  await departures.guard(request);
  const sessionId = clean(request.data && request.data.sessionId);
  const playerId = clean(request.data && request.data.playerId);
  const missionId = clean(request.data && request.data.missionId).toUpperCase();

  if (!sessionId || !playerId || !missionId) {
    throw new HttpsError("invalid-argument", "Mission incomplète.");
  }
  if (missionId === "M01") {
    throw new HttpsError("failed-precondition", "Family Reunion est la mission d'entrée obligatoire et ne peut pas être abandonnée.");
  }
  if (!PERSONAL_MISSION_IDS.includes(missionId)) {
    throw new HttpsError("invalid-argument", "Seules les missions personnelles peuvent être abandonnées.");
  }

  await getActiveSession(sessionId, true);
  const playerRef = db.collection("sessions").doc(sessionId).collection("players").doc(playerId);
  let nextMissionId = "";
  let agencyId = "";
  let agentCode = "";

  await db.runTransaction(async tx => {
    const snap = await tx.get(playerRef);
    if (!snap.exists) throw new HttpsError("not-found", "Agent introuvable.");
    const player = snap.data();
    if (player.uid !== request.auth.uid) {
      throw new HttpsError("permission-denied", "Ce terminal ne correspond pas à cet agent.");
    }

    const normalized = normalizePlayerMissions(player);
    const state = normalized.missions[missionId];
    if (!state || state.status !== "ACTIVE") {
      throw new HttpsError("failed-precondition", "Cette mission n'est pas votre mission personnelle en cours.");
    }

    const now = Timestamp.now();
    const next = withPersonalMissionExit(
      { ...player, ...normalized },
      missionId,
      "ABANDONED",
      { abandonedAt: now }
    );

    nextMissionId = next.activeMissionIds[0] || "";
    agencyId = player.agencyId;
    agentCode = player.agentCode;
    tx.update(playerRef, {
      missions: next.missions,
      completedMissionIds: next.completedMissionIds,
      activeMissionIds: next.activeMissionIds
    });
  });

  await logEvent(sessionId, {
    type: "MISSION_ABANDONED",
    missionId,
    playerId,
    agencyId,
    agentCode,
    nextMissionId
  });

  await ensurePersonalTimedMissionStarted(sessionId, playerId);

  return {
    ok: true,
    status: "ABANDONED",
    missionId,
    nextMissionId,
    message: nextMissionId
      ? "Mission abandonnée. Un nouvel ordre vient d'être transmis."
      : "Mission abandonnée. Votre dossier personnel est maintenant clos."
  };
});

exports.submitFamilyContact = onCall(async request => {
  await refreshMissionConfig();
  requireAuth(request);
  await departures.guard(request);
  const sessionId = clean(request.data && request.data.sessionId);
  const playerId = clean(request.data && request.data.playerId);
  const targetCode = clean(request.data && request.data.targetCode).toUpperCase();
  if (!sessionId || !playerId || !targetCode) {
    throw new HttpsError("invalid-argument", "Contact incomplet.");
  }

  const { session: contactSession } = await getActiveSession(sessionId, true);
  if (Object.hasOwn(contactSession, "participationMode")) {
    await getOwnedPlayer(sessionId, playerId, request.auth.uid);
    let reconciliationPending = false;
    try { await syncContactDepartureDependencies(sessionId); }
    catch (_) { reconciliationPending = true; }
    const target = await findSessionPlayerByCode(db.collection("sessions").doc(sessionId), targetCode);
    if (!target) throw new HttpsError("not-found", "Ce matricule n'existe pas dans cette partie.");
    const result = await contactMissionAwards.family({ sessionId, playerId, actorUid: request.auth.uid, targetPlayerId: target.id });
    return finishContactResult(result, sessionId, "M01", playerId, reconciliationPending);
  }
  await syncContactDepartureDependencies(sessionId);
  const sessionRef = db.collection("sessions").doc(sessionId);
  const targetDoc = await findSessionPlayerByCode(sessionRef, targetCode);
  if (!targetDoc) {
    throw new HttpsError("not-found", "Ce code d'agent n'existe pas dans cette partie.");
  }

  const sourceRef = sessionRef.collection("players").doc(playerId);
  const targetRef = targetDoc.ref;
  const targetPlayerId = targetDoc.id;
  if (targetPlayerId === playerId) {
    throw new HttpsError("invalid-argument", "Vous ne pouvez pas vous authentifier vous-même.");
  }

  const pairIds = [playerId, targetPlayerId].sort();
  const contactRef = sessionRef.collection("contacts").doc(`M01__${pairIds.join("__")}`);
  let result = null;
  let agencyId = "";

  await db.runTransaction(async tx => {
    const [sourceSnap, targetSnap, contactSnap] = await Promise.all([
      tx.get(sourceRef),
      tx.get(targetRef),
      tx.get(contactRef)
    ]);

    if (!sourceSnap.exists || !targetSnap.exists) {
      throw new HttpsError("not-found", "Agent introuvable.");
    }

    const source = sourceSnap.data();
    departureSupport.assertActiveIfInitialized(source, HttpsError);
    const target = targetSnap.data();
    departureSupport.assertActiveIfInitialized(target, HttpsError);
    if (source.uid !== request.auth.uid) {
      throw new HttpsError("permission-denied", "Ce terminal ne correspond pas à cet agent.");
    }
    if (source.agencyId !== target.agencyId) {
      throw new HttpsError(
        "failed-precondition",
        "Cet agent n'appartient pas à votre agence. Family Reunion exige un collègue de votre propre service."
      );
    }

    agencyId = source.agencyId;
    const familyContext = await contactDependencies.familyContext(tx, sessionRef, playerId, targetPlayerId, request.auth.uid);

    if (!contactSnap.exists) {
      const now = Timestamp.now();
      tx.set(contactRef, {
        sourceMission: "M01",
        status: "PENDING",
        participantIds: pairIds,
        requestedByPlayerId: playerId,
        targetPlayerId,
        agencyId: source.agencyId,
        fromUid: source.uid || null,
        toUid: target.uid || null,
        playerCodes: {
          [playerId]: source.agentCode,
          [targetPlayerId]: target.agentCode
        },
        createdAt: now,
        confirmedAt: null
      });

      tx.set(targetRef.collection("notifications").doc(contactRef.id), {
        type: "M01_REQUEST",
        status: "PENDING",
        contactId: contactRef.id,
        fromPlayerId: playerId,
        fromCode: source.agentCode,
        message: `Agent ${source.agentCode} attend votre authentification réciproque.`,
        createdAt: now
      });

      result = {
        status: "PENDING",
        message: `Demande enregistrée. L'Agent ${target.agentCode} doit maintenant entrer votre code ${source.agentCode} sur son terminal.`
      };
      return;
    }

    const contact = contactSnap.data();
    contactDependencies.assertPendingOrConfirmed(contact);
    if (contact.status === "CONFIRMED") {
      result = { status: "CONFIRMED", message: "Ce contact est déjà authentifié." };
      return;
    }

    if (contact.requestedByPlayerId === playerId) {
      result = {
        status: "PENDING",
        message: `Votre demande est déjà enregistrée. L'Agent ${target.agentCode} doit entrer votre code ${source.agentCode} pour confirmer.`
      };
      return;
    }

    const scoreRef = sessionRef.collection("scores").doc(source.agencyId);
    const scoreSnap = await tx.get(scoreRef);
    const score = scoreSnap.exists ? scoreSnap.data() : {};
    const now = Timestamp.now();

    const sourceNorm = normalizePlayerMissions(source);
    const targetNorm = normalizePlayerMissions(target);

    function updateFamily(player, normalized, otherCode, goal) {
      const required = goal ? goal.required : MISSION.M01.requiredContacts;
      const old = normalized.missions.M01 || {};
      const contacts = unique([...(old.contacts || []), otherCode]);
      const wasComplete = old.status === "COMPLETE";
      const completesNow = !wasComplete && contacts.length >= required;
      const missionState = {
        ...old,
        contacts,
        requiredContacts: required,
        ...(goal ? { effectiveRequiredContacts: required, contactAvailability: "READY" } : {}),
        progressValue: `${Math.min(contacts.length, required)}/${required}`,
        status: wasComplete || completesNow ? "COMPLETE" : "ACTIVE",
        completedAt: wasComplete ? old.completedAt || null : completesNow ? now : null
      };

      let next = {
        ...player,
        ...normalized,
        missions: { ...normalized.missions, M01: missionState }
      };

      if (completesNow) {
        next = {
          ...next,
          ...withMissionCompletion(next, "M01", missionState)
        };
      }

      return { next, completesNow };
    }

    const sourceUpdate = updateFamily(source, sourceNorm, target.agentCode, familyContext?.source);
    const targetUpdate = updateFamily(target, targetNorm, source.agentCode, familyContext?.target);
    const sourceAward = sourceUpdate.completesNow ? MISSION.M01.pointsAgent : 0;
    const targetAward = targetUpdate.completesNow ? MISSION.M01.pointsAgent : 0;
    const totalAward = sourceAward + targetAward;

    tx.update(sourceRef, {
      missions: sourceUpdate.next.missions,
      completedMissionIds: sourceUpdate.next.completedMissionIds,
      activeMissionIds: sourceUpdate.next.activeMissionIds,
      score: Number(source.score || 0) + sourceAward
    });

    tx.update(targetRef, {
      missions: targetUpdate.next.missions,
      completedMissionIds: targetUpdate.next.completedMissionIds,
      activeMissionIds: targetUpdate.next.activeMissionIds,
      score: Number(target.score || 0) + targetAward
    });

    tx.update(contactRef, {
      status: "CONFIRMED",
      confirmedAt: now,
      fromUid: contact.fromUid || target.uid || null,
      toUid: source.uid || contact.toUid || null
    });

    tx.set(sourceRef.collection("notifications").doc(contactRef.id), {
      status: "CONFIRMED",
      confirmedAt: now
    }, { merge: true });

    if (totalAward > 0) {
      tx.set(
        scoreRef,
        {
          agencyId: source.agencyId,
          score: Number(score.score || 0) + totalAward,
          personalPoints: Number(score.personalPoints || 0) + totalAward,
          agencyBonus: Number(score.agencyBonus || 0),
          updatedAt: now
        },
        { merge: true }
      );
    }

    result = {
      status: "CONFIRMED",
      message: `Contact confirmé avec l'Agent ${target.agentCode}.`,
      sourceCompleted: sourceUpdate.completesNow,
      targetCompleted: targetUpdate.completesNow,
      sourceAgentCode: source.agentCode,
      targetAgentCode: target.agentCode
    };
  });

  await logEvent(sessionId, {
    type: result.status === "CONFIRMED" ? "CONTACT_CONFIRMED" : "CONTACT_REQUEST",
    missionId: "M01",
    playerId,
    targetPlayerId,
    agencyId
  });

  if (result.status === "CONFIRMED") {
    if (result.sourceCompleted) {
      await logEvent(sessionId, {
        type: "MISSION_COMPLETE", missionId: "M01", playerId, agencyId,
        agentCode: result.sourceAgentCode, pointsAgent: Number(MISSION.M01.pointsAgent || 0)
      });
    }
    if (result.targetCompleted) {
      await logEvent(sessionId, {
        type: "MISSION_COMPLETE", missionId: "M01", playerId: targetPlayerId, agencyId,
        agentCode: result.targetAgentCode, pointsAgent: Number(MISSION.M01.pointsAgent || 0)
      });
    }
    await syncFullCellForAgency(sessionId, agencyId);
    if (result.sourceCompleted) await ensurePersonalTimedMissionStarted(sessionId, playerId);
    if (result.targetCompleted) await ensurePersonalTimedMissionStarted(sessionId, targetPlayerId);
  }

  return { ok: true, ...result };
});

exports.requestForeignContact = onCall(async request => {
  await refreshMissionConfig();
  requireAuth(request);
  await departures.guard(request);
  const sessionId = clean(request.data && request.data.sessionId);
  const playerId = clean(request.data && request.data.playerId);
  const targetCode = clean(request.data && request.data.targetCode).toUpperCase();
  if (!sessionId || !playerId || !targetCode) {
    throw new HttpsError("invalid-argument", "Contact incomplet.");
  }

  const { session: contactSession } = await getActiveSession(sessionId, true);
  if (Object.hasOwn(contactSession, "participationMode")) {
    await getOwnedPlayer(sessionId, playerId, request.auth.uid);
    let reconciliationPending = false;
    try { await syncContactDepartureDependencies(sessionId); }
    catch (_) { reconciliationPending = true; }
    const target = await findSessionPlayerByCode(db.collection("sessions").doc(sessionId), targetCode);
    if (!target) throw new HttpsError("not-found", "Ce matricule n'existe pas dans cette partie.");
    const result = await contactMissionAwards.requestForeign({ sessionId, playerId, actorUid: request.auth.uid, targetPlayerId: target.id });
    return finishContactResult(result, sessionId, "M07", playerId, reconciliationPending);
  }
  await syncContactDepartureDependencies(sessionId);
  const sessionRef = db.collection("sessions").doc(sessionId);
  const targetDoc = await findSessionPlayerByCode(sessionRef, targetCode);
  if (!targetDoc) {
    throw new HttpsError("not-found", "Ce matricule ne correspond à aucun agent actif.");
  }

  const sourceRef = sessionRef.collection("players").doc(playerId);
  const targetRef = targetDoc.ref;
  const targetPlayerId = targetDoc.id;
  if (targetPlayerId === playerId) {
    throw new HttpsError("invalid-argument", "Vous ne pouvez pas vous authentifier vous-même.");
  }

  const pairIds = [playerId, targetPlayerId].sort();
  const contactRef = sessionRef.collection("contacts").doc(`M07__${pairIds.join("__")}`);
  let result = null;

  await db.runTransaction(async tx => {
    const [sourceSnap, targetSnap, contactSnap] = await Promise.all([
      tx.get(sourceRef),
      tx.get(targetRef),
      tx.get(contactRef)
    ]);

    if (!sourceSnap.exists || !targetSnap.exists) {
      throw new HttpsError("not-found", "Agent introuvable.");
    }

    const source = sourceSnap.data();
    departureSupport.assertActiveIfInitialized(source, HttpsError);
    const target = targetSnap.data();
    departureSupport.assertActiveIfInitialized(target, HttpsError);
    if (source.uid !== request.auth.uid) {
      throw new HttpsError("permission-denied", "Ce terminal ne correspond pas à cet agent.");
    }

    const sourceState = normalizePlayerMissions(source).missions.M07;
    if (!sourceState || sourceState.status !== "ACTIVE") {
      throw new HttpsError("failed-precondition", "Foreign Contact n'est pas votre mission personnelle en cours.");
    }

    if (source.agencyId === target.agencyId) {
      throw new HttpsError(
        "failed-precondition",
        "Cet agent appartient à votre propre agence. Foreign Contact exige un agent étranger."
      );
    }

    const requiredAgency =
      clean(
        source.foreignContactTargetAgencyId
      ).toUpperCase();

    if (
      requiredAgency &&
      clean(target.agencyId).toUpperCase() !==
        requiredAgency
    ) {
      throw new HttpsError(
        "failed-precondition",
        `Ce contact n'appartient pas à l'agence ${requiredAgency}. Continuez votre enquête.`
      );
    }

    if (contactSnap.exists) {
      const contact = contactSnap.data();
      contactDependencies.assertPendingOrConfirmed(contact);
      if (contact.status === "CONFIRMED") {
        result = { status: "CONFIRMED", otherCode: target.agentCode, message: "Ce contact étranger est déjà authentifié." };
        return;
      }
      result = {
        status: "PENDING",
        message: contact.requestedByPlayerId === playerId
          ? `Demande déjà envoyée. L'Agent ${target.agentCode} doit la confirmer sur son terminal.`
          : `L'Agent ${target.agentCode} vous a déjà envoyé une demande. Consultez l'alerte sur votre terminal.`
      };
      return;
    }

    const now = Timestamp.now();
    tx.set(contactRef, {
      sourceMission: "M07",
      status: "PENDING",
      participantIds: pairIds,
      requestedByPlayerId: playerId,
      targetPlayerId,
      fromUid: source.uid || null,
      toUid: target.uid || null,
      agencies: [source.agencyId, target.agencyId],
      playerCodes: {
        [playerId]: source.agentCode,
        [targetPlayerId]: target.agentCode
      },
      createdAt: now,
      confirmedAt: null
    });

    tx.set(targetRef.collection("notifications").doc(contactRef.id), {
      type: "M07_REQUEST",
      status: "PENDING",
      contactId: contactRef.id,
      fromPlayerId: playerId,
      fromCode: source.agentCode,
      fromAgency: source.agencyId,
      message: `Agent ${source.agentCode} (${source.agencyId}) demande une authentification Foreign Contact.`,
      createdAt: now
    });

    result = {
      status: "PENDING",
      message: `Demande envoyée à l'Agent ${target.agentCode} (${target.agencyId}). Il doit confirmer le contact sur son terminal.`
    };
  });

  if (result.status === "CONFIRMED") {
    await completePersonalMission(sessionId, playerId, "M07", {
      progressValue: "1/1",
      lastInput: result.otherCode
    });
  }

  await logEvent(sessionId, {
    type: "FOREIGN_CONTACT_REQUEST",
    missionId: "M07",
    playerId,
    targetPlayerId
  });

  return { ok: true, ...result };
});

exports.confirmForeignContact = onCall(async request => {
  await refreshMissionConfig();
  requireAuth(request);
  await departures.guard(request);
  const sessionId = clean(request.data && request.data.sessionId);
  const playerId = clean(request.data && request.data.playerId);
  const contactId = clean(request.data && request.data.contactId);
  if (!sessionId || !playerId || !contactId) {
    throw new HttpsError("invalid-argument", "Confirmation incomplète.");
  }

  const { session: contactSession } = await getActiveSession(sessionId, true);
  if (Object.hasOwn(contactSession, "participationMode")) {
    const result = await contactMissionAwards.confirmForeign({ sessionId, playerId, actorUid: request.auth.uid, contactId });
    return finishContactResult(result, sessionId, "M07", playerId);
  }
  const sessionRef = db.collection("sessions").doc(sessionId);
  const contactRef = sessionRef.collection("contacts").doc(contactId);
  let contactData = null;
  let eligiblePlayerIds = null;

  await db.runTransaction(async tx => {
    const contactSnap = await tx.get(contactRef);
    if (!contactSnap.exists) {
      throw new HttpsError("not-found", "Cette demande n'existe plus.");
    }
    const contact = contactSnap.data();
    eligiblePlayerIds = await contactDependencies.foreignConfirmation(tx, sessionRef, contact, playerId, request.auth.uid);
    if (contact.sourceMission !== "M07") {
      throw new HttpsError("invalid-argument", "Cette demande n'est pas un Foreign Contact.");
    }
    if (!(contact.participantIds || []).includes(playerId)) {
      throw new HttpsError("permission-denied", "Cette demande ne vous est pas destinée.");
    }
    if (contact.requestedByPlayerId === playerId) {
      throw new HttpsError("failed-precondition", "La confirmation doit être effectuée par l'autre agent.");
    }

    const playerRef = sessionRef.collection("players").doc(playerId);
    const playerSnap = await tx.get(playerRef);
    if (!playerSnap.exists || playerSnap.data().uid !== request.auth.uid) {
      throw new HttpsError("permission-denied", "Ce terminal ne correspond pas à cet agent.");
    }

    if (contact.status !== "CONFIRMED") {
      const now = Timestamp.now();
      tx.update(contactRef, {
        status: "CONFIRMED",
        confirmedAt: now,
        toUid: request.auth.uid
      });
      tx.set(playerRef.collection("notifications").doc(contactId), {
        status: "CONFIRMED",
        confirmedAt: now
      }, { merge: true });
    }

    contactData = contact;
  });

  const participantIds = contactData.participantIds || [];
  for (const id of (eligiblePlayerIds ?? participantIds)) {
    const otherId = participantIds.find(x => x !== id);
    const otherCode = contactData.playerCodes && otherId ? contactData.playerCodes[otherId] : "";
    try {
      await completePersonalMission(sessionId, id, "M07", {
        progressValue: "1/1",
        lastInput: otherCode
      });
    } catch (error) {
      if (!(error instanceof HttpsError) || error.code !== "failed-precondition") {
        console.error("M07 completion", error);
      }
    }
  }

  await logEvent(sessionId, {
    type: "FOREIGN_CONTACT_CONFIRMED",
    missionId: "M07",
    playerId,
    contactId
  });

  return { ok: true, status: "CONFIRMED", message: "Contact étranger authentifié." };
});

async function stageVisitAnswer(sessionId, playerId, missionId, locationId) {
  const playerRef = db.collection("sessions").doc(sessionId).collection("players").doc(playerId);
  let staged = false;

  await db.runTransaction(async tx => {
    const snap = await tx.get(playerRef);
    if (!snap.exists) return;
    const player = snap.data();
    const normalized = normalizePlayerMissions(player);
    const state = normalized.missions[missionId];
    if (!state || state.status !== "ACTIVE") return;

    const missions = {
      ...normalized.missions,
      [missionId]: {
        ...state,
        progressValue: "1/2",
        lastLocation: locationId,
        attempts: Number(state.attempts || 0)
      }
    };

    tx.update(playerRef, { missions });
    staged = true;
  });

  return staged;
}

async function processSequenceScan(sessionId, playerId, locationId, actor = {}) {
  const result = await safeRouteAward.scan({ sessionId, playerId, locationId, actorUid: actor.uid });
  if (result.handled) return finishSafeRouteOutcome(result, sessionId, playerId);
  const mission = MISSION.M05;
  const playerRef = db.collection("sessions").doc(sessionId).collection("players").doc(playerId);
  const playerSnap = await playerRef.get();
  if (!playerSnap.exists) return null;
  const player = playerSnap.data();
  const state = normalizePlayerMissions(player).missions.M05;
  if (!state || state.status !== "ACTIVE" || !mission.route.includes(locationId)) return null;

  const currentIndex = Math.max(0, Number(state.progressIndex || 0));
  const expected = mission.route[currentIndex];
  if (locationId !== expected) {
    return {
      handled: true,
      complete: false,
      wrongOrder: true,
      currentIndex,
      expected
    };
  }

  const nextIndex = currentIndex + 1;
  if (nextIndex >= mission.route.length) {
    await completePersonalMission(sessionId, playerId, "M05", {
      progressValue: `${mission.route.length}/${mission.route.length}`,
      progressIndex: mission.route.length,
      lastLocation: locationId
    });
    return { handled: true, complete: true, currentIndex: nextIndex };
  }

  await db.runTransaction(async tx => {
    const snap = await tx.get(playerRef);
    if (!snap.exists) return;
    const latest = snap.data();
    const normalized = normalizePlayerMissions(latest);
    const latestState = normalized.missions.M05;
    if (!latestState || latestState.status !== "ACTIVE") return;
    tx.update(playerRef, {
      missions: {
        ...normalized.missions,
        M05: {
          ...latestState,
          progressIndex: nextIndex,
          progressValue: `${nextIndex}/${mission.route.length}`,
          lastLocation: locationId,
          attempts: Number(latestState.attempts || 0) + 1
        }
      }
    });
  });

  return {
    handled: true,
    complete: false,
    currentIndex: nextIndex,
    nextLocation: mission.route[nextIndex]
  };
}

async function processQrRaceScan(sessionId, playerId, locationId, expectedMissionId = "", actor = {}) {
  const resolved = await courseExpressAward.scan({ sessionId, playerId, locationId,
    expectedMissionId: expectedMissionId || "M13", actorUid: actor.uid });
  if (resolved.handled) return finishCourseExpressOutcome(resolved, sessionId, playerId);
  const sessionRef = db.collection("sessions").doc(sessionId);
  const playerRef = sessionRef.collection("players").doc(playerId);
  let result = null;

  await ensurePersonalTimedMissionStarted(sessionId, playerId);

  await db.runTransaction(async tx => {
    const [sessionSnap, playerSnap] = await Promise.all([tx.get(sessionRef), tx.get(playerRef)]);
    if (!sessionSnap.exists || !playerSnap.exists) return;
    const session = sessionSnap.data();
    const player = playerSnap.data();
    const normalized = normalizePlayerMissions(player);
    const missionId = normalized.activeMissionIds[0] || "";
    if (expectedMissionId && missionId !== expectedMissionId) {
      throw new HttpsError("failed-precondition", "Votre mission personnelle a changé pendant le scan. Revenez au terminal.");
    }
    const mission = MISSION[missionId];
    const state = normalized.missions[missionId] || {};
    if (!mission || mission.type !== "QR_RACE" || state.status !== "ACTIVE") return;

    const remainingMs = personalTimedRemainingMs(session, state, mission);
    if (remainingMs <= 0 && session.status !== "PAUSED") {
      const now = Timestamp.now();
      const next = withPersonalMissionExit(
        { ...player, ...normalized }, missionId, "FAILED",
        { failedAt: now, failureReason: "COUNTDOWN_EXPIRED" }
      );
      tx.update(playerRef, {
        missions: next.missions,
        completedMissionIds: next.completedMissionIds,
        activeMissionIds: next.activeMissionIds
      });
      result = { handled: true, expired: true, missionId, nextMissionId: next.activeMissionIds[0] || "", remainingMs: 0 };
      return;
    }

    const allowed = Array.isArray(mission.allowedLocations) ? mission.allowedLocations : [];
    if (allowed.length && !allowed.includes(locationId)) {
      result = { handled: true, missionId, rejected: true, reason: "NOT_ALLOWED", remainingMs };
      return;
    }

    const scans = Array.isArray(state.scannedLocations) ? [...state.scannedLocations] : [];
    if (scans.includes(locationId)) {
      result = { handled: true, missionId, duplicate: true, count: scans.length, required: mission.requiredScans, remainingMs };
      return;
    }

    if (mission.ordered === true && allowed.length) {
      const expected = allowed[scans.length] || "";
      if (expected && expected !== locationId) {
        result = { handled: true, missionId, wrongOrder: true, expected, count: scans.length, required: mission.requiredScans, remainingMs };
        return;
      }
    }

    scans.push(locationId);
    const required = Math.max(1, Number(mission.requiredScans || 2));
    if (scans.length >= required) {
      const now = Timestamp.now();
      const completedState = withMissionCompletion(
        { ...player, ...normalized }, missionId,
        { scannedLocations: scans, progressValue: `${required}/${required}`, completedAt: now }
      );
      const scoreRef = sessionRef.collection("scores").doc(player.agencyId);
      const scoreSnap = await tx.get(scoreRef);
      const score = scoreSnap.exists ? scoreSnap.data() : {};
      tx.update(playerRef, {
        missions: completedState.missions,
        completedMissionIds: completedState.completedMissionIds,
        activeMissionIds: completedState.activeMissionIds,
        score: Number(player.score || 0) + Number(mission.pointsAgent || 0)
      });
      tx.set(scoreRef, {
        agencyId: player.agencyId,
        score: Number(score.score || 0) + Number(mission.pointsAgent || 0),
        personalPoints: Number(score.personalPoints || 0) + Number(mission.pointsAgent || 0),
        agencyBonus: Number(score.agencyBonus || 0),
        updatedAt: now
      }, { merge: true });
      result = { handled: true, complete: true, missionId, count: required, required, scans, remainingMs, points: Number(mission.pointsAgent || 0) };
      return;
    }

    tx.update(playerRef, {
      missions: {
        ...normalized.missions,
        [missionId]: {
          ...state,
          scannedLocations: scans,
          progressValue: `${scans.length}/${required}`,
          lastLocation: locationId
        }
      }
    });
    result = { handled: true, complete: false, missionId, count: scans.length, required, scans, remainingMs };
  });

  if (result && result.complete) {
    await logEvent(sessionId, { type: "MISSION_COMPLETE", missionId: result.missionId, playerId, pointsAgent: result.points, mechanic: "QR_RACE" });
    await ensurePersonalTimedMissionStarted(sessionId, playerId);
  } else if (result && result.expired) {
    await logEvent(sessionId, { type: "MISSION_FAILED", missionId: result.missionId, playerId, reason: "COUNTDOWN_EXPIRED" });
    await ensurePersonalTimedMissionStarted(sessionId, playerId);
  } else if (result && result.handled && !result.rejected && !result.duplicate && !result.wrongOrder) {
    await logEvent(sessionId, { type: "QR_RACE_SCAN", missionId: result.missionId, playerId, locationId, progress: `${result.count}/${result.required}` });
  }
  return result;
}


/*
 * ============================================================
 * M04 — EYES ONLY
 *
 * Etape 1 : D03 Poste d'écoute
 * Etape 2 : D10 Bureau des télégrammes
 * Etape 3 : décrypter FALCON et le transmettre
 * ============================================================
 */
async function processEyesOnlyTelegramScan(
  sessionId,
  playerId,
  locationId
) {

  if (
    locationId !== "D03" &&
    locationId !== "D10"
  ) {
    return null;
  }

  const sessionRef =
    db.collection("sessions")
      .doc(sessionId);

  const playerRef =
    sessionRef
      .collection("players")
      .doc(playerId);

  /*
   * ID volontairement fixe :
   * un joueur ne peut recevoir ce télégramme
   * qu'une seule fois.
   */
  const notificationRef =
    playerRef
      .collection("notifications")
      .doc("M04_TELEGRAM");

  let result = null;

  await db.runTransaction(
    async tx => {
      await assertV3Running(tx, sessionRef);
      const playerSnap =
        await tx.get(playerRef);

      if (!playerSnap.exists) {
        return;
      }

      const player =
        playerSnap.data() || {};

      const normalized =
        normalizePlayerMissions(player);

      const state =
        normalized.missions.M04 || {};

      /*
       * Aucun effet si Eyes Only
       * n'est pas la mission personnelle active.
       */
      if (
        state.status !== "ACTIVE"
      ) {
        return;
      }

      const now =
        Timestamp.now();

      // ------------------------------------------------------
      // ETAPE 1 : POSTE D'ECOUTE
      // ------------------------------------------------------

      if (locationId === "D03") {

        /*
         * Si le télégramme a déjà été récupéré,
         * on ne revient pas en arrière.
         */
        if (
          state.telegramReceivedAt ||
          state.eyesOnlyStage === "ANSWER"
        ) {
          result = {
            handled: true,
            stage: "ANSWER",
            alreadyReceived: true
          };
          return;
        }

        tx.update(
          playerRef,
          {
            missions: {
              ...normalized.missions,

              M04: {
                ...state,

                status: "ACTIVE",

                eyesOnlyStage:
                  "FIND_TELEGRAM_OFFICE",

                postListenScannedAt:
                  state.postListenScannedAt ||
                  now,

                lastLocation:
                  "D03",

                progressValue:
                  "1/3"
              }
            }
          }
        );

        result = {
          handled: true,
          stage: "D03"
        };

        return;
      }


      // ------------------------------------------------------
      // ETAPE 2 : BUREAU DES TELEGRAMMES
      // ------------------------------------------------------

      const d03Validated =
        Boolean(
          state.postListenScannedAt
        ) ||
        state.lastLocation ===
          "D03" ||
        state.eyesOnlyStage ===
          "FIND_TELEGRAM_OFFICE" ||
        state.eyesOnlyStage ===
          "ANSWER" ||
        Boolean(
          state.telegramReceivedAt
        );

      /*
       * Impossible de sauter directement à D10.
       */
      if (!d03Validated) {

        result = {
          handled: true,
          stage: "D10",
          wrongOrder: true
        };

        return;
      }

      const telegramText = "Transmission fragmentée : " + Array.from(normalizeAnswer(MISSION.M04.answer || "FALCON")).map(ch => /[A-Z]/.test(ch) ? String(ch.charCodeAt(0)-64).padStart(2,"0") : ch).join(" · ") + ". Clé : A = 01. Décryptez le mot de passe puis transmettez-le dans Eyes Only.";
      const firstTelegram =
        !state.telegramReceivedAt;

      tx.update(
        playerRef,
        {
          secretDocuments: { ...(player.secretDocuments || {}), M04: { title: "Télégramme Eyes Only", text: telegramText, receivedAt: state.telegramReceivedAt || now } },
          missions: {
            ...normalized.missions,

            M04: {
              ...state,

              status: "ACTIVE",

              eyesOnlyStage:
                "ANSWER",

              telegramReceivedAt:
                state.telegramReceivedAt ||
                now,

              lastLocation:
                "D10",

              progressValue:
                "2/3"
            }
          }
        }
      );

      /*
       * Création de la notification uniquement
       * lors du premier passage à D10.
       */
      if (firstTelegram) {

        tx.set(
          notificationRef,
          {
            type:
              "M04_TELEGRAM",

            category:
              "MISSION",

            priority:
              "IMPORTANT",

            title:
              "TÉLÉGRAMME CONFIDENTIEL",

            message:
              telegramText,

            sourceType:
              "MISSION",

            sourceMission:
              "M04",

            missionId:
              "M04",

            read:
              false,

            readAt:
              null,

            createdAt:
              now
          },
          {
            merge: true
          }
        );
      }

      result = {
        handled: true,
        stage: "D10",
        firstTelegram
      };
    }
  );

  return result;
}


exports.scanLocation = onCall(async function scanLocationV3(request) {
  await refreshMissionConfig();
  requireAuth(request);
  await departures.guard(request);
  const sessionId = clean(request.data && request.data.sessionId);
  const playerId = clean(request.data && request.data.playerId);
  const locationId = clean(request.data && request.data.locationId).toUpperCase();
  if (!sessionId || !playerId || !locationId) {
    throw new HttpsError("invalid-argument", "Scan incomplet.");
  }

  await getActiveSession(sessionId, true);
  const { player } = await getOwnedPlayer(sessionId, playerId, request.auth.uid);
  // Proof and selected mission are checked together, before logging or processors.
  const routedScan = await scanRouting.prepare(request);
  const location = routedScan.location;
  const selectedMissionId = routedScan.missionId;
  const routeAllows = id => selectedMissionId === null || selectedMissionId === id;
  if(V3.context.getStore()?.session?.classicV3 && selectedMissionId === "M15") await ensureTriangulationExpiration(sessionId,player.agencyId);

  await logEvent(sessionId, {
    type: "LOCATION_SCAN",
    operationId: clean(request.data.operationId),
    ...(selectedMissionId ? { missionId: selectedMissionId } : {}),
    locationId,
    playerId,
    uid: request.auth.uid,
    agencyId: player.agencyId,
    agentCode: player.agentCode
  });

  const race = routeAllows("M13") ? await processQrRaceScan(sessionId, playerId, locationId, selectedMissionId || "", { uid: request.auth.uid }) : null;
  if (race && race.handled) {
    const raceMission = MISSION[race.missionId];
    const assignedReminder = Array.isArray(race.destinations)
      ? "Destinations restantes : " + race.destinations.filter(row => !(race.scans || []).includes(row.locationId))
          .map(row => `${row.name} — ${row.locationId}`).join(" ; ") + ". L'ordre est libre."
      : "";
    if (race.expired) {
      return { ok: true, location, operation: operationBase(race.missionId, location, {
        screenType: "INFO", tone: "error", classification: "MISSION ÉCHOUÉE",
        stateLabel: "TEMPS ÉCOULÉ",
        message: "Le réseau s'est refermé avant la fin de votre course.",
        instruction: race.nextMissionPending
          ? "Aucun point n'est attribué. Échec enregistré ; contactez l'organisateur si la mission suivante ne démarre pas."
          : "Aucun point n'est attribué. Un nouvel ordre a été transmis."
      }) };
    }
    if (race.rejected) {
      return { ok: true, location, operation: operationBase(race.missionId, location, {
        screenType: "INFO", tone: "pending", classification: "COURSE EN COURS",
        stateLabel: `${race.count || 0}/${race.required || raceMission.requiredScans}`,
        message: "Ce point ne fait pas partie des relais autorisés pour cette course.",
        instruction: assignedReminder || "Trouvez un autre QR de terrain avant la fin du compte à rebours."
      }) };
    }
    if (race.duplicate) {
      return { ok: true, location, operation: operationBase(race.missionId, location, {
        screenType: "INFO", tone: "pending", classification: "COURSE EN COURS",
        stateLabel: `${race.count}/${race.required}`,
        message: "Ce QR a déjà été validé pour cette mission.",
        instruction: assignedReminder || "Vous devez trouver un point différent."
      }) };
    }
    if (race.wrongOrder) {
      return { ok: true, location, operation: operationBase(race.missionId, location, {
        screenType: "INFO", tone: "pending", classification: "COURSE EN COURS",
        stateLabel: `${race.count}/${race.required}`,
        message: "Relais valide, mais pas dans le bon ordre.",
        instruction: `Prochain relais attendu : ${race.expected}.`
      }) };
    }
    return { ok: true, location, operation: operationBase(race.missionId, location, {
      screenType: race.complete ? "SUCCESS" : "INFO",
      tone: "success",
      classification: race.complete ? "MISSION ACCOMPLIE" : "COURSE EN COURS",
      stateLabel: race.complete ? `${race.required}/${race.required} QR VALIDÉS` : `${race.count}/${race.required} QR VALIDÉS`,
      message: race.complete ? "Tous les relais ont été sécurisés avant la fin du chrono." : "QR validé. Continuez immédiatement.",
      instruction: race.complete
        ? (race.historicalCompletion ? "Course Express était déjà accomplie. Aucun gain recalculé."
          : race.alreadyComplete ? "Gain Course Express déjà enregistré. Aucun nouveau versement."
          : `+${race.points} points personnels ajoutés à votre dossier.` +
            (Number.isFinite(race.agencyPoints) ? ` +${Number(race.agencyPoints.toFixed(2))} points agence${V3.context.getStore()?.session?.classicV3 ? " (brut ; ajustement au classement)" : " (prorata appliqué à ce gain)"}.` : "")) +
          (race.nextMissionPending ? " Gain enregistré ; contactez l'organisateur si la mission suivante ne démarre pas." : "")
        : assignedReminder || `${race.required - race.count} QR distinct${race.required - race.count > 1 ? "s" : ""} encore à trouver.`
    }) };
  }

  const triangulation =
    routeAllows("M15") ? await processTriangulationScan(
      sessionId,
      playerId,
      player,
      locationId
    ) : null;

  if (triangulation && triangulation.handled) {
    if(triangulation.expired) return {ok:true,location,operation:operationBase("M15",location,{screenType:"INFO",tone:"error",stateLabel:"DÉLAI EXPIRÉ",message:"Triangulation expirée.",instruction:"Poursuivez la chaîne collective. Seule la régie peut autoriser une nouvelle tentative."})};
    if (triangulation.rejected) {
      return {
        ok: true,
        location,
        operation: operationBase("M15", location, {
          screenType: "INFO",
          tone: "pending",
          classification: "TRIANGULATION",
          stateLabel: `${triangulation.count || 0}/${triangulation.required || 3}`,
          message: "Ce point ne peut pas être utilisé pour la triangulation.",
          instruction: "Trouvez un autre QR de terrain."
        })
      };
    }

    if (triangulation.duplicateAgent) {
      return {
        ok: true,
        location,
        operation: operationBase("M15", location, {
          screenType: "INFO",
          tone: "pending",
          classification: "TRIANGULATION",
          stateLabel: `${triangulation.count}/${triangulation.required}`,
          message: "Votre participation est déjà enregistrée.",
          instruction: "Un autre agent de votre agence doit valider le prochain point."
        })
      };
    }

    if (triangulation.duplicateLocation) {
      return {
        ok: true,
        location,
        operation: operationBase("M15", location, {
          screenType: "INFO",
          tone: "pending",
          classification: "TRIANGULATION",
          stateLabel: `${triangulation.count}/${triangulation.required}`,
          message: "Ce point a déjà été utilisé pour cette triangulation.",
          instruction: "Le prochain agent doit trouver un QR différent."
        })
      };
    }

    return {
      ok: true,
      location,
      operation: operationBase("M15", location, {
        screenType: triangulation.complete ? "SUCCESS" : "INFO",
        tone: "success",
        classification: triangulation.complete
          ? "TRIANGULATION RÉUSSIE"
          : "TRIANGULATION EN COURS",
        stateLabel: `${triangulation.count}/${triangulation.required} AGENTS`,
        message: triangulation.complete
          ? "Les trois positions sont confirmées. Le signal est triangulé."
          : triangulation.restarted
            ? "Nouvelle tentative lancée. Le chrono repart maintenant."
            : triangulation.started
              ? "Premier point validé. Le compte à rebours vient de démarrer."
              : "Position validée. La triangulation continue.",
        instruction: triangulation.complete
          ? `+${Number(MISSION.M15.pointsAgency || 70)} points agence. Flash Transmission est maintenant prioritaire.`
          : `${triangulation.required - triangulation.count} agent${triangulation.required - triangulation.count > 1 ? "s" : ""} distinct${triangulation.required - triangulation.count > 1 ? "s" : ""} encore nécessaire${triangulation.required - triangulation.count > 1 ? "s" : ""}.`
      })
    };
  }

  const rendezvous = routeAllows("M10") ? await processRendezvousScan(sessionId, playerId, player, locationId) : null;
  const flash = routeAllows("M11") ? await processFlashScan(sessionId, playerId, player, locationId) : null;

  // FLASH DISTRIBUÉE M11
  if (
    flash &&
    flash.handled
  ) {

    if (flash.expired) {

      return {
        ok: true,
        location,

        operation:
          operationBase(
            "M11",
            location,
            {
              screenType:
                "INFO",

              tone:
                "error",

              classification:
                "FLASH TRANSMISSION",

              stateLabel:
                "TEMPS ÉCOULÉ",

              message:
                "La fenêtre de transmission est terminée.",

              instruction:
                "Aucun point n'est attribué. Operation Checkmate est désormais disponible."
            }
          )
      };
    }

    if (flash.unassigned) {

      return {
        ok: true,
        location,

        operation:
          operationBase(
            "M11",
            location,
            {
              screenType:
                "INFO",

              tone:
                "error",

              classification:
                "FLASH TRANSMISSION",

              stateLabel:
                "AFFECTATION ABSENTE",

              message:
                "Aucun poste n'est attribué à cet agent.",

              instruction:
                "Contactez l'organisateur."
            }
          )
      };
    }

    if (flash.wrongLocation) {

      return {
        ok: true,
        location,

        operation:
          operationBase(
            "M11",
            location,
            {
              screenType:
                "INFO",

              tone:
                "pending",

              classification:
                "FLASH TRANSMISSION",

              stateLabel:
                "MAUVAIS POSTE",

              message:
                "Ce n'est pas votre poste d'interception.",

              instruction:
                `Votre destination : ${flash.expectedLocationId} — ${flash.expectedLocationName || flash.expectedLocationId}.`
            }
          )
      };
    }

    if (flash.scanned) {

      return {
        ok: true,
        location,

        operation:
          operationBase(
            "M11",
            location,
            {
              screenType:
                "SUCCESS",

              tone:
                "success",

              classification:
                "FLASH TRANSMISSION",

              stateLabel:
                "POSTE CONFIRMÉ",

              message:
                "Votre position est authentifiée.",

              instruction:
                flash.validated
                  ? "Votre code est déjà validé."
                  : "Consultez vos Alertes : transmettez le code reçu à son destinataire et retrouvez le collègue qui détient le vôtre."
            }
          )
      };
    }
  }


  /*
   * Eyes Only est traité après Flash Transmission :
   * D03 peut ainsi continuer à servir aussi à M11.
   */
  const eyesOnly =
    routeAllows("M04") ? await processEyesOnlyTelegramScan(
      sessionId,
      playerId,
      locationId
    ) : null;

  if (
    eyesOnly &&
    eyesOnly.handled
  ) {

    if (eyesOnly.wrongOrder) {

      return {
        ok: true,
        location,

        operation:
          operationBase(
            "M04",
            location,
            {
              screenType:
                "INFO",

              tone:
                "pending",

              classification:
                "EYES ONLY",

              stateLabel:
                "ÉTAPE NON DÉBLOQUÉE",

              message:
                "Aucun télégramme ne vous attend encore ici.",

              instruction:
                "Passez d'abord par le Poste d'écoute D03 et scannez son QR."
            }
          )
      };
    }


    if (eyesOnly.stage === "D03") {

      return {
        ok: true,
        location,

        operation:
          operationBase(
            "M04",
            location,
            {
              screenType:
                "INFO",

              tone:
                "success",

              classification:
                "EYES ONLY",

              stateLabel:
                "ÉTAPE 1/3 VALIDÉE",

              message:
                "Transmission partielle interceptée.",

              instruction:
                "Le mot de passe a été acheminé au Bureau des télégrammes. Retrouvez D10 et scannez son QR."
            }
          )
      };
    }


    if (
      eyesOnly.stage === "ANSWER"
    ) {

      return {
        ok: true,
        location,

        operation:
          operationBase(
            "M04",
            location,
            {
              screenType:
                "INFO",

              tone:
                "success",

              classification:
                "EYES ONLY",

              stateLabel:
                "TÉLÉGRAMME DÉJÀ REÇU",

              message:
                "Votre télégramme confidentiel est déjà disponible.",

              instruction:
                "Consultez vos Notifications, décryptez le message puis transmettez le mot de passe dans Eyes Only."
            }
          )
      };
    }


    return {
      ok: true,
      location,

      operation:
        operationBase(
          "M04",
          location,
          {
            screenType:
              "SUCCESS",

            tone:
              "success",

            classification:
              "TÉLÉGRAMME INTERCEPTÉ",

            stateLabel:
              "ÉTAPE 2/3 VALIDÉE",

            message:
              "Le télégramme vient d'arriver dans vos Notifications.",

            instruction:
              "Ouvrez vos Notifications, décryptez le message puis transmettez le mot de passe dans Eyes Only."
          }
        )
    };
  }


  const sequence = routeAllows("M05") ? await processSequenceScan(sessionId, playerId, locationId, { uid: request.auth.uid }) : null;
  if (sequence && sequence.handled) {
    const required = sequence.required || MISSION.M05.route.length;
    if (sequence.wrongOrder) {
      return {
        ok: true,
        location,
        operation: operationBase("M05", location, {
          screenType: "SEQUENCE",
          tone: "pending",
          classification: "OPÉRATION EN COURS",
          stateLabel: `ÉTAPE ${sequence.currentIndex}/${required}`,
          message: "Ce point appartient peut-être au réseau, mais ce n'est pas votre prochain relais.",
          instruction: `Prochain point attendu : ${sequence.expected}. Votre progression est conservée.`
        })
      };
    }

    if (sequence.complete) {
      return {
        ok: true,
        location,
        operation: operationBase("M05", location, {
          screenType: "SUCCESS",
          tone: "success",
          classification: "MISSION ACCOMPLIE",
          stateLabel: `${required}/${required} RELAIS VALIDÉS`,
          message: "La route sécurisée est complète.",
          instruction: (sequence.historicalCompletion ? "Safe Route était déjà accomplie. Aucun gain recalculé."
            : sequence.alreadyComplete ? "Gain Safe Route déjà enregistré. Aucun nouveau versement."
            : `+${sequence.points ?? MISSION.M05.pointsAgent} points personnels ajoutés à votre dossier.` +
              (Number.isFinite(sequence.agencyPoints) ? ` +${Number(sequence.agencyPoints.toFixed(2))} points agence${V3.context.getStore()?.session?.classicV3 ? " (brut ; ajustement au classement)" : " (prorata appliqué à ce gain)"}.` : "")) +
            (sequence.nextMissionPending ? " Gain enregistré ; contactez l'organisateur si la mission suivante ne démarre pas." : "")
        })
      };
    }

    return {
      ok: true,
      location,
      operation: operationBase("M05", location, {
        screenType: "SEQUENCE",
        tone: "success",
        classification: "OPÉRATION EN COURS",
        stateLabel: `ÉTAPE ${sequence.currentIndex}/${required} VALIDÉE`,
        message: "Le relais est confirmé et la route reste sécurisée.",
        instruction: `Prochain relais : ${sequence.nextLocation}.`
      })
    };
  }

  const latestPlayerSnap = await db.collection("sessions").doc(sessionId).collection("players").doc(playerId).get();
  const latestPlayer = latestPlayerSnap.data();
  const normalized = normalizePlayerMissions(latestPlayer);

  let personalOperation = null;

  if (routeAllows("M04") && normalized.missions.M04.status === "ACTIVE" && locationId === MISSION.M04.locationId) {
    await stageVisitAnswer(sessionId, playerId, "M04", locationId);
    personalOperation = operationBase("M04", location, {
      screenType: "ANSWER",
      tone: "success",
      classification: "OPÉRATION EN COURS",
      stateLabel: "ÉTAPE 1/2 VALIDÉE",
      message: "Le point de terrain est sécurisé. Le document physique peut maintenant être exploité.",
      instruction: "Examinez le document puis transmettez le code demandé.",
      prompt: "Quel est le nom de code indiqué sur le document ?",
      answerEnabled: true
    });
  } else if (routeAllows("M06") && normalized.missions.M06.status === "ACTIVE" && locationId === MISSION.M06.locationId) {
    await stageVisitAnswer(sessionId, playerId, "M06", locationId);
    personalOperation = operationBase("M06", location, {
      screenType: "ANSWER",
      tone: "success",
      classification: "OPÉRATION EN COURS",
      stateLabel: "ÉTAPE 1/2 VALIDÉE",
      message: "La fréquence clandestine est verrouillée. Une transmission chiffrée vient d'être interceptée.",
      instruction: "Décodez la séquence puis transmettez le nom de la ville.",
      prompt: "Quelle ville est transmise par la station ?",
      answerEnabled: true,
      transmission: MISSION.M06.transmission || "2 · 5 · 18 · 12 · 9 · 14",
      decoderHint: "1=A · 2=B · 3=C · … · 26=Z"
    });
  } else if (routeAllows("M03") && normalized.missions.M03.status === "ACTIVE" && locationId === MISSION.M03.locationId) {
    const deadDropResult = await completePersonalMission(sessionId, playerId, "M03", {
      progressValue: "1/1",
      lastLocation: locationId
    }, null, { uid: request.auth.uid });
    personalOperation = operationBase("M03", location, {
      screenType: "SUCCESS",
      tone: "success",
      classification: "MISSION ACCOMPLIE",
      stateLabel: "OBJECTIF VALIDÉ",
      message: "Dead Drop Alpha est enregistré dans votre dossier.",
      instruction: `+${deadDropResult.points} points personnels ajoutés à votre dossier.` +
        (Number.isFinite(deadDropResult.agencyPoints)
          ? ` +${Number(deadDropResult.agencyPoints.toFixed(2))} points agence${V3.context.getStore()?.session?.classicV3 ? " (brut ; ajustement au classement)" : " (prorata appliqué à ce gain)"}.` : "") +
        (deadDropResult.nextMissionPending ? " Gain enregistré ; contactez l'organisateur si la mission suivante ne démarre pas." : "")
    });
  }

  if (flash && flash.active && !flash.complete) {
    return {
      ok: true,
      location,
      operation: operationBase("M11", location, {
        screenType: "ANSWER",
        tone: "success",
        classification: "FLASH PRIORITAIRE · OPÉRATION D'AGENCE",
        stateLabel: "ÉTAPE 1/2 VALIDÉE",
        message: "Une transmission prioritaire vient d'être interceptée au poste d'écoute.",
        instruction: `Recopiez l'heure opérationnelle contenue dans le flash puis transmettez-la au terminal.${personalOperation ? ` ${personalOperation.title} a également avancé.` : ""}`,
        prompt: MISSION.M11.answerPrompt || "Quelle heure opérationnelle est répétée dans la transmission ?",
        answerEnabled: true,
        transmission: MISSION.M11.transmission || "FLASH // RENDEZ-VOUS 22:50 // CONFIRMÉ // 22:50 // FIN",
        decoderHint: MISSION.M11.decoderHint || "Format attendu : HH:MM"
      })
    };
  }

  if (flash && flash.expired && !personalOperation) {
    return {
      ok: true,
      location,
      operation: operationBase("M11", location, {
        screenType: "INFO",
        tone: "error",
        classification: "FLASH PRIORITAIRE",
        stateLabel: "TRANSMISSION PERDUE",
        message: "La fenêtre d'interception est terminée.",
        instruction: "Aucun point n'est attribué pour Flash Transmission. Operation Checkmate reste disponible pour votre agence."
      })
    };
  }

  if (flash && flash.locked && !personalOperation) {
    return {
      ok: true,
      location,
      operation: operationBase("M11", location, {
        screenType: "INFO",
        tone: "pending",
        classification: "POSTE D'ÉCOUTE",
        stateLabel: "AUCUNE ALERTE PRIORITAIRE",
        message: "Le poste d'écoute est opérationnel, mais aucune Flash Transmission n'est active pour votre agence.",
        instruction: "Poursuivez vos opérations en cours."
      })
    };
  }

  if (rendezvous && rendezvous.active) {
    const progressText = `${rendezvous.count}/${rendezvous.required}`;
    const minutes = Math.max(1, Math.round(rendezvous.windowSeconds / 60));
    return {
      ok: true,
      location,
      operation: operationBase("M10", location, {
        screenType: rendezvous.complete ? "SUCCESS" : "INFO",
        tone: rendezvous.complete ? "success" : "pending",
        classification: rendezvous.complete ? "OPÉRATION D'AGENCE ACCOMPLIE" : "OPÉRATION D'AGENCE",
        stateLabel: rendezvous.complete ? `${progressText} VALIDÉ` : `${progressText} · ${minutes} MIN`,
        message: rendezvous.complete
          ? "La cellule est réunie au point de rendez-vous."
          : "Votre présence est enregistrée. Les autres agents de votre agence doivent scanner ce même point dans la fenêtre de coordination.",
        instruction: rendezvous.complete
          ? `+${MISSION.M10.pointsAgency} points agence.${personalOperation ? ` ${personalOperation.title} a également été validée.` : ""}`
          : `Présences : ${rendezvous.participatingCodes.map(code => `Agent ${code}`).join(", ") || "vous"}.`
      })
    };
  }

  if (personalOperation) {
    return { ok: true, location, operation: personalOperation };
  }
  if (selectedMissionId) {
    throw new HttpsError("failed-precondition", "La mission choisie a changé ou n'accepte pas ce point. Aucun autre parcours n'a été sélectionné. Revenez à votre terminal.");
  }


  return {
    ok: true,
    location,
    operation: {
      screenType: "INFO",
      tone: "pending",
      classification: "POINT DE TERRAIN",
      stateLabel: "AUCUNE MISSION ACTIVE",
      title: location.name || locationId,
      locationId,
      locationName: location.name || "",
      message: "Ce point est reconnu, mais aucune de vos missions en cours ne demande actuellement ce lieu.",
      instruction: "Consultez votre terminal pour voir quelles opérations sont actives."
    }
  };
});

exports.submitMissionAnswer = onCall(async request => {
  await refreshMissionConfig();
  requireAuth(request);
  await departures.guard(request);
  const sessionId = clean(request.data && request.data.sessionId);
  const playerId = clean(request.data && request.data.playerId);
  const missionId = clean(request.data && request.data.missionId).toUpperCase();
  const answer = clean(request.data && request.data.answer);
  if (!sessionId || !playerId || !missionId) {
    throw new HttpsError("invalid-argument", "Réponse incomplète.");
  }

  await getActiveSession(sessionId, true);
  const { player } = await getOwnedPlayer(sessionId, playerId, request.auth.uid);

  if (missionId === "M06") {
    const resolved = await submitNumbersStationAnswer({ sessionId, playerId,
      actorUid: request.auth.uid, answer: request.data?.answer });
    if (resolved.handled) return numbersStationResponse(resolved);
  }

  if (missionId === "M11") {

    const expiration =
      await ensureFlashExpiration(
        sessionId,
        player.agencyId
      );

    if (expiration.supported && expiration.status === "COMPLETE") {
      return { ok: true, status: "SUCCESS", complete: true,
        validatedCount: expiration.validatedCount, required: expiration.required,
        message: "Flash Transmission est déjà accomplie. La progression reste acquise." };
    }
    if (expiration.expired) {
      return {
        ok: true,
        status: "FAILED",
        message:
          "Temps écoulé. Operation Checkmate est maintenant disponible."
      };
    }

    const sessionRef =
      db.collection("sessions")
        .doc(sessionId);

    const missionRef =
      sessionRef
        .collection("agencyMissions")
        .doc(`M11-${player.agencyId}`);

    const secretRef =
      sessionRef
        .collection("admin")
        .doc(`flashM11_${player.agencyId}`);

    const scoreRef =
      sessionRef
        .collection("scores")
        .doc(player.agencyId);

    const checkmateRef =
      sessionRef
        .collection("agencyMissions")
        .doc(`M12-${player.agencyId}`);

    const playerRef =
      sessionRef
        .collection("players")
        .doc(playerId);

    const secretSnap =
      await secretRef.get();

    if (!secretSnap.exists) {
      throw new HttpsError(
        "failed-precondition",
        "Codes Flash non initialisés."
      );
    }

    const secret =
      secretSnap.data() || {};

    const expected =
      (
        secret.ownCodesByPlayer ||
        {}
      )[playerId];

    if (!expected) {
      throw new HttpsError(
        "failed-precondition",
        "Aucun code personnel n'est associé à cet agent."
      );
    }

    let wrong = false;
    let complete = false;
    let validatedCount = 0;
    let required = 0;

    await db.runTransaction(
      async tx => {
        await flashDepartures.assertActor({ tx, sessionRef, playerId, player, HttpsError });
        const [
          missionSnap,
          scoreSnap,
          checkmateSnap,
          playerSnap
        ] = await Promise.all([
          tx.get(missionRef),
          tx.get(scoreRef),
          tx.get(checkmateRef),
          tx.get(playerRef)
        ]);

        if (!missionSnap.exists) {
          throw new HttpsError(
            "not-found",
            "Flash Transmission introuvable."
          );
        }

        const state =
          missionSnap.data() || {};

        const status =
          clean(
            state.status
          ).toUpperCase();

        if (status !== "ACTIVE") {
          throw new HttpsError(
            "failed-precondition",
            "Flash Transmission n'est plus active."
          );
        }

        const assignments = {
          ...(state.assignments || {})
        };

        const assignment =
          assignments[playerId];

        if (!assignment || assignment.excused === true) {
          throw new HttpsError(
            "failed-precondition",
            "Aucune affectation Flash."
          );
        }

        if (!assignment.scanned) {
          throw new HttpsError(
            "failed-precondition",
            "Scannez d'abord votre poste assigné."
          );
        }

        required =
          Number(
            state.requiredParticipants ||
            Object.keys(
              assignments
            ).length
          );

        if (assignment.validated) {
          validatedCount =
            Number(
              state.validatedCount ||
              0
            );

          return;
        }

        if (
          normalizeAnswer(answer) !==
          normalizeAnswer(expected)
        ) {
          assignments[playerId] = {
            ...assignment,

            attempts:
              Number(
                assignment.attempts ||
                0
              ) + 1,

            lastInput: "[REDACTED]"
          };

          tx.set(
            missionRef,
            {
              assignments,
              updatedAt:
                Timestamp.now()
            },
            { merge: true }
          );

          wrong = true;
          return;
        }

        const now =
          Timestamp.now();

        assignments[playerId] = {
          ...assignment,

          validated:
            true,

          validatedAt:
            now,

          attempts:
            Number(
              assignment.attempts ||
              0
            ) + 1
        };

        validatedCount =
          Object.values(
            assignments
          ).filter(
            row =>
              row && row.excused !== true &&
              row.validated
          ).length;

        complete =
          validatedCount >=
          required;
        const cells = Array.isArray(state.cells) ? state.cells : null;
        const completedCells = cells ? cells.map((ids,i)=>ids.every(id=>assignments[id]?.validated===true)?i:null).filter(i=>i!==null) : [];
        const newlyCompletedCells = completedCells.filter(i=>!(state.completedCells||[]).includes(i));
        const cellDelta = newlyCompletedCells.length * 25;
        if(cells && cellDelta) {
          const score=scoreSnap.data();
          tx.set(scoreRef,{...score,score:Number(score.score||0)+cellDelta,agencyBonus:Number(score.agencyBonus||0)+cellDelta,updatedAt:now});
          for(const cell of newlyCompletedCells) tx.set(sessionRef.collection("agencyAwards").doc(`M11-${player.agencyId}-cell-${cell}`),{missionId:"M11",agencyId:player.agencyId,cell,points:25,completedAt:now});
        }


        tx.set(
          missionRef,
          {
            assignments,
            ...(cells ? {completedCells} : {}),

            validatedCount,

            progressValue:
              `${validatedCount}/${required}`,

            status:
              complete
                ? "COMPLETE"
                : "ACTIVE",

            completedAt:
              complete
                ? now
                : null,

            pointsAwarded:
              cells ? completedCells.length * 25 : complete
                ? Number(
                    MISSION.M11.pointsAgency ||
                    100
                  )
                : 0,

            updatedAt:
              now
          },
          { merge: true }
        );

        const playerData =
          playerSnap.exists
            ? playerSnap.data()
            : {};

        tx.set(
          playerRef,
          {
            flashM11: {
              ...(playerData.flashM11 || {}),

              validated:
                true,

              validatedAt:
                now,

              updatedAt:
                now
            }
          },
          { merge: true }
        );

        if (complete) {
          const points = cells ? 0 : Number(
              MISSION.M11.pointsAgency ||
              100
            );

          const score =
            scoreSnap.exists
              ? scoreSnap.data()
              : {};

          if (!cells && V3.context.getStore()?.session?.classicV3) tx.set(sessionRef.collection("agencyAwards").doc(`M11-${player.agencyId}`),{missionId:"M11",agencyId:player.agencyId,points,completedAt:now});
          if (!cells) tx.set(
            scoreRef,
            {
              agencyId:
                player.agencyId,

              score:
                Number(
                  score.score ||
                  0
                ) +
                points,

              personalPoints:
                Number(
                  score.personalPoints ||
                  0
                ),

              agencyBonus:
                Number(
                  score.agencyBonus ||
                  0
                ) +
                points,

              updatedAt:
                now
            },
            { merge: true }
          );

          const checkmate =
            checkmateSnap.exists
              ? checkmateSnap.data()
              : {};

          tx.set(
            checkmateRef,
            {
              missionId:
                "M12",

              agencyId:
                player.agencyId,

              status:
                "ACTIVE",

              startedAt:
                checkmate.startedAt ||
                now,

              progressValue:
                checkmate.progressValue ||
                "0/4",

              updatedAt:
                now
            },
            { merge: true }
          );
        }
      }
    );

    if (wrong) {
      return {
        ok: true,

        status:
          "FAIL",

        message:
          "Code non reconnu. Vérifiez le code transmis par votre collègue."
      };
    }

    if (
      complete &&
      MISSION.M11.intelReward &&
      typeof awardAgencyIntelToPlayers ===
        "function"
    ) {
      await awardAgencyIntelToPlayers(
        sessionId,
        player.agencyId,
        MISSION.M11.intelReward,
        "M11"
      );
    }

    await logEvent(
      sessionId,
      {
        type:
          complete
            ? "AGENCY_MISSION_COMPLETE"
            : "FLASH_CODE_AUTH",

        missionId:
          "M11",

        playerId,

        agencyId:
          player.agencyId,

        progressValue:
          `${validatedCount}/${required}`,

        pointsAgency:
          complete
            ? Number(
                MISSION.M11.pointsAgency ||
                100
              )
            : 0
      }
    );

    return {
      ok: true,

      status:
        "SUCCESS",

      complete,

      validatedCount,

      required,

      message:
        complete
          ? `Flash Transmission accomplie. +${Number(MISSION.M11.pointsAgency || 100)} points agence.`
          : `Code authentifié. ${validatedCount}/${required} agents ont sécurisé leur transmission.`
    };
  }

  if (!["M04", "M06"].includes(missionId)) {
    throw new HttpsError("invalid-argument", "Cette mission n'attend pas ce type de réponse.");
  }

  const mission = MISSION[missionId];

  // Eyes Only utilise maintenant deux points :
  // D03 = Poste d'écoute
  // D10 = Bureau des télégrammes / validation finale
  const answerLocationId =
    missionId === "M04"
      ? "D10"
      : mission.locationId;
  const playerRef = db.collection("sessions").doc(sessionId).collection("players").doc(playerId);
  const snap = await playerRef.get();
  const current = normalizePlayerMissions(snap.data()).missions[missionId];
  if (!current || current.status !== "ACTIVE") {
    throw new HttpsError("failed-precondition", "Cette mission n'est pas votre mission personnelle en cours.");
  }
  if (current.lastLocation !== answerLocationId) {
    throw new HttpsError("failed-precondition", "Rejoignez d'abord le point indiqué et scannez son QR.");
  }

  let expectedAnswer = mission.answer;
  if (mission.adaptiveIntel !== false) {
    const privateSnap = await db.collection("sessions").doc(sessionId)
      .collection("privateIntelObjectives").doc(playerId).get();
    const privateData = privateSnap.exists ? privateSnap.data() : {};
    const objective = privateData && privateData[missionId];
    if (objective && objective.answer) expectedAnswer = objective.answer;
  }

  /*
   * M04_TELEGRAM_REQUIRED
   *
   * Même si quelqu'un connaît FALCON,
   * la réponse ne peut pas être validée
   * avant d'avoir récupéré le télégramme à D10.
   */
  if (missionId === "M04") {

    const currentState =
      normalizePlayerMissions(
        player
      ).missions.M04 || {};

    const telegramReady =
      Boolean(
        currentState.telegramReceivedAt
      ) ||
      currentState.eyesOnlyStage ===
        "ANSWER" ||
      currentState.lastLocation ===
        "D10";

    if (!telegramReady) {
      throw new HttpsError(
        "failed-precondition",
        "Le télégramme n'a pas encore été récupéré au Bureau des télégrammes."
      );
    }
  }

  if (normalizeAnswer(answer) !== normalizeAnswer(expectedAnswer)) {
    await db.runTransaction(async tx => {
      const latestSnap = await tx.get(playerRef);
      if (!latestSnap.exists) return;
      const latest = latestSnap.data();
      const normalized = normalizePlayerMissions(latest);
      const state = normalized.missions[missionId];
      tx.update(playerRef, {
        missions: {
          ...normalized.missions,
          [missionId]: {
            ...state,
            attempts: Number(state.attempts || 0) + 1,
            lastInput: answer
          }
        }
      });
    });

    await logEvent(sessionId, {
      type: "MISSION_ANSWER",
      missionId,
      playerId,
      agencyId: player.agencyId,
      result: "FAIL"
    });

    return {
      ok: true,
      status: "FAIL",
      message: "Code non reconnu. Vérifiez le document et réessayez.",
      operation: operationBase(missionId, { id: answerLocationId, name: answerLocationId }, {
        screenType: "ANSWER",
        tone: "error",
        classification: "OPÉRATION EN COURS",
        stateLabel: "CODE REFUSÉ",
        message: "Le code transmis n'est pas reconnu.",
        instruction: missionId === "M06"
          ? "Reprenez la séquence avec la clé alphabétique puis essayez à nouveau."
          : "Vérifiez le document puis essayez à nouveau.",
        prompt: missionId === "M06"
          ? "Quelle ville est transmise par la station ?"
          : "Quel est le nom de code indiqué sur le document ?",
        answerEnabled: true,
        transmission: missionId === "M06" ? (MISSION.M06.transmission || "2 · 5 · 18 · 12 · 9 · 14") : "",
        decoderHint: missionId === "M06" ? "1=A · 2=B · 3=C · … · 26=Z" : ""
      })
    };
  }

  await completePersonalMission(
    sessionId,
    playerId,
    missionId,
    {
      progressValue:
        missionId === "M04"
          ? "3/3"
          : "2/2",

      lastInput:
        answer,

      lastLocation:
        missionId === "M04"
          ? "D10"
          : answerLocationId
    },
    mission.intelReward || null
  );

  return {
    ok: true,
    status: "SUCCESS",
    message: `${mission.name} accomplie. +${mission.pointsAgent} points.`,
    operation: operationBase(missionId, { id: answerLocationId, name: answerLocationId }, {
      screenType: "SUCCESS",
      tone: "success",
      classification: "MISSION ACCOMPLIE",
      stateLabel: "OBJECTIF VALIDÉ",
      message: "Le code transmis a été accepté par votre agence.",
      instruction: `+${mission.pointsAgent} points personnels ajoutés à votre dossier.`,
      intelReward: mission.intelReward || null
    })
  };
});

function infiltrationIntelFromTarget(target, mission, sourceAgency) {
  const protocol = target.recognitionProtocol || {};
  const mode = clean(mission.rewardMode || "APPROACH_PHRASE").toUpperCase();
  const options = [
    ["APPROACH_PHRASE", "PHRASE D'APPROCHE", clean(protocol.approachPhrase)],
    ["CONFIRMATION_PHRASE", "PHRASE DE CONFIRMATION", clean(protocol.confirmationPhrase)],
    ["GESTURE", "GESTE DE RECONNAISSANCE", clean(protocol.gesture)]
  ].filter(row => row[2]);
  let selected = options.find(row => row[0] === mode);
  if (!selected && mode === "RANDOM_PROTOCOL" && options.length) {
    const hash = crypto.createHash("sha256").update(`${sourceAgency}:${target.agencyId}:${target.agentCode}`).digest();
    selected = options[hash[0] % options.length];
  }
  if (!selected) selected = options[0] || ["APPROACH_PHRASE", "PROTOCOLE", "Renseignement indisponible"];
  return {
    id: `INFIL-${sourceAgency}-${target.agencyId}-${target.agentCode}-${selected[0]}`,
    name: `Infiltration ${target.agencyId}`,
    category: selected[1],
    value: `${target.agencyId} · ${selected[2]}`,
    visibility: "AGENT"
  };
}

exports.submitInfiltration = onCall(async request => {
  await refreshMissionConfig();
  requireAuth(request);
  await departures.guard(request);
  const sessionId = clean(request.data && request.data.sessionId);
  const playerId = clean(request.data && request.data.playerId);
  const targetToken = normalizeToken(request.data && request.data.targetToken);
  if (!sessionId || !playerId || !targetToken) {
    throw new HttpsError("invalid-argument", "Scan d'infiltration incomplet.");
  }
  const { session: infiltrationSession } = await getActiveSession(sessionId, true);
  if (Object.hasOwn(infiltrationSession, "participationMode")) {
    const result = await infiltrationAward.submit({ sessionId, playerId, actorUid: request.auth.uid, targetToken });
    const completed = await finishInfiltrationOutcome(result, sessionId, playerId);
    return infiltrationResponse(completed);
  }
  const sessionRef = db.collection("sessions").doc(sessionId);
  const sourceRef = sessionRef.collection("players").doc(playerId);

  const targetAgentQuery = await db.collection("agents").where("qrToken", "==", targetToken).limit(1).get();
  if (targetAgentQuery.empty) throw new HttpsError("not-found", "Carte agent inconnue.");
  const targetPlayerId = targetAgentQuery.docs[0].id;
  if (targetPlayerId === playerId) throw new HttpsError("invalid-argument", "Vous ne pouvez pas infiltrer votre propre carte.");
  const targetRef = sessionRef.collection("players").doc(targetPlayerId);
  const mission = MISSION.M14;
  const infiltrationRef = sessionRef.collection("infiltrations").doc(`M14__${targetPlayerId}__BY__${clean((await sourceRef.get()).data()?.agencyId)}`);
  let result = null;

  await db.runTransaction(async tx => {
    const [sourceSnap, targetSnap, infiltrationSnap] = await Promise.all([
      tx.get(sourceRef), tx.get(targetRef), tx.get(infiltrationRef)
    ]);
    if (!sourceSnap.exists || !targetSnap.exists) throw new HttpsError("not-found", "Agent absent de cette partie.");
    const source = sourceSnap.data();
    departureSupport.assertActiveIfInitialized(source, HttpsError);
    const target = targetSnap.data();
    departureSupport.assertActiveIfInitialized(target, HttpsError);
    if (source.uid !== request.auth.uid) throw new HttpsError("permission-denied", "Ce terminal ne correspond pas à cet agent.");
    const normalized = normalizePlayerMissions(source);
    const state = normalized.missions.M14 || {};
    if (state.status !== "ACTIVE") throw new HttpsError("failed-precondition", "Infiltration n'est pas votre mission personnelle en cours.");
    if (source.agencyId === target.agencyId) throw new HttpsError("failed-precondition", "Cette carte appartient à votre propre agence. Trouvez un agent étranger.");
    if (mission.uniqueTargetPerAgency !== false && infiltrationSnap.exists) {
      throw new HttpsError("already-exists", "Cette identité a déjà été compromise par votre agence. Trouvez une autre cible.");
    }

    const scoreRef = sessionRef.collection("scores").doc(source.agencyId);
    const targetScoreRef = sessionRef.collection("scores").doc(target.agencyId);
    const [scoreSnap, targetScoreSnap] = await Promise.all([
      tx.get(scoreRef),
      tx.get(targetScoreRef)
    ]);
    const score = scoreSnap.exists ? scoreSnap.data() : {};
    const targetScore = targetScoreSnap.exists ? targetScoreSnap.data() : {};
    const now = Timestamp.now();
    const intelReward = infiltrationIntelFromTarget(target, mission, source.agencyId);
    const acquiredIntel = Array.isArray(source.acquiredIntel) ? [...source.acquiredIntel] : [];
    if (!acquiredIntel.some(item => item && item.id === intelReward.id)) {
      acquiredIntel.push({ ...intelReward, sourceMission: "M14", acquiredAt: now });
    }
    const completed = withMissionCompletion(
      { ...source, ...normalized }, "M14",
      { progressValue: "1/1", compromisedPlayerId: targetPlayerId, compromisedAgentCode: target.agentCode, compromisedAgencyId: target.agencyId, completedAt: now }
    );
    const personalPoints = Number(mission.pointsAgent || 0);
    const requestedSteal = Math.max(0, Number(mission.pointsAgency || 0));
    const availableTargetScore = Math.max(0, Number(targetScore.score || 0));
    const stolenPoints = Math.min(requestedSteal, availableTargetScore);
    tx.update(sourceRef, {
      missions: completed.missions,
      completedMissionIds: completed.completedMissionIds,
      activeMissionIds: completed.activeMissionIds,
      acquiredIntel,
      score: Number(source.score || 0) + personalPoints
    });
    tx.set(scoreRef, {
      agencyId: source.agencyId,
      score: Number(score.score || 0) + personalPoints + stolenPoints,
      personalPoints: Number(score.personalPoints || 0) + personalPoints,
      agencyBonus: Number(score.agencyBonus || 0) + stolenPoints,
      updatedAt: now
    }, { merge: true });
    tx.set(targetScoreRef, {
      agencyId: target.agencyId,
      score: Math.max(0, Number(targetScore.score || 0) - stolenPoints),
      personalPoints: Number(targetScore.personalPoints || 0),
      agencyBonus: Number(targetScore.agencyBonus || 0) - stolenPoints,
      updatedAt: now
    }, { merge: true });
    tx.set(infiltrationRef, {
      missionId: "M14", sourceAgencyId: source.agencyId, sourcePlayerId: playerId,
      sourceAgentCode: source.agentCode, targetAgencyId: target.agencyId,
      targetPlayerId, targetAgentCode: target.agentCode, compromisedAt: now,
      intelCategory: intelReward.category, intelValue: intelReward.value,
      stolenPoints, requestedSteal
    });
    result = {
      sourceAgencyId: source.agencyId,
      sourceAgentCode: source.agentCode,
      targetAgencyId: target.agencyId,
      targetAgentCode: target.agentCode,
      intelReward, personalPoints, stolenPoints, requestedSteal
    };
  });

  await logEvent(sessionId, {
    type: "INFILTRATION_SUCCESS", missionId: "M14", playerId,
    targetPlayerId, targetAgencyId: result.targetAgencyId,
    agencyId: result.sourceAgencyId, agentCode: result.sourceAgentCode,
    pointsAgent: result.personalPoints, pointsAgency: result.stolenPoints,
    stolenPoints: result.stolenPoints, targetPointsDelta: -result.stolenPoints
  });
  await ensurePersonalTimedMissionStarted(sessionId, playerId);
  return {
    ok: true, status: "SUCCESS",
    message: result.stolenPoints > 0
      ? `Infiltration réussie. ${result.stolenPoints} points volés au ${result.targetAgencyId} et transférés à votre agence${result.personalPoints ? ` · +${result.personalPoints} points personnels` : ""}.`
      : `Infiltration réussie. L'agence ${result.targetAgencyId} n'avait aucun point disponible à voler${result.personalPoints ? ` · +${result.personalPoints} points personnels` : ""}.`,
    intelReward: result.intelReward,
    targetAgencyId: result.targetAgencyId,
    stolenPoints: result.stolenPoints
  };
});


exports.sendOrganizerNotification = onCall(async request => {
  requireOrganizer(request);
  const data = request.data || {};
  let sessionId = clean(data.sessionId);
  if (!sessionId) {
    const runtime = await db.collection("runtime").doc("active").get();
    sessionId = runtime.exists ? clean(runtime.data().sessionId) : "";
  }
  if (!sessionId) throw new HttpsError("failed-precondition", "Aucune partie active.");

  const audienceMode = clean(data.audience).toUpperCase() || "ALL";
  const priority = clean(data.priority).toUpperCase() || "INFO";
  const title = clean(data.title) || "TRANSMISSION DU CENTRE";
  const message = clean(data.message);
  if (!message) throw new HttpsError("invalid-argument", "Le message est vide.");
  if (!["ALL", "AGENCY", "PLAYER"].includes(audienceMode)) {
    throw new HttpsError("invalid-argument", "Destinataire invalide.");
  }
  if (!["INFO", "IMPORTANT", "URGENT"].includes(priority)) {
    throw new HttpsError("invalid-argument", "Priorité invalide.");
  }

  const audience = {
    mode: audienceMode,
    agencyId: clean(data.agencyId).toUpperCase(),
    agentCode: clean(data.agentCode)
  };
  const sent = await fanoutNotification(sessionId, audience, {
    type: "ORGANIZER_MESSAGE",
    category: "CENTER",
    priority,
    title,
    message,
    sourceType: "ORGANIZER",
    createdAt: Timestamp.now()
  });
  if (!sent) throw new HttpsError("not-found", "Aucun destinataire correspondant.");

  await db.collection("sessions").doc(sessionId).collection("broadcasts").add({
    audience: audienceMode,
    agencyId: audience.agencyId,
    agentCode: audience.agentCode,
    priority,
    title,
    message,
    sent,
    createdAt: FieldValue.serverTimestamp()
  });

  return { ok: true, sent, message: `Transmission envoyée à ${sent} terminal${sent > 1 ? "aux" : ""}.` };
});

exports.markNotificationsRead = onCall(async request => {
  requireAuth(request);
  await departures.guard(request);
  const sessionId = clean(request.data && request.data.sessionId);
  const playerId = clean(request.data && request.data.playerId);
  if (!sessionId || !playerId) throw new HttpsError("invalid-argument", "Session ou agent manquant.");
  await getOwnedPlayer(sessionId, playerId, request.auth.uid);

  const col = db.collection("sessions").doc(sessionId).collection("players").doc(playerId).collection("notifications");
  const snap = await col.get();
  let batch = db.batch();
  let writes = 0;
  let marked = 0;
  for (const doc of snap.docs) {
    const row = doc.data();
    if (["M01_REQUEST", "M07_REQUEST"].includes(clean(row.type).toUpperCase())) continue;
    if (row.read === true) continue;
    batch.set(doc.ref, { read: true, readAt: Timestamp.now() }, { merge: true });
    writes += 1;
    marked += 1;
    if (writes >= 400) {
      await batch.commit();
      batch = db.batch();
      writes = 0;
    }
  }
  if (writes) await batch.commit();
  return { ok: true, marked };
});

exports.notificationEventRouter = onDocumentCreated("sessions/{sessionId}/events/{eventId}", async event => {
  const snap = event.data;
  if (!snap) return;
  const sessionId = event.params.sessionId;
  const eventId = event.params.eventId;
  const data = snap.data() || {};
  const type = clean(data.type).toUpperCase();
  const settings = await getNotificationSettings();
  const identity = await playerIdentityForEvent(sessionId, data);
  const missionId = clean(data.missionId).toUpperCase();
  const missionName = eventMissionName(missionId);
  const agentLabel = settings.notifyShowAgentCode && identity.agentCode
    ? `Agent ${identity.agentCode}`
    : "Un agent de votre agence";
  const pointsAgent = Number(data.pointsAgent || 0);
  const pointsAgency = Number(data.pointsAgency || 0);
  const pointSuffix = settings.notifyShowPoints && pointsAgent
    ? ` · +${pointsAgent} pt${Math.abs(pointsAgent) > 1 ? "s" : ""}`
    : "";

  if (type === "MISSION_COMPLETE" && settings.notifyMissionComplete && identity.agencyId) {
    const mission = MISSION[missionId] || {};
    const agencyMission = mission.scope === "AGENCY";
    const title = agencyMission ? "OPÉRATION D'AGENCE RÉUSSIE" : "MISSION RÉUSSIE";
    const message = agencyMission
      ? `${missionName} est accomplie${settings.notifyShowPoints && pointsAgency ? ` · +${pointsAgency} pts agence` : ""}.`
      : `${agentLabel} a réussi ${missionName}${pointSuffix}.`;
    await fanoutNotification(sessionId, { mode: "AGENCY", agencyId: identity.agencyId }, {
      type: "MISSION_ACTIVITY", category: "ACTIVITY", priority: "INFO", title, message,
      sourceEventId: eventId, sourceType: type, missionId, agentCode: identity.agentCode, agencyId: identity.agencyId
    }, eventId);
    return;
  }

  if (type === "MISSION_ABANDONED" && settings.notifyMissionAbandon && identity.agencyId) {
    await fanoutNotification(sessionId, { mode: "AGENCY", agencyId: identity.agencyId }, {
      type: "MISSION_ACTIVITY", category: "ACTIVITY", priority: "INFO",
      title: "MISSION ABANDONNÉE",
      message: `${agentLabel} a abandonné ${missionName} · aucun point obtenu.`,
      sourceEventId: eventId, sourceType: type, missionId, agentCode: identity.agentCode, agencyId: identity.agencyId
    }, eventId);
    return;
  }

  if (type === "MISSION_FAILED" && settings.notifyMissionFail && identity.agencyId) {
    await fanoutNotification(sessionId, { mode: "AGENCY", agencyId: identity.agencyId }, {
      type: "MISSION_ACTIVITY", category: "ACTIVITY", priority: "IMPORTANT",
      title: "MISSION ÉCHOUÉE",
      message: `${agentLabel} n'a pas terminé ${missionName} avant la fin du chrono · aucun point obtenu.`,
      sourceEventId: eventId, sourceType: type, missionId, agentCode: identity.agentCode, agencyId: identity.agencyId
    }, eventId);
    return;
  }

  if (type === "INFILTRATION_SUCCESS" && settings.notifyInfiltration) {
    const sourceAgencyId = identity.agencyId;
    const targetAgencyId = clean(data.targetAgencyId).toUpperCase();
    const stolenPoints = Math.max(0, Number(data.stolenPoints ?? data.pointsAgency ?? 0));
    if (sourceAgencyId) {
      await fanoutNotification(sessionId, { mode: "AGENCY", agencyId: sourceAgencyId }, {
        type: "SECURITY_ACTIVITY", category: "INFILTRATION", priority: "IMPORTANT",
        title: "INFILTRATION RÉUSSIE",
        message: `${agentLabel} a compromis le ${targetAgencyId || "réseau adverse"}${settings.notifyShowPoints ? ` · ${stolenPoints} pts volés` : ""}.`,
        sourceEventId: eventId, sourceType: type, missionId: "M14", agentCode: identity.agentCode,
        agencyId: sourceAgencyId, targetAgencyId
      }, `${eventId}__source`);
    }
    if (targetAgencyId) {
      let compromised = "L'identité de l'agent compromis reste inconnue.";
      if (settings.notifyRevealCompromisedAgent && data.targetPlayerId) {
        try {
          const targetSnap = await db.collection("sessions").doc(sessionId).collection("players").doc(clean(data.targetPlayerId)).get();
          if (targetSnap.exists) compromised = `Agent ${clean(targetSnap.data().agentCode)} a été compromis.`;
        } catch (_) {}
      }
      await fanoutNotification(sessionId, { mode: "AGENCY", agencyId: targetAgencyId }, {
        type: "SECURITY_ALERT", category: "SECURITY", priority: "URGENT",
        title: "⚠ ALERTE SÉCURITÉ",
        message: `Votre agence a été compromise.${settings.notifyShowPoints ? ` ${stolenPoints} points ont été dérobés.` : ""} ${compromised}`,
        sourceEventId: eventId, sourceType: type, missionId: "M14", agencyId: targetAgencyId,
        targetAgencyId
      }, `${eventId}__target`);
    }
    return;
  }

  if (type === "RENDEZVOUS_SCAN" && data.complete === true && identity.agencyId) {
    await fanoutNotification(sessionId, { mode: "AGENCY", agencyId: identity.agencyId }, {
      type: "MISSION_ACTIVITY", category: "AGENCY", priority: "IMPORTANT",
      title: "RENDEZVOUS ACCOMPLI",
      message: `Votre cellule a validé Rendezvous${settings.notifyShowPoints ? ` · +${Number(MISSION.M10.pointsAgency || 0)} pts agence` : ""}. Triangulation est désormais prioritaire.`,
      sourceEventId: eventId, sourceType: type, missionId: "M10", agencyId: identity.agencyId
    }, eventId);
    return;
  }

  if (type === "CHECKMATE_SUBMISSION" && clean(data.result).toUpperCase() === "SUCCESS" && identity.agencyId) {
    await fanoutNotification(sessionId, { mode: "AGENCY", agencyId: identity.agencyId }, {
      type: "MISSION_ACTIVITY", category: "AGENCY", priority: "URGENT",
      title: "OPERATION CHECKMATE",
      message: `Le dossier final a été validé${settings.notifyShowPoints ? ` · +${Number(MISSION.M12.pointsAgency || 0)} pts agence` : ""}.`,
      sourceEventId: eventId, sourceType: type, missionId: "M12", agencyId: identity.agencyId
    }, eventId);
  }
});

exports.submitIntelMission = onCall(async request => {
  await refreshMissionConfig();
  requireAuth(request);
  await departures.guard(request);
  const sessionId = clean(request.data && request.data.sessionId);
  const playerId = clean(request.data && request.data.playerId);
  const missionId = clean(request.data && request.data.missionId).toUpperCase();
  const answer = clean(request.data && request.data.answer);
  if (!sessionId || !playerId || !["M08", "M09"].includes(missionId)) {
    throw new HttpsError("invalid-argument", "Soumission de renseignement invalide.");
  }

  const { session: intelSession } = await getActiveSession(sessionId, true);
  if (Object.hasOwn(intelSession, "participationMode")) {
    if (intelSession.participationMode !== "EXPLICIT_V1" || intelSession.participationSchemaVersion !== 1) {
      throw new HttpsError("failed-precondition", "Mode de participation des renseignements inconnu.");
    }
    await getOwnedPlayer(sessionId, playerId, request.auth.uid);
    // Reconcile sources as before, without making a known answer unusable when
    // the independent repair fails. The award still verifies the private target.
    let intelAvailabilityPending = false;
    try { await syncIntelAvailability(sessionId); }
    catch (_) { intelAvailabilityPending = true; }
    const resolved = await submitIntelMissionAward({ sessionId, playerId, missionId,
      actorUid: request.auth.uid, answer: request.data?.answer });
    if (!resolved.handled) {
      throw new HttpsError("failed-precondition", "La session a changé pendant la transmission. Aucun résultat confirmé.");
    }
    return intelMissionAwardResponse(resolved, intelAvailabilityPending);
  }
  await syncIntelAvailability(sessionId);
  const { ref: playerRef, player } = await getOwnedPlayer(sessionId, playerId, request.auth.uid);
  const mission = MISSION[missionId];
  const state = normalizePlayerMissions(player).missions[missionId];

  if (!state || state.status !== "ACTIVE") {
    throw new HttpsError(
      "failed-precondition",
      "Cette mission n'est pas votre mission personnelle en cours."
    );
  }

  /*
   * M08 THE COURIER / M09 LOOSE LIPS
   *
   * La réponse est désormais propre à chaque joueur.
   * Elle est générée à la création de la session dans
   * privateIntelObjectives/{playerId}.
   *
   * mission.answer reste uniquement un fallback
   * pour les anciennes sessions.
   */
  const privateObjectiveSnap =
    await db.collection("sessions")
      .doc(sessionId)
      .collection("privateIntelObjectives")
      .doc(playerId)
      .get();

  const privateObjectives =
    privateObjectiveSnap.exists
      ? privateObjectiveSnap.data() || {}
      : {};

  const personalObjective =
    privateObjectives[missionId] || {};

  const expectedAnswer =
    clean(personalObjective.answer) ||
    clean(mission.answer);

  if (!expectedAnswer) {
    throw new HttpsError(
      "failed-precondition",
      "Aucune réponse attendue n'est définie pour cette mission."
    );
  }

  if (
    normalizeAnswer(answer) !==
    normalizeAnswer(expectedAnswer)
  ) {
    await db.runTransaction(async tx => {
      const snap = await tx.get(playerRef);
      if (!snap.exists) return;
      const latest = snap.data();
      const normalized = normalizePlayerMissions(latest);
      const latestState = normalized.missions[missionId];
      tx.update(playerRef, {
        missions: {
          ...normalized.missions,
          [missionId]: {
            ...latestState,
            attempts: Number(latestState.attempts || 0) + 1,
            lastInput: answer
          }
        }
      });
    });

    await logEvent(sessionId, {
      type: "INTEL_SUBMISSION",
      missionId,
      playerId,
      agencyId: player.agencyId,
      result: "FAIL"
    });

    return {
      ok: true,
      status: "FAIL",
      message: "Renseignement non authentifié. Votre source est peut-être mal informée… ou elle vous ment."
    };
  }

  await completePersonalMission(sessionId, playerId, missionId, {
    progressValue: "1/1",
    lastInput: answer
  });

  return {
    ok: true,
    status: "SUCCESS",
    message: `${mission.name} accomplie. +${mission.pointsAgent} points.`
  };
});

exports.submitCheckmate = onCall(async request => {
  await refreshMissionConfig();
  requireAuth(request);
  await departures.guard(request);
  const sessionId = clean(request.data && request.data.sessionId);
  const playerId = clean(request.data && request.data.playerId);
  const target = clean(request.data && request.data.target);
  const location = clean(request.data && request.data.location);
  const time = clean(request.data && request.data.time);
  const code = clean(request.data && request.data.code);
  if (!sessionId || !playerId) {
    throw new HttpsError("invalid-argument", "Transmission finale incomplète.");
  }

  const { session: finalSession } = await getActiveSession(sessionId, true);
  if (finalSession.checkmateLetters !== undefined) return checkmateLetters.checkmate(request);
  const { player } = await getOwnedPlayer(sessionId, playerId, request.auth.uid);
  const sessionRef = db.collection("sessions").doc(sessionId);
  const missionRef = sessionRef.collection("agencyMissions").doc(`M12-${player.agencyId}`);
  const scoreRef = sessionRef.collection("scores").doc(player.agencyId);
  let success = false;

  await db.runTransaction(async tx => {
    await assertV3Running(tx, sessionRef);
    const [missionSnap, scoreSnap] = await Promise.all([
      tx.get(missionRef),
      tx.get(scoreRef)
    ]);
    if (!missionSnap.exists) throw new HttpsError("not-found", "Operation Checkmate introuvable.");
    const state = missionSnap.data();
    if (state.status === "COMPLETE") {
      success = true;
      return;
    }
    if (state.status !== "ACTIVE") {
      throw new HttpsError("failed-precondition", "Operation Checkmate n'est pas encore débloquée.");
    }

    if (MISSION.M12.enabled === false) {
      throw new HttpsError("failed-precondition", "Operation Checkmate est désactivée.");
    }
    const expected = MISSION.M12.answers;
    const correct =
      normalizeAnswer(target) === normalizeAnswer(expected.target) &&
      normalizeAnswer(location) === normalizeAnswer(expected.location) &&
      normalizeFinalTime(time) === normalizeFinalTime(expected.time) &&
      normalizeAnswer(code) === normalizeAnswer(expected.code);

    const attempts = Number(state.attempts || 0) + 1;
    if (!correct) {
      tx.update(missionRef, {
        attempts,
        lastSubmission: { target, location, time, code },
        progressValue: "0/4"
      });
      return;
    }

    const now = Timestamp.now();
    const score = scoreSnap.exists ? scoreSnap.data() : {};
    tx.update(missionRef, {
      status: "COMPLETE",
      progressValue: "4/4",
      completedAt: now,
      attempts,
      lastSubmission: { target, location, time, code },
      pointsAwarded: MISSION.M12.pointsAgency
    });
    if(V3.context.getStore()?.session?.classicV3) tx.set(sessionRef.collection("agencyAwards").doc(`M12-${player.agencyId}`),{missionId:"M12",agencyId:player.agencyId,points:Number(MISSION.M12.pointsAgency||0),completedAt:now});
      tx.set(scoreRef, {
      agencyId: player.agencyId,
      score: Number(score.score || 0) + MISSION.M12.pointsAgency,
      personalPoints: Number(score.personalPoints || 0),
      agencyBonus: Number(score.agencyBonus || 0) + MISSION.M12.pointsAgency,
      updatedAt: now
    }, { merge: true });
    success = true;
  });

  await logEvent(sessionId, {
    type: "CHECKMATE_SUBMISSION",
    missionId: "M12",
    playerId,
    agencyId: player.agencyId,
    result: success ? "SUCCESS" : "FAIL"
  });

  return success
    ? {
        ok: true,
        status: "SUCCESS",
        message: `OPERATION CHECKMATE accomplie : +${MISSION.M12.pointsAgency} points agence.`
      }
    : {
        ok: true,
        status: "FAIL",
        message: "Une ou plusieurs informations sont incorrectes. Vérifiez votre dossier et vos sources."
      };
});

// === BUILD 0.8 RANDOM ROUTES BEGIN ===
const RANDOM_ROUTE_BUILD_08 = "0.8.2";
const RANDOM_ROUTE_POOL_08 = Object.freeze([
  "M03",
  "M13",
  "M04",
  "M07",
  "M14",
  "M05",
  "M06",
  "M08",
  "M09"
]);
const RANDOM_ROUTE_FIXED_FIRST_08 = "M01";
const RANDOM_ROUTE_FINAL_STATE_081 = Object.freeze({
  code: "PERSONAL_DOSSIER_CLOSED",
  title: "Dossier personnel clos.",
  message: "Votre agence a encore besoin de vous."
});
const RANDOM_ROUTE_COLLECTIVE_08 = Object.freeze(["M02", "M10", "M11", "M12"]);

function normalizeMission08_(value) {
  return String(value || "").trim().toUpperCase();
}

function clampRandomMissionCount08_(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 6;
  return Math.max(0, Math.min(RANDOM_ROUTE_POOL_08.length, Math.floor(parsed)));
}

function hashString08_(value) {
  const text = String(value || "");
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry3208_(seed) {
  let a = seed >>> 0;
  return function random08() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle08_(values, random) {
  const result = values.slice();
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/**
 * BUILD 0.8.2 — répartition équilibrée PAR ÉTAPE.
 * Chaque rang du parcours répartit M03–M09 de façon uniforme entre les agents.
 * Un même agent ne reçoit pas deux fois la même mission dans son parcours.
 */
function buildBalancedMissionRoutes08_(players, requestedCount, sessionId) {
  const randomMissionCount = RANDOM_ROUTE_POOL_08.length;
  const poolSize = RANDOM_ROUTE_POOL_08.length;
  const usage = Object.fromEntries(RANDOM_ROUTE_POOL_08.map(id => [id, 0]));
  const slotUsage = Array.from(
    { length: randomMissionCount },
    () => Object.fromEntries(RANDOM_ROUTE_POOL_08.map(id => [id, 0]))
  );

  const orderedPlayers = players
    .slice()
    .sort((a, b) => {
      const ak = `${String(a.agencyId || "")}:${String(a.agentCode || a.id || "")}`;
      const bk = `${String(b.agencyId || "")}:${String(b.agentCode || b.id || "")}`;
      return ak.localeCompare(bk, undefined, { numeric: true });
    });

  // 0.8.2 : on ne remplit plus les parcours joueur par joueur.
  // On construit une matrice "agents x étapes" : chaque colonne est répartie
  // équitablement entre M03–M09. Tant qu'il y a <= 7 agents, deux agents
  // n'ont donc jamais la même mission au même rang.
  const missionRandom = mulberry3208_(hashString08_(`${sessionId}|missions|route082`));
  const playerRandom = mulberry3208_(hashString08_(`${sessionId}|players|route082`));
  const missionOrder = shuffle08_(RANDOM_ROUTE_POOL_08, missionRandom);
  const playerOrder = shuffle08_(orderedPlayers, playerRandom);

  // 7 est premier : tout pas de 1 à 6 visite les 7 missions sans doublon.
  const step = 1;

  const rankById = new Map();
  playerOrder.forEach((player, rank) => rankById.set(player.id, rank));

  const routes = orderedPlayers.map((player, fallbackIndex) => {
    const rank = rankById.has(player.id) ? rankById.get(player.id) : fallbackIndex;
    const randomOrder = [];

    for (let slot = 0; slot < randomMissionCount; slot += 1) {
      const missionIndex = (rank + slot * step) % poolSize;
      const pick = missionOrder[missionIndex];
      randomOrder.push(pick);
      usage[pick] += 1;
      slotUsage[slot][pick] += 1;
    }

    return {
      id: player.id,
      ref: player.ref,
      agentCode: player.agentCode || player.id,
      agencyId: player.agencyId || "",
      randomMissionIds: randomOrder,
      missionRoute: [RANDOM_ROUTE_FIXED_FIRST_08, ...randomOrder]
    };
  });

  return { routes, usage, slotUsage, randomMissionCount, missionOrder, step };
}

function tokenCandidates08_(playerId, data) {
  return [
    playerId,
    data && data.token,
    data && data.agentToken,
    data && data.agent_token,
    data && data.qrToken,
    data && data.qr_token
  ]
    .filter(Boolean)
    .map(value => normalizeToken(value));
}

function uidCandidates08_(data) {
  return [
    data && data.claimedByUid,
    data && data.claimedUid,
    data && data.ownerUid,
    data && data.userUid,
    data && data.uid,
    data && data.claimedBy,
    data && data.authUid
  ]
    .filter(Boolean)
    .map(value => String(value));
}

async function activeSession08_() {
  const runtimeSnap = await db.collection("runtime").doc("active").get();
  if (!runtimeSnap.exists || !runtimeSnap.data().sessionId) {
    throw new HttpsError("failed-precondition", "Aucune partie active.");
  }
  const runtime = runtimeSnap.data();
  return {
    runtime,
    sessionId: runtime.sessionId,
    sessionRef: db.collection("sessions").doc(runtime.sessionId)
  };
}

async function resolveActivePlayer08_(request, token) {
  const active = await activeSession08_();
  const playersSnap = await active.sessionRef.collection("players").get();
  const wantedToken = token ? normalizeToken(token) : "";
  const wantedUid = request && request.auth && request.auth.uid ? String(request.auth.uid) : "";

  let matched = null;
  playersSnap.forEach(doc => {
    if (matched) return;
    const data = doc.data() || {};
    const tokenMatch = wantedToken && tokenCandidates08_(doc.id, data).includes(wantedToken);
    const uidMatch = wantedUid && uidCandidates08_(data).includes(wantedUid);
    if (tokenMatch || uidMatch) {
      matched = { id: doc.id, ref: doc.ref, data };
    }
  });

  return { ...active, player: matched };
}

async function assertMissionRoute08_(request, token, missionId) {
  const normalizedMission = normalizeMission08_(missionId);
  if (!normalizedMission) return;

  if (
    RANDOM_ROUTE_COLLECTIVE_08.includes(normalizedMission) ||
    normalizedMission === RANDOM_ROUTE_FIXED_FIRST_08
  ) {
    return;
  }

  const resolved = await resolveActivePlayer08_(request, token);
  if (!resolved.player) return; // compatibilité avec les anciennes sessions / anciens claims

  const route = Array.isArray(resolved.player.data.missionRoute08)
    ? resolved.player.data.missionRoute08.map(normalizeMission08_)
    : null;

  if (!route || route.length === 0) return;

  if (!route.includes(normalizedMission)) {
    throw new HttpsError(
      "failed-precondition",
      `La mission ${normalizedMission} ne fait pas partie de votre parcours de cette partie.`
    );
  }
}

exports.assignRandomMissionRoutes08 = onCall(async request => {
  requireOrganizer(request);

  const active = await activeSession08_();
  const playersSnap = await active.sessionRef.collection("players").get();

  if (playersSnap.empty) {
    throw new HttpsError("failed-precondition", "Aucun joueur n'est préparé dans cette session.");
  }

  const players = playersSnap.docs.map(doc => {
    const data = doc.data() || {};
    return {
      id: doc.id,
      ref: doc.ref,
      agentCode: data.agentCode || data.agent_code || doc.id,
      agencyId: data.agencyId || data.agency_id || ""
    };
  });

  const plan = buildBalancedMissionRoutes08_(
    players,
    request.data && request.data.randomMissionCount,
    active.sessionId
  );

  const batch = db.batch();
  plan.routes.forEach(route => {
    batch.set(route.ref, {
      routeVersion: RANDOM_ROUTE_BUILD_08,
      randomMissionCount08: plan.randomMissionCount,
      randomMissionIds08: route.randomMissionIds,
      missionRoute08: route.missionRoute,
      routeAssignedAt08: FieldValue.serverTimestamp()
    }, { merge: true });
  });

  const routeSettings = {
    routeVersion: RANDOM_ROUTE_BUILD_08,
    randomMissionCount08: plan.randomMissionCount,
    randomMissionPool08: RANDOM_ROUTE_POOL_08.slice(),
    fixedFirstMission08: RANDOM_ROUTE_FIXED_FIRST_08,
    personalFinalState081: RANDOM_ROUTE_FINAL_STATE_081,
    collectiveMissionIds08: RANDOM_ROUTE_COLLECTIVE_08.slice(),
    missionDistribution08: plan.usage,
    missionSlotDistribution082: plan.slotUsage,
    routeStep082: plan.step,
    routesAssignedAt08: FieldValue.serverTimestamp()
  };

  batch.set(active.sessionRef, routeSettings, { merge: true });
  batch.set(db.collection("runtime").doc("active"), routeSettings, { merge: true });
  await batch.commit();

  return {
    ok: true,
    build: RANDOM_ROUTE_BUILD_08,
    sessionId: active.sessionId,
    playerCount: plan.routes.length,
    randomMissionCount: plan.randomMissionCount,
    missionCounts: plan.usage,
    slotMissionCounts: plan.slotUsage,
    routeStep: plan.step,
    routes: plan.routes.map(route => ({
      agentCode: route.agentCode,
      agencyId: route.agencyId,
      randomMissionIds: route.randomMissionIds,
      missionRoute: route.missionRoute
    }))
  };
});

exports.getMyMissionRoute08 = onCall(async request => {
  requireAuth(request);
  const token = normalizeToken(request.data && request.data.token);
  const resolved = await resolveActivePlayer08_(request, token);

  if (!resolved.player) {
    throw new HttpsError("not-found", "Impossible de retrouver votre parcours dans la partie active.");
  }

  await departures.guard({ ...request, data: { sessionId: resolved.sessionId, playerId: resolved.player.id } });
  const data = resolved.player.data || {};
  const route = Array.isArray(data.missionRoute08) ? data.missionRoute08 : [];

  const normalizedPlayer08 = normalizePlayerMissions(data);
  const missionStates08 =
    normalizedPlayer08 && normalizedPlayer08.missions
      ? normalizedPlayer08.missions
      : {};

  const requiredPersonalIds08 =
    PERSONAL_MISSION_IDS.filter(id =>
      MISSION[id] &&
      MISSION[id].scope === "PERSONAL" &&
      MISSION[id].enabled !== false
    );

  const personalRouteComplete08 =
    requiredPersonalIds08.length > 0 &&
    requiredPersonalIds08.every(id => {
      const state =
        missionStates08[id] || {};

      const status =
        String(state.status || "")
          .trim()
          .toUpperCase();

      return [
        "COMPLETE",
        "ABANDONED",
        "FAILED"
      ].includes(status);
    });

  return {
    ok: true,
    build: RANDOM_ROUTE_BUILD_08,
    sessionId: resolved.sessionId,
    agentCode: data.agentCode || data.agent_code || resolved.player.id,
    randomMissionCount: Number(data.randomMissionCount08 || 0),
    randomMissionIds: Array.isArray(data.randomMissionIds08) ? data.randomMissionIds08 : [],
    route,
    finalState: personalRouteComplete08
      ? RANDOM_ROUTE_FINAL_STATE_081
      : null
  };
});
// === BUILD 0.8 RANDOM ROUTES END ===


// Lot 04: explicit-session terminal recovery; no roster or score transition.
const terminalRecovery = require("./lib/terminal-recovery").createRecoveryHandlers({
  db, Timestamp, HttpsError, agentCodeAliases
});
exports.issueTerminalRecovery = onCall(terminalRecovery.issue);
exports.cancelTerminalRecovery = onCall(terminalRecovery.cancel);
exports.redeemTerminalRecovery = onCall(terminalRecovery.redeem);


// Lot 05b1: explicit departure APIs. UI is deliberately deferred to 05b2.
const departures = departureSupport.createDepartureHandlers({
  db, Timestamp, HttpsError,
  reconcileFullCell: (sessionId, agencyId) => syncFullCellForAgency(sessionId, agencyId),
  reconcileFlash: (sessionId, agencyId) => syncFlashDepartureDependencies(sessionId, agencyId),
  reconcileContacts: sessionId => syncContactDepartureDependencies(sessionId),
  reconcileIntel: sessionId => syncIntelAvailability(sessionId)
});
exports.getParticipationRoster = onCall(departures.roster);
exports.leaveSession = onCall(departures.leave);
exports.removeParticipant = onCall(departures.remove);


// Lot 06a: reconciliation never starts/restarts a Flash timer or changes its codes.
async function syncFlashDepartureDependencies(sessionId, agencyId) {
  return flashDepartures.sync({ db, sessionId, agencyId, mission: MISSION.M11,
    checkmateEnabled: MISSION.M12.enabled !== false, Timestamp, HttpsError, gameElapsedMs });
}
exports.syncFlashDeparturesOnPlayer = onDocumentWritten({
  document: "sessions/{sessionId}/players/{playerId}", region: "europe-west1"
}, async event => {
  const before = event.data?.before?.exists ? event.data.before.data() : null;
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  if (!flashDepartures.shouldSync(before, after)) return;
  await syncFlashDepartureDependencies(event.params.sessionId, after.agencyId);
});


// Lot 06b1: only contact availability and pending requests, not the intel network.
const contactDependencies = contactSupport.createContactSupport({
  db, Timestamp, HttpsError, getMissions: () => MISSION, normalizePlayerMissions, withMissionCompletion,
  planFamilyCompletion: input => contactMissionAwards.plan(input),
  afterCompletion: async (sessionId, playerId, agencyId) => {
    await syncFullCellForAgency(sessionId, agencyId);
    await ensurePersonalTimedMissionStarted(sessionId, playerId);
  }
});
async function syncContactDepartureDependencies(sessionId) {
  await refreshMissionConfig();
  return contactDependencies.sync(sessionId);
}
exports.syncContactDependenciesOnPlayer = onDocumentWritten({
  document: "sessions/{sessionId}/players/{playerId}", region: "europe-west1"
}, async event => {
  const before = event.data?.before?.exists ? event.data.before.data() : null;
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  if (contactSupport.shouldSync(before, after)) await syncContactDepartureDependencies(event.params.sessionId);
});
exports.syncContactDependenciesOnResume = onDocumentWritten({
  document: "sessions/{sessionId}", region: "europe-west1"
}, async event => {
  const before = event.data?.before?.exists ? event.data.before.data() : null;
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  if (after?.participationMode === "EXPLICIT_V1" && after.status === "RUNNING" && before?.status !== "RUNNING") {
    await syncContactDepartureDependencies(event.params.sessionId);
  }
});


// Lot 06b2: preserve M08/M09 objectives; repair only their available holders.
const intelAvailability = intelSupport.createIntelAvailability({
  db, Timestamp, HttpsError, getMissions: () => MISSION, normalizePlayerMissions, normalizeAnswer
});
async function syncIntelAvailability(sessionId) {
  await refreshMissionConfig();
  return intelAvailability.sync(sessionId);
}
exports.syncIntelAvailabilityOnPlayer = onDocumentWritten({
  document: "sessions/{sessionId}/players/{playerId}", region: "europe-west1"
}, async event => {
  const before = event.data?.before?.exists ? event.data.before.data() : null;
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  if (intelSupport.shouldSync(before, after)) await syncIntelAvailability(event.params.sessionId);
});
exports.syncIntelAvailabilityOnSession = onDocumentWritten({
  document: "sessions/{sessionId}", region: "europe-west1"
}, async event => {
  const before = event.data?.before?.exists ? event.data.before.data() : null;
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  if (after?.participationMode === "EXPLICIT_V1" && after.status === "RUNNING" && before?.status !== "RUNNING") {
    await syncIntelAvailability(event.params.sessionId);
  }
});


// Lot 07: a place is not a mission. No write is performed by this chooser API.
const scanRouting = scanSupport.createScanRouting({ db, HttpsError, getMissions: () => MISSION, normalizePlayerMissions });
exports.getScanMissionChoices = onCall(async request => {
  await refreshMissionConfig();
  return scanRouting.choices(request);
});


// Lot 08a: only read private QR-set configuration; no provisioning/deployment.
const locationProof = locationProofSupport.createLocationProof({ db, HttpsError });


// Lot 08b1: no set is installed on module load. The server gate is off by default.
const qrProvisioning = require("./lib/location-qr-provisioning").createQrProvisioning({
  db, Timestamp, HttpsError,
  getProjectId: () => {
    // Populated by the Firebase runtime; never taken from the client's request.
    try { return JSON.parse(process.env.FIREBASE_CONFIG || "{}").projectId; }
    catch (_) { return undefined; }
  }
});
exports.getLocationQrPreparation = onCall(qrProvisioning.preparation);
exports.installLocationQrSet = onCall(qrProvisioning.install);


// Lot 08b4: creation publishes a new READY session, never changes a live mode.
const sessionCreation = require("./lib/session-creation").createSessionCreation({
  db, Timestamp, HttpsError,
  getProjectId: () => {
    try { return JSON.parse(process.env.FIREBASE_CONFIG || "{}").projectId; }
    catch (_) { return undefined; }
  }
});
exports.getNewSessionOptions = onCall(sessionCreation.options);


// Lot 09a: the pure lot-01 calculator is now used for the M03 award only.
const deadDropAward = require("./lib/dead-drop-award").createDeadDropAward({
  db, Timestamp, HttpsError, getMission: () => MISSION.M03,
  normalizePlayerMissions, withMissionCompletion
});


// Lot 09b: M06 only. No new callable, migration, or change to M03/M04/M11.
const numbersStationAward = require("./lib/numbers-station-award").createNumbersStationAward({
  db, Timestamp, HttpsError, getMission: () => MISSION.M06,
  normalizePlayerMissions, withMissionCompletion, normalizeAnswer
});
async function submitNumbersStationAnswer(input) {
  const result = await numbersStationAward.submit(input);
  if (result.handled && result.status === "SUCCESS" && result.award) {
    try {
      await ensurePersonalTimedMissionStarted(input.sessionId, input.playerId);
      result.nextMissionPending = false;
    } catch (_) { result.nextMissionPending = true; }
  }
  return result;
}
function numbersStationResponse(result) {
  const location = { id: result.locationId, name: result.locationId };
  if (result.status === "FAIL") {
    return { ok: true, status: "FAIL", message: "Code non reconnu. Vérifiez la transmission et réessayez.",
      operation: operationBase("M06", location, { screenType: "ANSWER", tone: "error",
        classification: "OPÉRATION EN COURS", stateLabel: "CODE REFUSÉ",
        message: "Le code transmis n'est pas reconnu.",
        instruction: "Reprenez la séquence avec la clé alphabétique puis essayez à nouveau.",
        prompt: "Quelle ville est transmise par la station ?", answerEnabled: true,
        transmission: MISSION.M06.transmission || "2 · 5 · 18 · 12 · 9 · 14", decoderHint: "1=A · 2=B · 3=C · … · 26=Z" }) };
  }
  const contribution = Number.isFinite(result.agencyPoints) ? Number(result.agencyPoints.toFixed(2)) : 0;
  let instruction = result.historicalCompletion ? "Numbers Station était déjà accomplie. Aucun gain recalculé."
    : result.alreadyComplete ? `Gain déjà enregistré : ${result.points} points personnels et ${contribution} points agence. Aucun nouveau versement.`
    : `+${result.points} points personnels ajoutés à votre dossier. +${contribution} points agence${V3.context.getStore()?.session?.classicV3 ? " (brut ; ajustement au classement)" : " (prorata appliqué à ce gain)"}.`;
  if (result.nextMissionPending) instruction += " Gain enregistré ; contactez l'organisateur si la mission suivante ne démarre pas.";
  return { ok: true, status: "SUCCESS", alreadyComplete: !!result.alreadyComplete,
    nextMissionPending: !!result.nextMissionPending,
    message: result.alreadyComplete ? "Numbers Station déjà accomplie." : "Numbers Station accomplie.",
    operation: operationBase("M06", location, { screenType: "SUCCESS", tone: "success", classification: "MISSION ACCOMPLIE",
      stateLabel: "OBJECTIF VALIDÉ", message: result.alreadyComplete ? "Votre réussite est conservée." : "Le code transmis a été accepté par votre agence.",
      instruction, intelReward: result.intelReward || null }) };
}


// Lot 09d: Safe Route only. Eyes Only deliberately stays unweighted.
const safeRouteAward = require("./lib/safe-route-award").createSafeRouteAward({
  db, Timestamp, HttpsError, getMission: () => MISSION.M05,
  normalizePlayerMissions, withMissionCompletion
});
async function finishSafeRouteOutcome(result, sessionId, playerId) {
  if (result.award) {
    try {
      await ensurePersonalTimedMissionStarted(sessionId, playerId);
      result.nextMissionPending = false;
    } catch (_) { result.nextMissionPending = true; }
  }
  return result;
}


// Lot 09e: M13 only, preserving the shared game clock and M04 exception.
const courseExpressAward = require("./lib/course-express-award").createCourseExpressAward({
  db, Timestamp, HttpsError, getMission: () => MISSION.M13,
  normalizePlayerMissions, withMissionCompletion, withPersonalMissionExit,
  gameElapsedMs, timestampMs, nowMs: () => Date.now()
});
async function finishCourseExpressOutcome(result, sessionId, playerId) {
  if (result.award || result.expired) {
    try {
      await ensurePersonalTimedMissionStarted(sessionId, playerId);
      result.nextMissionPending = false;
    } catch (_) { result.nextMissionPending = true; }
  }
  return result;
}


// Shared block for both intel missions. M04 deliberately remains unweighted.
const intelMissionAwards = require("./lib/intel-mission-awards").createIntelMissionAwards({
  db, Timestamp, HttpsError, getMission: id => MISSION[id],
  normalizePlayerMissions, withMissionCompletion, normalizeAnswer
});
async function submitIntelMissionAward(input) {
  const result = await intelMissionAwards.submit(input);
  if (result.handled && result.status === "SUCCESS" && result.award) {
    try {
      await ensurePersonalTimedMissionStarted(input.sessionId, input.playerId);
      result.nextMissionPending = false;
    } catch (_) { result.nextMissionPending = true; }
  }
  return result;
}
function intelMissionAwardResponse(result, intelAvailabilityPending = false) {
  let message;
  if (result.status === "FAIL") {
    message = "Renseignement non authentifié. Votre source est peut-être mal informée… ou elle vous ment.";
  } else if (result.historicalCompletion) {
    message = "Cette mission était déjà accomplie. Aucun gain recalculé.";
  } else if (result.alreadyComplete) {
    message = "Réussite déjà enregistrée. Aucun nouveau versement.";
  } else {
    message = `${MISSION[result.missionId].name} accomplie. +${result.points} points personnels et +${Number(result.agencyPoints.toFixed(2))} points agence.`;
  }
  if (result.nextMissionPending) message += " Gain enregistré ; contactez l'organisateur si la mission suivante ne démarre pas.";
  if (intelAvailabilityPending) message += " La mise à jour des sources reste à vérifier par l'organisateur.";
  return { ok: true, status: result.status, message, alreadyComplete: !!result.alreadyComplete,
    nextMissionPending: !!result.nextMissionPending, intelAvailabilityPending,
    ...(result.award ? { points: result.points, agencyPoints: result.agencyPoints } : {}) };
}


// Shared contact block, including M01 completions after a participant departure.
const contactMissionAwards = require("./lib/contact-mission-awards").createContactMissionAwards({
  db, Timestamp, HttpsError, getMissions: () => MISSION, normalizePlayerMissions, withMissionCompletion, canonicalAgentCode
});
async function finishContactResult(result, sessionId, missionId, viewerId, reconciliationPending = false) {
  let fullCellPending = false, nextMissionPending = false;
  if (result.status === "CONFIRMED") {
    if (missionId === "M01") {
      try { await syncFullCellForAgency(sessionId, result.agencyId); }
      catch (_) { fullCellPending = true; }
    }
    const followUps = new Set([...(result.completedPlayerIds || []), ...(result.awards || []).map(a => a.playerId)]);
    for (const id of followUps) {
      try { await ensurePersonalTimedMissionStarted(sessionId, id); }
      catch (_) { nextMissionPending = true; }
    }
  }
  const own = (result.awards || []).find(a => a.playerId === viewerId);
  let message = result.message;
  if (own) message += ` +${own.points} points personnels et +${Number(own.agencyPoints.toFixed(2))} points agence.`;
  if (fullCellPending || nextMissionPending) message += " Rencontre enregistrée ; le suivi de mission reste à vérifier par l'organisateur.";
  if (reconciliationPending) message += " La mise à jour des disponibilités reste à vérifier.";
  return { ...result, message, fullCellPending, nextMissionPending, reconciliationPending };
}


// Infiltration: personal contribution is weighted; actual stolen points are not.
const infiltrationAward = require("./lib/infiltration-award").createInfiltrationAward({
  db, Timestamp, HttpsError, getMission: () => MISSION.M14,
  normalizePlayerMissions, withMissionCompletion, infiltrationIntelFromTarget
});
exports.getAgencyScoreBreakdown = onCall(infiltrationAward.report);
async function finishInfiltrationOutcome(result, sessionId, playerId) {
  if (result.receiptId) {
    try { await ensurePersonalTimedMissionStarted(sessionId, playerId); result.nextMissionPending = false; }
    catch (_) { result.nextMissionPending = true; }
  }
  return result;
}
function infiltrationResponse(result) {
  let message;
  if (result.historicalCompletion) message = "Infiltration était déjà accomplie. Aucun gain recalculé et aucun nouveau transfert.";
  else if (result.alreadyComplete) message = "Infiltration déjà enregistrée. Aucun nouveau gain, transfert ou renseignement ajouté.";
  else message = (result.stolenPoints > 0
      ? `Infiltration réussie : ${Number(result.stolenPoints.toFixed(2))} points transférés du ${result.targetAgencyId} à votre agence.`
      : "Infiltration réussie. Aucun point transféré.") +
    ` +${result.personalPoints} points personnels ; +${Number(result.agencyPoints.toFixed(2))} points de contribution à votre agence.`;
  if (result.nextMissionPending) message += " Gain et renseignement enregistrés ; le suivi de la mission suivante reste à vérifier.";
  return { ok: true, ...result, message, nextMissionPending: !!result.nextMissionPending };
}


// New gameplay phase 1: assigned places, no protocol penalty or new final yet.
const courseExpressDestinations = require("./lib/course-express-destinations").createCourseExpressDestinations({
  db, Timestamp, HttpsError, normalizePlayerMissions, getMission: () => MISSION.M13, gameElapsedMs
});


// Requested gameplay phase 1. Configured explicitly before a new test session.
const collectedInfo = require("./lib/collected-info").createCollectedInfo({
  db, Timestamp, HttpsError, nowMs: () => Date.now()
});
exports.getCollectedInfoConfig = onCall(collectedInfo.getConfig);
exports.configureCollectedInfo = onCall(collectedInfo.configure);
exports.submitCollectedInfo = onCall(collectedInfo.submit);


// Final letters are independent of collected-info and Course Express policies.
const checkmateLetters = require("./lib/checkmate-letters").createCheckmateLetters({
  db, Timestamp, HttpsError, getMissions: () => MISSION, nowMs: () => Date.now()
});
exports.getCheckmateLettersStatus = onCall(checkmateLetters.status);
exports.syncCheckmateLettersOnPlayer = onDocumentWritten({
  document: "sessions/{sessionId}/players/{playerId}", region: "europe-west1"
}, async event => {
  const before = event.data?.before?.exists ? event.data.before.data() : null;
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  if (!after?.agencyId) return;
  const signature = p => JSON.stringify([p?.participation, p?.missions, p?.activeMissionIds, p?.completedMissionIds]);
  if (signature(before) !== signature(after)) await checkmateLetters.syncLetters(event.params.sessionId, after.agencyId);
});
exports.syncCheckmateLettersOnSession = onDocumentWritten({
  document: "sessions/{sessionId}", region: "europe-west1"
}, async event => {
  const before = event.data?.before?.exists ? event.data.before.data() : null;
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  if (after?.checkmateLetters?.version !== 1 || after.status !== "RUNNING" ||
      (before?.status === after.status && before?.registrationRevision === after.registrationRevision)) return;
  await Promise.all(AGENCY_ORDER.map(agencyId => checkmateLetters.syncLetters(event.params.sessionId, agencyId)));
});

// Server-bound agency grant. Security Rules also verify live ownership.
exports.prepareAgencyMissionAccess = onCall(require("./lib/agency-access").createAgencyAccess({ db, Timestamp, HttpsError }));

// Classic V3 controls never accept a score amount or mutate historical sessions.
const classicV3Control = require("./lib/classic-v3-control").createControl({db, Timestamp, HttpsError, gameElapsedMs});
exports.classicV3Command = onCall(classicV3Control.command);
exports.classicV3Report = onCall(classicV3Control.report);
exports.classicV3Reveal = onCall(classicV3Control.reveal);
exports.classicV3Heartbeat = onCall(classicV3Control.heartbeat);
exports.classicV3Build = onCall(async request => { requireOrganizer(request); return {version: V3.VERSION, rulesVersion: "classic-v3-rc1", humanValidated: false}; });

const classicScanOperation = require("./lib/scan-operation").createScanOperation({db,Timestamp,HttpsError});

async function assertV3Running(tx, sessionRef) {
  if(!V3.context.getStore()?.session?.classicV3)return;
  const ctx=V3.context.getStore();
  const snap=await tx.get(sessionRef);
  if(ctx.playerId) {
    const player=await tx.get(sessionRef.collection("players").doc(ctx.playerId));
    if(!player.exists||player.data().uid!==ctx.uid||player.data().participation?.status!=="ACTIVE")throw new HttpsError("permission-denied","Terminal non autorisé.");
  }
  if(!snap.exists||snap.data().status!=="RUNNING")throw new HttpsError("failed-precondition","La partie n'est plus en cours.");
}

exports.classicV3PrepareFlash = onCall(async request => {
  requireOrganizer(request);
  const d=request.data||{};
  if(!V3.context.getStore()?.session?.classicV3 || !AGENCY_ORDER.includes(d.agencyId) || typeof d.reason!=="string" || d.reason.trim().length<5)throw new HttpsError("invalid-argument","Session V3, agence et motif requis.");
  const result=await activateFlashTransmissionForAgency(d.sessionId,d.agencyId);
  await logEvent(d.sessionId,{type:"ORGANIZER_INTERVENTION",operatorUid:request.auth.uid,action:"PREPARE_FLASH",missionId:"M11",agencyId:d.agencyId,reason:d.reason.trim().slice(0,500),pointsDelta:0});
  return {ok:true,...result};
});

exports.classicV3RejectContact = onCall(async request => {
  requireAuth(request);
  const d=request.data||{};
  if(!V3.context.getStore()?.session?.classicV3 || !/^[A-Za-z0-9_-]{1,128}$/.test(d.contactId||"") || !/^[A-Za-z0-9_-]{1,128}$/.test(d.playerId||""))throw new HttpsError("invalid-argument","Demande V3 invalide.");
  const ref=db.collection("sessions").doc(d.sessionId), contactRef=ref.collection("contacts").doc(d.contactId);
  return db.runTransaction(async tx=>{
    await assertV3Running(tx,ref);
    const snap=await tx.get(contactRef);
    if(!snap.exists)throw new HttpsError("not-found","Demande introuvable.");
    const c=snap.data();
    if(c.sourceMission!=="M07" || !(c.participantIds||[]).includes(d.playerId) || c.requestedByPlayerId===d.playerId)throw new HttpsError("permission-denied","Seul le destinataire peut refuser.");
    if(c.status==="REJECTED")return {ok:true,status:"REJECTED",message:"Contact déjà refusé."};
    if(c.status!=="PENDING")throw new HttpsError("failed-precondition","Cette demande n'est plus en attente.");
    const now=Timestamp.now();
    tx.update(contactRef,{status:"REJECTED",rejectedAt:now});
    tx.set(ref.collection("players").doc(d.playerId).collection("notifications").doc(d.contactId),{status:"REJECTED",read:true,rejectedAt:now},{merge:true});
    tx.set(ref.collection("players").doc(c.requestedByPlayerId).collection("notifications").doc(`DECLINED_${d.contactId}`),{type:"CONTACT_RESULT",category:"MISSION",missionId:"M07",status:"REJECTED",title:"Contact refusé",message:"Votre interlocuteur a refusé la demande. Rencontrez un autre agent éligible.",read:false,createdAt:now});
    tx.set(ref.collection("events").doc(`CONTACT_DECLINED_${d.contactId}`),{type:"CONTACT_DECLINED",missionId:"M07",contactId:d.contactId,playerId:d.playerId,createdAt:now});
    return {ok:true,status:"REJECTED",message:"Contact refusé, aucun point modifié."};
  });
});
