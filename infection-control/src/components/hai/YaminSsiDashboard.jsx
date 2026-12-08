import { useEffect, useId, useState } from "react";
import { BarChart3 } from "lucide-react";
import { supabase } from "../../lib/supabaseClient";

const thisYear = new Date().getFullYear();
const monthsAr = new Intl.DateTimeFormat("ar-SA-u-ca-gregory", { month: "short", timeZone: "UTC" });
const num = (value) => new Intl.NumberFormat("ar-SA").format(value);
const operations = [
  { key: "operations", name: "القيصريات المسجلة", color: "bg-teal-700" },
  { key: "flagged", name: "منها حالات معلّمة SSI", color: "bg-rose-600" },
];
const bundles = [
  { key: "compliant", name: "ملتزم", color: "bg-teal-700" },
  { key: "noncompliant", name: "غير ملتزم", color: "bg-rose-600" },
  { key: "pending", name: "ناقص التوثيق", color: "bg-amber-500" },
];

function MonthlyBars({ title, rows, series }) {
  const headingId = useId();
  const scale = Math.max(1, ...rows.flatMap((row) => series.map(({ key }) => row[key])));
  return (
    <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-4" aria-labelledby={headingId}>
      <h3 id={headingId} className="font-semibold text-slate-900">{title}</h3>
      <div className="my-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-700" aria-hidden="true">
        {series.map(({ key, name, color }) => (
          <span key={key} className="inline-flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-sm ${color}`} />{name}
          </span>
        ))}
      </div>
      <ul className="mt-4 grid gap-2.5">
        {rows.map((r) => (
          <li key={r.month} className="grid grid-cols-[4rem_1fr] items-start gap-2 text-xs">
            <span className="font-medium text-slate-600">{monthsAr.format(new Date(`${r.month}-01T00:00:00Z`))}</span>
            <div className="grid gap-1">
              {series.map(({ key, name, color }) => (
                <div key={key} className="flex items-center gap-1.5">
                  <span className="sr-only">{name}: </span>
                  <div className="h-1.5 grow rounded-full bg-slate-100" aria-hidden="true">
                    <div className={`h-full rounded-full ${color}`} style={{ width: (r[key] / scale * 100) + "%" }} />
                  </div>
                  <span className="w-8 shrink-0 text-left tabular-nums text-slate-700">{num(r[key])}</span>
                </div>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function YaminSsiDashboard() {
  const titleId = useId();
  const [year, setYear] = useState(thisYear);
  const [request, setRequest] = useState({ year: null });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    supabase.cf.yaminSsiDashboard(year, controller.signal).then(({ data, error }) => {
      if (!controller.signal.aborted) setRequest({ year, data, error: !!error || !data });
    });
    return () => controller.abort();
  }, [year, retry]);
  const rows = request.year === year ? request.data?.months : null;
  const failed = request.year === year && request.error;
  const latestMonth = year === thisYear ? new Date().getMonth() + 1 : 12;
  const visibleMonths = rows?.slice(0, latestMonth);
  const total = (k) => visibleMonths?.reduce((n, row) => n + row[k], 0) ?? 0;
  const forms = total("compliant") + total("noncompliant") + total("pending");
  const cards = [
    ["القيصريات المسجلة", total("operations")],
    ["حالات معلّمة SSI", total("flagged")],
    ["نماذج SSI المدخلة", forms],
    ["نماذج ناقصة التوثيق", total("pending")],
  ];
  return (
    <section dir="rtl" aria-labelledby={titleId} className="grid gap-4 rounded-2xl border border-teal-200 bg-teal-50 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="mb-1 flex items-center gap-1 text-xs font-semibold text-teal-800"><BarChart3 size={14} /> خاصة بحساب Yamin</p>
          <h2 id={titleId} className="text-xl font-bold text-slate-950">لوحة مؤشرات SSI</h2>
          <p className="text-sm text-slate-600">ملخص شهري من السجلات، بدون أسماء أو أرقام ملفات.</p>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
          السنة
          <select className="rounded-md border border-slate-300 bg-white px-2 py-1" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {Array.from({ length: thisYear - 1999 }, (_, i) => thisYear - i).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
      </div>
      {failed ? (
        <p role="alert" className="text-sm text-slate-800">
          تعذّر عرض المؤشرات.{" "}
          <button className="font-semibold text-teal-900 underline" onClick={() => { setRequest({ year: null }); setRetry((x) => x + 1); }}>إعادة المحاولة</button>
        </p>
      ) : !visibleMonths ? (
        <p role="status" className="text-sm text-slate-700">جاري تحميل المؤشرات…</p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {cards.map(([label, value]) => (
              <div key={label} className="rounded-xl border border-slate-200 bg-white p-3">
                <dt className="text-sm text-slate-600">{label}</dt>
                <dd className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{num(value)}</dd>
              </div>
            ))}
          </dl>
          {(total("operations") > 0 || forms > 0) ? (
            <div className="grid gap-3 lg:grid-cols-2">
              <MonthlyBars title="سجل القيصريات شهريًا" rows={visibleMonths} series={operations} />
              <MonthlyBars title="حالة نماذج SSI شهريًا" rows={visibleMonths} series={bundles} />
            </div>
          ) : <p className="text-sm text-slate-700">ما فيه قيصريات مصنّفة أو نماذج مؤرّخة في هذه السنة.</p>}
          <p className="text-xs leading-relaxed text-slate-700">
            السجل والنماذج مصدران منفصلان. أعداد النماذج ليست عدد عمليات تمت مطابقتها، واللوحة لا تحسب نسبة التزام للعمليات.
            {total("unclassified") > 0 && ` يوجد ${num(total("unclassified"))} سجل بدون نوع عملية لم يُحسب ضمن القيصريات.`}
          </p>
        </>
      )}
    </section>
  );
}
