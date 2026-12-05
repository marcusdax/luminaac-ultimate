// One-process hosting: the family server also serves the app, and nothing it shouldn't.
// Run: node tests/static-serve.test.mjs
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let pass = 0, fail = 0;
const t = (name, ok, extra = "") => { ok ? pass++ : fail++; console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : " " + extra}`); };

const DATA = mkdtempSync(join(tmpdir(), "lum-static-"));
writeFileSync(join(DATA, "secret.json"), "{}");
Object.assign(process.env, { LUMINAAC_DATA: DATA, LUMINAAC_NO_LISTEN: "1", LUMINAAC_QUIET: "1" });
const { server } = await import("../backend/server.js");
const { resolveFile, ROOT } = await import("../backend/static.js");
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const get = (p, init) => fetch(base + p, { redirect: "manual", ...init });

try {
  const home = await get("/");
  t("/ serves My Voice", home.status === 200 && (await home.text()).includes("<html") && home.headers.get("content-type").startsWith("text/html"));
  t("pages are not cached long", home.headers.get("cache-control") === "no-cache");
  const bridge = await get("/bridge.html");
  t("the Bridge is served", bridge.status === 200);
  const sw = await get("/sw.js");
  t("sw.js is served with Service-Worker-Allowed and no-cache", sw.status === 200 && sw.headers.get("service-worker-allowed") === "/" && sw.headers.get("cache-control") === "no-cache");
  t("scripts have a JavaScript type", (await get("/app.js")).headers.get("content-type").startsWith("text/javascript"));
  t("the manifest has its own type", (await get("/manifest.webmanifest")).headers.get("content-type").startsWith("application/manifest+json"));
  t("HEAD works without a body", (await get("/index.html", { method: "HEAD" })).status === 200);
  t("POST to a page is refused", (await get("/index.html", { method: "POST" })).status === 405);

  for (const p of ["/backend/server.js", "/tests/sw.test.mjs", "/native/README.md", "/package.json", "/vercel.json",
    "/.git/config", "/.env.example", "/README.md", "/docs/", "/%2e%2e/etc/passwd", "/..%2fetc/passwd", "/nope.html"])
    t(`not served: ${p}`, (await get(p)).status === 404);
  t("API paths never return server source", !(await (await get("/api/index.js")).text()).includes("mirror"));
  t("public notices are served", (await get("/PRIVACY.md")).status === 200);

  const old = await get("/website/technology.html");
  t("old website links go to luminaac.org", old.status === 301 && old.headers.get("location") === "https://luminaac.org/technology.html");
  t("/about.html goes to luminaac.org", (await get("/about.html")).headers.get("location") === "https://luminaac.org/about.html");

  t("the data folder is never served, wherever it is", resolveFile("/secret.json", DATA) === null && resolveFile("/index.html", ROOT) === null);

  const health = await get("/api/health");
  t("the API still answers", health.status === 200 && (await health.json()).success === true);
} finally {
  server.close(); rmSync(DATA, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
