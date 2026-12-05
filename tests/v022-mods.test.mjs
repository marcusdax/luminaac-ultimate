import test from "node:test";
import assert from "node:assert/strict";

import {
  assessArousalWindow,
  computeHapticCadence,
  adaptSensoryEnvironment,
} from "../biofeedback-core.js";
import {
  fuseMultimodalSignal,
  resolveMoodProsody,
  detectConceptDrift,
} from "../prosody-fusion.js";
import { adaptiveDpAllocation } from "../masternex-prince-fl.js";
import {
  mapTileToGenieEvent,
  SanctuaryWorldController,
} from "../genie-sanctuary.js";
import {
  createSanctuarySession,
  GENIE_MODEL_ID,
  GENIE_API_VERSION,
} from "../backend/genie-session.js";
import { createScedProtocol, evaluateScedOutcome } from "../n-of-1-sced.js";
import { composeSymphonyWord } from "../symphony.js";
import { classifyKpIndex } from "../biometrics.js";
import { buildFirstResponderProfile } from "../safety-blanket.js";

test("Mod 0 Unified v0.22 exports symphony, biometrics & safety-blanket cleanly", () => {
  const sym = composeSymphonyWord(["m", "aa"]);
  assert.equal(sym.blocks.length, 2);
  assert.equal(sym.visemes.length, 2);
  const kp = classifyKpIndex(6.1);
  assert.equal(kp.isStorm, true);
  const fr = buildFirstResponderProfile({ profile: { child: "Sam" } });
  assert.equal(fr.waterHazardPriority, true);
});

test("Mod 1 PulseSky biofeedback assesses arousal and clamps calming haptic cadence", () => {
  const res = assessArousalWindow(
    [
      { hr: 75, t: 1000, moving: false },
      { hr: 76, t: 2000, moving: false },
      { hr: 104, t: 3000, moving: false },
    ],
    { restingHr: 75 }
  );
  assert.equal(res.stillElevated, true);
  assert.equal(res.status, "elevated_co_regulate");

  const off = computeHapticCadence(104, { enabled: false });
  assert.deepEqual(off.pattern, []);

  const on = computeHapticCadence(104, { enabled: true, cycles: 2 });
  assert.ok(on.targetBpm <= 72 && on.targetBpm >= 48);
  assert.equal(on.pattern.length, 3);

  const env = adaptSensoryEnvironment(res);
  assert.ok(env.calmGain <= 0.35);
  assert.equal(env.recommendedPreset, "ocean");
});

test("Mod 2 Composer's Baton multimodal fusion & FedDriftGuard detect baseline shift", () => {
  const fused = fuseMultimodalSignal({
    vocalConfidence: 0.72,
    gestureScore: 0.65,
    gazeDwellMs: 900,
    tileTapWeight: 0,
    targetWord: "more",
  });
  assert.equal(fused.confirmed, true);
  assert.equal(fused.motorApraxiaAssisted, true);

  const mood = resolveMoodProsody("excited", { sensorySafe: true });
  assert.ok(mood.pitch > 1.0 && mood.volume <= 0.9);

  const drift = detectConceptDrift([0.5, 0.52, 0.49, 0.51, 0.5], [0.85, 0.88, 0.87, 0.9, 0.86]);
  assert.equal(drift.driftDetected, true);
  const dp = adaptiveDpAllocation(0.85, 1.0, drift);
  assert.equal(dp.mode, "drift_reset_window");
});

test("Mod 3 Genie 4 ephemeral session broker enforces consent, v1beta, and complete() billing guard", async () => {
  await assert.rejects(
    () => createSanctuarySession({ caregiverConfirmed: false, apiKey: "fake-key" }),
    /Caregiver confirmation is required/
  );

  const fakeSession = {
    sent: [],
    completedCalled: false,
    transport: { setVideoElement() {} },
    async *receive() {},
    async send(msg) { this.sent.push(msg); },
    async complete() { this.completedCalled = true; },
  };
  const broker = await createSanctuarySession({
    caregiverConfirmed: true,
    apiKey: "server-secret-only",
    ttlSeconds: 600, // should clamp to 90s
    aiFactory: () => ({
      interactions: {
        create: async () => ({ id: "int_123" }),
        authTokens: { create: async () => ({ auth_token: "auth_tokens/ephem_abc" }) },
      },
    }),
  });
  assert.equal(broker.model, GENIE_MODEL_ID);
  assert.equal(broker.apiVersion, GENIE_API_VERSION);
  assert.equal(broker.maxDurationSec, 90);
  assert.ok(broker.authToken.startsWith("auth_tokens/"));

  assert.equal(mapTileToGenieEvent("go").input, "key_w");
  assert.equal(mapTileToGenieEvent("calm").event_type, "client_content");

  const ctrl = new SanctuaryWorldController({
    videoEl: {},
    sdkLoader: async () => ({
      GoogleGenAI: class {
        constructor() {
          this.interactions = { connect: async () => fakeSession };
        }
      },
    }),
  });
  await ctrl.start(broker);
  await ctrl.sendTileAction("left");
  await ctrl.complete("user_exit");
  assert.equal(fakeSession.completedCalled, true);
});

test("Mod 5 K-Dense N-of-1 SCED builds pre-registered ABAB schedule and computes NAP", () => {
  const proto = createScedProtocol({ sessionsPerPhase: 4, seed: 42 });
  assert.equal(proto.totalSessions, 16);
  assert.equal(proto.schedule[0].phase, "A1");
  assert.equal(proto.schedule[4].phase, "B1");

  const out = evaluateScedOutcome([2, 3, 2, 4], [7, 8, 9, 8]);
  assert.equal(out.evaluable, true);
  assert.equal(out.nap, 1);
  assert.equal(out.interpretation, "large_effect_supportive");
});
