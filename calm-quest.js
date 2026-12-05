/**
 * calm-quest.js — Accessible PulseSky Biofeedback & Breath-Paced Calm Widget
 * Coordinates biofeedback-core.js with calm-audio.js and prefers-reduced-motion.
 * Built per modern-web-guidance (native <button>, live regions, reduced-motion safe)
 * and impeccable Craft Floor invariants.
 */

import {
  assessArousalWindow,
  computeHapticCadence,
  adaptSensoryEnvironment,
} from "./biofeedback-core.js";
import { CALM_PRESETS, clampGain } from "./calm-audio.js";

export function mountCalmQuest(container, { audioController = null, onExit = null } = {}) {
  if (!container) return null;

  let hapticsOn = false;
  let running = false;
  let hapticTimer = null;
  let samples = [
    { hr: 76, t: Date.now() - 120000, moving: false },
    { hr: 78, t: Date.now() - 60000, moving: false },
    { hr: 80, t: Date.now(), moving: false },
  ];

  const section = document.createElement("section");
  section.className = "card calm-quest-panel";
  section.setAttribute("aria-labelledby", "cq-heading");
  section.innerHTML = `
    <div class="card-head">
      <h2 id="cq-heading">PulseSky Biofeedback Co-Regulation</h2>
      <button type="button" class="ghost-btn" id="cqDoneBtn">All done</button>
    </div>
    <p class="soft small" id="cqDisclaimer">
      Research &amp; co-regulation aid only — never diagnostic. Adapts breath pace and optional rhythmic pulse to settle arousal.
    </p>
    <div class="row gap" style="align-items:center;margin:.75rem 0;">
      <label for="cqHrSlider">Current Heart Rate (<output id="cqHrOut">80</output> bpm)</label>
      <input id="cqHrSlider" type="range" min="55" max="150" value="80" aria-describedby="cqStatus" />
    </div>
    <p class="soft" id="cqStatus" role="status" aria-live="polite">Regulated baseline (78 bpm).</p>
    <div class="row gap" style="margin-top:.75rem;flex-wrap:wrap;">
      <button type="button" class="btn quiet" id="cqHapticBtn" aria-pressed="false">Haptic Entrainment: Off</button>
      <button type="button" class="btn" id="cqStartBtn" aria-pressed="false">Start Co-Regulation</button>
    </div>
  `;

  container.append(section);

  const slider = section.querySelector("#cqHrSlider");
  const hrOut = section.querySelector("#cqHrOut");
  const statusEl = section.querySelector("#cqStatus");
  const hapticBtn = section.querySelector("#cqHapticBtn");
  const startBtn = section.querySelector("#cqStartBtn");
  const doneBtn = section.querySelector("#cqDoneBtn");

  function refresh() {
    const assessment = assessArousalWindow(samples, { restingHr: 78 });
    const env = adaptSensoryEnvironment(assessment);
    const preset = CALM_PRESETS.find((p) => p.id === env.recommendedPreset) || CALM_PRESETS[0];
    hrOut.textContent = String(assessment.currentBpm ?? 80);
    statusEl.textContent =
      assessment.status === "elevated_co_regulate"
        ? `Elevated arousal (${assessment.currentBpm} bpm). Slowing tempo to ${Math.round(env.tempoMultiplier * 100)}%, recommending ${preset.label} (${env.breathCycleSec}s breath cycle).`
        : assessment.status === "rising_watch"
        ? `Gentle watch (${assessment.currentBpm} bpm). Breath pacing at ${env.breathCycleSec}s.`
        : `Regulated state (${assessment.currentBpm} bpm, tempo ${Math.round(env.tempoMultiplier * 100)}%).`;

    if (running && audioController?.setGain) {
      audioController.setGain(clampGain(env.calmGain / 0.35));
    }
    return { assessment, env };
  }

  function stopQuest() {
    running = false;
    clearInterval(hapticTimer);
    hapticTimer = null;
    startBtn.setAttribute("aria-pressed", "false");
    startBtn.textContent = "Start Co-Regulation";
    try { globalThis.navigator?.vibrate?.(0); } catch {}
    audioController?.stop?.();
  }

  slider.addEventListener("input", () => {
    const hr = Number(slider.value);
    samples = [...samples.slice(-8), { hr, t: Date.now(), moving: false }];
    refresh();
  });

  hapticBtn.addEventListener("click", () => {
    hapticsOn = !hapticsOn;
    hapticBtn.setAttribute("aria-pressed", String(hapticsOn));
    hapticBtn.textContent = hapticsOn ? "Haptic Entrainment: On" : "Haptic Entrainment: Off";
  });

  startBtn.addEventListener("click", () => {
    if (running) {
      stopQuest();
      return;
    }
    running = true;
    startBtn.setAttribute("aria-pressed", "true");
    startBtn.textContent = "Pause Co-Regulation";
    const { assessment, env } = refresh();
    audioController?.start?.(env.recommendedPreset);

    clearInterval(hapticTimer);
    hapticTimer = setInterval(() => {
      if (!running || !hapticsOn) return;
      const latest = assessArousalWindow(samples, { restingHr: 78 });
      const { pattern } = computeHapticCadence(latest.currentBpm, { enabled: hapticsOn, cycles: 2 });
      if (pattern.length && typeof globalThis.navigator?.vibrate === "function") {
        globalThis.navigator.vibrate(pattern);
      }
    }, 3000);
    if (assessment && hapticsOn) {
      const { pattern } = computeHapticCadence(assessment.currentBpm, { enabled: true, cycles: 1 });
      if (pattern.length && typeof globalThis.navigator?.vibrate === "function") {
        globalThis.navigator.vibrate(pattern);
      }
    }
  });

  doneBtn.addEventListener("click", () => {
    stopQuest();
    onExit?.();
  });

  refresh();
  return { refresh, stop: stopQuest, element: section };
}
