import fs from "node:fs";

const functions = fs.readFileSync(new URL("../functions/index.js", import.meta.url), "utf8");
const app = fs.readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const firebase = JSON.parse(fs.readFileSync(new URL("../firebase.json", import.meta.url), "utf8"));
const imageImporter = fs.readFileSync(new URL("./import-legacy-images.mjs", import.meta.url), "utf8");

const missions = Array.from({ length: 12 }, (_, i) => `M${String(i + 1).padStart(2, "0")}`);
const exportsExpected = [
  "createSession", "startSession", "pauseSession", "resumeSession", "stopSession",
  "claimAgent", "acceptMission", "submitFamilyContact", "requestForeignContact",
  "confirmForeignContact", "scanLocation", "submitMissionAnswer", "submitIntelMission",
  "submitCheckmate", "getOrganizerSettings", "saveAppSettings", "saveAgencySettings",
  "saveLocationSettings", "saveMissionSettings"
];

let ok = true;
for (const id of missions) {
  if (!functions.includes(`${id}: {`) || !app.includes(`${id}: {`)) {
    console.error(`Mission manquante dans le build : ${id}`);
    ok = false;
  }
}
for (const name of exportsExpected) {
  if (!functions.includes(`exports.${name} =`)) {
    console.error(`Cloud Function manquante : ${name}`);
    ok = false;
  }
}
for (const marker of ["Studio de paramétrage", "saveMissionSettings", "displayAgentCode", "currentPlayerSessionId", "agencyLogoUrl", "mission-image"]) {
  if (!app.includes(marker)) {
    console.error(`Marqueur dashboard/correctif manquant : ${marker}`);
    ok = false;
  }
}
for (const secret of ["FALCON", "BERLIN", "ORPHEUS", "VOLGA", "CARSON"]) {
  if (app.includes(secret)) {
    console.error(`Secret de mission exposé dans public/app.js : ${secret}`);
    ok = false;
  }
}
for (const marker of ["assets/legacy", "gameLogoUrl", "backgroundUrl", "imageUrl"]) {
  if (!imageImporter.includes(marker)) {
    console.error(`Importeur d'images incomplet : ${marker}`);
    ok = false;
  }
}
if (firebase.functions?.runtime !== "nodejs22") {
  console.error("Runtime attendu : nodejs22");
  ok = false;
}
if (!ok) process.exit(1);
console.log("BUILD CHECK OK · ADMIN STUDIO 0.3.1 · VISUELS LEGACY · M01–M12 · Node 22");
