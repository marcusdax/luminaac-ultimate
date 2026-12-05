// Firestore snapshot for one-process hosting (Cloud Run, Google AI Studio).
//
// The server keeps working on its JSON files, as it always has. Cloud Run's disk
// lives in memory and is lost when an instance stops, so this mirror:
//   • pulls every file from Firestore once, before the server starts;
//   • pushes each file whose text changed, shortly after it changes;
//   • pushes once more when Cloud Run asks the instance to stop (SIGTERM).
// It assumes ONE instance (Cloud Run max instances = 1). With one writer there is
// no last-writer-wins race, the live alert stream works, and the dead-man and
// weekly timers keep running.
//
// Storage: collection `lum_files`, one document per file, named after the file.
// The text is gzipped into a bytes field. A file whose gzip is over PART_BYTES is
// split into `lum_parts/<file>~<n>` documents, so the 1 MiB document limit never bites.
// Every file's documents are written in one commit, so a file is never half saved.
//
// No dependencies: Firestore's REST API, with an access token from Cloud Run's
// metadata server (or GOOGLE_OAUTH_ACCESS_TOKEN locally, or FIRESTORE_EMULATOR_HOST).
import { readdirSync, readFileSync, writeFileSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";

const FILES = "lum_files", PARTS = "lum_parts";
export const PART_BYTES = 900 * 1024;
const NAME_OK = /^[A-Za-z0-9._-]{1,200}$/;
const META = "http://metadata.google.internal/computeMetadata/v1";

export const enabled = (env = process.env) => (env.LUMINAAC_STORE || "").toLowerCase() === "firestore";

// ---------- connection ----------
let tokenCache = null;
async function token(fetchImpl, env) {
  if (env.FIRESTORE_EMULATOR_HOST) return "owner";
  if (env.GOOGLE_OAUTH_ACCESS_TOKEN) return env.GOOGLE_OAUTH_ACCESS_TOKEN;
  if (tokenCache && tokenCache.until > Date.now()) return tokenCache.value;
  const r = await fetchImpl(`${META}/instance/service-accounts/default/token`, { headers: { "Metadata-Flavor": "Google" } });
  if (!r.ok) throw new Error(`No Google credentials (metadata server said ${r.status})`);
  const j = await r.json();
  tokenCache = { value: j.access_token, until: Date.now() + Math.max(0, (j.expires_in || 300) - 60) * 1000 };
  return tokenCache.value;
}
async function projectId(fetchImpl, env) {
  const p = env.GOOGLE_CLOUD_PROJECT || env.GCLOUD_PROJECT || env.FIRESTORE_PROJECT;
  if (p) return p;
  const r = await fetchImpl(`${META}/project/project-id`, { headers: { "Metadata-Flavor": "Google" } });
  if (!r.ok) throw new Error("Set GOOGLE_CLOUD_PROJECT");
  return (await r.text()).trim();
}
export async function connect({ fetchImpl = fetch, env = process.env } = {}) {
  const project = await projectId(fetchImpl, env);
  const db = env.FIRESTORE_DATABASE || "(default)";
  const host = env.FIRESTORE_EMULATOR_HOST ? `http://${env.FIRESTORE_EMULATOR_HOST}` : "https://firestore.googleapis.com";
  const root = `projects/${project}/databases/${db}/documents`;
  const call = async (method, path, body) => {
    const r = await fetchImpl(`${host}/v1/${path}`, {
      method, headers: { Authorization: `Bearer ${await token(fetchImpl, env)}`, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
    });
    if (r.status === 404 && method === "GET") return null;
    if (!r.ok) throw new Error(`Firestore said ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return r.json();
  };
  return { root, call };
}

// ---------- encoding ----------
const sha = (s) => createHash("sha256").update(s).digest("hex");
function encode(name, text) {
  const gz = gzipSync(Buffer.from(text, "utf8"));
  const chunks = [];
  for (let i = 0; i < gz.length; i += PART_BYTES) chunks.push(gz.subarray(i, i + PART_BYTES));
  if (!chunks.length) chunks.push(Buffer.alloc(0));
  return { chunks };
}

// ---------- pull ----------
// Writes every stored file into `dir`. Returns the number of files.
export async function pull(dir, conn, state = newState()) {
  let pageToken = "", n = 0;
  do {
    const page = await conn.call("GET", `${conn.root}/${FILES}?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`);
    for (const d of page?.documents || []) {
      const name = decodeURIComponent(d.name.split("/").pop());
      if (!NAME_OK.test(name)) continue;
      const f = d.fields || {};
      const parts = Number(f.parts?.integerValue || 1);
      const bufs = [Buffer.from(f.gz?.bytesValue || "", "base64")];
      for (let i = 1; i < parts; i++) {
        const p = await conn.call("GET", `${conn.root}/${PARTS}/${encodeURIComponent(`${name}~${i}`)}`);
        if (!p) throw new Error(`Missing part ${i} of ${name}`);
        bufs.push(Buffer.from(p.fields?.gz?.bytesValue || "", "base64"));
      }
      const text = gunzipSync(Buffer.concat(bufs)).toString("utf8");
      writeFileSync(join(dir, name), text);
      state.saved.set(name, { hash: sha(text), parts });
      n++;
    }
    pageToken = page?.nextPageToken || "";
  } while (pageToken);
  return n;
}

// ---------- push ----------
export const newState = () => ({ saved: new Map() }); // file name -> { hash, parts } as last saved
const jsonFiles = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json") && NAME_OK.test(f)) : []);

// Saves files that changed since the last pull or push, and deletes files that are gone. Returns the count.
export async function push(dir, conn, state, { full = false } = {}) {
  const now = new Set(jsonFiles(dir));
  let n = 0;
  for (const name of now) {
    const prev = state.saved.get(name);
    let st; try { st = statSync(join(dir, name)); } catch { continue; }
    const stamp = `${st.mtimeMs}:${st.size}`;
    if (!full && prev && prev.stamp === stamp) continue; // untouched since we last looked (a full pass re-reads everything)
    let text; try { text = readFileSync(join(dir, name), "utf8"); } catch { continue; }
    const hash = sha(text);
    if (prev && prev.hash === hash) { prev.stamp = stamp; continue; }
    const { chunks } = encode(name, text);
    const writes = [{ update: { name: `${conn.root}/${FILES}/${name}`, fields: {
      gz: { bytesValue: chunks[0].toString("base64") }, parts: { integerValue: String(chunks.length) }, updated: { timestampValue: new Date().toISOString() },
    } } }];
    for (let i = 1; i < chunks.length; i++) writes.push({ update: { name: `${conn.root}/${PARTS}/${name}~${i}`, fields: { gz: { bytesValue: chunks[i].toString("base64") } } } });
    for (let i = chunks.length; i < (prev?.parts || 1); i++) writes.push({ delete: `${conn.root}/${PARTS}/${name}~${i}` }); // the file shrank
    await conn.call("POST", `${conn.root}:commit`, { writes });
    state.saved.set(name, { hash, parts: chunks.length, stamp });
    n++;
  }
  for (const [name, prev] of [...state.saved]) {
    if (now.has(name)) continue;
    const writes = [{ delete: `${conn.root}/${FILES}/${name}` }];
    for (let i = 1; i < prev.parts; i++) writes.push({ delete: `${conn.root}/${PARTS}/${name}~${i}` });
    await conn.call("POST", `${conn.root}:commit`, { writes });
    state.saved.delete(name);
    n++;
  }
  return n;
}

// ---------- the running loop ----------
// One push at a time; changes that arrive during a push are picked up by the next one.
export function syncer(dir, conn, state, { intervalMs = 2000, log = console } = {}) {
  let running = null, again = false, failures = 0, ticks = 0;
  const run = async (opts = {}) => {
    if (running) { again = true; return running; }
    running = (async () => {
      do {
        again = false;
        try { await push(dir, conn, state, opts); failures = 0; }
        catch (e) { failures++; log.error(`firestore push failed (${failures}):`, e.message); break; }
      } while (again);
    })();
    try { await running; } finally { running = null; }
  };
  const timer = setInterval(() => { run({ full: ++ticks % 30 === 0 }).catch(() => {}); }, intervalMs);
  timer.unref?.();
  return { run, stop: () => clearInterval(timer), failures: () => failures };
}
