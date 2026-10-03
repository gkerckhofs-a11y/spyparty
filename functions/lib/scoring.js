"use strict";

/**
 * Pure score calculations for new sessions. No Firebase access or persistence.
 * The caller must use explicit participation state, not browser connectivity,
 * and record the award once in a transaction (integration is a separate lot).
 */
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
function calculatePersonalAward({ points, activeAgencyParticipants } = {}) {
  validatePoints(points);
  if (!Number.isSafeInteger(activeAgencyParticipants) || activeAgencyParticipants < 1) {
    throw new RangeError("Le nombre de participants doit être un entier strictement positif.");
  }

  // Divide first to avoid overflow for large valid inputs when possible.
  const agencyPoints = (points / activeAgencyParticipants) * REFERENCE_AGENCY_SIZE;
  if (!Number.isFinite(agencyPoints)) {
    throw new RangeError("La contribution calculée dépasse la capacité numérique.");
  }

  return Object.freeze({
    policyVersion: SCORE_POLICY_VERSION,
    kind: "PERSONAL",
    rawPoints: points,
    personalPoints: points,
    agencyPoints,
    agencyParticipantsAtAward: activeAgencyParticipants,
    referenceAgencySize: REFERENCE_AGENCY_SIZE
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

module.exports = {
  SCORE_POLICY_VERSION,
  REFERENCE_AGENCY_SIZE,
  calculatePersonalAward,
  calculateCollectiveAward
};
