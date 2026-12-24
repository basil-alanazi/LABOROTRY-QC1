import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, ShieldAlert, CheckCircle2, DoorOpen, Printer, UsersRound, Wind, BarChart3 } from "lucide-react";
import { useLanguage } from "../../lib/i18n.jsx";
import { supabase } from "../../lib/supabaseClient.js";
import PrintPortal from "../../components/PrintPortal.jsx";
import rabiaLogo from "../../assets/rabia-logo.jpg";
import { aggregateMonthlyCases, aggregateByDepartment, capacityMetrics, monthBounds } from "./monthlyIsolation.js";
import "./monthlyIsolation.css";

const PHA = "https://www.pha.gov.sa/ar-sa/EvidenceAndProcedures/Documents/Quick%20Interim%20Guidelines%20for%20Mpox%20%28Monkeypox%29.pdf";
const MOH = "https://www.moh.gov.sa/en/Ministry/Rules/Documents/Healthcare-Associated-Outbreak-Management-Manual.pdf#page=135";
const PALETTE=["#e8a03c","#1677a9","#718096"];
function StatusRing({totals,L}){
  const circumference=2*Math.PI*43;
  let offset=0;
  const parts=[totals.suspected,totals.confirmed,totals.other];
  return <div className="mi-ring-panel"><h3>{L("Case status mix","توزيع حالة البلاغات")}</h3><svg viewBox="0 0 120 120" className="mi-ring" role="img" aria-label={parts.join(" / ")}>
    <circle cx="60" cy="60" r="43" fill="none" stroke="#e8eef4" strokeWidth="13"/>
    {parts.map((n,i)=>{const len=totals.total?circumference*n/totals.total:0;const start=offset;offset+=len;return n>0&&<circle key={i} cx="60" cy="60" r="43" fill="none" stroke={PALETTE[i]} strokeWidth="13" strokeDasharray={`${len} ${circumference-len}`} strokeDashoffset={-start} transform="rotate(-90 60 60)"/>})}
    <text x="60" y="59" fontSize="25" fontWeight="750" fill="#14394f" textAnchor="middle">{totals.total}</text><text x="60" y="73" fontSize="9" fill="#536b80" textAnchor="middle">{L("records","بلاغ")}</text>
  </svg><div className="mi-ring-labels">{[[L("Suspected","مشتبهة"),parts[0]],[L("Confirmed","مؤكدة"),parts[1]],...(parts[2]?[[L("Other","أخرى"),parts[2]]]:[])].map(([name,n],i)=><span key={name}><i style={{background:PALETTE[i]}}/>{name}<b>{totals.total?Math.round(n/totals.total*100):0}%</b></span>)}</div></div>;
}
function RoomArt(){return <svg className="mi-room-art" viewBox="0 0 180 105" aria-hidden="true"><path d="M16 25 90 5l74 20v74H16z" fill="#e2f4f7" stroke="#23859a" strokeWidth="2"/><path d="M16 25h148M103 98V37h40v61M30 67h59v23H30zM30 57v37m60-23v23M33 55h22v12H33z" fill="none" stroke="#17637e" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round"/><path d="M78 43h14m-7-7v14m42 16h5M147 48h18m-7-5 7 5-7 5M147 60h18m-7-5 7 5-7 5" stroke="#23859a" strokeWidth="2.5" strokeLinecap="round" fill="none"/></svg>}
function currentMonth(){return new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Riyadh",year:"numeric",month:"2-digit"}).format(new Date()).slice(0,7);}
export default function MonthlyIsolation(){
  const {lang}=useLanguage(),ar=lang==="ar";
  const L=(en,arabic)=>ar?arabic:en;
  const [month,setMonth]=useState(currentMonth);
  const [loaded,setLoaded]=useState({month:null,rows:[],error:false});
  const [retry,setRetry]=useState(0);
  const [episodes,setEpisodes]=useState("");
  const [occupied,setOccupied]=useState("");
  const [available,setAvailable]=useState("");
  const [notes,setNotes]=useState("");
  useEffect(()=>{
    let cancelled=false;
    const bounds=monthBounds(month);
    if(!bounds) {setLoaded({month,rows:[],error:true});return;}
    setLoaded({month:null,rows:[],error:false});
    async function read(){
      try{
        const rows=[],size=500;
        for(let from=0;;from+=size){
          const {data,error}=await supabase.from("communicable_cases").select("date,status,disease_name,disease_other,department").eq("deleted",false).gte("date",bounds.start).lte("date",bounds.last).order("date").order("id").range(from,from+size-1);
          if(error||!Array.isArray(data)) throw new Error("Unable to read monthly case counts");
          rows.push(...data);
          if(data.length<size) break;
          if(from>=50000) throw new Error("Case count exceeds safe report limit");
        }
        if(!cancelled) setLoaded({month,rows,error:false});
      }catch{if(!cancelled)setLoaded({month,rows:[],error:true});}
    }
    read();return()=>{cancelled=true;};
  },[month,retry]);
  const ready=loaded.month===month&&!loaded.error;
  const data=useMemo(()=>aggregateMonthlyCases(loaded.rows),[loaded.rows]);
  const departments=useMemo(()=>aggregateByDepartment(loaded.rows),[loaded.rows]);
  const totals=data.reduce((s,d)=>({total:s.total+d.total,suspected:s.suspected+d.suspected,confirmed:s.confirmed+d.confirmed,other:s.other+d.other}),{total:0,suspected:0,confirmed:0,other:0});
  const capacity=capacityMetrics({episodes,occupied,available});
  const invalid=[[episodes,capacity.episodes],[occupied,capacity.occupied],[available,capacity.available]].some(([v,n])=>v!==""&&n===null)||capacity.invalid;
  const changeMonth=value=>{setMonth(value);setEpisodes("");setOccupied("");setAvailable("");setNotes("");};
  const precautions={
    contactDroplet:L("Contact + droplet; not routinely AIIR","تلامسي ورذاذي؛ لا يتطلب AIIR روتينيًا"),
    airborneContact:L("Airborne + contact","هوائي وتلامسي"),
    airborne:L("Airborne","هوائي"),
    airborneReview:L("Airborne if infectious pulmonary TB","هوائي إذا كان السل الرئوي معديًا"),
    reviewTb:L("Verify pulmonary / infectious status","تحقّق من نوع السل وحالة العدوى"),
    review:L("Verify precautions per case","تحديد الاحتياطات حسب الحالة"),
  };
  const title=L("Monthly Isolation & Communicable Diseases","التقرير الشهري للعزل والأمراض المعدية");
  const basis=L("Case counts are based on the date entered in Suspected / Confirmed Cases. They are register entries, not necessarily unique patients or AIIR admissions. No patient identifiers or attachments are shown.","الأعداد حسب تاريخ التسجيل في سجل الحالات المشتبهة والمؤكدة، وهي سجلات بلاغات وليست بالضرورة مرضى فريدين أو حالات دخول غرف العزل. لا تُعرض بيانات المرضى أو مرفقاتهم.");
  const distinction=L("Only verified airborne-isolation activity counts toward AIIR capacity. This monthly report does not replace the MOH three-year calculation.","فقط نشاط العزل الهوائي الموثق يدخل في تقييم غرف AIIR. هذا التقرير الشهري لا يستبدل معادلة الوزارة للسنوات الثلاث.");
  const max=Math.max(1,...data.map(d=>d.total));
  const cards=[
    [UsersRound,L("Total case records","إجمالي سجلات الحالات"),totals.total,"all"],
    [ShieldAlert,L("Suspected","مشتبهة"),totals.suspected,"suspected"],
    [CheckCircle2,L("Confirmed","مؤكدة"),totals.confirmed,"confirmed"],
    ...(totals.other?[[CalendarDays,L("Other / unspecified status","حالة أخرى / غير محددة"),totals.other,"other"]]:[]),
  ];
  const labelEpisode=L("New documented AIIR episodes","حالات العزل الهوائي الجديدة الموثقة");
  const labelOccupied=L("Occupied AIIR room-days","أيام إشغال غرف AIIR");
  const labelAvailable=L("Available AIIR room-days","أيام الغرف الجاهزة المتاحة");
  function Summary(){return <div className="mi-cards">{cards.map(([Icon,name,value,kind])=><div className={"mi-card mi-"+kind} key={kind}><Icon size={20}/><span>{name}</span><strong>{value}</strong></div>)}</div>;}
  function Table(){return <div className="mi-table-wrap"><table className="mi-table"><thead><tr><th>{L("Disease","المرض")}</th><th>{L("Suspected","مشتبهة")}</th><th>{L("Confirmed","مؤكدة")}</th>{totals.other>0&&<th>{L("Other status","حالة أخرى")}</th>}<th>{L("Total","المجموع")}</th><th>{L("Typical precautions / review","الاحتياطات المعتادة / المراجعة")}</th></tr></thead><tbody>{data.map(d=><tr key={d.key}><td>{ar?d.ar:d.name}</td><td>{d.suspected}</td><td>{d.confirmed}</td>{totals.other>0&&<td>{d.other}</td>}<td><strong>{d.total}</strong></td><td className={d.precautions.startsWith("airborne")?"mi-airborne":"mi-review"}>{precautions[d.precautions]}</td></tr>)}<tr className="mi-total"><td>{L("Total","الإجمالي")}</td><td>{totals.suspected}</td><td>{totals.confirmed}</td>{totals.other>0&&<td>{totals.other}</td>}<td>{totals.total}</td><td>—</td></tr></tbody></table>{!data.length&&<p className="p-3 text-center text-sm">{L("No case records in this month.","لا توجد سجلات حالات في هذا الشهر.")}</p>}</div>;}
  function Chart(){return <div className="mi-chart-composition"><StatusRing totals={totals} L={L}/><div className="mi-chart"><h3><BarChart3 size={16}/>{L("Cases by disease","الحالات حسب المرض")}</h3><div className="mi-keys"><span><i className="mi-suspected-fill"/>{L("Suspected","مشتبهة")}</span><span><i className="mi-confirmed-fill"/>{L("Confirmed","مؤكدة")}</span>{totals.other>0&&<span><i className="mi-other-fill"/>{L("Other","أخرى")}</span>}</div>{data.length?data.map(d=><div className="mi-bar-row" key={d.key}><span>{ar?d.ar:d.name}</span><div className="mi-track" role="img" aria-label={`${d.suspected} / ${d.confirmed} / ${d.other}`}><i className="mi-suspected-fill" style={{width:`${100*d.suspected/max}%`}}/>{d.confirmed>0&&<i className="mi-confirmed-fill" style={{width:`${100*d.confirmed/max}%`}}/>}<i className="mi-other-fill" style={{width:`${100*d.other/max}%`}}/></div><b>{d.total}</b></div>):<p className="mi-small">{L("No case records in this month.","لا توجد سجلات حالات في هذا الشهر.")}</p>}</div></div>;}
  function DepartmentBreakdown(){
    const largest=Math.max(1,...departments.map(d=>d.total));
    const departmentName=d=>d.key?d.name:L("Unspecified","غير محدد");
    return <div className="mi-department"><div className="mi-chart"><h3><BarChart3 size={16}/>{L("Cases by department","الحالات حسب القسم")}</h3>{departments.map(d=><div className="mi-bar-row" key={d.key}><span>{departmentName(d)}</span><div className="mi-track" role="img" aria-label={`${d.suspected} / ${d.confirmed} / ${d.other}`}><i className="mi-suspected-fill" style={{width:`${100*d.suspected/largest}%`}}/><i className="mi-confirmed-fill" style={{width:`${100*d.confirmed/largest}%`}}/><i className="mi-other-fill" style={{width:`${100*d.other/largest}%`}}/></div><b>{d.total}</b></div>)}{!departments.length&&<p className="mi-small">{L("No case records in this month.","لا توجد سجلات حالات في هذا الشهر.")}</p>}</div><div className="mi-table-wrap"><table className="mi-table"><thead><tr><th>{L("Department","القسم")}</th><th>{L("Disease","المرض")}</th><th>{L("Suspected","مشتبهة")}</th><th>{L("Confirmed","مؤكدة")}</th>{totals.other>0&&<th>{L("Other","أخرى")}</th>}<th>{L("Total","المجموع")}</th></tr></thead><tbody>{departments.flatMap(d=>d.diseases.map(v=><tr key={`${d.key}:${v.key}`}><td>{departmentName(d)}</td><td>{ar?v.ar:v.name}</td><td>{v.suspected}</td><td>{v.confirmed}</td>{totals.other>0&&<td>{v.other}</td>}<td><strong>{v.total}</strong></td></tr>))}<tr className="mi-total"><td colSpan={2}>{L("Total","الإجمالي")}</td><td>{totals.suspected}</td><td>{totals.confirmed}</td>{totals.other>0&&<td>{totals.other}</td>}<td>{totals.total}</td></tr></tbody></table></div><p className="mi-small">{L("Department reflects the documented reporting location. Missing departments remain unspecified.","القسم حسب مكان البلاغ الموثق. الحالات التي لم يوثق قسمها تبقى غير محددة.")}</p></div>;
  }
  function Capacity(){const value=capacity.occupancy!==null&&!invalid?capacity.occupancy:null;return <div className="mi-capacity"><h3><DoorOpen size={16}/>{L("Documented AIIR activity","نشاط غرف AIIR الموثق")}</h3><div className="mi-capacity-visual"><RoomArt/><div className="mi-capacity-body"><div className="mi-capacity-values">{[[labelEpisode,capacity.episodes],[labelOccupied,capacity.occupied],[labelAvailable,capacity.available],[L("Occupancy","الإشغال"),value!==null?`${value.toFixed(1)}%`:null]].map(([a,b])=><div key={a}><span>{a}</span><strong>{b??"—"}</strong></div>)}</div>{value!==null&&<div className="mi-occupancy-meter" role="img" aria-label={`${L("Occupancy","الإشغال")} ${value.toFixed(1)}%`}><div style={{width:`${value}%`}}/></div>}</div></div></div>;}
  return <div className="mx-auto max-w-5xl space-y-4 mi-page">
    <div className="flex items-start justify-between gap-3 flex-wrap"><div><h1 className="text-2xl font-bold">{title}</h1><p className="text-sm text-slate-600 mt-1">{L("Monthly overview · Infection Prevention & Control","ملخص شهري · مكافحة العدوى")}</p></div><button disabled={!ready||invalid} onClick={()=>window.print()} className="flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-white text-sm disabled:opacity-50"><Printer size={17}/>{L("Print / Save PDF","طباعة / حفظ PDF")}</button></div>
    <div className="rounded-xl border bg-white p-4"><div className="flex flex-wrap items-end justify-between gap-3"><label className="text-sm font-semibold"><CalendarDays size={16} className="inline"/>{L(" Report month"," شهر التقرير")}<input className="input mt-1" type="month" value={month} onChange={e=>changeMonth(e.target.value)}/></label><Link to="/aiir-calculator" className="text-sm text-teal-700 underline">{L("Three-year AIIR calculator","حاسبة احتياج غرف العزل ٣ سنوات")}</Link></div><p className="mt-3 text-xs text-slate-600">{basis}</p><p className="mt-1 text-xs text-slate-600">{distinction}</p></div>
    {!ready?<div role="status" className="rounded-xl border bg-white p-5">{loaded.error?<>{L("Unable to load case records; no totals will be displayed.","تعذّر تحميل سجلات الحالات؛ لن يتم عرض أعداد غير مؤكدة.")} <button className="underline" onClick={()=>setRetry(v=>v+1)}>{L("Retry","إعادة المحاولة")}</button></>:L("Loading monthly case records…","جاري تحميل الحالات الشهرية…")}</div>:<><Summary/><div className="rounded-xl border bg-white p-4"><Chart/><Table/><DepartmentBreakdown/></div></>}
    <div className="rounded-xl border bg-white p-4"><h2 className="font-bold text-lg flex items-center gap-2"><Wind size={19}/>{L("Verified monthly AIIR activity (optional)","نشاط غرف العزل الشهري الموثق (اختياري)")}</h2><p className="text-sm text-slate-600 mt-2">{L("Enter figures from the actual isolation log, including patients already isolated from the previous month in room-days. The case register does not contain those dates or occupancy.","أدخل الأرقام من سجل العزل الفعلي، وتشمل أيام الغرف المرضى المستمرين من الشهر السابق. سجل الحالات لا يحتوي على تواريخ العزل أو الإشغال.")}</p><div className="grid gap-3 sm:grid-cols-3 mt-3">{[[labelEpisode,episodes,setEpisodes],[labelOccupied,occupied,setOccupied],[labelAvailable,available,setAvailable]].map(([a,b,set])=><label className="text-sm font-medium" key={a}>{a}<input className="input mt-1" type="number" min="0" step="1" value={b} onChange={e=>set(e.target.value)} placeholder="—"/></label>)}</div>{invalid&&<p role="alert" className="text-sm text-red-700 mt-2">{L("Check room-days and nonnegative whole numbers; occupied room-days cannot exceed available room-days.","راجع أيام الغرف والأرقام الصحيحة غير السالبة؛ أيام الإشغال لا تتجاوز الأيام المتاحة.")}</p>}<div className="mt-3"><Capacity/></div><p className="text-xs text-slate-500 mt-2">{L("Occupancy = occupied ÷ available room-days × 100. Manual values are not stored; save your report.","الإشغال = أيام الإشغال ÷ أيام الغرف المتاحة × ١٠٠. المدخلات اليدوية غير محفوظة؛ احفظ التقرير.")}</p></div>
    <div className="rounded-xl border bg-white p-4"><label className="text-sm font-medium block">{L("Actions / remarks","الإجراءات / الملاحظات")}<textarea className="input mt-1" rows="3" maxLength={1500} value={notes} onChange={e=>setNotes(e.target.value)}/></label><p className="text-xs mt-3"><a className="underline" href={PHA} target="_blank" rel="noreferrer">{L("PHA Mpox guidance","دليل وقاية لجدري القرود")}</a> · <a className="underline" href={MOH} target="_blank" rel="noreferrer">{L("MOH isolation precautions","احتياطات العزل بوزارة الصحة")}</a></p></div>
    {ready&&!invalid&&<PrintPortal><article className="mi-print" dir={ar?"rtl":"ltr"}><header><img src={rabiaLogo} alt="Rabia Hospital"/><div><h1>{title}</h1><p>{month} · Infection Prevention & Control</p></div></header><Summary/><Chart/><Table/><DepartmentBreakdown/><Capacity/><p className="mi-small">{basis}</p><p className="mi-small">{distinction}</p><div className="mi-notes"><strong>{L("Actions / remarks","الإجراءات / الملاحظات")}</strong><p>{notes||"_________________________________________"}</p></div><p className="mi-small"><a href={PHA}>{L("PHA Mpox guidance","دليل وقاية لجدري القرود")}</a> · <a href={MOH}>{L("MOH isolation precautions","احتياطات العزل بوزارة الصحة")}</a></p><div className="mi-signatures"><div><b>{L("Prepared by","أعده")}</b><p>{L("Head of Infection Control","رئيس مكافحة العدوى")}</p><p>{L("Signature / date","التوقيع / التاريخ")}</p></div><div><b>{L("Approved by","اعتمده")}</b><p>{L("Hospital Director","مدير المستشفى")}</p><p>{L("Signature / date","التوقيع / التاريخ")}</p></div></div></article></PrintPortal>}
  </div>;
}
