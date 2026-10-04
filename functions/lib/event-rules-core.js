"use strict";
const crypto = require("node:crypto");
const AGENCIES = Object.freeze(["SIS", "CIA", "KGB", "SDECE"]);
const MODE = 2;
const own = (v,k) => Object.prototype.hasOwnProperty.call(v,k);
function normalize(value) {
  if (typeof value !== "string" || value.length > 512) throw new TypeError("Invalid text");
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}
function options(value) {
  if (value === undefined) return null;
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some(k => !["version", "phrasePenalty", "phraseTolerance"].includes(k)) || value.version !== MODE) throw new TypeError("Invalid event rules");
  const phrasePenalty = value.phrasePenalty ?? 30, phraseTolerance = value.phraseTolerance ?? 0.9;
  if (!Number.isSafeInteger(phrasePenalty) || phrasePenalty < 0 || phrasePenalty > 500 ||
      typeof phraseTolerance !== "number" || !Number.isFinite(phraseTolerance) || phraseTolerance < 0.8 || phraseTolerance > 1) throw new TypeError("Invalid event settings");
  return { version: MODE, phrasePenalty, phraseTolerance };
}
function phraseMatches(input, expected, threshold) {
  const a = normalize(input), b = normalize(expected);
  if (!a || !b || a.length > 256 || b.length > 256) return false;
  if (a === b) return true;
  // Short phrases are exact-only; no single word or tiny fragment authenticates
  // a longer protocol. Case, accents and punctuation are normalized separately.
  if (a.length < 8 || b.length < 8) return false;
  const limit = Math.floor((1 - threshold + 1e-10) * Math.max(a.length,b.length));
  if (Math.abs(a.length - b.length) > limit) return false;
  let row = Array.from({length:b.length+1},(_,i)=>i);
  for (let i=1;i<=a.length;i++) {
    const next=[i];
    for(let j=1;j<=b.length;j++) next[j]=Math.min(next[j-1]+1,row[j]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));
    row=next;
  }
  return row[b.length] <= limit;
}
function catalogue(rows) {
  if (!Array.isArray(rows) || rows.length < 2 || rows.length > 100) throw new TypeError("At least two named locations required");
  const result = rows.map(row => {
    if (!row || !/^D\d{2}$/.test(row.id) || typeof row.name !== "string" || !row.name.trim() || row.name.length > 160) throw new TypeError("Invalid location");
    return {id:row.id,name:row.name};
  }).sort((a,b)=>a.id.localeCompare(b.id));
  if(new Set(result.map(r=>r.id)).size!==result.length)throw new TypeError("Duplicate location");
  return result;
}
function pair(locations) {
  const rows=catalogue(locations),first=crypto.randomInt(rows.length);
  let second=crypto.randomInt(rows.length-1);if(second>=first)second++;
  return [rows[first],rows[second]];
}
function checkPair(value,locations) {
  return Array.isArray(value) && value.length===2 && value[0]?.id!==value[1]?.id && value.every(p=>locations.some(l=>l.id===p?.id&&l.name===p?.name));
}
function password(length) {
  if(!Number.isSafeInteger(length)||length<1||length>120)throw new TypeError("Invalid password length");
  const alphabet="ABCDEFGHJKLMNPQRSTUVWXYZ";
  return Array.from({length},()=>alphabet[crypto.randomInt(alphabet.length)]).join("");
}
/** A stable password with one numbered letter per initial active player.
 * Newcomers receive a duplicate position; departed holders' missing positions
 * go to remaining members as backup letters. Never replace letters already seen.
 */
function reconcileLetters(previous,activeIds) {
  if(!Array.isArray(activeIds)||!activeIds.length||activeIds.length>120||new Set(activeIds).size!==activeIds.length)throw new TypeError("Invalid active roster");
  const ids=[...activeIds].sort();
  let state;
  if(!previous){
    const positions=ids.map((_,i)=>i);
    for(let i=positions.length-1;i>0;i--){const j=crypto.randomInt(i+1);[positions[i],positions[j]]=[positions[j],positions[i]];}
    state={schemaVersion:1,password:password(ids.length),assignments:Object.fromEntries(ids.map((id,i)=>[id,[positions[i]]])),complete:false};
  } else {
    if(previous.schemaVersion!==1||typeof previous.password!=="string"||!/[A-Z]+/.test(previous.password)||previous.password.length>120||!previous.assignments)throw new TypeError("Invalid letter ledger");
    state={...previous,assignments:Object.fromEntries(Object.entries(previous.assignments).map(([id,p])=>[id,[...p]]))};
    for(const p of Object.values(state.assignments))if(!Array.isArray(p)||!p.length||new Set(p).size!==p.length||p.some(i=>!Number.isSafeInteger(i)||i<0||i>=state.password.length))throw new TypeError("Invalid letter position");
    for(const id of ids)if(!own(state.assignments,id)){
      const counts=Array(state.password.length).fill(0);
      for(const other of ids)for(const i of state.assignments[other]||[])counts[i]++;
      const least=Math.min(...counts),candidates=counts.map((n,i)=>n===least?i:-1).filter(i=>i>=0);
      state.assignments[id]=[candidates[crypto.randomInt(candidates.length)]];
    }
  }
  const covered=new Set(ids.flatMap(id=>state.assignments[id]));
  for(let i=0;i<state.password.length;i++)if(!covered.has(i)){
    const receiver=[...ids].sort((a,b)=>state.assignments[a].length-state.assignments[b].length||a.localeCompare(b))[0];
    state.assignments[receiver].push(i);covered.add(i);
  }
  return state;
}
module.exports=Object.freeze({MODE,AGENCIES,options,normalize,phraseMatches,catalogue,pair,checkPair,reconcileLetters});
