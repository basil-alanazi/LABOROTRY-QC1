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
import { signToken, verifyToken, sha256Hex, checkStored, storedFromSha, isShaHex, passwordFingerprint } from "./auth.js";
import { checkAccess, kitchenScoped } from "./access.js";
import { guardSsiDepthWrite } from "./ssiWoundDepthGuard.js";
import { hideBundleStamps, stampBundleWrite } from "./bundleStamp.js";
import { handleIcTest } from "./ictest.js";
import { readYaminSsiDashboard } from "./yaminSsiDashboard.js";
import { handleSsiFollowUpEvidence } from "./ssiFollowUpEvidence.js";
import { readOverview } from "./overview.js";
import {handleMockIca} from "./mockIca.js";
import {handleEmployeePaperForms} from "./employeePaperForms.js";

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

const on = (v) => v === 1 || v === true || v === "1";

// A token is only good while its account is still active, so disabling a
// user (or removing them) locks them out at once instead of after 30 days.
function withCookie(res, token) {
  if (token) res.headers.append("set-cookie", fileCookie(token));
  return res;
}

function bearerToken(request) {
  const h = request.headers.get("authorization") || "";
  return h.startsWith("Bearer ") ? h.slice(7) : null;
}

// Uploaded files open only for signed-in accounts. <img>/<a> links can't send
// the Authorization header, so the session token also lives in an HttpOnly
// cookie scoped to /files (page scripts can't read it).
const FILE_COOKIE = "ic_files";
function cookieToken(request) {
  const m = (request.headers.get("cookie") || "").match(/(?:^|;\s*)ic_files=([^;]+)/);
  return m ? m[1] : null;
}
function fileCookie(token) {
  return token
    ? `${FILE_COOKIE}=${token}; Path=/files; HttpOnly; Secure; SameSite=Lax; Max-Age=${7 * 86400}`
    : `${FILE_COOKIE}=; Path=/files; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

async function getSession(request, env, token = bearerToken(request)) {
  if (!token) return null;
  const claims = await verifyToken(token, env.SESSION_SECRET);
  if (!claims) return null;
  const row = await env.DB.prepare(
    `SELECT role, active, username, must_change_password, can_view_employee_health, employee_health_scope, password_hash,
            can_view_hai_surveillance, can_view_ic_rounds, can_submit_ic_rounds,
            can_view_nursing_rounds, can_submit_nursing_rounds, can_view_quality_rounds, can_submit_quality_rounds, hai_scope, department
       FROM users WHERE id = ?`
  )
    .bind(claims.uid)
    .first();
  if (!row || !(row.active === 1 || row.active === true || row.active === "1")) return null;
  // Signed in before the password was changed -> that session is over.
  if (claims.pv !== passwordFingerprint(row.password_hash)) return null;
  return {
    ...claims,
    role: row.role,
    username: row.username,
    mustChangePassword: on(row.must_change_password),
    department: row.department || "",
    empHealth: row.can_view_employee_health === 1 || row.can_view_employee_health === true,
    empScope: row.employee_health_scope || null,
    haiScope: (row.hai_scope || "").split(",").map((x) => x.trim()).filter(Boolean),
    flags: {
      hai: on(row.can_view_hai_surveillance),
      icRounds: on(row.can_view_ic_rounds) || on(row.can_submit_ic_rounds),
      nursingRounds: on(row.can_view_nursing_rounds) || on(row.can_submit_nursing_rounds),
      qualityRounds: on(row.can_view_quality_rounds) || on(row.can_submit_quality_rounds),
    },
  };
}

// --- Login lockout -------------------------------------------------------
// Wrong passwords are counted per username and per network address (in the
// login_attempts table, which the /api/db route cannot reach). Too many in
// LOCK_WINDOW locks that username / address out for LOCK_MINUTES.
const LOCK_MINUTES = 15;
const LOCK_WINDOW = 15 * 60 * 1000;
const MAX_FAILS_USER = 5;
// A whole hospital can share one internet address, so this one is generous.
const MAX_FAILS_IP = 40;

async function lockedFor(env, keys) {
  const now = Date.now();
  const marks = keys.map(() => "?").join(",");
  const { results } = await env.DB.prepare(`SELECT locked_until FROM login_attempts WHERE key IN (${marks}) AND locked_until > ?`)
    .bind(...keys, now)
    .all();
  const until = Math.max(0, ...(results || []).map((r) => r.locked_until));
  return until > now ? Math.ceil((until - now) / 60000) : 0;
}

async function recordFail(env, key, max) {
  const now = Date.now();
  const row = await env.DB.prepare(`SELECT fails, first_at FROM login_attempts WHERE key = ?`).bind(key).first();
  const fresh = !row || now - row.first_at > LOCK_WINDOW;
  const fails = fresh ? 1 : row.fails + 1;
  const firstAt = fresh ? now : row.first_at;
  const lockedUntil = fails >= max ? now + LOCK_MINUTES * 60000 : 0;
  await env.DB.prepare(
    `INSERT INTO login_attempts (key, fails, first_at, locked_until) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET fails = excluded.fails, first_at = excluded.first_at, locked_until = excluded.locked_until`
  )
    .bind(key, fails, firstAt, lockedUntil)
    .run();
}

async function handleLogin(request, env) {
  const { username, password } = await request.json();
  if (!username || !password) return apiError(new ApiError("Incorrect username or password", "PGRST116"), 401);
  const userKey = "u:" + String(username).trim().toLowerCase().slice(0, 100);
  const ipKey = "ip:" + (request.headers.get("cf-connecting-ip") || "unknown");
  const wait = await lockedFor(env, [userKey, ipKey]);
  if (wait) {
    return apiError(new ApiError(`Too many wrong attempts. Try again in ${wait} minute${wait === 1 ? "" : "s"}.`, "LOCKED"), 429);
  }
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
  if (!row) {
    await recordFail(env, userKey, MAX_FAILS_USER);
    await recordFail(env, ipKey, MAX_FAILS_IP);
    return apiError(new ApiError("Incorrect username or password", "PGRST116"), 401);
  }
  await env.DB.prepare(`DELETE FROM login_attempts WHERE key = ?`).bind(userKey).run();
  const fresh = await env.DB.prepare(`SELECT password_hash FROM users WHERE id = ?`).bind(row.id).first();
  const user = decodeRow("users", row);
  const token = await signToken({ uid: user.id, role: user.role, u: user.username, pv: passwordFingerprint(fresh?.password_hash) }, env.SESSION_SECRET);
  const res = json({ data: { user: publicUser(user), token }, error: null });
  res.headers.append("set-cookie", fileCookie(token));
  return res;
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
  const hai = await haiPlan(env, q, session);
  if (hai) await guardHaiWrite(env, q, hai);
  const scoped = kitchenScoped(q, session);
  if (scoped) await guardKitchenWrite(env, q);
  await guardSsiDepthWrite(env.DB, q);
  await stampBundleWrite(env, q, session);
  let rows = await runQuery(env.DB, q);
  rows = rows.map((r) => decodeRow(q.table, r));
  rows = hideBundleStamps(q.table, rows, session);
  if (scoped && (q.op || "select") === "select") rows = await keepKitchenRows(env, q.table, rows);
  if (hai && (q.op || "select") === "select") rows = await keepHaiRows(env, q.table, rows, hai);
  let newToken;
  if (q.table === "users" && session && ["update", "upsert"].includes(q.op)) {
    // Changing your own password ends your other sessions; this one gets a new token.
    const changed = [].concat(q.payload || []).some((r) => r && "password_hash" in r);
    if (changed) {
      const me = await env.DB.prepare(`SELECT password_hash FROM users WHERE id = ?`).bind(session.uid).first();
      const fp = passwordFingerprint(me?.password_hash);
      if (fp !== session.pv) newToken = await signToken({ uid: session.uid, role: session.role, u: session.u, pv: fp }, env.SESSION_SECRET);
    }
  }
  if (q.table === "users") rows = rows.map(publicUser);
  if (q.single) {
    if (rows.length !== 1) {
      throw new ApiError(
        rows.length === 0 ? "JSON object requested, multiple (or no) rows returned" : "Multiple rows returned",
        "PGRST116"
      );
    }
    return withCookie(json({ data: rows[0], error: null, ...(newToken && { token: newToken }) }), newToken);
  }
  if (q.maybeSingle) {
    if (rows.length > 1) throw new ApiError("Multiple rows returned", "PGRST116");
    return withCookie(json({ data: rows[0] ?? null, error: null, ...(newToken && { token: newToken }) }), newToken);
  }
  return withCookie(json({ data: rows, error: null, ...(newToken && { token: newToken }) }), newToken);
}

// --- HAI surveillance accounts limited to one area ----------------------
// users.hai_scope: "ssi" -> SSI / OB-GYN follow-up only; "adult_icu",
// "pediatric_icu" (and their "_vae" forms) -> that ICU's patients and their
// ventilator days only. Which ICU types count as adult / paediatric comes
// from Settings (app_config). Unscoped HAI accounts and Owner/IC see all.
const HAI_TABLES = new Set(["hai_ssi_surveillance", "hai_ob_surveillance", "hai_icu_surveillance", "hai_vae_monitoring", "hai_monthly_indicators", "hai_care_bundle_forms"]);

async function haiPlan(env, q, session) {
  if (!session || !HAI_TABLES.has(q.table) || ["owner", "ic"].includes(session.role) || !session.haiScope?.length) return null;
  const sc = session.haiScope;
  const tables = new Set(["hai_care_bundle_forms"]);
  const units = new Set();
  for (const t of sc) {
    if (t === "ssi") {
      tables.add("hai_ssi_surveillance");
      tables.add("hai_ob_surveillance");
    }
    if (t.startsWith("adult_icu")) units.add("adult");
    if (t.startsWith("pediatric_icu")) units.add("pediatric");
  }
  let icuTypes = null;
  if (units.size) {
    tables.add("hai_icu_surveillance");
    tables.add("hai_vae_monitoring");
    const cfg = await env.DB.prepare(`SELECT hai_icu_types_adult, hai_icu_types_pediatric FROM app_config LIMIT 1`).first();
    const list = (v) => {
      try {
        return JSON.parse(v || "[]");
      } catch {
        return [];
      }
    };
    icuTypes = new Set([...(units.has("adult") ? list(cfg?.hai_icu_types_adult) : []), ...(units.has("pediatric") ? list(cfg?.hai_icu_types_pediatric) : [])]);
  }
  if (!tables.has(q.table)) throw new ApiError("This account only sees its own surveillance area", "FORBIDDEN");
  return { icuTypes };
}

async function allowedIcuIds(env, hai) {
  const { results } = await env.DB.prepare(`SELECT id, icu_type FROM hai_icu_surveillance`).all();
  return new Set((results || []).filter((r) => hai.icuTypes.has(r.icu_type)).map((r) => r.id));
}

async function keepHaiRows(env, table, rows, hai) {
  if (table === "hai_icu_surveillance") return rows.filter((r) => hai.icuTypes.has(r.icu_type));
  if (table === "hai_vae_monitoring") {
    const ids = await allowedIcuIds(env, hai);
    return rows.filter((r) => ids.has(r.icu_surveillance_id));
  }
  return rows;
}

async function guardHaiWrite(env, q, hai) {
  const op = q.op || "select";
  if (op === "select" || !hai.icuTypes || !["hai_icu_surveillance", "hai_vae_monitoring"].includes(q.table)) return;
  const deny = () => {
    throw new ApiError("This account only sees its own ICU's patients", "FORBIDDEN");
  };
  const payload = q.payload == null ? [] : [].concat(q.payload);
  const icu = q.table === "hai_icu_surveillance";
  const ids = icu ? null : await allowedIcuIds(env, hai);
  for (const r of payload) {
    if (icu && "icu_type" in r && !hai.icuTypes.has(r.icu_type)) deny();
    if (!icu && "icu_surveillance_id" in r && !ids.has(r.icu_surveillance_id)) deny();
  }
  if (op === "insert" || (op === "upsert" && !q.filters)) {
    if (icu && payload.some((r) => !("icu_type" in r))) deny();
    if (!icu && payload.some((r) => !("icu_surveillance_id" in r))) deny();
    return;
  }
  if (!q.filters?.length) deny();
  const target = await runQuery(env.DB, { table: q.table, op: "select", columns: icu ? "icu_type" : "icu_surveillance_id", filters: q.filters });
  if (!target.every((r) => (icu ? hai.icuTypes.has(r.icu_type) : ids.has(r.icu_surveillance_id)))) deny();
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
  const session = env.SESSION_SECRET ? await getSession(request, env, cookieToken(request)) : null;
  // The employee's own QR profile (public, opened with the employee id) may
  // open that employee's shared documents (vaccination / blood test files)
  // without signing in — only files listed on that employee and not marked
  // internal; every other file still needs a signed-in account.
  if (!session && loc.bucket === "employee-health-attachments" && (await isSharedEmployeeDoc(env, url.searchParams.get("e"), loc.path))) {
    return serveObject(env, loc, url);
  }
  if (!session) {
    const html = (request.headers.get("accept") || "").includes("text/html");
    return html
      ? Response.redirect(new URL("/login", url).toString(), 302)
      : new Response("Sign in to open this file", { status: 401, headers: { "cache-control": "no-store" } });
  }
  // Employee health files: only Owner/IC and employee-health accounts.
  if (loc.bucket === "employee-health-attachments" && !["owner", "ic"].includes(session.role) && !session.empHealth) {
    return new Response("Not allowed", { status: 403, headers: { "cache-control": "no-store" } });
  }
  return serveObject(env, loc, url);
}

async function isSharedEmployeeDoc(env, employeeId, path) {
  if (!employeeId || !/^[0-9a-f-]{36}$/i.test(employeeId)) return false;
  const row = await env.DB.prepare(`SELECT employee_documents FROM employees WHERE id = ?`).bind(employeeId).first();
  let docs = [];
  try {
    docs = JSON.parse(row?.employee_documents || "[]");
  } catch {
    return false;
  }
  return Array.isArray(docs) && docs.some((d) => d && d.path === path && !d.internal);
}

async function serveObject(env, loc, url) {
  const obj = await env.FILES.get(loc.key);
  if (!obj) return new Response("Not found", { status: 404 });
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set("etag", obj.httpEtag);
  headers.set("cache-control", "private, no-store"); // medical attachments must not be retained in browser or shared caches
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

// The pages may only load code, styles, images and data from this site (plus
// Google Fonts) and only talk to this site's API, so injected content can't
// pull in outside scripts or send data elsewhere. Inline scripts stay allowed
// because the print windows and the antibiogram page use them.
const PAGE_SECURITY_HEADERS = {
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "permissions-policy": "camera=(self), microphone=(), geolocation=(), payment=(), usb=()",
  "cross-origin-opener-policy": "same-origin-allow-popups",
  "content-security-policy": [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "frame-src 'self' blob: data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join("; "),
};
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
  for (const [k, v] of Object.entries(PAGE_SECURITY_HEADERS)) headers.set(k, v);
  if (request.headers.get("if-none-match") === obj.httpEtag) return new Response(null, { status: 304, headers });
  return new Response(request.method === "HEAD" ? null : obj.body, { headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // The site lives on ipcambr.com. The old workers.dev address (printed QR
    // codes, bookmarks) and www. forward there, keeping the path, so nothing
    // printed needs replacing. 308 keeps the method for API calls too.
    if (env.FORWARD_TO_NEW_DOMAIN && (url.hostname.endsWith(".workers.dev") || url.hostname === "www.ipcambr.com")) {
      return Response.redirect(`https://ipcambr.com${url.pathname}${url.search}`, 308);
    }
    const { pathname } = url;
    try {
      if (pathname.startsWith("/files/") && request.method === "GET") return await handleFile(request, env, url);
      if (!pathname.startsWith("/api/")) return await serveSite(request, env, pathname);

      if (!env.SESSION_SECRET) throw new ApiError("Server not configured (SESSION_SECRET missing)", "CONFIG");
      const session = await getSession(request, env);

      if (pathname === "/api/auth/login" && request.method === "POST") return await handleLogin(request, env);
      if (pathname === "/api/auth/logout" && request.method === "POST") {
        const res = json({ data: { ok: true }, error: null });
        res.headers.append("set-cookie", fileCookie(null));
        return res;
      }
      if (pathname === "/api/auth/me" && request.method === "GET") return await handleMe(session, env);
      if (pathname === "/api/reports/overview" && request.method === "GET") {
        return json({ data: await readOverview(env.DB, session), error: null });
      }
      if (pathname === "/api/reports/yamin-ssi" && request.method === "GET") {
        return json({ data: await readYaminSsiDashboard(env.DB, session, url.searchParams.get("year")), error: null });
      }
      if (pathname.startsWith("/api/mock-ica/")) return await handleMockIca(request, env, session, url);
      if (pathname.startsWith("/api/employee-paper-forms/")) return await handleEmployeePaperForms(request, env, session, url);
      if (pathname.startsWith("/api/ssi-follow-up-evidence/")) return await handleSsiFollowUpEvidence(request, env, session, url);
      if (pathname === "/api/db" && request.method === "POST") {
        const res = await handleDb(request, env, session);
        // Accounts signed in before files needed a cookie get one on their next request.
        const tok = bearerToken(request);
        if (session && tok && cookieToken(request) !== tok && !res.headers.has("set-cookie")) {
          const out = new Response(res.body, res);
          out.headers.append("set-cookie", fileCookie(tok));
          return out;
        }
        return res;
      }
      if (pathname.startsWith("/api/storage/") && request.method === "PUT") return await handleUpload(request, env, session, url);
      if (pathname === "/api/storage-remove" && request.method === "POST") return await handleRemove(request, env, session);
      if (pathname.startsWith("/api/ic-test/")) return json({ data: await handleIcTest(request, env, pathname.slice(13)), error: null });
      if (pathname === "/api/health") return json({ ok: true });
      return apiError(new ApiError("Not found", "404"), 404);
    } catch (err) {
      const status = err.code === "AUTH" ? 401 : err.code === "FORBIDDEN" ? 403 : err.code === "NOT_FOUND" ? 404 : err instanceof ApiError ? 400 : 500;
      if (status === 500) console.error(err);
      if (status === 500) return apiError(new ApiError("Server error", "500"), 500);
      return apiError(err, status);
    }
  },
};
