import {useEffect,useState} from "react";
import {getToken} from "../lib/cfClient";
function headers(){const token=getToken();return token?{authorization:"Bearer "+token}:{};}
export default function HistoricalPaperForms({emp,kind}){
 const [rows,setRows]=useState([]),[error,setError]=useState(""),[loading,setLoading]=useState(true);
 const base="/api/employee-paper-forms/"+encodeURIComponent(emp.id)+"/"+kind;
 useEffect(()=>{
 let active=true;setRows([]);setError("");setLoading(true);
 fetch(base,{headers:headers(),cache:"no-store"}).then(async res=>{const body=await res.json();if(!res.ok||body.error)throw new Error(body.error?.message||"Could not load paper records");return body.data;}).then(data=>{if(active)setRows(data||[]);}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});
 return()=>{active=false;};
 },[base]);
 async function download(record){
 try{setError("");const res=await fetch(base+"/"+record.date+"/"+record.file,{headers:headers(),cache:"no-store"});if(!res.ok)throw new Error("Could not open paper record");const blob=await res.blob(),url=URL.createObjectURL(blob),link=document.createElement("a");link.href=url;link.download="historical-paper-"+kind+"-"+record.date+".pdf";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){setError(e.message);}
 }
 return <section className="my-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
 <p className="text-xs font-bold text-slate-700">{kind==="ppd-refusal"?"Historical paper refusal forms":"Historical vaccine administration records"}</p>
 <p className="mt-1 text-xs text-slate-500">Original signed paper evidence (not a new electronic signature or consent). The date shown is the documented paper date; import does not change current clinical status or stock.</p>
 {kind==="vaccination"&&<p className="mt-1 text-xs text-slate-500">Evidence may include other vaccine doses for this employee; review the original row before interpreting it.</p>}
 {loading&&<p className="mt-2 text-xs" role="status">Loading historical records…</p>}{error&&<p className="mt-2 text-xs text-red-700" role="alert">{error}</p>}
 {!loading&&!error&&!rows.length&&<p className="mt-2 text-xs text-slate-500">No historical paper record.</p>}
 <ul className="mt-2 divide-y divide-slate-200">{rows.map(row=><li className="flex items-center justify-between gap-2 py-2 text-xs" key={row.date+"/"+row.file}><div><strong>{row.date}</strong><span className="ml-2 text-slate-600">Original scan · {row.file.split("-")[0].toUpperCase()}</span>{row.imported&&<div className="text-slate-500">Imported {row.imported.slice(0,10)}</div>}</div><button type="button" onClick={()=>download(row)} className="rounded border border-teal-600 px-2 py-1 font-medium text-teal-700">Open signed scan (PDF)</button></li>)}</ul>
 </section>;
}
