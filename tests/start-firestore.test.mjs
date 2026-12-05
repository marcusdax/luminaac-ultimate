// End to end: npm start with LUMINAAC_STORE=firestore against a fake Firestore server.
// An account made before a restart must still work after it. Run: node tests/start-firestore.test.mjs
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let pass = 0, fail = 0;
const t = (name, ok, extra = "") => { ok ? pass++ : fail++; console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : " " + extra}`); };

// ---- fake Firestore REST (list, get, commit) on a local port, like the emulator ----
const docs = new Map();
const fs = createServer((req, res) => {
  let body = ""; req.on("data", (c) => (body += c)); req.on("end", () => {
    const u = new URL(req.url, "http://x"), path = decodeURIComponent(u.pathname.replace(/^\/v1\//, ""));
    const send = (o, s = 200) => { res.writeHead(s, { "Content-Type": "application/json" }); res.end(JSON.stringify(o)); };
    if (req.method === "POST" && path.endsWith(":commit")) {
      for (const w of JSON.parse(body).writes) w.update ? docs.set(w.update.name, { name: w.update.name, fields: w.update.fields }) : docs.delete(w.delete);
      return send({});
    }
    if (docs.has(path)) return send(docs.get(path));
    if (path.endsWith("/lum_files")) return send({ documents: [...docs.values()].filter((d) => d.name.startsWith(path + "/")) });
    send({ error: "not found" }, 404);
  });
});
await new Promise((r) => fs.listen(0, r));

const PORT = 18000 + Math.floor(Math.random() * 1000);
const env = { ...process.env, LUMINAAC_STORE: "firestore", FIRESTORE_EMULATOR_HOST: `127.0.0.1:${fs.address().port}`, GOOGLE_CLOUD_PROJECT: "demo", PORT: String(PORT), LUMINAAC_QUIET: "1" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function boot(dataDir) {
  const p = spawn(process.execPath, ["backend/start.js"], { cwd: new URL("..", import.meta.url), env: { ...env, LUMINAAC_DATA: dataDir }, stdio: ["ignore", "pipe", "pipe"] });
  let out = ""; p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (out += d));
  for (let i = 0; i < 50; i++) { await sleep(100); try { if ((await fetch(`http://127.0.0.1:${PORT}/api/health`)).ok) break; } catch {} }
  return { p, out: () => out, stop: () => new Promise((r) => { p.on("exit", r); p.kill("SIGTERM"); }) };
}
const api = (path, body, token) => fetch(`http://127.0.0.1:${PORT}${path}`, { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json", Origin: `http://127.0.0.1:${PORT}`, ...(token && { Authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }));

const D1 = mkdtempSync(join(tmpdir(), "lum-start-1-")), D2 = mkdtempSync(join(tmpdir(), "lum-start-2-"));
try {
  const a = await boot(D1);
  t("starts on an empty Firestore", a.out().includes("restored 0 files"), a.out());
  t("serves the app", (await fetch(`http://127.0.0.1:${PORT}/`)).status === 200);
  const reg = await api("/api/auth/register", { email: "parent@example.com", password: "correct horse battery", name: "Pat", familyName: "Test family" });
  t("an account can be created", reg.status === 200 && !!reg.json?.data?.token, JSON.stringify(reg.json));
  await a.stop();
  t("saves on shutdown", a.out().includes("saved on shutdown") && [...docs.keys()].some((k) => k.endsWith("/_accounts.json")), a.out());

  const b = await boot(D2); // a brand-new instance with an empty disk
  t("a new instance restores the data", /restored [1-9]\d* files?/.test(b.out()), b.out());
  const login = await api("/api/auth/login", { email: "parent@example.com", password: "correct horse battery" });
  t("the account still works after the restart", login.status === 200 && !!login.json?.data?.token, JSON.stringify(login.json));
  await b.stop();
} finally {
  fs.close(); rmSync(D1, { recursive: true, force: true }); rmSync(D2, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
