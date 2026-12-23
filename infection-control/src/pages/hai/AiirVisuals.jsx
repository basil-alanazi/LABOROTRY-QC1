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
      return <div className="aiir-trend-card" key={key}>
        <h3><Icon size={15} aria-hidden="true"/>{title}</h3>
        <div className="aiir-bars" role="img" aria-label={`${title}: ${result.rows.map(r=>`${r.year}: ${fmt(r[key])}`).join(", ")}`}>
          {result.rows.map(r=><div className="aiir-bar-item" key={r.year}>
            <strong>{fmt(r[key])}</strong>
            <div className="aiir-bar-track"><div className={`aiir-bar aiir-bar-${color}`} style={{height:`${Math.max(r[key] ? 4 : 0, 100*r[key]/max)}%`}}/></div>
            <span>{r.year}</span>
          </div>)}
        </div>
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
      {Array.from({length:iconCount},(_,i)=><div key={i} className={`aiir-room-icon ${comparable ? (i<filled?"is-present":"is-needed") : "is-unknown"}`}><DoorOpen size={24} aria-hidden="true"/><span>{i+1}</span></div>)}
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
