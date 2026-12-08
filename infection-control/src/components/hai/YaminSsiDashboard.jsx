import { useEffect, useId, useState } from "react";
import { BarChart3 } from "lucide-react";
import { useLanguage } from "../../lib/i18n.jsx";
import { supabase } from "../../lib/supabaseClient";

const thisYear = new Date().getFullYear();
const operations = [
  { key: "operations", name: "Recorded C-sections", color: "bg-teal-700" },
  { key: "flagged", name: "Flagged SSI among C-sections", color: "bg-rose-600" },
];
const bundles = [
  { key: "compliant", name: "Compliant", color: "bg-teal-700" },
  { key: "noncompliant", name: "Noncompliant", color: "bg-rose-600" },
  { key: "pending", name: "Pending assessment", color: "bg-amber-500" },
];

const checkLabels = {
  antibiotic_1h_before: "Antibiotic timing before incision",
  prophylaxis_policy_consistent: "Antibiotic consistent with policy",
  discontinued_24h: "Antibiotic discontinuation per bundle",
  hair_removal_appropriate: "Appropriate hair removal",
  glucose_control: "Blood glucose control",
  normothermia: "Maintain normal body temperature",
  antiseptic_solution: "Skin antiseptic solution",
};
const gaps = [
  { key: "blank", name: "Blank field", color: "bg-amber-500" },
  { key: "notDocumented", name: "Marked as not documented", color: "bg-violet-600" },
  { key: "no", name: "Noncompliant", color: "bg-rose-600" },
];

