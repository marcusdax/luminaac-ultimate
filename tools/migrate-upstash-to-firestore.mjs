// One-time copy of the family server's data from Upstash Redis (Vercel) to Firestore (Cloud Run).
//
//   KV_REST_API_URL=… KV_REST_API_TOKEN=… \
//   GOOGLE_CLOUD_PROJECT=… GOOGLE_OAUTH_ACCESS_TOKEN="$(gcloud auth print-access-token)" \
//   node tools/migrate-upstash-to-firestore.mjs [--dry-run]
//
// It reads the `lum:files` hash that backend/mirror.js keeps, writes each file to a
// temporary folder, then saves them with backend/firestore-mirror.js, the same code
// Cloud Run uses to restore them. Nothing in Redis is changed or deleted.
// Run it while the Vercel app is paused, or run it again right before the DNS switch.
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { redis } from "../backend/mirror.js";
import * as fsm from "../backend/firestore-mirror.js";

const dry = process.argv.includes("--dry-run");
if (!(process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL)) { console.error("Set KV_REST_API_URL and KV_REST_API_TOKEN (Upstash REST)."); process.exit(1); }

const [all] = await redis([["HGETALL", "lum:files"]]);
const dir = mkdtempSync(join(tmpdir(), "lum-migrate-"));
let n = 0, bytes = 0;
try {
  for (let i = 0; i < (all || []).length; i += 2) {
    const name = all[i], text = all[i + 1];
    if (!/^[A-Za-z0-9._-]{1,200}$/.test(name) || !name.endsWith(".json")) { console.warn(`skipped odd name: ${name}`); continue; }
    if (name === "_outbox.json") { console.log("skipped _outbox.json (old unsent mail with reset links)"); continue; }
    writeFileSync(join(dir, name), text); n++; bytes += text.length;
  }
  console.log(`read ${n} files (${(bytes / 1024).toFixed(0)} KB) from Redis`);
  if (dry) { console.log("dry run: nothing written to Firestore"); process.exit(0); }
  const conn = await fsm.connect();
  const saved = await fsm.push(dir, conn, fsm.newState(), { full: true });
  console.log(`saved ${saved} files to Firestore (${conn.root})`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
