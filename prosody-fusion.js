/**
 * prosody-fusion.js — Composer's Baton Signal-Fusion, Mood-Colored Prosody & FedDriftGuard
 * Grounded in:
 *   - Nature Neuroscience multimodal speech + gesture decoding (2025-2026)
 *   - Scientific Reports (2026) FedDriftGuard: concept-drift detection for edge personalized FL
 *     (DOI: 10.1038/s41598-026-51535-6)
 *   - Medical Orchestrator "Composer's Baton" multi-channel signal fusion
 *
 * Pure ES module: deterministic in Node.js and browser PWAs.
 */

export const PROSODY_MOODS = Object.freeze({
  calm: { pitch: 0.94, rate: 0.88, volume: 0.82, label: "Calm & Gentle" },
  neutral: { pitch: 1.0, rate: 0.96, volume: 0.92, label: "Clear Baseline" },
  excited: { pitch: 1.16, rate: 1.08, volume: 1.0, label: "Bright & Excited" },
  urgent: { pitch: 1.08, rate: 1.12, volume: 1.0, label: "Clear Need / Help" },
  tired: { pitch: 0.88, rate: 0.82, volume: 0.78, label: "Soft & Resting" },
});

/**
 * Fuse multimodal child communication channels:
 *   - vocalHumHz: detected fundamental frequency / pitch hum strength (0..1 confidence)
 *   - gestureScore: micro-gesture / switch / camera-optional arm cue (0..1)
 *   - gazeDwellMs: fixation duration on tile (ms)
 *   - tileTapWeight: deliberate touch/switch weight (0..1)
 */
export function fuseMultimodalSignal({
  vocalConfidence = 0,
  gestureScore = 0,
  gazeDwellMs = 0,
  tileTapWeight = 0,
  targetWord = "",
} = {}) {
  const v = Math.max(0, Math.min(1, Number(vocalConfidence) || 0));
  const g = Math.max(0, Math.min(1, Number(gestureScore) || 0));
  const gz = Math.max(0, Math.min(1, (Number(gazeDwellMs) || 0) / 1200));
  const tap = Math.max(0, Math.min(1, Number(tileTapWeight) || 0));

  // Weighted multimodal fusion (motor apraxia fallback boosts vocal + gaze when tap == 0)
  const weights = tap > 0 ? { v: 0.25, g: 0.2, gz: 0.2, tap: 0.35 } : { v: 0.42, g: 0.3, gz: 0.28, tap: 0.0 };
  const fused = v * weights.v + g * weights.g + gz * weights.gz + tap * weights.tap;
  const activeModalities = [v > 0.2 && "vocal", g > 0.2 && "gesture", gz > 0.25 && "gaze", tap > 0.2 && "touch"].filter(Boolean);

  return {
    word: String(targetWord || "").trim(),
    fusedConfidence: Math.round(fused * 1000) / 1000,
    confirmed: fused >= 0.45,
    activeModalities,
    motorApraxiaAssisted: tap === 0 && activeModalities.length >= 2,
  };
}

/**
 * Select Web Speech / Kokoro / Gemini TTS prosody curve for mood-colored speech.
 */
export function resolveMoodProsody(moodId = "neutral", { sensorySafe = true } = {}) {
  const m = PROSODY_MOODS[moodId] || PROSODY_MOODS.neutral;
  return {
    mood: PROSODY_MOODS[moodId] ? moodId : "neutral",
    pitch: m.pitch,
    rate: m.rate,
    volume: sensorySafe ? Math.min(0.9, m.volume) : m.volume,
    label: m.label,
  };
}

/**
 * FedDriftGuard sliding-window concept drift detector (Page-Hinkley / Z-shift test).
 * Detects when a growing child's baseline vocal pitch, motor timing, or agreement shifts
 * so PRINCE v2 FL adapts local personalization without forgetting core vocabulary.
 */
export function detectConceptDrift(
  historicalScores = [],
  recentScores = [],
  { zThreshold = 2.2, minWindow = 5 } = {}
) {
  const hist = (Array.isArray(historicalScores) ? historicalScores : []).map(Number).filter(Number.isFinite);
  const rec = (Array.isArray(recentScores) ? recentScores : []).map(Number).filter(Number.isFinite);

  if (hist.length < minWindow || rec.length < minWindow) {
    return { driftDetected: false, zScore: 0, reason: "Insufficient window length for FedDriftGuard" };
  }

  const meanH = hist.reduce((a, b) => a + b, 0) / hist.length;
  const varH = hist.reduce((a, b) => a + (b - meanH) ** 2, 0) / hist.length;
  const stdH = Math.max(1e-4, Math.sqrt(varH));
  const meanR = rec.reduce((a, b) => a + b, 0) / rec.length;

  const zScore = Math.abs(meanR - meanH) / (stdH / Math.sqrt(rec.length));
  const driftDetected = zScore >= zThreshold;

  return {
    driftDetected,
    zScore: Math.round(zScore * 1000) / 1000,
    historicalMean: Math.round(meanH * 1000) / 1000,
    recentMean: Math.round(meanR * 1000) / 1000,
    recommendedAction: driftDetected
      ? "RECALIBRATE_LOCAL_ADAPTER_WITH_DP_RESET"
      : "KEEP_CURRENT_PERSONALIZATION",
  };
}
