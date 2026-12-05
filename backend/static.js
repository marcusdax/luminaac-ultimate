// Serves the app itself (My Voice, the Bridge, the guide and their files) when the
// family server runs as one process, as on Cloud Run or Google AI Studio.
// On Vercel the platform serves these files, and only /api reaches the server.
//
// Rules, kept in step with .vercelignore:
//  • Only files inside the repository root, never above it (no "..", no symlink tricks).
//  • Never server code, data, tests, native builds, planning docs or dotfiles.
//  • Old website addresses go to luminaac.org, as vercel.json does.
import { createReadStream, statSync, realpathSync } from "node:fs";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
  ".ico": "image/x-icon", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".wasm": "application/wasm",
  ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".wav": "audio/wav", ".mp4": "video/mp4", ".webm": "video/webm",
  ".txt": "text/plain; charset=utf-8", ".pdf": "application/pdf", ".onnx": "application/octet-stream", ".bin": "application/octet-stream",
};

// Top-level folders and files that are never served.
const BLOCKED_DIRS = new Set(["backend", "api", "tests", "native", "tools", "docs", "openspec", "data", "node_modules"]);
const BLOCKED_FILES = new Set(["package.json", "package-lock.json", "vercel.json"]);
const PUBLIC_MD = new Set(["PRIVACY.md", "THIRD-PARTY.md"]);

const REDIRECTS = [
  [/^\/(website|welcome)\/?$/, () => "https://luminaac.org/"],
  [/^\/website\/(.+)$/, (m) => `https://luminaac.org/${m[1]}`],
  [/^\/welcome\/.+$/, () => "https://luminaac.org/"],
  [/^\/about\.html$/, () => "https://luminaac.org/about.html"],
];

// Returns the file to serve for a URL path, or null. `dataDir` is never served, wherever it lives.
export function resolveFile(pathname, dataDir) {
  let p;
  try { p = decodeURIComponent(pathname); } catch { return null; }
  if (p.includes("\0")) return null;
  if (p.endsWith("/")) p += "index.html";
  const parts = p.split("/").filter(Boolean);
  if (!parts.length) parts.push("index.html");
  if (parts.some((s) => s.startsWith(".") || s === "..")) return null; // dotfiles, .git, traversal
  if (BLOCKED_DIRS.has(parts[0])) return null;
  if (parts.length === 1 && BLOCKED_FILES.has(parts[0])) return null;
  if (extname(parts.at(-1)).toLowerCase() === ".md" && !(parts.length === 1 && PUBLIC_MD.has(parts[0]))) return null;
  const full = resolve(ROOT, ...parts);
  if (!full.startsWith(ROOT + sep)) return null;
  let real;
  try { real = realpathSync(full); } catch { return null; }
  if (!real.startsWith(ROOT + sep)) return null; // a symlink pointing outside the repo
  if (dataDir) { const d = resolve(dataDir); if (real === d || real.startsWith(d + sep)) return null; }
  try { if (!statSync(real).isFile()) return null; } catch { return null; }
  return real;
}

function cacheFor(file) {
  const ext = extname(file).toLowerCase();
  if (file.endsWith(`${sep}sw.js`) || ext === ".html" || ext === ".webmanifest") return "no-cache";
  return "public, max-age=3600";
}

// Handles a non-/api request. Returns true when it answered.
export function serveStatic(req, res, url, dataDir) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" });
    res.end("Method not allowed"); return true;
  }
  for (const [re, to] of REDIRECTS) {
    const m = re.exec(url.pathname);
    if (m) { res.writeHead(301, { Location: to(m) }); res.end(); return true; }
  }
  const file = resolveFile(url.pathname, dataDir);
  if (!file) { res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }); res.end("Not found"); return true; }
  const headers = {
    "Content-Type": TYPES[extname(file).toLowerCase()] || "application/octet-stream",
    "Cache-Control": cacheFor(file),
    "X-Content-Type-Options": "nosniff",
  };
  if (file.endsWith(`${sep}sw.js`)) headers["Service-Worker-Allowed"] = "/";
  res.writeHead(200, headers);
  if (req.method === "HEAD") { res.end(); return true; }
  createReadStream(file).on("error", () => res.destroy()).pipe(res);
  return true;
}

