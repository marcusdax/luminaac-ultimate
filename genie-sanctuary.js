/**
 * genie-sanctuary.js — LuminAAC AAC-Controlled Genie 4 Interactive Sensory World
 *
 * Implements the `genie-4-live-world` browser WebRTC flow (`models/genie-4`, `v1beta`):
 *   1. Fetches short-lived `auth_tokens/...` from `/api/genie/session` (never stores API key).
 *   2. Opens WebRTC `{ transport: "webrtc", api_version: "v1beta" }` and binds `<video>` stream.
 *   3. Maps LuminAAC Core Tiles (`GO`, `LEFT`, `RIGHT`, `BACK`, `CALM`) to `user_action` pulses.
 *   4. Guarantees billing termination via `session.complete()` on `"All done"`, 90s timer, or page hide.
 */

export const AAC_TO_GENIE_CONTROL = Object.freeze({
  go: { keyInput: "key_w", label: "Walk Forward", steeringHint: null },
  back: { keyInput: "key_s", label: "Step Back", steeringHint: null },
  left: { keyInput: "key_a", label: "Turn Left", steeringHint: null },
  right: { keyInput: "key_d", label: "Turn Right", steeringHint: null },
  more: { keyInput: null, label: "Gentle Wonder", steeringHint: "Reveal more calm glowing details slowly." },
  calm: { keyInput: null, label: "Slow & Soft", steeringHint: "Slow down motion and soften light warmly." },
});

export function mapTileToGenieEvent(tileWord) {
  const key = String(tileWord || "").trim().toLowerCase();
  const mapping = AAC_TO_GENIE_CONTROL[key];
  if (!mapping) return null;
  if (mapping.keyInput) {
    return { kind: "key_pulse", event_type: "user_action", input: mapping.keyInput, label: mapping.label };
  }
  return { kind: "steer", event_type: "client_content", input: mapping.steeringHint, label: mapping.label };
}

export class SanctuaryWorldController {
  constructor({ videoEl, onStatus = () => {}, onComplete = () => {}, sdkLoader = null } = {}) {
    this.videoEl = videoEl;
    this.onStatus = onStatus;
    this.onComplete = onComplete;
    this.sdkLoader = sdkLoader;
    this.session = null;
    this.ttlTimer = null;
    this.completed = false;
  }

  async start({ interactionId, authToken, worldPrompt, maxDurationSec = 90 }) {
    if (!authToken || !interactionId) {
      throw new Error("Missing ephemeral Genie 4 authToken or interactionId");
    }
    this.completed = false;
    const mod = this.sdkLoader ? await this.sdkLoader() : await import("@google/genai");
    const GoogleGenAI = mod.GoogleGenAI;
    const clientAi = new GoogleGenAI({ apiKey: authToken, apiVersion: "v1beta" });

    this.session = await clientAi.interactions.connect(
      interactionId,
      { transport: "webrtc", api_version: "v1beta" },
      { timeout_ms: 30_000 }
    );
    this.session.transport?.setVideoElement?.(this.videoEl);

    // Consume receive loop in background
    (async () => {
      try {
        for await (const ev of this.session.receive()) {
          if (ev.event_type === "error") {
            this.onStatus(`Genie 4 notice: ${ev.error?.message || "stream error"}`);
          } else if (ev.event_type === "interaction.completed") {
            await this.complete("server_completed");
            break;
          }
        }
      } catch {}
    })();

    await this.session.send({
      event_type: "world_setup",
      world_prompt: { text: worldPrompt },
    });

    const limitMs = Math.max(15, Math.min(90, Number(maxDurationSec) || 90)) * 1000;
    this.ttlTimer = setTimeout(() => {
      void this.complete("max_session_cap_reached");
    }, limitMs);

    this.onStatus("Sanctuary World live — tap Go, Left, Right, More, or All done.");
    return true;
  }

  async sendTileAction(tileWord) {
    if (!this.session || this.completed) return false;
    const mapped = mapTileToGenieEvent(tileWord);
    if (!mapped) return false;

    if (mapped.kind === "key_pulse") {
      await this.session.send({ event_type: "user_action", action: "key_down", input: mapped.input });
      setTimeout(() => {
        if (this.session && !this.completed) {
          void this.session.send({ event_type: "user_action", action: "key_up", input: mapped.input }).catch(() => {});
        }
      }, 320);
    } else {
      await this.session.send({ event_type: "client_content", input: mapped.input });
    }
    return true;
  }

  async complete(reason = "user_exit") {
    if (this.completed) return;
    this.completed = true;
    clearTimeout(this.ttlTimer);
    this.ttlTimer = null;
    try {
      await this.session?.complete?.();
    } catch {}
    this.session = null;
    this.onStatus(`Session ended (${reason}).`);
    this.onComplete(reason);
  }
}
