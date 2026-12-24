// Historical paper originals/extracts, separate from digital signatures and live status.
// The R2 prefix is not part of generic file routes or the public employee QR.
import {ApiError} from "./query.js";
const ROOT="_private_employee_paper_forms/";
const UUID="[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}";
const DATE="\\d{4}-\\d{2}-\\d{2}";
const FILE="p\\d{2}(?:r\\d{1,3})?-[a-f0-9]{64}\\.pdf";
const ROUTE=new RegExp("^/api/employee-paper-forms/("+UUID+")/(ppd-refusal|vaccination)(?:/("+DATE+")/("+FILE+"))?$");
const KEY=new RegExp("^("+DATE+")/("+FILE+")$");
const headers={"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"};
function auth(session){
 if(!session) throw new ApiError("Not signed in","AUTH");
 if(!["owner","ic"].includes(session.role)||session.mustChangePassword)throw new ApiError("Not allowed","FORBIDDEN");
}
export async function handleEmployeePaperForms(request,env,session,url){
 auth(session);
 const match=ROUTE.exec(url.pathname);if(!match)throw new ApiError("Not found","NOT_FOUND");
 const [,employeeId,kind,date,file]=match;
 if(request.method!=="GET")return new Response("Method not allowed",{status:405,headers:{"cache-control":"no-store"}});
 const emp=await env.DB.prepare("SELECT id FROM employees WHERE id = ?").bind(employeeId).first();
 if(!emp)throw new ApiError("Not found","NOT_FOUND");
 const prefix=ROOT+emp.id+"/"+kind+"/";
 if(!file){
 const objects=[];let cursor;
 do{const page=await env.FILES.list({prefix,limit:100,...(cursor?{cursor}:{})});objects.push(...page.objects);cursor=page.truncated?page.cursor:null;}while(cursor);
 const data=objects.flatMap(o=>{const key=KEY.exec(o.key.slice(prefix.length));return key?[{date:key[1],file:key[2],size:o.size,imported:o.uploaded?.toISOString?.()||null}]:[];}).sort((a,b)=>b.date.localeCompare(a.date)||a.file.localeCompare(b.file));
 return new Response(JSON.stringify({data,error:null}),{headers});
 }
 const obj=await env.FILES.get(prefix+date+"/"+file);if(!obj)throw new ApiError("Not found","NOT_FOUND");
 return new Response(obj.body,{headers:{"content-type":"application/pdf","content-disposition":'attachment; filename="historical-paper-'+kind+'-'+date+'.pdf"',"cache-control":"private, no-store","x-content-type-options":"nosniff","content-security-policy":"sandbox; default-src 'none'","referrer-policy":"no-referrer"}});
}
