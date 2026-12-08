"use strict";

/**
 * Pure score calculations for new sessions. No Firebase access or persistence.
 * The caller must use explicit participation state, not browser connectivity,
 * and record the award once in a transaction (integration is a separate lot).
 */
const V3 = require("./classic-v3");
const SCORE_POLICY_VERSION = "agency-prorata-v1";
const REFERENCE_AGENCY_SIZE = 10;

function validatePoints(points) {
  if (typeof points !== "number" || !Number.isFinite(points) || points < 0) {
    throw new RangeError("Les points doivent être un nombre fini positif ou nul.");
  }
}

/**
 * Calculate one personal reward at the membership count observed at award time.
 * Do not reapply this calculation to historical awards after membership changes.
 * Do not round here: rounding is reserved for display.
 * @param {{points: number, activeAgencyParticipants: number}} input
 * @returns {Readonly<{policyVersion: string, kind: string, rawPoints: number,
 *   personalPoints: number, agencyPoints: number,
 *   agencyParticipantsAtAward: number, referenceAgencySize: number}>}
 */
function calculatePersonalAward({ points, activeAgencyParticipants, policyVersion } = {}) {
  const v3 = (policyVersion || V3.context.getStore()?.session?.classicV3?.scorePolicy) === V3.POLICY;
  validatePoints(points);
  if (!Number.isSafeInteger(activeAgencyParticipants) || activeAgencyParticipants < 1) {
    throw new RangeError("Le nombre de participants doit être un entier strictement positif.");
  }

  // Divide first to avoid overflow for large valid inputs when possible.
  const agencyPoints = v3 ? points : (points / activeAgencyParticipants) * REFERENCE_AGENCY_SIZE;
  if (!Number.isFinite(agencyPoints)) {
    throw new RangeError("La contribution calculée dépasse la capacité numérique.");
  }

  return Object.freeze({
    policyVersion: v3 ? V3.POLICY : SCORE_POLICY_VERSION,
    kind: "PERSONAL",
    rawPoints: points,
    personalPoints: points,
    agencyPoints,
    agencyParticipantsAtAward: activeAgencyParticipants,
    referenceAgencySize: v3 ? activeAgencyParticipants : REFERENCE_AGENCY_SIZE
  });
}

/**
 * Calculate a collective bonus earned once by an agency. Never normalize it
 * by membership. This helper does NOT decide eligibility (including empty
 * agencies), mission completion or idempotence; those belong to the engine.
 * Point theft/transfers are deliberately outside these two reward helpers.
 * @param {{points: number}} input
 * @returns {Readonly<{policyVersion: string, kind: string, rawPoints: number,
 *   personalPoints: number, agencyPoints: number}>}
 */
function calculateCollectiveAward({ points } = {}) {
  validatePoints(points);
  return Object.freeze({
    policyVersion: SCORE_POLICY_VERSION,
    kind: "COLLECTIVE",
    rawPoints: points,
    personalPoints: 0,
    agencyPoints: points
  });
}

function awardParticipantCount(session, rows, agencyId) {
  if(session.classicV3) {
    const count=session.eligibleCounts?.[agencyId];
    if(!Number.isInteger(count)||count<1||count>120)throw new RangeError("Effectif de départ invalide.");
    return count;
  }
  return require("./participation").countActiveParticipants(rows,agencyId);
}
module.exports = {
  awardParticipantCount,
  SCORE_POLICY_VERSION,
  REFERENCE_AGENCY_SIZE,
  calculatePersonalAward,
  calculateCollectiveAward
};
