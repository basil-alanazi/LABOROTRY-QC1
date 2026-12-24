import {useEffect,useState} from "react";
import {getToken} from "../lib/cfClient";
function headers(){const token=getToken();return token?{authorization:"Bearer "+token}:{};}
export default function HistoricalPaperForms({emp,kind,history=[],loadingHistory=false,historyTitle,renderElectronicRow}){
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
 const electronic=loadingHistory?[]:history.map(row=>({source:"electronic",date:(kind==="vaccination"?row.date_given:null)||row.created_at?.slice(0,10)||"",row,key:"electronic:"+row.id}));
 const paper=rows.map(row=>({source:"paper",date:row.date,row,key:"paper:"+row.date+"/"+row.file}));
 const entries=[...electronic,...paper].sort((a,b)=>b.date.localeCompare(a.date));
 if(!entries.length&&!loading&&!error)return null;
 return <div className="mb-4">
  <p className="mb-1 text-xs font-bold text-slate-600">{historyTitle}</p>
  {loading&&<p className="mb-1 text-xs text-slate-500" role="status">Loading paper records…</p>}
  {error&&<p className="mb-1 text-xs text-red-700" role="alert">{error}</p>}
  <div className="flex flex-col gap-1">
   {entries.map(entry=> entry.source==="electronic"?renderElectronicRow(entry.row):<div key={entry.key} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-xs">
    <div className="text-slate-600"><strong>{entry.date}</strong> — {kind==="ppd-refusal"?"PPD refusal":"Vaccine administration"} <span className="ml-1 rounded bg-slate-100 px-1 text-slate-500">Signed paper record</span>
      <div className="text-slate-500">Original signed scan{entry.row.imported?" · Imported "+entry.row.imported.slice(0,10):""}. Not a new electronic consent.</div>
    </div>
    <button type="button" onClick={()=>download(entry.row)} className="shrink-0 rounded border border-teal-600 px-2 py-1 font-medium text-teal-700">Open original PDF</button>
   </div>)}
  </div>
 </div>;
}
