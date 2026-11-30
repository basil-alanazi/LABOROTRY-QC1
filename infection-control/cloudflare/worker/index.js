// Cloudflare Worker for the Infection Control site.
//
//   /api/auth/login   POST {username, password}      -> {user, token}
//   /api/auth/me      GET                             -> {user}  (refresh session)
//   /api/db           POST {table, op, ...}           -> {data, error}
//   /api/storage/:bucket/:path   PUT (file body)      -> {data:{path}, error}
//   /files/:bucket/:path         GET                  -> the file (public, like Supabase public buckets)
//   everything else                                   -> the built React app (from R2, _site/)
//
// Bindings (see wrangler.toml): DB (D1), FILES (R2: attachments + the built site),
// secret SESSION_SECRET (random string, set with `wrangler secret put`).
import { TABLES } from "./schema.js";
import { runQuery, ApiError } from "./query.js";
import { signToken, verifyToken, sha256Hex, checkStored, storedFromSha, isShaHex } from "./auth.js";
import { checkAccess, kitchenScoped } from "./access.js";

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}
function apiError(err, status = 400) {
  return json({ data: null, error: { message: err.message || String(err), code: err.code || "ERROR" } }, status);
}

function publicUser(row) {
  if (!row) return row;
  const { password_hash, ...rest } = row;
  return rest;
}

// A token is only good while its account is still active, so disabling a
// user (or removing them) locks them out at once instead of after 30 days.
async function getSession(request, env) {
  const h = request.headers.get("authorization") || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : null;
  if (!token) return null;
  const claims = await verifyToken(token, env.SESSION_SECRET);
  if (!claims) return null;
  const row = await env.DB.prepare(`SELECT role, active, can_view_employee_health, employee_health_scope FROM users WHERE id = ?`).bind(claims.uid).first();
  if (!row || !(row.active === 1 || row.active === true || row.active === "1")) return null;
  return {
    ...claims,
    role: row.role,
    empHealth: row.can_view_employee_health === 1 || row.can_view_employee_health === true,
    empScope: row.employee_health_scope || null,
  };
}

async function handleLogin(request, env) {
  const { username, password } = await request.json();
  if (!username || !password) return apiError(new ApiError("Incorrect username or password", "PGRST116"), 401);
  const sha = await sha256Hex(password);
  const { results } = await env.DB.prepare(`SELECT * FROM users WHERE lower(username) = lower(?) AND active = 1`)
    .bind(String(username).trim())
    .all();
  let row = null;
  for (const r of results || []) {
    const match = await checkStored(sha, r.password_hash);
    if (!match) continue;
    row = r;
    if (match === "legacy") {
      // Old plain SHA-256 row: store it the new way now that it's known good.
      await env.DB.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).bind(await storedFromSha(sha), r.id).run();
    }
    break;
  }
  if (!row) return apiError(new ApiError("Incorrect username or password", "PGRST116"), 401);
  const user = decodeRow("users", row);
  const token = await signToken({ uid: user.id, role: user.role, u: user.username }, env.SESSION_SECRET);
  return json({ data: { user: publicUser(user), token }, error: null });
}

async function handleMe(session, env) {
  if (!session) return apiError(new ApiError("Not signed in", "AUTH"), 401);
  const row = await env.DB.prepare(`SELECT * FROM users WHERE id = ? AND active = 1`).bind(session.uid).first();
  if (!row) return apiError(new ApiError("Account disabled", "AUTH"), 401);
  return json({ data: { user: publicUser(decodeRow("users", row)) }, error: null });
}

export function decodeRow(table, row) {
  const cols = TABLES[table]?.cols || {};
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    const t = cols[k]?.t;
    if (v === null || v === undefined) out[k] = null;
    else if (t === "b") out[k] = v === 1 || v === true || v === "1" || v === "true";
    else if (t === "j") {
      try {
        out[k] = typeof v === "string" ? JSON.parse(v) : v;
      } catch {
        out[k] = v;
      }
    } else out[k] = v;
  }
  return out;
}

async function handleDb(request, env, session) {
  const q = await request.json();
  if (!q || typeof q.table !== "string" || !TABLES[q.table]) {
    throw new ApiError(`Unknown table: ${q?.table}`, "42P01");
  }
  checkAccess(q, session);
  // A password set from the app arrives as its SHA-256 hex; store it salted.
  if (q.table === "users" && q.payload && ["insert", "update", "upsert"].includes(q.op)) {
    const rowsIn = Array.isArray(q.payload) ? q.payload : [q.payload];
    for (const r of rowsIn) {
      if (r && "password_hash" in r) {
        if (!isShaHex(r.password_hash)) throw new ApiError("Bad password value", "PGRST102");
        r.password_hash = await storedFromSha(r.password_hash);
      }
    }
  }
  const scoped = kitchenScoped(q, session);
  if (scoped) await guardKitchenWrite(env, q);
  let rows = await runQuery(env.DB, q);
  rows = rows.map((r) => decodeRow(q.table, r));
  if (scoped && (q.op || "select") === "select") rows = await keepKitchenRows(env, q.table, rows);
  if (q.table === "users") rows = rows.map(publicUser);
  if (q.single) {
    if (rows.length !== 1) {
      throw new ApiError(
        rows.length === 0 ? "JSON object requested, multiple (or no) rows returned" : "Multiple rows returned",
        "PGRST116"
      );
    }
    return json({ data: rows[0], error: null });
  }
  if (q.maybeSingle) {
    if (rows.length > 1) throw new ApiError("Multiple rows returned", "PGRST116");
    return json({ data: rows[0] ?? null, error: null });
  }
  return json({ data: rows, error: null });
}