function ChecklistChart({ rows }) {
  const { t, lang } = useLanguage();
  const num = new Intl.NumberFormat(lang === "ar" ? "ar-SA" : "en").format;
  const headingId = useId();
  const checks = Object.keys(checkLabels).map((key) => {
    const stats = { key, blank: 0, notDocumented: 0, no: 0 };
    for (const row of rows) {
      const check = row.checks?.find((c) => c.key === key);
      if (check) for (const { key: k } of gaps) stats[k] += check[k];
    }
    return { ...stats, missing: stats.blank + stats.notDocumented };
  }).sort((a, b) => b.missing - a.missing || b.no - a.no);
  const maximum = Math.max(1, ...checks.map((c) => c.missing + c.no));
  const biggest = checks[0];
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5" aria-labelledby={headingId}>
      <h2 id={headingId} className="text-lg font-semibold text-slate-900">{t("What's missing in the bundle?")}</h2>
      <p className="mt-1 text-sm text-slate-600">
        {biggest.missing > 0
          ? t("Biggest documentation gap: {item} ({count}).").replace("{item}", t(checkLabels[biggest.key])).replace("{count}", num(biggest.missing))
          : t("No fields are blank or marked as not documented in dated forms for this period.")}
      </p>
      <div className="my-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-700" aria-hidden="true">
        {gaps.map(({ key, color, name }) => (
          <span key={key} className="inline-flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-sm ${color}`} />{t(name)}
          </span>
        ))}
      </div>
      <ul className="grid gap-3">
        {checks.map((c) => (
          <li className="grid gap-1 sm:grid-cols-[14rem_1fr] sm:items-center" key={c.key}>
            <span className="text-sm font-medium text-slate-700">{t(checkLabels[c.key])}</span>
            <div>
              <div className="flex h-3 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
                {gaps.map(({ key, color }) => <span key={key} className={color} style={{ width: `${100 * c[key] / maximum}%` }} />)}
              </div>
              <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-slate-600">
                {gaps.map(({ key, name }) => <span key={key}>{t(name)}: {num(c[key])}</span>)}
              </div>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-slate-600">{t("One form can have multiple missing items. Not applicable is not counted as missing.")}</p>
    </section>
  );
}

function MonthlyBars({ title, rows, series, monthFormat, num }) {
  const { t } = useLanguage();
  const headingId = useId();
  const scale = Math.max(1, ...rows.flatMap((row) => series.map(({ key }) => row[key])));
  return (
    <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-4" aria-labelledby={headingId}>
      <h3 id={headingId} className="font-semibold text-slate-900">{title}</h3>
      <div className="my-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-700" aria-hidden="true">
        {series.map(({ key, name, color }) => (
          <span key={key} className="inline-flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-sm ${color}`} />{t(name)}
          </span>
        ))}
      </div>
      <ul className="mt-4 grid gap-2.5">
        {rows.map((r) => (
          <li key={r.month} className="grid grid-cols-[4rem_1fr] items-start gap-2 text-xs">
            <span className="font-medium text-slate-600">{monthFormat.format(new Date(`${r.month}-01T00:00:00Z`))}</span>
            <div className="grid gap-1">
              {series.map(({ key, name, color }) => (
                <div key={key} className="flex items-center gap-1.5">
                  <span className="sr-only">{t(name)}: </span>
                  <div className="h-1.5 grow rounded-full bg-slate-100" aria-hidden="true">
                    <div className={`h-full rounded-full ${color}`} style={{ width: (r[key] / scale * 100) + "%" }} />
                  </div>
                  <span className="w-8 shrink-0 text-end tabular-nums text-slate-700">{num(r[key])}</span>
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
  const { t, lang, dir } = useLanguage();
  const locale = lang === "ar" ? "ar-SA" : "en";
  const monthFormat = new Intl.DateTimeFormat(locale, { calendar: "gregory", month: "short", timeZone: "UTC" });
  const num = new Intl.NumberFormat(locale).format;
  const titleId = useId();
  const [year, setYear] = useState(thisYear);
  const [month, setMonth] = useState("all");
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
  const visibleMonths = rows?.slice(0, latestMonth).filter((row) => month === "all" || row.month.slice(-2) === month);
  const total = (k) => visibleMonths?.reduce((n, row) => n + row[k], 0) ?? 0;
  const forms = total("compliant") + total("noncompliant") + total("pending");
  const cards = [
    ["Recorded C-sections", total("operations")],
    ["Flagged SSI records", total("flagged")],
    ["SSI forms entered", forms],
    ["Forms pending assessment", total("pending")],
  ];
  return (
    <section dir={dir} lang={lang} aria-labelledby={titleId} className="grid gap-4 rounded-2xl border border-teal-200 bg-teal-50 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="mb-1 flex items-center gap-1 text-xs font-semibold text-teal-800"><BarChart3 size={14} /> {t("Private to Yamin")}</p>
          <h1 id={titleId} className="text-2xl font-bold text-slate-950">{t("SSI Charts")}</h1>
          <p className="text-sm text-slate-600">{t("Monthly records summary without patient names or medical record numbers.")}</p>
        </div>
        <div className="flex flex-wrap gap-3">
        <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
          {t("Year")}
          <select className="rounded-md border border-slate-300 bg-white px-2 py-1" value={year} onChange={(e) => { setMonth("all"); setYear(Number(e.target.value)); }}>
            {Array.from({ length: thisYear - 1999 }, (_, i) => thisYear - i).map((y) => <option key={y} value={y}>{num(y).replace(/[,٬]/g, "")}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
          {t("Month")}
          <select className="rounded-md border border-slate-300 bg-white px-2 py-1" value={month} onChange={(e) => setMonth(e.target.value)}>
            <option value="all">{t("All months")}</option>
            {Array.from({ length: latestMonth }, (_, i) => String(i + 1).padStart(2, "0")).map((m) => (
              <option key={m} value={m}>{monthFormat.format(new Date(`${year}-${m}-01T00:00:00Z`))}</option>
            ))}
          </select>
        </label>
        </div>
      </div>
      {failed ? (
        <p role="alert" className="text-sm text-slate-800">
          {t("Couldn't load the charts.")}{" "}
          <button className="font-semibold text-teal-900 underline" onClick={() => { setRequest({ year: null }); setRetry((x) => x + 1); }}>{t("Try again")}</button>
        </p>
      ) : !visibleMonths ? (
        <p role="status" className="text-sm text-slate-700">{t("Loading charts…")}</p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {cards.map(([label, value]) => (
              <div key={label} className="rounded-xl border border-slate-200 bg-white p-3">
                <dt className="text-sm text-slate-600">{t(label)}</dt>
                <dd className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{num(value)}</dd>
              </div>
            ))}
          </dl>
          {forms > 0 && <ChecklistChart rows={visibleMonths} />}
          {(total("operations") > 0 || forms > 0) ? (
            <div className="grid gap-3 lg:grid-cols-2">
              <MonthlyBars title={t("C-section register by month")} monthFormat={monthFormat} num={num} rows={visibleMonths} series={operations} />
              <MonthlyBars title={t("SSI form status by month")} monthFormat={monthFormat} num={num} rows={visibleMonths} series={bundles} />
            </div>
          ) : <p className="text-sm text-slate-700">{t("No recorded C-sections or dated SSI forms in this period.")}</p>}
          <p className="text-xs leading-relaxed text-slate-700">
            {t("The surgery register and forms are separate. Form totals do not represent matched procedures, and this page does not calculate procedure-level compliance.")}
            {total("unclassified") > 0 && " " + t("Records without a procedure type (excluded from C-sections): {count}.").replace("{count}", num(total("unclassified")))}
          </p>
        </>
      )}
    </section>
  );
}
