/**
 * biofeedback-core.js — PulseSky Closed-Loop Wearable Arousal & Rhythmic Haptic Entrainment
 * Grounded in:
 *   - Closed-Loop Rhythmic Haptic Biofeedback (arXiv:2507.02432v1, 2025)
 *   - Autonomic pre-meltdown HR/EDA prediction windows (Goodwin et al., npj Digital Medicine)
 *   - LuminAAC sensory safety invariants (off by default, MAX_CALM_GAIN = 0.35, research aid only)
 *
 * Pure ES module (no DOM, no network) so it runs in both browser PWAs and Node.js tests.
 */

export const BIOFEEDBACK_DISCLAIMER =
  "Research & co-regulation aid only — not a medical or diagnostic device. Caregiver-controlled.";

export const HAPTIC_BOUNDS = Object.freeze({
  minTargetBpm: 48,
  maxTargetBpm: 72,
  slowdownFactor: 0.86, // 14% slower than observed HR within safe limits
  minPulseMs: 60,
  maxPulseMs: 220,
});

/**
 * Compute resting heart-rate baseline and instantaneous arousal state.
 * @param {Array<{hr: number, t?: number, moving?: boolean}>} samples
 * @param {{restingHr?: number|null}} opts
 */
export function assessArousalWindow(samples = [], { restingHr = null } = {}) {
  const valid = (Array.isArray(samples) ? samples : [])
    .map((s) => ({
      hr: Number(s?.hr),
      t: Number(s?.t) || 0,
      moving: Boolean(s?.moving),
    }))
    .filter((s) => Number.isFinite(s.hr) && s.hr >= 35 && s.hr <= 220);

  if (valid.length === 0) {
    return {
      status: "insufficient_data",
      arousalScore: 0,
      baselineBpm: restingHr && Number.isFinite(Number(restingHr)) ? Number(restingHr) : 78,
      currentBpm: null,
      stillElevated: false,
      sensoryThrottle: 0,
      disclaimer: BIOFEEDBACK_DISCLAIMER,
    };
  }

  const sortedHrs = valid.map((s) => s.hr).sort((a, b) => a - b);
  const medianBaseline = sortedHrs[Math.floor(sortedHrs.length / 2)];
  const base = restingHr && Number.isFinite(Number(restingHr)) ? Number(restingHr) : medianBaseline;

  const latest = valid[valid.length - 1];
  const delta = latest.hr - base;
  // Normalize 0..1 arousal score (0 at <= baseline, 1 at +35 bpm above resting while still)
  const rawScore = Math.max(0, Math.min(1, delta / 35));
  const stillFactor = latest.moving ? 0.55 : 1.0;
  const arousalScore = Math.round(rawScore * stillFactor * 1000) / 1000;

  let status = "regulated";
  if (arousalScore >= 0.65) status = "elevated_co_regulate";
  else if (arousalScore >= 0.35) status = "rising_watch";

  const sensoryThrottle = Math.round(Math.min(0.85, arousalScore * 0.9) * 1000) / 1000;

  return {
    status,
    arousalScore,
    baselineBpm: Math.round(base),
    currentBpm: Math.round(latest.hr),
    stillElevated: !latest.moving && delta >= 20,
    sensoryThrottle,
    disclaimer: BIOFEEDBACK_DISCLAIMER,
  };
}

/**
 * Derive a calming rhythmic haptic pulse pattern ([vibrateMs, pauseMs, ...])
 * slightly slower than current HR to encourage autonomic entrainment.
 * Returns empty array if haptics disabled or BPM invalid.
 */
export function computeHapticCadence(
  currentBpm,
  { enabled = false, cycles = 2, pulseMs = 110 } = {}
) {
  if (!enabled) return { pattern: [], targetBpm: null, periodMs: null };
  const hr = Number(currentBpm);
  if (!Number.isFinite(hr) || hr < 35 || hr > 220) {
    return { pattern: [], targetBpm: null, periodMs: null };
  }

  const targetBpm = Math.round(
    Math.max(HAPTIC_BOUNDS.minTargetBpm, Math.min(HAPTIC_BOUNDS.maxTargetBpm, hr * HAPTIC_BOUNDS.slowdownFactor))
  );
  const periodMs = Math.round(60000 / targetBpm);
  const vib = Math.max(HAPTIC_BOUNDS.minPulseMs, Math.min(HAPTIC_BOUNDS.maxPulseMs, Math.round(pulseMs)));
  const pause = Math.max(250, periodMs - vib);

  const count = Math.max(1, Math.min(6, Math.round(cycles)));
  const pattern = [];
  for (let i = 0; i < count; i++) {
    pattern.push(vib);
    if (i < count - 1) pattern.push(pause);
  }
  return { pattern, targetBpm, periodMs };
}

/**
 * Map arousal assessment to synchronized Calm Room / Game sensory parameters.
 */
export function adaptSensoryEnvironment(assessment, { userCalmMode = false } = {}) {
  const score = Number(assessment?.arousalScore || 0);
  const effective = userCalmMode ? Math.max(score, 0.7) : score;
  return {
    tempoMultiplier: Math.round((1 - Math.min(0.65, effective * 0.65)) * 100) / 100,
    saturationScale: Math.round((1 - Math.min(0.55, effective * 0.55)) * 100) / 100,
    breathCycleSec: effective >= 0.5 ? 10 : 8, // 4s inhale + 6s exhale when elevated
    recommendedPreset: effective >= 0.55 ? "ocean" : "stream",
    calmGain: Math.round(Math.min(0.35, 0.14 + effective * 0.16) * 1000) / 1000,
  };
}
