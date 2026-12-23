import { BedDouble, CalendarDays, DoorOpen, UsersRound, Wind } from "lucide-react";
import "./aiirVisuals.css";

const fmt = n => Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 });

function Formula({ result, label }) {
  const nodes = [
    [UsersRound, fmt(result.caseAverage), label("Average annual cases", "متوسط الحالات السنوي"), "cases"],
    [BedDouble, fmt(result.losAverage), label("Average LOS (days)", "متوسط مدة البقاء (يوم)"), "stay"],
    [CalendarDays, 365, label("Days / year", "أيام السنة"), "days"],
    [DoorOpen, result.required, label("Required rooms (rounded up)", "الغرف المطلوبة (تقريب للأعلى)"), "rooms"],
  ];
  return <div className="aiir-formula" aria-label={label("AIIR calculation diagram", "رسم معادلة احتياج العزل")}>
    {nodes.map(([Icon,value,name,kind], i) => <div className="aiir-formula-unit" key={kind}>
      <div className={`aiir-node aiir-${kind}`}><Icon aria-hidden="true" size={22}/><strong>{value}</strong><span>{kind === "rooms" ? "AIIR" : kind === "cases" ? "NoC" : kind === "stay" ? "LoS" : label("days","يوم")}</span></div>
      <div className="aiir-node-label">{name}</div>
      {i < 3 && <div className="aiir-operator" aria-hidden="true">{["×","÷","≈"][i]}</div>}
    </div>)}
  </div>;
}

function Trends({ result, label }) {
  const series = [
    {key:"cases",title:label("Airborne cases by year","حالات العدوى الهوائية حسب السنة"),icon:UsersRound,color:"cases"},
    {key:"los",title:label("Mean isolation days by year","متوسط أيام العزل حسب السنة"),icon:BedDouble,color:"stay"}
  ];
  return <div className="aiir-trends">
    {series.map(({key,title,icon:Icon,color})=>{
      const max=Math.max(1,...result.rows.map(r=>r[key]));
      const coords=result.rows.map((r,i)=>({x:44+i*126,y:100-69*r[key]/max, ...r}));
      const points=coords.map(r=>[r.x,r.y].join(",")).join(" ");
      return <div className={`aiir-trend-card aiir-trend-${color}`} key={key}>
        <h3><Icon size={15} aria-hidden="true"/>{title}</h3>
        <svg className="aiir-linechart" viewBox="0 0 340 130" role="img" aria-label={`${title}: ${result.rows.map(r=>`${r.year}: ${fmt(r[key])}`).join(", ")}`}>
          {[31,65,100].map(y=><line key={y} x1="22" x2="318" y1={y} y2={y} stroke="#dce5ec" strokeDasharray={y===100?"0":"4 4"}/>)}
          <polygon points={`44,100 ${points} 296,100`} fill="currentColor" opacity=".13"/>
          <polyline points={points} fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinejoin="round" strokeLinecap="round"/>
          {coords.map(r=><g key={r.year}><circle cx={r.x} cy={r.y} r="5" fill="white" stroke="currentColor" strokeWidth="3"/><text x={r.x} y={r.y-10} textAnchor="middle" fontSize="12" fontWeight="700" fill="currentColor">{fmt(r[key])}</text><text x={r.x} y="118" textAnchor="middle" fontSize="11" fill="#334155">{r.year}</text></g>)}
        </svg>
      </div>;
    })}
  </div>;
}

function Rooms({ result, actual, gap, label }) {
  const required=result.required;
  const comparable = actual !== null;
  const filled=comparable?Math.min(actual, required):0;
  // Render individual room icons only for a small requirement; larger estimates
  // get one proportional segmented bar rather than thousands of DOM elements.
  const iconCount = Math.min(required,12);
  const extra = comparable?Math.max(actual-required,0):0;
  return <div className="aiir-room-card">
    <div className="aiir-room-header"><div><h3><Wind size={16} aria-hidden="true"/>{label("AIIR capacity overview","نظرة على سعة غرف العزل")}</h3><span>{label("Estimated required AIIRs:","العدد المقدّر للغرف المطلوبة:")} <strong>{required}</strong></span></div>
      {comparable&&<div className="aiir-capacity-counts">
        <div><div>{label("Existing operational rooms","الغرف الجاهزة الموجودة")}</div><strong>{actual}</strong></div>
        <div><div>{label("Additional rooms indicated","الغرف الإضافية المقدّرة")}</div><strong>{gap}</strong></div>
      </div>}
    </div>
    {required>0 && (required<=12 ? <div className="aiir-room-icons" aria-label={label("Required rooms (room icons)","الغرف المطلوبة (أيقونات)")}>
      {Array.from({length:iconCount},(_,i)=><div key={i} className={`aiir-room-icon ${comparable ? (i<filled?"is-present":"is-needed") : "is-unknown"}`}><svg viewBox="0 0 68 52" className="aiir-room-art" aria-hidden="true"><path d="M4 17 34 3 64 17v30H4z" fill="currentColor" opacity=".09"/><path d="M4 17 34 3 64 17v30H4zM4 17h60M35 47V24h16v23M11 28h18v13H11z" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round"/><path d="M16 34h8m-4-4v8M41 35h3M54 31h7m-3-3 3 3-3 3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg><span>{i+1}</span></div>)}
    </div>:<div className="aiir-capacity-bar" role="img" aria-label={label("Proportion of estimated required rooms already available","نسبة الغرف المطلوبة المتوفرة")}><div className="aiir-capacity-fill" style={{width:`${100*filled/required}%`}}/></div>)}
    {comparable && <div className="aiir-room-legend"><span><i className="present"/>{label("Available within estimate","المتوفرة ضمن التقدير")} {filled}</span><span><i className="needed"/>{label("Estimated shortfall","النقص المقدّر")} {gap}</span>{extra>0&&<span>{label("Above estimate","فوق التقدير")}: {extra}</span>}</div>}
    {!comparable&&<p className="aiir-unknown">{label("Enter existing operational rooms to see the planning gap.","أدخل عدد الغرف الموجودة لعرض الفرق المقدّر.")}</p>}
  </div>;
}

export default function AiirVisuals({ result, actual, gap, label, compact=false }) {
  return <div className={`aiir-visuals ${compact?"aiir-compact":""}`}>
    <Formula result={result} label={label}/>
    <div className="aiir-caption" dir="ltr">{fmt(result.caseAverage)} × {fmt(result.losAverage)} ÷ 365 ≈ {fmt(result.unrounded)} → {result.required}</div>
    <Trends result={result} label={label}/>
    <Rooms result={result} actual={actual} gap={gap} label={label}/>
  </div>;
}
