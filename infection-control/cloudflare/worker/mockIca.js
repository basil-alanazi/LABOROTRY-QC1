import { ApiError } from "./query.js";
import {validateCatalog,validateVisit} from "../../src/pages/mock-ica/model.js";
const headers={"content-type":"application/json; charset=utf-8","cache-control":"private, no-store","x-content-type-options":"nosniff"};
const result=(data,status=200)=>new Response(JSON.stringify({data,error:null}),{status,headers});
export function assertMockIcaAccess(session){
 if(!session)throw new ApiError("Not signed in","AUTH");
 if(!["owner","ic"].includes(session.role)||session.mustChangePassword)throw new ApiError("Only authorized IPC / Owner accounts","FORBIDDEN");
}
const MAX=8*1024*1024;
const CATALOG_MAX=750000;
const CHUNK_CHARS=330000;
async function readJson(request,max=MAX){
 if(Number(request.headers.get("content-length")||0)>max)throw new ApiError("Request too large");
 const reader=request.body?.getReader();if(!reader)throw new ApiError("JSON required");
 let length=0,parts=[];
 for(;;){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>max){await reader.cancel();throw new ApiError("Request too large");}parts.push(value);}
 const bytes=new Uint8Array(length);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.byteLength;}
 try{return JSON.parse(new TextDecoder().decode(bytes));}catch{throw new ApiError("Invalid JSON");}
}
function splitBody(text){
 const out=[];let start=0;while(start<text.length){let end=Math.min(start+CHUNK_CHARS,text.length);if(end<text.length&&/[\uD800-\uDBFF]/.test(text[end-1]))end--;out.push(text.slice(start,end));start=end;}return out;
}
async function parse(db,r){
 let raw=r.body_json;
 if(raw==="__chunked__"){const {results}=await db.prepare("SELECT body_part FROM mock_ica_revision_chunks WHERE visit_id=? AND revision=? ORDER BY part").bind(r.visit_id,r.revision).all();raw=results.map(x=>x.body_part).join("");}
 return {...r,body:JSON.parse(raw),body_json:undefined};
}
const validate=(fn,...args)=>{try{return fn(...args);}catch(e){throw new ApiError(e.message);}};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function handleMockIca(request,env,session,url){
 assertMockIcaAccess(session);
 const path=url.pathname.slice("/api/mock-ica/".length);const method=request.method;const db=env.DB;
 if(path==="catalogs"&&method==="GET"){const {results}=await db.prepare("SELECT id,created_at FROM mock_ica_catalogs ORDER BY created_at DESC").all();return result(results);}
 if(path==="catalogs"&&method==="POST"){
  if(session.role!=="owner")throw new ApiError("Only Owner may import a catalog","FORBIDDEN");
  const cat=validate(validateCatalog,await readJson(request,CATALOG_MAX));const canon=JSON.stringify(cat);const buf=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(canon));const id=Array.from(new Uint8Array(buf),x=>x.toString(16).padStart(2,"0")).join("");
  await db.prepare("INSERT OR IGNORE INTO mock_ica_catalogs (id,catalog_json,created_at,created_by) VALUES(?,?,?,?)").bind(id,canon,new Date().toISOString(),String(session.u)).run();return result({id});
 }
 const cm=/^catalogs\/([0-9a-f]{64})$/.exec(path);if(cm&&method==="GET"){const c=await db.prepare("SELECT catalog_json FROM mock_ica_catalogs WHERE id=?").bind(cm[1]).first();if(!c)throw new ApiError("Catalog unavailable","NOT_FOUND");return result(JSON.parse(c.catalog_json));}
 if(path==="visits"&&method==="GET"){const {results}=await db.prepare("SELECT visit_id,revision,catalog_id,title,visit_date,created_at,created_by FROM mock_ica_revisions r WHERE revision=(SELECT MAX(revision) FROM mock_ica_revisions WHERE visit_id=r.visit_id) ORDER BY visit_date DESC,created_at DESC LIMIT 500").all();return result(results);}
 if(path==="visits"&&method==="POST"){
  const input=await readJson(request),id=input.visit_id||crypto.randomUUID(),expected=input.revision??0;if(!uuid.test(id)||!Number.isInteger(expected)||expected<0)throw new ApiError("Invalid revision");
  const previous=await db.prepare("SELECT revision,catalog_id FROM mock_ica_revisions WHERE visit_id=? ORDER BY revision DESC LIMIT 1").bind(id).first();
  if((previous?.revision??0)!==expected)throw new ApiError("Visit changed by another auditor. Reload before saving.","CONFLICT");
  if(previous&&previous.catalog_id!==input.catalog_id)throw new ApiError("A visit cannot change catalog version");
  const c=await db.prepare("SELECT catalog_json FROM mock_ica_catalogs WHERE id=?").bind(input.catalog_id).first();if(!c)throw new ApiError("Import the catalog first");
  const body=validate(validateVisit,input.body,JSON.parse(c.catalog_json));
  try{
   const revision=expected+1,parts=splitBody(JSON.stringify(body));
   const parent=db.prepare("INSERT INTO mock_ica_revisions (visit_id,revision,catalog_id,title,visit_date,body_json,created_at,created_by) VALUES(?,?,?,?,?,?,?,?)").bind(id,revision,input.catalog_id,body.title,body.date,"__chunked__",new Date().toISOString(),String(session.u));
   const children=parts.map((part,i)=>db.prepare("INSERT INTO mock_ica_revision_chunks (visit_id,revision,part,body_part) VALUES(?,?,?,?)").bind(id,revision,i,part));
   // D1 batch is transactional: parent and all chunks succeed or all roll back.
   await db.batch([parent,...children]);
  }catch(e){if(String(e.message).includes("UNIQUE"))throw new ApiError("Visit changed by another auditor. Reload before saving.","CONFLICT");throw e;}
  return result({visit_id:id,revision:expected+1,catalog_id:input.catalog_id});
 }
 const vm=/^visits\/([0-9a-f-]{36})(?:\/([0-9]+))?$/.exec(path);
 if(vm&&uuid.test(vm[1])&&method==="GET"){
  if(vm[2]){const r=await db.prepare("SELECT * FROM mock_ica_revisions WHERE visit_id=? AND revision=?").bind(vm[1],Number(vm[2])).first();if(!r)throw new ApiError("Revision not found","NOT_FOUND");return result(await parse(db,r));}
  const latest=await db.prepare("SELECT * FROM mock_ica_revisions WHERE visit_id=? ORDER BY revision DESC LIMIT 1").bind(vm[1]).first();if(!latest)throw new ApiError("Visit not found","NOT_FOUND");
  const {results}=await db.prepare("SELECT revision,created_at,created_by FROM mock_ica_revisions WHERE visit_id=? ORDER BY revision DESC LIMIT 200").bind(vm[1]).all();return result({...await parse(db,latest),history:results});
 }
 throw new ApiError("Not found","NOT_FOUND");
}