// --- Kitchen-only employee health accounts -----------------------------
// An account whose employee_health_scope is "kitchen" sees and changes the
// health data of kitchen staff (employees.is_kitchen_staff) only.
async function kitchenIds(env) {
  const { results } = await env.DB.prepare(`SELECT id FROM employees WHERE is_kitchen_staff = 1`).all();
  return new Set((results || []).map((r) => r.id));
}
const isKitchen = (v) => v === 1 || v === true || v === "1" || v === "true";

async function keepKitchenRows(env, table, rows) {
  if (table === "employees") return rows.filter((r) => isKitchen(r.is_kitchen_staff));
  const ids = await kitchenIds(env);
  return rows.filter((r) => ids.has(r.employee_id));
}

async function guardKitchenWrite(env, q) {
  const op = q.op || "select";
  if (op === "select") return;
  const deny = () => {
    throw new ApiError("This account can only change kitchen staff records", "FORBIDDEN");
  };
  const payload = q.payload == null ? [] : [].concat(q.payload);
  if (q.table === "employees") {
    if (op === "insert" || op === "upsert") {
      if (!payload.every((r) => isKitchen(r.is_kitchen_staff))) deny();
      if (op === "insert") return;
    }
    if (payload.some((r) => "is_kitchen_staff" in r && !isKitchen(r.is_kitchen_staff))) deny();
  } else {
    const ids = await kitchenIds(env);
    if (payload.some((r) => "employee_id" in r && !ids.has(r.employee_id))) deny();
    if (op === "insert") return;
    if (op === "upsert" && !q.filters) return;
  }
  // update / delete (and upsert of employees): every row it touches must be a kitchen one
  if (q.filters && q.filters.length) {
    const cols = q.table === "employees" ? "id, is_kitchen_staff" : "employee_id";
    const target = await runQuery(env.DB, { table: q.table, op: "select", columns: cols, filters: q.filters });
    if (q.table === "employees") {
      if (!target.every((r) => isKitchen(r.is_kitchen_staff))) deny();
    } else {
      const ids = await kitchenIds(env);
      if (!target.every((r) => ids.has(r.employee_id))) deny();
    }
  }
}

// Anonymous uploads are limited to the IC test signature folder (the public
// QR test page); everything else needs a signed-in account.
function canUpload(session, bucket, path) {
  if (session) return true;
  if (bucket === "employee-health-attachments" && path.startsWith("ic-test-signatures/")) return true;
  return bucket === "tracker-attachments" && path.startsWith("lecture-signatures/");
}

const BUCKETS = new Set([
  "employee-health-attachments",
  "case-attachments",
  "ipc-calendar-attachments",
  "hh-attachments",
  "quality-round-attachments",
  "message-attachments",
  "nursing-round-attachments",
  "tracker-attachments",
  "ic-round-attachments",
]);

// A path segment of "." / ".." / "" is refused. Dots inside a file name
// ("scan..pdf") are fine — staff uploads have them.
function badPath(p) {
  return p.split("/").some((seg) => seg === "" || seg === "." || seg === "..");
}

function splitStoragePath(pathname, prefix) {
  const rest = pathname.slice(prefix.length);
  const slash = rest.indexOf("/");
  if (slash < 0) return null;
  const bucket = decodeURIComponent(rest.slice(0, slash));
  const path = rest
    .slice(slash + 1)
    .split("/")
    .map(decodeURIComponent)
    .join("/");
  if (!BUCKETS.has(bucket) || !path || badPath(path)) return null;
  return { bucket, path, key: `${bucket}/${path}` };
}

// Anonymous uploads (signatures from the public QR pages) must be small PNGs.
const ANON_MAX_BYTES = 512 * 1024;

