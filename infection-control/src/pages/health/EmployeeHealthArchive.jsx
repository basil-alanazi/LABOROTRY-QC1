import { useEffect, useState } from "react";
import { getToken } from "../../lib/cfClient";
const categories=[["ppd-refusal","PPD Refusal Forms"],["vaccination","Vaccination Manual Records"],["other","Other Employee Health Scans"]];
const max=25*1024*1024;
function auth(){const token=getToken();return token?{authorization:"Bearer "+token}:{};}
function path(category,id){return "/api/employee-health-archive/"+category+(id?"/"+id:"");}
async function api(url,init={}) {
  const res=await fetch(url,{...init,headers:{...auth(),...init.headers},cache:"no-store"});
  const body=await res.json().catch(()=>null);
  if(!res.ok||body?.error) throw new Error(body?.error?.message||"Could not access archive");
  return body.data;
}
export default function EmployeeHealthArchive(){
 const [category,setCategory]=useState(categories[0][0]),[rows,setRows]=useState([]),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState("");
 const [refresh,setRefresh]=useState(0);
 useEffect(()=>{
  let active=true;setRows([]);setError("");setBusy(true);
  api(path(category)).then(data=>{if(active)setRows(data||[]);}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setBusy(false);});
  return()=>{active=false;};
 },[category,refresh]);
 async function upload(e){
 const file=e.target.files?.[0];e.target.value="";if(!file)return;
 if(file.type!=="application/pdf"||file.size>max){setError("Choose a PDF no larger than 25 MB.");return;}
 const selected=category;setBusy(true);setError("");setMessage("");
 try{const row=await api(path(selected)+"?name="+encodeURIComponent(file.name),{method:"POST",headers:{"content-type":"application/pdf"},body:file});setMessage(row.duplicate?"Already archived — no duplicate created.":"Original PDF archived.");setRefresh(x=>x+1);}catch(e){setError(e.message);}finally{setBusy(false);}
 }
 async function download(row){
 setError("");
 try{const res=await fetch(path(row.category,row.id),{headers:auth(),cache:"no-store"});if(!res.ok)throw new Error("Could not download PDF");const blob=await res.blob();const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=row.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){setError(e.message);}
 }
 return <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4">
   <div><h2 className="text-lg font-semibold">Confidential Scanned Records</h2><p className="text-sm text-slate-500">Original multi-employee PDFs. Access restricted to Owner and Infection Control. These archives do not change individual vaccination or PPD status.</p></div>
   <div className="flex flex-wrap items-center gap-3"><label className="text-sm font-medium">Category <select className="input ml-2" value={category} disabled={busy} onChange={e=>{setCategory(e.target.value);setMessage("");}}>{categories.map(([key,label])=><option value={key} key={key}>{label}</option>)}</select></label><label className="rounded-lg bg-teal-700 px-3 py-2 text-sm font-semibold text-white">Upload original PDF<input aria-label="Upload original PDF" type="file" accept=".pdf,application/pdf" className="block max-w-full text-xs" disabled={busy} onChange={upload}/></label></div>
   {busy&&<p role="status">Loading…</p>}{message&&<p role="status" className="text-green-700">{message}</p>}{error&&<p role="alert" className="text-red-700">{error}</p>}
   {!busy&&!error&&!rows.length&&<p className="text-sm text-slate-500">No scanned records in this category.</p>}
   <ul className="divide-y divide-slate-200">{rows.map(row=><li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-3"><div><p className="font-medium">{row.name}</p><p className="text-xs text-slate-500">{(row.size/1024/1024).toFixed(2)} MB · {row.uploaded?.slice(0,10)||""}</p></div><button className="rounded border px-3 py-2 text-sm" onClick={()=>download(row)}>Download PDF</button></li>)}</ul>
 </section>;
}
