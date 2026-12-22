import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./index.js";
import { signToken, passwordFingerprint } from "./auth.js";

const A = "00000000-0000-4000-8000-000000000001";
const B = "00000000-0000-4000-8000-000000000002";
const C = "00000000-0000-4000-8000-000000000003";
const SECRET = "synthetic-local-test-only";
const fakeUsers = {
  owner: {role:"owner", active:1, username:"synthetic-owner", password_hash:"owner-test-hash"},
  ic: {role:"ic", active:1, username:"synthetic-ic", password_hash:"ic-test-hash"},
  staff: {role:"staff", active:1, username:"synthetic-staff", password_hash:"staff-test-hash", can_view_hai_surveillance:1, hai_scope:"ssi"},
  disabled: {role:"ic", active:0, username:"synthetic-disabled", password_hash:"disabled-test-hash"},
  rotate: {role:"ic", active:1, username:"synthetic-rotate", password_hash:"new-test-hash"},
  change: {role:"owner", active:1, username:"synthetic-change", password_hash:"change-test-hash", must_change_password:1},
};
const fakeData = new Map();
let dbCaseQueries = 0;
let r2Operations = 0;
const env = {
  SESSION_SECRET: SECRET,
  DB: {prepare(sql) {
    assert.match(sql, /SELECT (?:role, active|id FROM hai_ssi_surveillance)/);
    return {bind(id) {return {async first() {
      if (sql.includes("FROM users")) return fakeUsers[id] || null;
      dbCaseQueries++; return [A,B].includes(id) ? {id} : null;
    }};}};
  }},
  FILES: {
    async list({prefix}) {r2Operations++; return {objects:[...fakeData.values()].filter(o => o.key.startsWith(prefix)), truncated:false};},
    async put(key, bytes) {r2Operations++; const obj={key,size:bytes.length,uploaded:new Date("2026-12-22T06:00:00Z"), body:bytes};fakeData.set(key,obj);return obj;},
    async get(key) {r2Operations++; return fakeData.get(key) || null;},
    async head(key) {r2Operations++; return fakeData.get(key) || null;},
    async delete(keys) {r2Operations++; for(const k of keys)fakeData.delete(k);},
  }
};
const token = async (user, hash = fakeUsers[user].password_hash, claimRole = fakeUsers[user].role) =>
  signToken({uid:user, role:claimRole, pv:passwordFingerprint(hash)}, SECRET);