async function handleUpload(request, env, session, url) {
  const loc = splitStoragePath(url.pathname, "/api/storage/");
  if (!loc) throw new ApiError("Bad storage path", "STORAGE");
  if (!canUpload(session, loc.bucket, loc.path)) throw new ApiError("Not signed in", "AUTH");
  if (!session) {
    const type = (request.headers.get("content-type") || "").toLowerCase();
    const size = Number(request.headers.get("content-length") || 0);
    if (type !== "image/png" || !loc.path.toLowerCase().endsWith(".png")) throw new ApiError("Only PNG signatures can be uploaded", "FORBIDDEN");
    if (!size || size > ANON_MAX_BYTES) throw new ApiError("Signature file too large", "FORBIDDEN");
  }
  const upsert = url.searchParams.get("upsert") === "true";
  if (!upsert) {
    const existing = await env.FILES.head(loc.key);
    if (existing) throw new ApiError("The resource already exists", "Duplicate");
  }
  const contentType = request.headers.get("content-type") || "application/octet-stream";
  await env.FILES.put(loc.key, request.body, { httpMetadata: { contentType } });
  return json({ data: { path: loc.path, fullPath: loc.key }, error: null });
}

async function handleRemove(request, env, session) {
  if (!session) throw new ApiError("Not signed in", "AUTH");
  const { bucket, paths } = await request.json();
  if (!BUCKETS.has(bucket) || !Array.isArray(paths)) throw new ApiError("Bad request", "STORAGE");
  await env.FILES.delete(paths.filter((p) => typeof p === "string" && !badPath(p)).map((p) => `${bucket}/${p}`));
  return json({ data: paths.map((p) => ({ name: p })), error: null });
}

async function handleFile(request, env, url) {
  const loc = splitStoragePath(url.pathname, "/files/");
  if (!loc) return new Response("Not found", { status: 404 });
  const obj = await env.FILES.get(loc.key);
  if (!obj) return new Response("Not found", { status: 404 });
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set("etag", obj.httpEtag);
  headers.set("cache-control", "public, max-age=3600");
  headers.set("x-content-type-options", "nosniff");
  // Uploaded files are served from the site's own address, so anything a
  // browser would run as a page (HTML, SVG, XML, scripts) is only ever
  // downloaded, never opened — it can't act as the signed-in user.
  const type = (headers.get("content-type") || "").toLowerCase();
  if (/html|svg|xml|javascript|ecmascript/.test(type)) {
    headers.set("content-type", "application/octet-stream");
    headers.set("content-disposition", `attachment; filename*=UTF-8''${encodeURIComponent(loc.path.split("/").pop())}`);
    headers.set("content-security-policy", "sandbox");
  }
  if (url.searchParams.has("download")) {
    const name = url.searchParams.get("download") || loc.path.split("/").pop();
    headers.set("content-disposition", `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
  }
  return new Response(obj.body, { headers });
}

// The built React app lives in R2 under "_site/". Hashed files under
// /assets/ are cached for a year; any other path that isn't a real file is
// a client-side route, so it gets index.html (single-page app).
const SITE_PREFIX = "_site/";
async function serveSite(request, env, pathname) {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405 });
  let key = pathname === "/" ? "index.html" : decodeURIComponent(pathname.slice(1));
  if (badPath(key)) return new Response("Not found", { status: 404 });
  let obj = await env.FILES.get(SITE_PREFIX + key);
  if (!obj && !key.startsWith("assets/")) {
    key = "index.html";
    obj = await env.FILES.get(SITE_PREFIX + key);
  }
  if (!obj) return new Response("Not found", { status: 404 });
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set("etag", obj.httpEtag);
  headers.set("cache-control", key.startsWith("assets/") ? "public, max-age=31536000, immutable" : "no-cache");
  headers.set("x-content-type-options", "nosniff");
  headers.set("x-frame-options", "SAMEORIGIN");
  headers.set("referrer-policy", "strict-origin-when-cross-origin");
  if (request.headers.get("if-none-match") === obj.httpEtag) return new Response(null, { status: 304, headers });
  return new Response(request.method === "HEAD" ? null : obj.body, { headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;
    try {
      if (pathname.startsWith("/files/") && request.method === "GET") return await handleFile(request, env, url);
      if (!pathname.startsWith("/api/")) return await serveSite(request, env, pathname);

      if (!env.SESSION_SECRET) throw new ApiError("Server not configured (SESSION_SECRET missing)", "CONFIG");
      const session = await getSession(request, env);

      if (pathname === "/api/auth/login" && request.method === "POST") return await handleLogin(request, env);
      if (pathname === "/api/auth/me" && request.method === "GET") return await handleMe(session, env);
      if (pathname === "/api/db" && request.method === "POST") return await handleDb(request, env, session);
      if (pathname.startsWith("/api/storage/") && request.method === "PUT") return await handleUpload(request, env, session, url);
      if (pathname === "/api/storage-remove" && request.method === "POST") return await handleRemove(request, env, session);
      if (pathname === "/api/health") return json({ ok: true });
      return apiError(new ApiError("Not found", "404"), 404);
    } catch (err) {
      const status = err.code === "AUTH" ? 401 : err.code === "FORBIDDEN" ? 403 : err instanceof ApiError ? 400 : 500;
      if (status === 500) console.error(err);
      return apiError(err, status);
    }
  },
};
