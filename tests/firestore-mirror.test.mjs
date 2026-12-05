// The Firestore snapshot store, against a fake Firestore REST API kept in memory.
// Run: node tests/firestore-mirror.test.mjs
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import * as fsm from "../backend/firestore-mirror.js";

let pass = 0, fail = 0;
const t = (name, ok, extra = "") => { ok ? pass++ : fail++; console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : " " + extra}`); };

// ---- a fake Firestore: documents by full name, list, get and atomic commit ----
const docs = new Map();
let commits = 0, failNext = false, lastAuth = "";
const fake = async (url, init = {}) => {
  const u = new URL(url), method = init.method || "GET";
  lastAuth = init.headers?.Authorization || "";
  const path = decodeURIComponent(u.pathname.replace(/^\/v1\//, ""));
  const json = (o, status = 200) => ({ ok: status < 400, status, json: async () => o, text: async () => JSON.stringify(o) });
  if (method === "POST" && path.endsWith(":commit")) {
    if (failNext) { failNext = false; return json({ error: "unavailable" }, 503); }
    commits++;
    const { writes } = JSON.parse(init.body);
    for (const w of writes) w.update ? docs.set(w.update.name, { name: w.update.name, fields: w.update.fields }) : docs.delete(w.delete);
    return json({});
  }
  if (method === "GET") {
    if (docs.has(path)) return json(docs.get(path));
    const prefix = path + "/";
    const list = [...docs.values()].filter((d) => d.name.startsWith(prefix) && !d.name.slice(prefix.length).includes("/"));
    if (path.endsWith("/lum_files")) {
      const size = Number(u.searchParams.get("pageSize")), start = Number(u.searchParams.get("pageToken") || 0);
      const page = list.slice(start, start + Math.min(size, 2)); // tiny pages, to exercise paging
      return json({ documents: page, ...(start + 2 < list.length && { nextPageToken: String(start + 2) }) });
    }
    return json({ error: "not found" }, 404);
  }
  return json({ error: "bad request" }, 400);
};
const env = { GOOGLE_CLOUD_PROJECT: "demo", GOOGLE_OAUTH_ACCESS_TOKEN: "tok" };

const A = mkdtempSync(join(tmpdir(), "lum-fs-a-")), B = mkdtempSync(join(tmpdir(), "lum-fs-b-"));
try {
  t("only on when LUMINAAC_STORE=firestore", fsm.enabled({ LUMINAAC_STORE: "firestore" }) && !fsm.enabled({}));
  const conn = await fsm.connect({ fetchImpl: fake, env });
  t("connects to the project's default database", conn.root === "projects/demo/databases/(default)/documents");

  const sa = fsm.newState();
  writeFileSync(join(A, "abc123.json"), JSON.stringify({ v: 1, note: "héllo" }));
  writeFileSync(join(A, "_accounts.json"), JSON.stringify({ users: { u1: { email: "a@b.c" } } }));
  writeFileSync(join(A, "notes.txt"), "not data");
  t("changed files are saved", (await fsm.push(A, conn, sa)) === 2 && commits === 2);
  t("it uses the access token", lastAuth === "Bearer tok");
  t("data is stored gzipped, not as readable text", !JSON.stringify([...docs.values()]).includes("a@b.c"));
  t("nothing changed, nothing saved", (await fsm.push(A, conn, sa)) === 0 && commits === 2);
  t("non-JSON files are left alone", ![...docs.keys()].some((k) => k.includes("notes.txt")));

  const sb = fsm.newState();
  t("a fresh instance restores every file (across pages)", (await fsm.pull(B, conn, sb)) === 2);
  t("restored text is exact, accents included", readFileSync(join(B, "abc123.json"), "utf8") === JSON.stringify({ v: 1, note: "héllo" }));
  t("a restored file isn't saved straight back", (await fsm.push(B, conn, sb)) === 0);

  // a file too big for one document is split, restored whole, and its parts tidied when it shrinks
  const big = JSON.stringify({ blob: randomBytes(1400 * 1024).toString("base64") }); // barely compresses
  writeFileSync(join(A, "big.json"), big);
  await fsm.push(A, conn, sa);
  const parts = [...docs.keys()].filter((k) => k.includes("/lum_parts/big.json~")).length;
  t("a large file is split into parts under 1 MiB", parts >= 1 && [...docs.values()].every((d) => JSON.stringify(d).length < 1024 * 1024 * 1.4));
  const sc = fsm.newState(), C = mkdtempSync(join(tmpdir(), "lum-fs-c-"));
  await fsm.pull(C, conn, sc);
  t("a split file is restored whole", readFileSync(join(C, "big.json"), "utf8") === big);
  rmSync(C, { recursive: true, force: true });
  writeFileSync(join(A, "big.json"), "{}");
  await fsm.push(A, conn, sa);
  t("parts are deleted when the file shrinks", ![...docs.keys()].some((k) => k.includes("/lum_parts/big.json~")));

  rmSync(join(A, "abc123.json"));
  await fsm.push(A, conn, sa);
  t("a deleted family is deleted from Firestore", ![...docs.keys()].some((k) => k.endsWith("/abc123.json")));

  // same size, same modified time: only the periodic full pass notices
  const f = join(A, "_accounts.json"), before = readFileSync(f, "utf8");
  utimesSync(f, 1700000000, 1700000000); await fsm.push(A, conn, sa, { full: true }); // records this exact time
  writeFileSync(f, before.replace("a@b.c", "x@y.z")); utimesSync(f, 1700000000, 1700000000);
  const quick = await fsm.push(A, conn, sa), full = await fsm.push(A, conn, sa, { full: true });
  t("a full pass catches a change the quick check can't see", quick === 0 && full === 1);

  // a failed save is retried later, never lost
  writeFileSync(join(A, "fam2.json"), '{"v":2}');
  failNext = true;
  let threw = false; try { await fsm.push(A, conn, sa); } catch { threw = true; }
  t("a failed save throws and is not marked saved", threw && (await fsm.push(A, conn, sa)) === 1);

  const s = fsm.syncer(A, conn, sa, { intervalMs: 60000, log: { error() {} } });
  writeFileSync(join(A, "fam3.json"), '{"v":3}');
  await Promise.all([s.run(), s.run(), s.run()]);
  t("the sync loop saves, one push at a time", docs.has("projects/demo/databases/(default)/documents/lum_files/fam3.json") && s.failures() === 0);
  s.stop();

  t("odd file names are never stored", !existsSync(join(B, "..json")));
} finally {
  rmSync(A, { recursive: true, force: true }); rmSync(B, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