async function api(path, {method="GET", user, bearer, body, type, cookie, contentLength}={}) {
  const headers = {};
  if (user || bearer) headers.authorization = "Bearer " + (bearer || await token(user));
  if (type) headers["content-type"] = type;
  if (contentLength !== undefined) headers["content-length"] = String(contentLength);
  if (cookie) headers.cookie = cookie;
  const req = new Request("https://synthetic.invalid" + path, {method, headers, body});
  return worker.fetch(req, env);
}
const visit = (id=A, n=0, file="") => "/api/ssi-follow-up-evidence/" + id + "/" + n + (file ? "/" + file : "");
const jpg = new Uint8Array([255,216,255,224,1,2,3,255,217]);
const png = new Uint8Array([137,80,78,71,13,10,26,10,0,1,2,3]);
test("signed Owner can attach; IC can list and download; visits/patients isolated", async () => {
  const up = await api(visit(), {method:"POST",user:"owner",type:"image/jpeg",body:jpg});
  assert.equal(up.status,200);
  const {data:item}=await up.json();
  assert.match(item.id,/^[0-9a-f-]+\.jpg$/);
  assert.equal(item.name,"follow-up-evidence.jpg");
  const list = await api(visit(), {user:"ic"});
  assert.equal(list.status,200);
  assert.equal((await list.json()).data[0].id,item.id);
  assert.match(list.headers.get("cache-control"),/no-store/);
  for(const p of [visit(A,1),visit(B,0)]) {
    assert.deepEqual((await (await api(p,{user:"owner"})).json()).data,[]);
    assert.equal((await api(p+"/"+item.id,{user:"owner"})).status,404);
  }
  const dl=await api(visit(A,0,item.id),{user:"ic"});
  assert.equal(dl.status,200);
  assert.match(dl.headers.get("content-disposition"),/^attachment;/);
  assert.match(dl.headers.get("cache-control"),/no-store/);
  assert.deepEqual(new Uint8Array(await dl.arrayBuffer()),jpg);
  // No public or generic storage route recognizes the private prefix.
  const raw="/_private_ssi_followup_evidence/"+A+"/0/"+item.id;
  const cookie="ic_files="+await token("owner");
  assert.equal((await api("/files"+raw,{cookie})).status,404);
  assert.equal((await api("/api/storage"+raw,{method:"PUT",user:"owner",type:"image/jpeg",body:jpg})).status,400);
  assert.equal((await api("/api/storage-remove",{method:"POST",user:"owner",type:"application/json",body:JSON.stringify({bucket:"_private_ssi_followup_evidence",paths:[A+"/0/"+item.id]})})).status,400);
  assert.equal((await api(visit(A,0,item.id),{user:"ic"})).status,200);
});
test("anonymous, cookie-only, SSI-scoped staff, spoofed claims, disabled and stale tokens denied before case or storage access", async () => {
  const item=(await (await api(visit(),{user:"owner"})).json()).data[0];
  const before=[dbCaseQueries,r2Operations];
  for(const [auth,expected] of [
    [{},401],
    [{cookie:"ic_files="+await token("owner")},401],
    [{user:"staff"},403],
    [{bearer:await token("staff",undefined,"owner")},403],
    [{user:"disabled"},401],
    [{bearer:await token("rotate","old-test-hash")},401],
    [{bearer:"bad.invalid"},401],
    [{user:"change"},403],
  ]) {
    assert.equal((await api(visit(),auth)).status,expected);
    assert.equal((await api(visit(),{...auth,method:"POST",type:"image/jpeg",body:jpg})).status,expected);
    assert.equal((await api(visit(A,0,item.id),auth)).status,expected);
  }
  assert.deepEqual([dbCaseQueries,r2Operations],before);
});
test("reject invalid case/index, path, MIME, magic bytes, sizes and unapproved methods", async () => {
  const before=r2Operations;
  assert.equal((await api(visit(C),{user:"owner"})).status,404);
  assert.equal((await api(visit(A,3),{user:"owner"})).status,404);
  assert.equal((await api(visit(A,0,"%2e%2e%2fsecret.jpg"),{user:"owner"})).status,404);
  assert.equal((await api(visit(),{user:"owner",method:"POST",type:"text/html",body:"<script>test</script>"})).status,400);
  assert.equal((await api(visit(),{user:"owner",method:"POST",type:"image/png",body:jpg})).status,400);
  assert.equal((await api(visit(),{user:"owner",method:"POST",type:"image/png",body:new Uint8Array(0)})).status,400);
  assert.equal((await api(visit(),{user:"owner",method:"POST",type:"image/png",body:new Uint8Array(5*1024*1024+1)})).status,400);
  assert.equal((await api(visit(),{user:"owner",method:"DELETE"})).status,405);
  assert.equal(r2Operations,before);
  assert.equal((await api(visit(A,2),{user:"ic",method:"POST",type:"image/png",body:png})).status,200);
  assert.equal((await api(visit(B,2),{user:"ic",method:"POST",type:"application/pdf",body:new Uint8Array([37,80,68,70,45,49,46,55])})).status,200);
});

test("browser Content-Length accepts small JPEG, rejects malformed and oversized lengths", async () => {
  const jpeg = new Uint8Array(21652);
  jpeg.set([255,216,255,224]); jpeg.set([255,217], jpeg.length - 2);
  const uploaded = await api(visit(A,1), {method:"POST",user:"owner",type:"image/jpeg",body:jpeg,contentLength:jpeg.byteLength});
  assert.equal(uploaded.status,200);
  const item=(await uploaded.json()).data;
  assert.equal(item.size,21652);
  const downloaded=await api(visit(A,1,item.id),{user:"ic"});
  assert.deepEqual(new Uint8Array(await downloaded.arrayBuffer()),jpeg);
  for(const contentLength of ["bad", "5242881"]) {
    const rejected=await api(visit(A,1),{method:"POST",user:"owner",type:"image/jpeg",body:jpeg,contentLength});
    assert.equal(rejected.status,400);
  }
});
