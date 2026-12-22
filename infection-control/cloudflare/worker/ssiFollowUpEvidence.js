// Private, visit-specific SSI follow-up evidence. This R2 prefix is deliberately
// outside the legacy generic storage buckets and _site/ namespace. Only this
// authenticated endpoint can list, upload or download these objects.
import { ApiError } from "./query.js";
const PREFIX = "_private_ssi_followup_evidence/";
const MAX_BYTES = 5 * 1024 * 1024;
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const ROUTE = new RegExp("^/api/ssi-follow-up-evidence/(" + UUID + ")/([0-2])(?:/(" + UUID + "\\.(?:png|jpg|pdf)))?$", "i");
const TYPES = {"image/png": "png", "image/jpeg": "jpg", "application/pdf": "pdf"};
const MIME = {png: "image/png", jpg: "image/jpeg", pdf: "application/pdf"};
const JSON_HEADERS = {"content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff"};
const result = (data) => new Response(JSON.stringify({data, error: null}), {headers: JSON_HEADERS});
const methodError = () => new Response("Method not allowed", {status: 405, headers: {"cache-control": "no-store"}});
function checkAccess(session) {
  if (!session) throw new ApiError("Not signed in", "AUTH");
  if (!["owner", "ic"].includes(session.role) || session.mustChangePassword) throw new ApiError("Not allowed", "FORBIDDEN");
}
async function fileBytes(request) {
  const size = request.headers.get("content-length");
  if (size !== null && (!/^[0-9]+$/.test(size) || Number(size) > MAX_BYTES)) throw new ApiError("File must be no larger than 5 MB");
  if (!request.body) throw new ApiError("File is empty");
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const {value, done} = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BYTES) {
        await reader.cancel();
        throw new ApiError("File must be no larger than 5 MB");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (!total) throw new ApiError("File is empty");
  const bytes = new Uint8Array(total);
  let off = 0;
  for (const chunk of chunks) { bytes.set(chunk, off); off += chunk.length; }
  return bytes;
}
function matchesType(ext, bytes) {
  const signature = ext === "png" ? [137,80,78,71,13,10,26,10] : ext === "jpg" ? [255,216,255] : [37,80,68,70,45];
  return bytes.length > signature.length && signature.every((v,i) => bytes[i] === v);
}
function metadata(object, prefix) {
  const id = object.key.slice(prefix.length);
  return {id, name: "follow-up-evidence." + id.split(".").pop(), size: object.size, uploaded: object.uploaded?.toISOString?.() || null};
}
export async function handleSsiFollowUpEvidence(request, env, session, url) {
  // Check the live server session and role before looking up a patient or R2 object.
  checkAccess(session);
  const match = ROUTE.exec(url.pathname);
  if (!match) throw new ApiError("Not found", "NOT_FOUND");
  const [, caseId, visit, fileId] = match;
  const existing = await env.DB.prepare("SELECT id FROM hai_ssi_surveillance WHERE id = ? AND deleted = 0").bind(caseId).first();
  if (!existing) throw new ApiError("Not found", "NOT_FOUND");
  const prefix = PREFIX + existing.id + "/" + visit + "/";
  if (request.method === "GET" && !fileId) {
    const objects = [];
    let cursor;
    do {
      const page = await env.FILES.list({prefix, limit: 100, ...(cursor ? {cursor} : {})});
      objects.push(...page.objects);
      cursor = page.truncated ? page.cursor : null;
    } while (cursor);
    return result(objects.map(o => metadata(o, prefix)).sort((a,b) => String(b.uploaded).localeCompare(String(a.uploaded))));
  }
  if (request.method === "POST" && !fileId) {
    const type = (request.headers.get("content-type") || "").toLowerCase();
    const ext = TYPES[type];
    if (typeof ext !== "string") throw new ApiError("Choose a PNG, JPEG or PDF file");
    const bytes = await fileBytes(request);
    if (!matchesType(ext, bytes)) throw new ApiError("The file content does not match its type");
    const key = prefix + crypto.randomUUID() + "." + ext;
    const obj = await env.FILES.put(key, bytes, {
      httpMetadata: {contentType: type},
      customMetadata: {uploadedBy: String(session.uid)},
      onlyIf: {etagDoesNotMatch: "*"},
    });
    if (!obj) throw new ApiError("Could not save the attachment");
    return result(metadata(obj, prefix));
  }
  if (request.method === "GET" && fileId) {
    const obj = await env.FILES.get(prefix + fileId.toLowerCase());
    if (!obj) throw new ApiError("Not found", "NOT_FOUND");
    const ext = fileId.split(".").pop().toLowerCase();
    // Always download, never execute/in-line PDF or image content.
    return new Response(obj.body, {headers: {
      "content-type": MIME[ext],
      "content-disposition": 'attachment; filename="follow-up-evidence.' + ext + '"',
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "sandbox; default-src 'none'",
      "referrer-policy": "no-referrer",
    }});
  }
  return methodError();
}
