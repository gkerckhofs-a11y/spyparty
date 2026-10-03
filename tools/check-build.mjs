import fs from "node:fs";

const functions = fs.readFileSync(new URL("../functions/index.js", import.meta.url), "utf8");
const app = fs.readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const css = fs.readFileSync(new URL("../public/styles.css", import.meta.url), "utf8");
const firebase = JSON.parse(fs.readFileSync(new URL("../firebase.json", import.meta.url), "utf8"));
const imageImporter = fs.readFileSync(new URL("./import-legacy-images.mjs", import.meta.url), "utf8");

const missions = Array.from({ length: 15 }, (_, i) => `M${String(i + 1).padStart(2, "0")}`);
const exportsExpected = [
  "createSession", "startSession", "pauseSession", "resumeSession", "stopSession",
  "claimAgent", "acceptMission", "abandonMission", "submitFamilyContact", "requestForeignContact",
  "confirmForeignContact", "scanLocation", "submitMissionAnswer", "submitIntelMission",
  "submitCheckmate", "expireFlashTransmission", "expirePersonalTimedMission", "submitInfiltration", "getOrganizerSettings", "saveAppSettings",
  "saveAgencySettings", "saveLocationSettings", "saveMissionSettings", "getIntelNetworkStatus", "sendOrganizerNotification", "markNotificationsRead", "notificationEventRouter"
];

let ok = true;
const fail = message => { console.error(message); ok = false; };

for (const id of missions) {
  if (!functions.includes(`${id}: {`) || !app.includes(`${id}: {`)) {
    fail(`Mission manquante dans le build : ${id}`);
  }
}
for (const name of exportsExpected) {
  if (!functions.includes(`exports.${name} =`)) fail(`Cloud Function manquante : ${name}`);
}
for (const marker of [
  "Studio de paramétrage", "saveMissionSettings", "displayAgentCode", "currentPlayerSessionId",
  "agencyLogoUrl", "sequenceOrder", "ABANDONNER LA MISSION", "SCANNER UN QR",
  "Votre agence a encore besoin de vous", "durationMinutes", "flashCountdown", "Course Express", "Triangulation", "Infiltration", "parseAgentQr", "Centre de transmissions", "notificationBell", "sendOrganizerNotification",
  "RENSEIGNEMENT RECHERCHÉ", "intelObjectives", "Équilibrage automatique", "getIntelNetworkStatus"
]) {
  if (!app.includes(marker)) fail(`Marqueur interface manquant : ${marker}`);
}
for (const marker of [
  "withPersonalMissionExit", "missionFlowMode: \"SEQUENTIAL\"", "expireFlashTransmission",
  "expirePersonalTimedMission", "submitInfiltration", "QR_RACE", "INFILTRATION",
  "durationMinutes", "status: \"FAILED\"", "nextMissionId", "fanoutNotification", "notificationEventRouter", "stolenPoints",
  "buildAdaptiveIntelNetwork", "privateIntelObjectives", "intelNetworkProfile", "intelNetworkSummary"
]) {
  if (!functions.includes(marker)) fail(`Marqueur moteur manquant : ${marker}`);
}
for (const marker of [
  ".mission-focus-card", ".qr-scanner-modal", ".flash-countdown", ".player-identity",
  "grid-template-columns: repeat(4, 1fr)", ".notification-toast", ".notification-bell",
  ".confidential-intel-list", ".intel-network-row"
]) {
  if (!css.includes(marker)) fail(`Style Mission Flow manquant : ${marker}`);
}
for (const secret of ["FALCON", "BERLIN", "ORPHEUS", "VOLGA", "CARSON"]) {
  if (app.includes(secret)) fail(`Secret de mission exposé dans public/app.js : ${secret}`);
}
for (const marker of ["assets/legacy", "gameLogoUrl", "backgroundUrl", "imageUrl"]) {
  if (!imageImporter.includes(marker)) fail(`Importeur d'images incomplet : ${marker}`);
}
if (app.includes("T+55") || functions.includes("activationMinutes")) {
  fail("Ancienne mécanique T+55 encore présente.");
}
if (app.includes("data-action=\"accept")) {
  fail("Bouton d'acceptation encore présent dans l'interface joueur.");
}
if (firebase.functions?.runtime !== "nodejs22") fail("Runtime attendu : nodejs22");

if (!ok) process.exit(1);
console.log("BUILD CHECK OK · ADAPTIVE INTELLIGENCE 0.7 · PERSONALIZED INTEL · PLAYER-SCALED NETWORK · Node 22");
