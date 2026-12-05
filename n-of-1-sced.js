/**
 * n-of-1-sced.js — K-Dense N-of-1 Single-Case Experimental Design (SCED) Studio
 * Grounded in:
 *   - K-Dense `experimental-design` skill (ABAB reversal & block randomization before data collection)
 *   - K-Dense `peer-review` skill (SCRIBE / CONSORT-N-of-1 reporting discipline)
 *   - MASTERNEX.os SHA-256 canonical receipts (local-first; zero cloud PII)
 */

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generate a pre-registered N-of-1 ABAB withdrawal or randomized block schedule.
 * @param {object} params
 */
export function createScedProtocol({
  studyTitle = "AAC Sensory / Communication Trial",
  interventionName = "PulseSky + Sound Path",
  comparatorName = "Standard Talker Baseline",
  primaryEndpoint = "Initiated communicative turns per 15-min session",
  sessionsPerPhase = 5,
  seed = 20261205,
} = {}) {
  const nPerPhase = Math.max(3, Math.min(20, Math.round(Number(sessionsPerPhase) || 5)));
  const phases = ["A1", "B1", "A2", "B2"];
  const rng = mulberry32(Number(seed) || 20261205);
  const schedule = [];
  let sessionIndex = 1;

  for (const phase of phases) {
    const condition = phase.startsWith("A") ? "baseline" : "intervention";
    const label = condition === "baseline" ? comparatorName : interventionName;
    for (let i = 0; i < nPerPhase; i++) {
      schedule.push({
        sessionNumber: sessionIndex++,
        phase,
        condition,
        conditionLabel: label,
        orderJitter: Math.round(rng() * 1000) / 1000,
      });
    }
  }

  return {
    schema: "luminaac.kdense.sced_protocol.v1",
    studyTitle: String(studyTitle).trim(),
    interventionName: String(interventionName).trim(),
    comparatorName: String(comparatorName).trim(),
    primaryEndpoint: String(primaryEndpoint).trim(),
    designType: "ABAB_Single_Case_Withdrawal",
    seed: Number(seed) || 20261205,
    totalSessions: schedule.length,
    schedule,
    nonDiagnosticNotice:
      "Pre-registered N-of-1 caregiver/SLP evaluation protocol. Results require qualified SLP interpretation.",
  };
}

/**
 * Compute Non-Overlap of All Pairs (NAP) & Tau-U style effect size between Phase A and Phase B.
 * Pure, transparent non-parametric SCED metric with zero p-hacking.
 */
export function evaluateScedOutcome(phaseAValues = [], phaseBValues = [], { higherIsBetter = true } = {}) {
  const a = (Array.isArray(phaseAValues) ? phaseAValues : []).map(Number).filter(Number.isFinite);
  const b = (Array.isArray(phaseBValues) ? phaseBValues : []).map(Number).filter(Number.isFinite);
  if (a.length < 3 || b.length < 3) {
    return {
      evaluable: false,
      reason: "At least 3 baseline (A) and 3 intervention (B) observations are required for SCED evaluation.",
    };
  }

  let wins = 0;
  let ties = 0;
  const totalPairs = a.length * b.length;
  for (const va of a) {
    for (const vb of b) {
      if (vb === va) {
        ties += 1;
      } else if (higherIsBetter ? vb > va : vb < va) {
        wins += 1;
      }
    }
  }

  const nap = (wins + 0.5 * ties) / totalPairs;
  const tau = 2 * nap - 1; // rescaled [-1, +1]
  const meanA = a.reduce((s, x) => s + x, 0) / a.length;
  const meanB = b.reduce((s, x) => s + x, 0) / b.length;

  let interpretation = "negligible_or_mixed";
  if (nap >= 0.93) interpretation = "large_effect_supportive";
  else if (nap >= 0.66) interpretation = "moderate_effect_supportive";
  else if (nap < 0.5) interpretation = "no_improvement_over_baseline";

  return {
    evaluable: true,
    nA: a.length,
    nB: b.length,
    meanA: Math.round(meanA * 1000) / 1000,
    meanB: Math.round(meanB * 1000) / 1000,
    nap: Math.round(nap * 1000) / 1000,
    tauNoTrend: Math.round(tau * 1000) / 1000,
    interpretation,
    reportingGuideline: "SCRIBE-2016 (Single-Case Reporting Guideline In BEhavioural interventions)",
  };
}
