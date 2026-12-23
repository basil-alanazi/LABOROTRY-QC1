import { useState } from "react";
import { Calculator, Printer } from "lucide-react";
import { useLanguage } from "../../lib/i18n.jsx";
import PrintPortal from "../../components/PrintPortal.jsx";
import rabiaLogo from "../../assets/rabia-logo.jpg";
import { calculateAiir, DAYS_PER_YEAR } from "./aiirCalculation.js";

const GUIDE = "https://jed-s3.bluvalt.com/psj1-ifn-s3-ifn01/files/April2025/Prediction%20Guide%20for%20the%20Required%20Number%20of%20Airborne%20Infection%20Isolation%20Room%20%28AIIR%29.PDF#page=6";
const fmt = n => Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 });
function blankRows() {
  const year = new Date().getFullYear();
  return [year - 3, year - 2, year - 1].map(year => ({ year: String(year), cases: "", average: "", total: "", losCases: "" }));
}

export default function AiirCalculator() {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const label = (en, arabic) => ar ? arabic : en;
  const [rows, setRows] = useState(blankRows);
  const [mode, setMode] = useState("average");
  const [available, setAvailable] = useState("");
  const [notes, setNotes] = useState("");
  const inputRows = rows.map(row => ({ year: row.year, cases: row.cases, duration: row[mode], losCases: row.losCases }));
  const result = calculateAiir(inputRows, mode);
  const actual = available !== "" && Number.isSafeInteger(Number(available)) && Number(available) >= 0 ? Number(available) : null;
  const gap = result && actual !== null ? Math.max(0, result.required - actual) : null;
  const edit = (index, field, value) => setRows(previous => previous.map((row, i) => i === index ? { ...row, [field]: value } : row));
  const title = label("Required Airborne Infection Isolation Rooms (AIIR)", "حساب عدد غرف العزل التنفسي بالضغط السلبي (AIIR)");
  const caseLabel = label("Suspected / confirmed airborne cases (NoC)", "حالات العدوى الهوائية المشتبهة والمؤكدة (NoC)");
  const stayLabel = label("Average confirmed-case isolation stay (days)", "متوسط بقاء الحالات المؤكدة في العزل (بالأيام)");
  const totalLabel = label("Total isolation days for LOS cohort", "إجمالي أيام العزل للحالات المحتسبة في المتوسط");
  const sourceTitle = label("MOH Prediction Guide for the Required Number of AIIR (V2, Feb 2025), pp. 2, 5–7", "دليل وزارة الصحة لتقدير العدد المطلوب لغرف AIIR الإصدار 2، فبراير 2025، ص 2 و5–7");
  const minimum = label("CBAHI baseline cited by MOH (p. 2): at least one negative-pressure room in emergency and one in inpatient wards, subject to service scope. The formula does not replace this or a risk assessment.", "الحد الأساسي في سباهي بحسب الدليل (ص 2): غرفة ضغط سلبي واحدة على الأقل في الطوارئ وأخرى في التنويم بحسب نطاق الخدمات. المعادلة لا تستبدل هذا الشرط أو تقييم المخاطر.");
  const cohortLabel = label("Cases included in LOS calculation", "عدد الحالات الداخلة في متوسط مدة العزل");
  const caution = label("Planning estimate only. Review with the IPC committee and hospital administration; consider facility risk, services and peak demand before approval.", "هذا تقدير للتخطيط فقط. يُراجع مع لجنة مكافحة العدوى وإدارة المستشفى، مع مراعاة المخاطر والخدمات وأوقات الذروة قبل الاعتماد.");
  const zeroWarning = label("A zero-case year has been entered with zero stay. The guide does not specify how to average years with no cases; verify this treatment before approval.", "تم إدخال سنة بلا حالات بمدة صفر. الدليل لا يحدد طريقة احتساب السنوات بلا حالات؛ تحقّق من هذه الطريقة قبل الاعتماد.");
  const calcText = result ? `${fmt(result.caseAverage)} × ${fmt(result.losAverage)} ÷ ${DAYS_PER_YEAR} ≈ ${fmt(result.unrounded)} → ${result.required}` : "";
  const dateText = new Date().toLocaleDateString("en-GB");
  const printAllowed = result && (available === "" || actual !== null);
  const metrics = result ? [
    [label("Average annual cases", "متوسط الحالات السنوي"), fmt(result.caseAverage)],
    [label("Average LOS (days)", "متوسط مدة البقاء (يوم)"), fmt(result.losAverage)],
    [label("Required rooms (rounded up)", "الغرف المطلوبة (تقريب للأعلى)"), result.required],
    ...(actual !== null ? [
      [label("Existing operational rooms", "الغرف الجاهزة الموجودة"), actual],
      [label("Additional rooms indicated", "الغرف الإضافية المقدّرة"), gap],
    ] : []),
  ] : [];

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
          <p className="mt-1 text-sm text-slate-600">{label("Three-year capacity assessment • Infection Prevention & Control", "تقييم الاحتياج للسنوات الثلاث السابقة • مكافحة العدوى")}</p>
        </div>
        <button type="button" disabled={!printAllowed} onClick={() => window.print()} className="flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"><Printer size={17}/>{label("Print / Save PDF", "طباعة / حفظ PDF")}</button>
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="flex items-center gap-2 text-lg font-semibold"><Calculator size={20}/>{label("Enter verified annual figures", "أدخل الأرقام السنوية الموثقة")}</div>
        <p className="mt-2 text-sm text-slate-600">{label("Use three consecutive completed years. Include droplet-precaution cases requiring airborne precautions because of anticipated aerosol-generating procedures; do not count every droplet case.", "استخدم آخر ثلاث سنوات مكتملة ومتتالية. أدخل حالات الرذاذ التي استدعت احتياطات العزل الهوائي بسبب إجراءات مولّدة للرذاذ متوقعة، وليس كل حالات الرذاذ.")}</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium">{label("Length-of-stay data available", "نوع بيانات مدة البقاء المتوفرة")}
            <select className="input mt-1" value={mode} onChange={e => setMode(e.target.value)}>
              <option value="average">{label("Annual average LOS (days per case)", "متوسط مدة البقاء السنوي (يوم لكل حالة)")}</option>
              <option value="total">{label("Annual total isolation days / LOS cohort", "إجمالي أيام العزل السنوية وعدد الحالات المحتسبة")}</option>
            </select>
          </label>
          <label className="text-sm font-medium">{label("Existing operational AIIRs (optional)", "الغرف السالبة الجاهزة حاليًا (اختياري)")}
            <input className="input mt-1" type="number" min="0" step="1" value={available} onChange={e => setAvailable(e.target.value)} placeholder="—"/>
          </label>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          {rows.map((row, i) => <fieldset key={i} className="space-y-3 rounded-lg border border-slate-200 p-4">
            <legend className="px-1 font-semibold text-slate-600">{label("Year", "السنة")} {i + 1}</legend>
            <label className="block text-sm font-medium">{label("Year", "السنة")}<input aria-label={`${label("Year", "السنة")} ${i + 1}`} className="input mt-1" type="number" min="1900" max="9999" step="1" value={row.year} onChange={e => edit(i, "year", e.target.value)} /></label>
            <label className="block text-sm font-medium">{caseLabel}<input aria-label={`${caseLabel} ${i + 1}`} className="input mt-1" type="number" min="0" step="1" value={row.cases} onChange={e => edit(i, "cases", e.target.value)} placeholder="—"/></label>
            <label className="block text-sm font-medium">{mode === "total" ? totalLabel : stayLabel}<input aria-label={`${mode === "total" ? totalLabel : stayLabel} ${i + 1}`} className="input mt-1" type="number" min="0" step="any" value={row[mode]} onChange={e => edit(i, mode, e.target.value)} placeholder="—"/></label>
            {mode === "total" && <label className="block text-sm font-medium">{cohortLabel}<input aria-label={`${cohortLabel} ${i + 1}`} className="input mt-1" type="number" min="0" step="1" value={row.losCases} onChange={e => edit(i, "losCases", e.target.value)} placeholder="—"/></label>}
            {mode === "total" && Number(row.losCases) > 0 && row.total !== "" && Number(row.total) >= 0 && <p className="text-xs text-slate-600">{stayLabel}: {fmt(Number(row.total) / Number(row.losCases))}</p>}
          </fieldset>)}
        </div>
        <p className="mt-3 text-xs text-slate-500">{label("The guide uses suspected or confirmed cases for NoC and confirmed-case LOS. If entering total days, use the matching LOS patient count, not necessarily the overall NoC. For a zero-case year enter 0. Blank inputs are never treated as zero.", "يستخدم الدليل الحالات المشتبهة والمؤكدة لعدد الحالات، ومتوسط بقاء الحالات المؤكدة. عند إدخال الإجمالي، استخدم عدد الحالات التي تخصها الأيام وليس بالضرورة إجمالي الحالات. للسنة بلا حالات أدخل صفرًا. الفراغ لا يُعد صفرًا.")}</p>
        {!result && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900" role="status">{label("Enter three valid consecutive years, whole case counts and positive stay for years with cases to calculate.", "أكمل ثلاثة أعوام متتالية، وأعداد حالات صحيحة ومدة موجبة للسنوات التي لديها حالات لاحتساب النتيجة.")}</p>}
        {available !== "" && actual === null && <p className="mt-2 text-sm text-red-700" role="alert">{label("Existing rooms must be a nonnegative whole number.", "عدد الغرف الموجودة يجب أن يكون رقمًا صحيحًا غير سالب.")}</p>}
      </div>
      {result && <section className="rounded-xl border border-teal-200 bg-white p-5 shadow-sm" aria-live="polite">
        <h2 className="text-lg font-bold">{label("Calculated requirement", "نتيجة تقدير الاحتياج")}</h2>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {metrics.map(([name, value]) => <div className="rounded-lg border border-slate-200 bg-slate-50 p-3" key={name}><div className="text-xs text-slate-600">{name}</div><div className="mt-1 text-2xl font-bold text-teal-700">{value}</div></div>)}
        </div>
        <p className="mt-4 text-center font-mono text-lg font-semibold" dir="ltr">{calcText}</p>
        <p className="mt-1 text-center text-xs text-slate-500">{label("Rounded up once after using the unrounded three-year averages.", "التقريب للأعلى مرة واحدة بعد استخدام متوسطات السنوات الثلاث دون تقريب.")}</p>
        {result.zeroCaseYear && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{zeroWarning}</p>}
        <p className="mt-3 text-sm text-slate-600">{caution}</p><p className="mt-2 text-sm font-medium text-slate-700">{minimum}</p>
      </section>}
      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <label className="block text-sm font-semibold">{label("Risk assessment / comments (optional)", "تقييم المخاطر / ملاحظات (اختياري)")}
          <textarea className="input mt-2 min-h-24" value={notes} onChange={e => setNotes(e.target.value)} maxLength={1500} placeholder={label("Capacity, services and patient surge considerations", "الطاقة الاستيعابية والخدمات وزيادة أعداد المرضى")}/>
        </label>
        <p className="mt-3 text-xs text-slate-500">{label("No patient identifiers. Inputs are not stored on the server; print or save the report before leaving.", "لا تدخل أي بيانات تعريفية للمرضى. المدخلات لا تُحفظ في الخادم؛ اطبع أو احفظ التقرير قبل المغادرة.")}</p>
        <a className="mt-3 block text-sm text-teal-700 underline" href={GUIDE} target="_blank" rel="noreferrer">{sourceTitle}</a>
      </section>
      {printAllowed && <PrintPortal>
        <article dir={ar ? "rtl" : "ltr"} className="mx-auto max-w-[190mm] p-4 text-black print:text-black">
          <header className="mb-5 flex items-center justify-between gap-5 border-b-2 border-black pb-3">
            <img src={rabiaLogo} alt="Rabia Hospital" className="h-14 w-auto object-contain"/>
            <div className="text-end"><h1 className="text-xl font-bold">{title}</h1><p className="text-sm">{label("Infection Prevention & Control • Assessment", "مكافحة العدوى • تقييم الاحتياج")} · {dateText}</p></div>
          </header>
          <table className="w-full border-collapse text-sm">
            <thead><tr>{[label("Year", "السنة"), caseLabel, ...(mode === "total" ? [totalLabel, cohortLabel] : []), stayLabel].map(h => <th className="border border-black p-2 text-start" key={h}>{h}</th>)}</tr></thead>
            <tbody>{result.rows.map(r => <tr key={r.year}><td className="border border-black p-2">{r.year}</td><td className="border border-black p-2">{r.cases}</td>{mode === "total" && <><td className="border border-black p-2">{fmt(r.duration)}</td><td className="border border-black p-2">{r.losCases}</td></>}<td className="border border-black p-2">{fmt(r.los)}</td></tr>)}
            <tr className="font-bold"><td className="border border-black p-2">{label("Average", "المتوسط")}</td><td className="border border-black p-2">{fmt(result.caseAverage)}</td>{mode === "total" && <><td className="border border-black p-2">—</td><td className="border border-black p-2">—</td></>}<td className="border border-black p-2">{fmt(result.losAverage)}</td></tr></tbody>
          </table>
          <div className="my-4 border-2 border-black p-3 text-center"><p className="font-mono" dir="ltr">{calcText}</p><p className="mt-2 text-lg font-bold">{label("Estimated required AIIRs:", "العدد المقدّر للغرف المطلوبة:")} {result.required}</p>{actual !== null && <p>{label("Existing:", "الموجودة:")} {actual} | {label("Estimated additional:", "الإضافية المقدّرة:")} {gap}</p>}</div>
          <p className="text-xs">{caution}</p><p className="mt-2 text-xs font-bold">{minimum}</p>{result.zeroCaseYear && <p className="mt-2 text-xs font-bold">{zeroWarning}</p>}
          <p className="mt-2 text-xs">{sourceTitle}</p><p className="mt-1 break-all text-[9px]" dir="ltr">{GUIDE}</p>
          <div className="mt-4 border border-black p-3 text-sm"><p className="font-bold">{label("Risk assessment / comments", "تقييم المخاطر / الملاحظات")}</p><p className="mt-2 min-h-10 whitespace-pre-wrap break-words">{notes || "_____________________________________________"}</p></div>
          <div className="mt-8 grid grid-cols-2 gap-8 text-sm"><div><p className="font-bold">{label("Prepared by", "أعده")}</p><p>{label("Head of Infection Control", "رئيس مكافحة العدوى")}</p><p className="mt-8 border-t border-black pt-1">{label("Name / Signature / Date", "الاسم / التوقيع / التاريخ")}</p></div><div><p className="font-bold">{label("Approved by", "اعتمده")}</p><p>{label("Hospital Director", "مدير المستشفى")}</p><p className="mt-8 border-t border-black pt-1">{label("Name / Signature / Date", "الاسم / التوقيع / التاريخ")}</p></div></div>
        </article>
      </PrintPortal>}
    </div>
  );
}
