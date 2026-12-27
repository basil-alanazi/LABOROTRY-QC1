import { useCallback,useEffect,useRef,useState } from "react";
import { Link } from "react-router-dom";
import { Activity,ArrowUpRight,CalendarDays,ClipboardCheck,FileCheck2,HeartPulse,RefreshCw,ShieldAlert,Syringe } from "lucide-react";
import { Area,AreaChart,Bar,BarChart,CartesianGrid,ResponsiveContainer,Tooltip,XAxis,YAxis } from "recharts";
import { supabase } from "../lib/supabaseClient";
import { useAuth } from "../lib/auth.jsx";
import { useLanguage } from "../lib/i18n.jsx";
import { activeSsiWindow,countBloodPdfs,hhTrend,overviewPeriod } from "../lib/overviewMetrics.js";
import "./dashboard.css";
const EN={title:"Today at Rabia",subtitle:"Infection Prevention & Control Operations",overview:"Overview",surveillance:"Surveillance",rounds:"Rounds",staff:"Employee Health",reports:"Reports",policies:"Trackers",icu:"Active ICU surveillance",ssi:"SSI monitoring window",findings:"Open IC findings",blood:"Missing blood test PDFs",priorities:"Today's priorities",hh:"Hand Hygiene Compliance",cases:"Notifiable cases by department",queue:"Action Queue",last30:"Last 30 days",asOf:"Updated",refresh:"Refresh",demo:"Demo data",roundsAction:"Review open IC findings",ssiAction:"Review SSI monitoring",staffAction:"Complete missing employee PDFs",icuAction:"Review ICU surveillance",noData:"No observations recorded for this period.",noCases:"No reported cases in this period.",opportunities:"opportunities",compliant:"compliant",load:"Loading overview…",error:"The overview could not be loaded.",retry:"Try again",unspecified:"Unspecified",caption:"Operational summary of recorded surveillance and documentation, not a clinical diagnosis.",open:"Open",review:"Review",pending:"Pending",section:"Section",task:"Task",status:"Status",actions:"Actions",live:"Active"};
const AR={title:"اليوم في رابية",subtitle:"عمليات الوقاية ومكافحة العدوى",overview:"نظرة عامة",surveillance:"الترصد",rounds:"الجولات",staff:"صحة الموظفين",reports:"التقارير",policies:"المتابعات",icu:"ترصد العناية النشط",ssi:"حالات ضمن فترة ترصد SSI",findings:"ملاحظات مكافحة العدوى المفتوحة",blood:"ملفات تحاليل الدم الناقصة",priorities:"أولويات اليوم",hh:"الالتزام بنظافة اليدين",cases:"البلاغات المعدية حسب القسم",queue:"قائمة الإجراءات",last30:"آخر ٣٠ يومًا",asOf:"آخر تحديث",refresh:"تحديث",demo:"بيانات تجريبية",roundsAction:"مراجعة الملاحظات المفتوحة",ssiAction:"مراجعة ترصد موضع الجراحة",staffAction:"استكمال تحاليل الموظفين",icuAction:"مراجعة ترصد العناية",noData:"لا توجد ملاحظات مسجلة للفترة.",noCases:"لا توجد بلاغات مسجلة للفترة.",opportunities:"فرصة",compliant:"ملتزمة",load:"جاري تحميل المؤشرات…",error:"تعذر تحميل المؤشرات.",retry:"إعادة المحاولة",unspecified:"غير محدد",caption:"ملخص تشغيلي للتوثيق والترصد المسجلين، وليس تشخيصًا سريريًا.",open:"مفتوح",review:"للمراجعة",pending:"ناقص",section:"القسم",task:"المهمة",status:"الحالة",actions:"الإجراءات",live:"نشط"};
async function mockOverview(){
 const period=overviewPeriod();
 // These reads run only against the disconnected explicit mock backend.
 const tables=["hai_icu_surveillance","hai_ssi_surveillance","ic_rounds","employees","hh_observations","communicable_cases"];
 const all=await Promise.all(tables.map(t=>supabase.from(t).select("*")));
 if(all.some(r=>r.error))throw Error("Mock query failed");
 const [icu,ssi,findings,staff,hand,cases]=all.map(r=>r.data??[]);
 const trend=hhTrend(hand.filter(r=>!r.deleted&&r.date>=period.since&&r.date<period.nextDay).map(r=>({date:r.date,opportunities:r.total_opportunities,compliant:r.compliant})),period);
 const total=trend.reduce((a,x)=>({compliant:a.compliant+x.compliant,opportunities:a.opportunities+x.opportunities}),{compliant:0,opportunities:0});
 const group={}; for(const c of cases)if(!c.deleted&&c.date>=period.since&&c.date<period.nextDay){const d=c.department?.trim()||"Unspecified";group[d]=(group[d]||0)+1}
 return {period,generatedAt:new Date().toISOString(),metrics:{icu:icu.filter(r=>!r.deleted&&r.current_status==="admitted").length,ssi:ssi.filter(r=>!r.deleted&&activeSsiWindow(r.date_of_procedure,r.follow_up_duration,period.today)).length,openFindings:findings.filter(r=>!r.deleted&&r.result==="not_met"&&r.status==="open").length,missingBloodPdfs:staff.filter(r=>r.active&&countBloodPdfs(r.employee_documents)===0).length},handHygiene:{...total,percent:total.opportunities?Math.round(1000*total.compliant/total.opportunities)/10:null,trend},casesByDepartment:Object.entries(group).map(([department,count])=>({department,count})).sort((a,b)=>b.count-a.count).slice(0,8)};
}
export default function Dashboard(){
 const {session}=useAuth(),{lang}=useLanguage(),L=lang==="ar"?AR:EN;
 const [data,setData]=useState(null),[busy,setBusy]=useState(true),[error,setError]=useState(false);
 const request=useRef(0);
 const load=useCallback(async(force=false)=>{
  const ticket=++request.current;setBusy(true);setError(false);
  try{
   const r=supabase.isMock?{data:await mockOverview()}:supabase.isCloudflare?await supabase.cf.overview(session?.id,force):{error:{message:"Overview requires the Cloudflare report API"}};
   if(ticket!==request.current)return;
   if(r.error||!r.data){setData(null);setError(true)}else setData(r.data);
  }catch{if(ticket===request.current){setData(null);setError(true)}}finally{if(ticket===request.current)setBusy(false)}
 },[session?.id]);
 useEffect(()=>{
  setData(null);load(false);
  const refresh=()=>{if(document.visibilityState==="visible")load(true)};
  const invalidated=()=>{setData(null);refresh()};
  const timer=setInterval(refresh,60000);
  window.addEventListener("focus",refresh);document.addEventListener("visibilitychange",refresh);window.addEventListener("ipc-overview-invalidated",invalidated);
  return()=>{request.current++;clearInterval(timer);window.removeEventListener("focus",refresh);document.removeEventListener("visibilitychange",refresh);window.removeEventListener("ipc-overview-invalidated",invalidated)};
 },[load]);
 const M=data?.metrics??{},hh=data?.handHygiene,dept=(data?.casesByDepartment??[]).map(c=>({...c,department:c.department==="Unspecified"?L.unspecified:c.department}));
 const cards=[
  {label:L.icu,value:M.icu,icon:Activity,link:"/hai-surveillance",tone:"green"},
  {label:L.ssi,value:M.ssi,icon:Syringe,link:"/hai-surveillance?tab=ssi&status=all",tone:"copper"},
  {label:L.findings,value:M.openFindings,icon:ClipboardCheck,link:"/ic-rounds?tab=findings&status=open",tone:"green"},
  {label:L.blood,value:M.missingBloodPdfs,icon:HeartPulse,link:"/employee-health?tab=clinic&blood=missing",tone:"copper"}
 ];
 const actions=[{label:L.icuAction,section:L.surveillance,count:M.icu,to:cards[0].link,status:L.live,tone:"green"},{label:L.ssiAction,section:L.surveillance,count:M.ssi,to:cards[1].link,status:L.review,tone:"copper"},{label:L.roundsAction,section:L.rounds,count:M.openFindings,to:cards[2].link,status:L.open,tone:"copper"},{label:L.staffAction,section:L.staff,count:M.missingBloodPdfs,to:cards[3].link,status:L.pending,tone:"copper"}];
 const formatDate=value=>value?new Intl.DateTimeFormat(lang==="ar"?"ar-SA":"en-GB",{dateStyle:"medium",timeZone:"Asia/Riyadh",calendar:"gregory"}).format(new Date(value)):"";
 const dateLabel=date=>new Intl.DateTimeFormat(lang==="ar"?"ar-SA":"en-GB",{day:"numeric",month:"short",calendar:"gregory",timeZone:"UTC"}).format(new Date(date+"T00:00:00Z"));
 return <section className="ipc-dashboard" aria-busy={busy}>
  <nav className="overview-tabs" aria-label={L.overview}>{[[L.overview,"/dashboard"],[L.surveillance,"/hai-surveillance"],[L.rounds,"/ic-rounds"],[L.staff,"/employee-health"],[L.reports,"/hai-report"],[L.policies,"/trackers"]].map(([label,path],i)=><Link key={path} to={path} className={i===0?"current":""}>{label}</Link>)}</nav>
  <div className="overview-heading"><div><div className="overview-eyebrow">RABIA <span>/</span> IPC {supabase.isMock&&<b>{L.demo}</b>}</div><h1>{L.title}</h1><p>{L.subtitle}</p></div><div className="overview-date"><CalendarDays size={17}/><span>{formatDate(data?.generatedAt??new Date().toISOString())}</span><button onClick={()=>load(true)} disabled={busy} title={L.refresh} aria-label={L.refresh}><RefreshCw size={17} className={busy?"spin":""}/></button></div></div>
  {error&&<div className="overview-error" role="alert">{L.error} <button onClick={()=>load(true)}>{L.retry}</button></div>}{busy&&!data&&!error&&<p role="status" className="overview-loading">{L.load}</p>}
  <div className="overview-metrics">{cards.map(({label,value,icon:Icon,link,tone})=><Link className={"overview-card "+tone} key={label} to={link}><span className="overview-icon"><Icon size={21}/></span><div><div className="overview-card-label">{label}</div><strong>{value??"—"}</strong></div><ArrowUpRight className="overview-card-arrow" size={16}/></Link>)}</div>
  <div className="overview-content"><aside className="overview-priorities"><header><ClipboardCheck size={24}/><h2>{L.priorities}</h2></header><div className="priority-items">{actions.map(a=><Link key={a.label} to={a.to}><span className="priority-checkbox"><FileCheck2 size={16}/></span><span>{a.label}</span><b>{a.count??"—"}</b></Link>)}</div><footer><ShieldAlert size={18}/> {L.caption}</footer></aside>
   <div className="overview-details"><div className="overview-charts">
    <section className="overview-panel"><div className="panel-heading"><h2>{L.hh}</h2><span className="overview-chip">{hh?.percent==null?"—":hh.percent+"%"}</span></div><small>{L.last30}{hh?" · "+hh.opportunities+" "+L.opportunities+" · "+hh.compliant+" "+L.compliant:""}</small>{hh?.opportunities>0?<ResponsiveContainer width="100%" height={218}><AreaChart data={hh.trend.map(x=>({...x,label:dateLabel(x.start)}))} margin={{left:0,right:10,top:12,bottom:0}}><CartesianGrid stroke="#e8e5df" vertical={false}/><XAxis dataKey="label" tick={{fontSize:11}}/><YAxis domain={[0,100]} tickFormatter={v=>v+"%"} tick={{fontSize:11}} width={46}/><Tooltip formatter={v=>[v+"%",L.hh]}/><Area type="monotone" dataKey="percent" stroke="#27804b" strokeWidth={2.5} fill="#dcecdf" connectNulls={false}/></AreaChart></ResponsiveContainer>:<div className="overview-empty">{data?L.noData:"—"}</div>}</section>
    <section className="overview-panel"><div className="panel-heading"><h2>{L.cases}</h2></div><small>{L.last30}</small>{dept.length?<ResponsiveContainer width="100%" height={218}><BarChart data={dept} margin={{left:0,right:8,top:12,bottom:8}}><CartesianGrid stroke="#e8e5df" vertical={false}/><XAxis dataKey="department" tick={{fontSize:10}} interval={0} height={44}/><YAxis allowDecimals={false} tick={{fontSize:11}} width={32}/><Tooltip/><Bar dataKey="count" fill="#a85c2e" radius={[5,5,0,0]}/></BarChart></ResponsiveContainer>:<div className="overview-empty">{data?L.noCases:"—"}</div>}</section>
   </div><section className="overview-panel overview-queue"><div className="panel-heading"><h2>{L.queue}</h2><span>{L.actions}</span></div><div className="queue-scroll"><table><thead><tr><th>{L.task}</th><th>{L.section}</th><th>{L.status}</th><th>{L.actions}</th></tr></thead><tbody>{actions.map(a=><tr key={a.label}><td><Link to={a.to}>{a.label}</Link></td><td>{a.section}</td><td><span className={"status-pill "+a.tone}>{a.status}</span></td><td><Link to={a.to}>{a.count??"—"} <ArrowUpRight size={13}/></Link></td></tr>)}</tbody></table></div></section></div>
  </div><div className="overview-footnote">{data&&L.asOf+" "+formatDate(data.generatedAt)} · {L.caption}</div>
 </section>;
}
