// Dedicated private archive for original employee-health scans.
// Kept outside the public QR and generic storage namespaces.
import { ApiError } from "./query.js";
const ROOT = "_private_employee_health_archive/";
const MAX = 25 * 1024 * 1024;
const CATEGORIES = ["ppd-refusal", "vaccination", "other"];
const ROUTE = /^\/api\/employee-health-archive\/(ppd-refusal|vaccination|other)(?:\/([a-f0-9]{64}))?$/;
const headers = {"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"};
const result = data => new Response(JSON.stringify({data,error:null}),{headers});
function authorize(session) {
  if (!session) throw new ApiError("Not signed in","AUTH");
  if (!["owner","ic"].includes(session.role) || session.mustChangePassword) throw new ApiError("Not allowed","FORBIDDEN");
}
async function readPdf(request) {
  if ((request.headers.get("content-type")||"").toLowerCase() !== "application/pdf") throw new ApiError("Choose a PDF");
  const stated = request.headers.get("content-length");
  if (stated !== null && (!/^\d+$/.test(stated) || Number(stated)>MAX)) throw new ApiError("PDF exceeds 25 MB");
  if (!request.body) throw new ApiError("File is empty");
  const reader=request.body.getReader(); const chunks=[]; let size=0;
  try { while(true) {
    const {done,value}=await reader.read(); if(done) break;
    size+=value.byteLength;
    if(size>MAX) { await reader.cancel(); throw new ApiError("PDF exceeds 25 MB"); }
    chunks.push(value);
  }} finally { reader.releaseLock(); }
  const buffer=new Uint8Array(size); let off=0;
  for(const part of chunks) { buffer.set(part,off); off+=part.length; }
  if(size<6 || ![37,80,68,70,45].every((b,i)=>buffer[i]===b)) throw new ApiError("Invalid PDF");
  return buffer;
}
function describe(obj,prefix,category) {
  return {id:obj.key.slice(prefix.length),category,size:obj.size,uploaded:obj.uploaded?.toISOString?.()||null,name:obj.customMetadata?.name||category+".pdf"};
}
function safeName(name) {
  return String(name||"scan.pdf").replace(/[\\/\u0000-\u001f\u007f]/g,"_").slice(0,160) || "scan.pdf";
}
export async function handleEmployeeHealthArchive(request,env,session,url) {
  authorize(session);
  const match=ROUTE.exec(url.pathname);
  if(!match || !CATEGORIES.includes(match[1])) throw new ApiError("Not found","NOT_FOUND");
  const [,category,id]=match, prefix=ROOT+category+"/";
  if(request.method==="GET"&&!id) {
    const objects=[]; let cursor;
    do {
      const page=await env.FILES.list({prefix,limit:100,include:["customMetadata"],...(cursor?{cursor}:{})});
      objects.push(...page.objects); cursor=page.truncated?page.cursor:null;
    }while(cursor);
    return result(objects.filter(o=>/^[a-f0-9]{64}$/.test(o.key.slice(prefix.length))).map(o=>describe(o,prefix,category)).sort((a,b)=>String(b.uploaded).localeCompare(String(a.uploaded))));
  }
  if(request.method==="POST"&&!id) {
    const bytes=await readPdf(request);
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),v=>v.toString(16).padStart(2,"0")).join("");
    const key=prefix+hash,existing=await env.FILES.head(key);
    if(existing) return result({...describe(existing,prefix,category),duplicate:true});
    const name=safeName(url.searchParams.get("name"));
    const obj=await env.FILES.put(key,bytes,{httpMetadata:{contentType:"application/pdf"},customMetadata:{name,uploadedBy:String(session.uid)},onlyIf:{etagDoesNotMatch:"*"}});
    if(!obj) {
      const latest=await env.FILES.head(key);
      if(latest) return result({...describe(latest,prefix,category),duplicate:true});
      throw new ApiError("Could not save PDF");
    }
    return result({...describe(obj,prefix,category),duplicate:false});
  }
  if(request.method==="GET"&&id) {
    const obj=await env.FILES.get(prefix+id);
    if(!obj) throw new ApiError("Not found","NOT_FOUND");
    return new Response(obj.body,{headers:{"content-type":"application/pdf","content-disposition":"attachment; filename*=UTF-8''"+encodeURIComponent(safeName(obj.customMetadata?.name)),"cache-control":"private, no-store","x-content-type-options":"nosniff","content-security-policy":"sandbox; default-src 'none'","referrer-policy":"no-referrer"}});
  }
  return new Response("Method not allowed",{status:405,headers:{"cache-control":"no-store"}});
}
