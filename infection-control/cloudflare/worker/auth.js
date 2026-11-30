// Signed session tokens (HMAC-SHA256) and password hashing.
// Passwords stay SHA-256 hex so every existing Supabase account keeps
// working after the move — but the hash is now computed and compared on
// the server, never handed to the browser.
const enc = new TextEncoder();
const TOKEN_DAYS = 7;

export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", enc.encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function b64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64url(str) {
  const s = atob(str.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

async function hmacKey(secret) {
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function signToken(claims, secret) {
  const body = b64url(enc.encode(JSON.stringify({ ...claims, exp: Date.now() + TOKEN_DAYS * 864e5 })));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(body)));
  return `${body}.${b64url(sig)}`;
}

export async function verifyToken(token, secret) {
  if (!secret) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  try {
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(secret), fromB64url(sig), enc.encode(body));
    if (!ok) return null;
    const claims = JSON.parse(new TextDecoder().decode(fromB64url(body)));
    if (!claims.exp || claims.exp < Date.now()) return null;
    return claims;
  } catch {
    return null;
  }
}

// Stored passwords: "pbkdf2$<iterations>$<salt>$<hash>", PBKDF2-SHA256 over
// the SHA-256 hex of the password (that hex is what the app sends when a
// password is set, and what older rows stored as-is). Older plain SHA-256
// rows still log in and are upgraded on their next successful login.
const PBKDF2_ITER = 100000; // the most Workers' WebCrypto allows

async function pbkdf2(textHex, salt, iter) {
  const key = await crypto.subtle.importKey("raw", enc.encode(textHex), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, key, 256);
  return new Uint8Array(bits);
}

export function isShaHex(v) {
  return typeof v === "string" && /^[0-9a-f]{64}$/.test(v);
}

export async function storedFromSha(shaHex) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(shaHex, salt, PBKDF2_ITER);
  return ["pbkdf2", PBKDF2_ITER, b64url(salt), b64url(hash)].join("$");
}

function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

// -> "ok" (current format), "legacy" (old plain SHA-256 matched), or false
export async function checkStored(shaHex, stored) {
  if (typeof stored !== "string") return false;
  if (stored.startsWith("pbkdf2$")) {
    const [, iter, salt, hash] = stored.split("$");
    const got = await pbkdf2(shaHex, fromB64url(salt), Number(iter));
    return sameBytes(got, fromB64url(hash)) ? "ok" : false;
  }
  return isShaHex(stored) && sameBytes(enc.encode(stored), enc.encode(shaHex)) ? "legacy" : false;
}

// A short fingerprint of the stored password. It goes into every session
// token, so changing a password (yourself, or an admin resetting it) ends
// every session that was signed in with the old one.
export function passwordFingerprint(stored) {
  return typeof stored === "string" ? stored.slice(-16) : "";
}
