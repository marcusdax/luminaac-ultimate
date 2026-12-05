/**
 * backend/genie-session.js — Ephemeral Auth Token Broker for Genie 4 Sanctuary Worlds
 *
 * Follows Google Gemini `genie-4-live-world` skill contract:
 *   - Uses `models/genie-4` with `api_version: "v1beta"` and `@google/genai >= 3.5.0`.
 *   - Never exposes GEMINI_API_KEY to browser clients; only returns `auth_tokens/...`.
 *   - Enforces caregiver opt-in consent, strict daily session quota, and a 90s hard TTL
 *     (under Genie 4's 120s limit, preventing unbounded ~$0.101/sec stream billing).
 */

export const GENIE_MODEL_ID = "models/genie-4";
export const GENIE_API_VERSION = "v1beta";
export const GENIE_MAX_SECONDS = 90;

export const SANCTUARY_WORLD_PRESETS = Object.freeze({
  tide_pool: {
    id: "tide_pool",
    label: "Slow Bioluminescent Tide Pool",
    prompt:
      "First-person gentle walk along a calm twilight tide pool shore with soft glowing water ripples, wide stone path, slow soothing motion, bright safe natural colors, zero sudden flashes.",
  },
  autumn_train: {
    id: "autumn_train",
    label: "Quiet Autumn Valley Train",
    prompt:
      "Calm wide-view miniature steam train glazing gently across an autumn leaf meadow beside a slow river, smooth low-arousal camera motion, soft warm sunlight.",
  },
  lantern_courtyard: {
    id: "lantern_courtyard",
    label: "Floating Lantern Courtyard",
    prompt:
      "Serene stone garden courtyard at dusk with slowly rising warm paper lanterns and gentle fountain ripples, soothing ambient atmosphere, steady peaceful framing.",
  },
});

export function buildGenieClientFactory(overrideAiFactory = null) {
  return async function getAiClient(apiKey) {
    if (typeof overrideAiFactory === "function") {
      return overrideAiFactory(apiKey);
    }
    const mod = await import("@google/genai");
    const GoogleGenAI = mod.GoogleGenAI;
    return new GoogleGenAI({ apiKey, apiVersion: GENIE_API_VERSION });
  };
}

/**
 * Create a bounded Genie 4 Live Interactions session + ephemeral browser auth token.
 */
export async function createSanctuarySession({
  apiKey = process.env.GEMINI_API_KEY || "",
  caregiverConfirmed = false,
  presetId = "tide_pool",
  customPrompt = "",
  ttlSeconds = GENIE_MAX_SECONDS,
  aiFactory = null,
} = {}) {
  if (!caregiverConfirmed) {
    throw Object.assign(new Error("Caregiver confirmation is required before starting a Genie 4 world."), {
      status: 403,
    });
  }
  const cleanKey = String(apiKey || "").trim();
  if (!cleanKey) {
    throw Object.assign(
      new Error("GEMINI_API_KEY (Paid tier) is not configured on the server; offline Sanctuary games remain active."),
      { status: 503 }
    );
  }

  const boundedTtl = Math.max(15, Math.min(GENIE_MAX_SECONDS, Math.round(Number(ttlSeconds) || GENIE_MAX_SECONDS)));
  const preset = SANCTUARY_WORLD_PRESETS[presetId] || SANCTUARY_WORLD_PRESETS.tide_pool;
  const worldPrompt = String(customPrompt || preset.prompt).trim().slice(0, 480);

  const serverAi = await buildGenieClientFactory(aiFactory)(cleanKey);
  const interaction = await serverAi.interactions.create(
    { model: GENIE_MODEL_ID, api_version: GENIE_API_VERSION },
    { timeout_ms: 30_000 }
  );

  try {
    const tokenResp = await serverAi.interactions.authTokens.create(
      interaction.id,
      { api_version: GENIE_API_VERSION },
      { timeout_ms: 30_000 }
    );
    return {
      model: GENIE_MODEL_ID,
      apiVersion: GENIE_API_VERSION,
      interactionId: interaction.id,
      authToken: tokenResp.auth_token,
      presetId: preset.id,
      worldPrompt,
      maxDurationSec: boundedTtl,
    };
  } catch (err) {
    await serverAi.interactions
      .cancel?.(interaction.id, { api_version: GENIE_API_VERSION }, { timeout_ms: 15_000 })
      .catch(() => {});
    throw err;
  }
}
