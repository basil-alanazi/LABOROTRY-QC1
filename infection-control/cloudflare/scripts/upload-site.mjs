// Uploads the built site (../dist) to R2 under "_site/", where the Worker
// serves it from. Run after `VITE_BACKEND=cloudflare npm run build`.
//   node cloudflare/scripts/upload-site.mjs --remote | --local  [--dry-run]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "..", "dist");
const target = process.argv.includes("--remote") ? "--remote" : "--local";
const SITE = "_site/";
const dryRun = process.argv.includes("--dry-run"); // list what would be uploaded, upload nothing
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".ico": "image/x-icon", ".webp": "image/webp",
  ".woff2": "font/woff2", ".woff": "font/woff", ".txt": "text/plain; charset=utf-8", ".mp3": "audio/mpeg",
};
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
// index.html last, so it never points at assets that aren't uploaded yet.
const files = walk(dist).sort((a, b) => (a.endsWith("index.html") ? 1 : b.endsWith("index.html") ? -1 : 0));
// Only files that changed are uploaded: what is already in R2 is listed with
// its MD5 (the etag of a one-part upload) and skipped when it matches the
// local file. Fewer writes = quicker deploys and fewer 429 "too many
// requests" from Cloudflare.
const md5 = (f) => createHash("md5").update(readFileSync(f)).digest("hex");
async function existingRemoteKeys() {
  if (target !== "--remote") return new Map();
  const acct = process.env.CLOUDFLARE_ACCOUNT_ID;
  const keys = new Map();
  let cursor = "";
  do {
    let body;
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(
        `https://api.cloudflare.com/client/v4/accounts/${acct}/r2/buckets/infection-control-files/objects?prefix=${SITE}&per_page=1000${cursor ? `&cursor=${cursor}` : ""}`,
        { headers: { authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` } }
      );
      body = await res.json();
      if (body.success) break;
      if (attempt >= 6) throw new Error("Could not list R2 objects: " + JSON.stringify(body.errors));
      await new Promise((r) => setTimeout(r, 30000 * attempt)); // rate limited: wait and try again
    }
    for (const o of body.result) keys.set(o.key, String(o.etag || "").replace(/"/g, ""));
    cursor = body.result_info?.is_truncated ? body.result_info.cursor : "";
  } while (cursor);
  return keys;
}
const existing = await existingRemoteKeys();
let uploaded = 0;
for (const f of files) {
  const key = "_site/" + relative(dist, f).split("\\").join("/");
  if (existing.has(key) && (key.startsWith(SITE + "assets/") || existing.get(key) === md5(f))) continue;
  uploaded++;
  if (dryRun) {
    console.log("would upload", key);
    continue;
  }
  const type = TYPES[extname(f).toLowerCase()] || "application/octet-stream";
  // Cloudflare rate-limits R2 writes (429); back off and retry.
  for (let attempt = 1; ; attempt++) {
    try {
      execFileSync("npx", ["wrangler", "r2", "object", "put", `infection-control-files/${key}`, "--file", f, "--content-type", type, target], { cwd: root, stdio: "pipe" });
      break;
    } catch (err) {
      if (attempt >= 8) throw err;
      // 429 / "please wait" (code 971) from Cloudflare: back off much longer.
      const limited = /429|971|Too Many|throttl/i.test(String(err.stderr || "") + String(err.stdout || ""));
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, limited ? 30000 * attempt : 2000 * attempt);
    }
  }
}
console.log(`uploaded ${uploaded} of ${files.length} site files (${target}; ${files.length - uploaded} unchanged)`);
