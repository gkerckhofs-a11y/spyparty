"use strict";
// Agency personalPoints means contributions from personal missions, not the
// sum of player scores. agencyBonus includes collective rewards AND the net
// gameplay transfers; a negative agencyBonus is valid after an infiltration.
const AGENCIES = Object.freeze(["SIS", "CIA", "KGB", "SDECE"]);
const bounded = value => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER;
function close(a, b) {
  return bounded(a) && bounded(b) && Math.abs(a - b) <= Math.max(1e-9, Number.EPSILON * 16 * Math.max(1, Math.abs(a), Math.abs(b)));
}
function inspect(score, agencyId) {
  const issues = [];
  if (!score || typeof score !== "object" || Array.isArray(score)) issues.push("MISSING_SCORE");
  else if (score.agencyId !== undefined && score.agencyId !== agencyId) issues.push("AGENCY_MISMATCH");
  const value = key => bounded(score?.[key]) ? score[key] : null;
  const total = value("score"), personalPoints = value("personalPoints"), agencyBonus = value("agencyBonus");
  if (total === null || total < 0) issues.push("INVALID_TOTAL");
  if (personalPoints === null || personalPoints < 0) issues.push("INVALID_PERSONAL_CONTRIBUTION");
  if (agencyBonus === null) issues.push("INVALID_NET_BONUS");
  const rawSum = personalPoints !== null && agencyBonus !== null ? personalPoints + agencyBonus : null;
  const expectedScore = rawSum !== null && bounded(rawSum) ? rawSum : null;
  if (rawSum !== null && expectedScore === null) issues.push("TOTAL_OVERFLOW");
  const difference = total !== null && expectedScore !== null ? total - expectedScore : null;
  if (difference !== null && !close(total, expectedScore)) issues.push("TOTAL_MISMATCH");
  return { agencyId, score: total, personalPoints, agencyBonus, expectedScore, difference,
    consistent: issues.length === 0, issues };
}
function assertScore(score, agencyId) {
  const checked = inspect(score, agencyId);
  if (!checked.consistent) throw new RangeError("Totaux d'agence incohérents. Aucune réparation ou remise à zéro automatique.");
  return checked;
}
function add(before, amount) {
  if (!bounded(before) || !bounded(amount)) throw new RangeError("Valeur de score invalide.");
  const result = before + amount;
  if (!bounded(result) || (amount !== 0 && result === before)) throw new RangeError("Précision ou capacité du score insuffisante.");
  return result;
}
function transfer({ source, target, sourceAgencyId, targetAgencyId, agencyContribution, requestedSteal }) {
  if (!AGENCIES.includes(sourceAgencyId) || !AGENCIES.includes(targetAgencyId) || sourceAgencyId === targetAgencyId ||
      !bounded(agencyContribution) || agencyContribution < 0 || !bounded(requestedSteal) || requestedSteal < 0) throw new RangeError("Paramètres d'infiltration invalides.");
  assertScore(source, sourceAgencyId); assertScore(target, targetAgencyId);
  const stolenPoints = Math.min(requestedSteal, target.score);
  const sourceAfter = { score: add(add(source.score, agencyContribution), stolenPoints),
    personalPoints: add(source.personalPoints, agencyContribution), agencyBonus: add(source.agencyBonus, stolenPoints) };
  const targetAfter = { score: add(target.score, -stolenPoints), personalPoints: target.personalPoints,
    agencyBonus: add(target.agencyBonus, -stolenPoints) };
  assertScore(sourceAfter, sourceAgencyId); assertScore(targetAfter, targetAgencyId);
  // Only the earned personal contribution creates agency points. The same
  // unweighted stolen amount leaves the target and enters the source.
  return Object.freeze({ stolenPoints, sourceAfter: Object.freeze(sourceAfter), targetAfter: Object.freeze(targetAfter) });
}
module.exports = Object.freeze({ AGENCIES, bounded, close, inspect, assertScore, add, transfer });
