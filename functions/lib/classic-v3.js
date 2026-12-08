"use strict";
const { AsyncLocalStorage } = require("node:async_hooks");
const crypto = require("node:crypto");
const context = new AsyncLocalStorage();
const VERSION = "classic-3.0.0-rc.1";
const POLICY = "classic-v3-frozen-roster";
const AGENCIES = ["SIS", "CIA", "KGB", "SDECE"];
const PERSONAL = ["M01", "M03", "M13", "M04", "M07", "M14", "M05", "M06", "M08", "M09"];
const PRESETS = Object.freeze({ CLASSIC: { minutes: 150, quorum: 1, flashMode: "CLASSIC" },
  GRAND_GROUPE_120: { minutes: 120, quorum: 0.8, flashMode: "CLASSIC", experimental: true } });
function manifest(input = {}, missions) {
  const preset = input.preset || "CLASSIC", base = PRESETS[preset];
  if (!base) throw new RangeError("Format Classic inconnu.");
  const minutes = input.minutes ?? base.minutes, quorum = input.quorum ?? base.quorum;
  const flashMode = input.flashMode || base.flashMode;
  if (![90,120,150].includes(minutes) || ![0.8,1].includes(quorum) || !["CLASSIC","CELLS"].includes(flashMode)) throw new RangeError("Format, quorum ou mode Flash invalide.");
  const personal = input.personalMissions || PERSONAL;
  if (!Array.isArray(personal) || personal[0] !== "M01" || new Set(personal).size !== personal.length || personal.some(id => !PERSONAL.includes(id))) throw new RangeError("Parcours personnel invalide : M01 obligatoire en premier.");
  // Evidence-producing operations cannot be removed while Checkmate requires them.
  if (["M04","M06","M08","M09"].some(id => !personal.includes(id))) throw new RangeError("Checkmate exige les sources M04, M06, M08 et M09.");
  const frozen = JSON.parse(JSON.stringify(missions));
  for (const id of PERSONAL) frozen[id].enabled = personal.includes(id);
  for (const id of ["M02","M10","M15","M11","M12"]) if (frozen[id]?.enabled === false) throw new RangeError("La chaîne collective doit rester complète.");
  frozen.M10.windowSeconds = input.timers?.M10 ?? frozen.M10.windowSeconds ?? 300;
  frozen.M15.durationMinutes = input.timers?.M15 ?? frozen.M15.durationMinutes ?? 7; frozen.M15.requiredScans = 3;
  frozen.M11.durationMinutes = input.timers?.M11 ?? frozen.M11.durationMinutes ?? 15;
  frozen.M13.durationMinutes = input.timers?.M13 ?? frozen.M13.durationMinutes ?? 5;
  if(!Number.isInteger(frozen.M10.windowSeconds)||frozen.M10.windowSeconds<30||frozen.M10.windowSeconds>3600 || ["M11","M13","M15"].some(id=>!Number.isFinite(frozen[id].durationMinutes)||frozen[id].durationMinutes<1||frozen[id].durationMinutes>60)) throw new RangeError("Durée de mission invalide.");
  frozen.M06.transmission = Array.from(frozen.M06.answer.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase()).map(ch=>/[A-Z]/.test(ch)?String(ch.charCodeAt(0)-64):ch).join(" · ");
  frozen.M06.decoderHint = "1=A · 2=B · 3=C · … · 26=Z";
  frozen.M13.instruction = "Rejoignez vos deux postes distincts. Le chrono commence au premier scan valide. Marche uniquement.";
  frozen.M14.instruction = "Bluffez et scannez une carte visible, sans contact. Aucun arrachage, poursuite, fouille de sac ou de téléphone. Une cible ne rapporte qu'une fois à votre agence.";
  const value = { version: VERSION, preset, minutes, quorum, flashMode, personalMissions: personal,
    scorePolicy: POLICY, experimental: preset !== "CLASSIC" || flashMode === "CELLS", missions: frozen,
    retentionDays: null, humanValidated: false };
  return { ...value, sha256: crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex") };
}
function publicManifest(value, metadata) {
  const { missions, eligibleRoster, ...safe } = value;
  return { ...safe, missions: metadata }; // Never put answer pools or final secrets on the session document.
}
function uniqueHint(value, pool, baseHint) {
  const alternatives = [...new Set(pool)].filter(other => other !== value && baseHint(other) === baseHint(value));
  let suffix = "";
  for (let i=1; alternatives.length && i<Array.from(value).length; i++) {
    const letter = Array.from(value)[i];
    suffix += ` · lettre ${i+1} : ${letter}`;
    for (let j=alternatives.length-1;j>=0;j--) if (Array.from(alternatives[j])[i] !== letter) alternatives.splice(j,1);
  }
  if (alternatives.length) throw new RangeError("Pool de renseignements ambigu.");
  return baseHint(value) + suffix;
}
function cellGroups(ids) {
  if (ids.length < 2) throw new RangeError("Flash exige deux participants.");
  const count = ids.length >= 8 ? Math.min(4, Math.floor(ids.length/4)) : 1;
  const sizes = Array.from({length:count}, (_,i) => Math.floor(ids.length/count) + (i >= count-ids.length%count ? 1 : 0));
  let offset=0; return sizes.map(n => { const cell=ids.slice(offset,offset+n); offset+=n; return cell; });
}
function ranking(scores, roster, transfers = {}) {
  const counts = AGENCIES.map(a => typeof roster?.[a] === "number" ? roster[a] : roster?.[a]?.length ?? 0), positive=counts.filter(n=>n>0);
  if (!positive.length) throw new RangeError("Effectif de départ non figé.");
  const reference = Math.min(...positive);
  const rows = AGENCIES.map((agencyId,i) => {
    const s=scores[agencyId] || {}, p=Number(s.personalPoints||0), net=Number(s.agencyBonus||0), t=Number(transfers[agencyId]||0);
    if (![p,net,t].every(Number.isFinite) || p<0 || Math.abs(Number(s.score||0)-p-net)>1e-7) throw new RangeError("Comptabilité incohérente.");
    return { agencyId, eligible: counts[i], reference, personal:p, collective:net-t, transfers:t,
      raw:p+net, adjusted:counts[i] ? p*reference/counts[i]+net : null };
  }).sort((a,b)=>(b.adjusted ?? -Infinity)-(a.adjusted ?? -Infinity));
  rows.forEach((r,i)=>{r.rank=r.adjusted===null?null:i>0&&Math.abs(r.adjusted-rows[i-1].adjusted)<1e-9?rows[i-1].rank:i+1;});
  return rows;
}
module.exports = { context, VERSION, POLICY, AGENCIES, PRESETS, manifest, publicManifest, uniqueHint, cellGroups, ranking };
