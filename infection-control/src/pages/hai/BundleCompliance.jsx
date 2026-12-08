import { useEffect, useMemo, useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { supabase } from "../../lib/supabaseClient";
import { useLanguage } from "../../lib/i18n.jsx";
import { fetchAllRows } from "../../lib/fetchAll";
import { fmtDate } from "../../lib/dates";
import { MONTH_NAMES, periodMonths } from "./haiStats.js";
import { BUNDLE_TARGET, DAILY_BUNDLES, bundleCompliance, bundleKpis, complianceTone, previousMonths, ssiCompliance, ssiKpis, wardOfForm } from "./bundleStats.js";

const monthLabel = (mk) => MONTH_NAMES[Number(mk.slice(5, 7)) - 1];
const show = (p) => (p == null ? "—" : `${p}%`);

// Compliance summary at the top of the Care Bundles page: one card per
// bundle for the chosen period, and the details of the bundle in view.
export default function BundleCompliance({ bundleType, onPick, version }) {
  const { t } = useLanguage();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [period, setPeriod] = useState(String(now.getMonth() + 1).padStart(2, "0"));
  const [forms, setForms] = useState(null);
  const [showFailed, setShowFailed] = useState(false);

  useEffect(() => {
    fetchAllRows((from, to) => supabase.from("hai_care_bundle_forms").select("*").eq("deleted", false).range(from, to)).then(({ data }) => setForms(data ?? []));
  }, [version]);

  const months = useMemo(() => periodMonths(year, period), [year, period]);
  const all = useMemo(() => {
    if (!forms) return null;
    return Object.fromEntries(DAILY_BUNDLES.map((b) => [b.key, bundleCompliance(forms.filter((f) => f.bundle_type === b.key), b, months)]));
  }, [forms, months]);

  const ssi = useMemo(() => (forms ? ssiCompliance(forms.filter((f) => f.bundle_type === "ssi_bundle"), months) : null), [forms, months]);
  const wardSsi = useMemo(() => (forms ? ssiCompliance(forms.filter((f) => f.bundle_type === "ward_surgery"), months) : null), [forms, months]);
  const cfg = DAILY_BUNDLES.find((b) => b.key === bundleType);
  const kpi = useMemo(() => {
    if (!forms) return null;
    const prev = previousMonths(months);
    if (bundleType === "ssi_bundle") return ssiKpis(forms.filter((f) => f.bundle_type === "ssi_bundle"), months, prev);
    if (bundleType === "ward_surgery") return ssiKpis(forms.filter((f) => f.bundle_type === "ward_surgery"), months, prev, wardOfForm);
    const c = DAILY_BUNDLES.find((b) => b.key === bundleType);
    return c ? bundleKpis(forms.filter((f) => f.bundle_type === c.key), c, months, prev) : null;
  }, [forms, months, bundleType]);
  const cur = cfg && all?.[cfg.key];
  const multi = months.length > 1;
  const periodName = period === "year" ? `${year}` : period.startsWith("Q") ? `${period} ${year}` : `${monthLabel(`${year}-${period}`)} ${year}`;

  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="me-auto text-sm font-semibold text-slate-700">
          {t("Bundle compliance")} — {periodName}
        </h2>
        <select className="input w-24" value={year} onChange={(e) => setYear(Number(e.target.value))}>
          {[now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1].map((y) => (
            <option key={y}>{y}</option>
          ))}
        </select>
        <div className="flex rounded-lg border border-slate-200 p-0.5 text-xs">
          {["Q1", "Q2", "Q3", "Q4", "year"].map((p) => (
            <button key={p} onClick={() => setPeriod(p)} className={`rounded-md px-2.5 py-1 font-medium ${period === p ? "bg-teal-600 text-white" : "text-slate-500"}`}>
              {p === "year" ? t("Year") : p}
            </button>
          ))}
        </div>
        <select className="input w-28" value={/^\d\d$/.test(period) ? period : ""} onChange={(e) => e.target.value && setPeriod(e.target.value)}>
          <option value="">{t("Month…")}</option>
          {MONTH_NAMES.map((m, i) => (
            <option key={m} value={String(i + 1).padStart(2, "0")}>
              {m}
            </option>
          ))}
        </select>
      </div>

      {!all ? (
        <p className="text-center text-sm text-slate-400">{t("Loading...")}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            <button
              type="button"
              onClick={() => onPick("ssi_bundle")}
              className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-start ${bundleType === "ssi_bundle" ? "border-teal-500 ring-1 ring-teal-500" : "border-slate-200 hover:bg-slate-50"}`}
            >
              <span className="text-xs text-slate-500">{t("SSI Care Bundle")}</span>
              <span className={`rounded-full px-2 py-0.5 text-lg font-bold ${complianceTone(ssi.total.pct)}`}>{show(ssi.total.pct)}</span>
              <span className="text-[11px] text-slate-400">
                {ssi.total.ok} / {ssi.total.forms} {t("operations compliant")}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onPick("ward_surgery")}
              className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-start ${bundleType === "ward_surgery" ? "border-teal-500 ring-1 ring-teal-500" : "border-slate-200 hover:bg-slate-50"}`}
            >
              <span className="text-xs text-slate-500">{t("Ward Surgery (MW / FW)")}</span>
              <span className={`rounded-full px-2 py-0.5 text-lg font-bold ${complianceTone(wardSsi.total.pct)}`}>{show(wardSsi.total.pct)}</span>
              <span className="text-[11px] text-slate-400">
                {wardSsi.total.ok} / {wardSsi.total.forms} {t("operations compliant")}
              </span>
            </button>
            {DAILY_BUNDLES.map((b) => {
              const x = all[b.key].total;
              return (
                <button
                  key={b.key}
                  type="button"
                  onClick={() => onPick(b.key)}
                  className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-start ${bundleType === b.key ? "border-teal-500 ring-1 ring-teal-500" : "border-slate-200 hover:bg-slate-50"}`}
                >
                  <span className="text-xs text-slate-500">{t(b.label)}</span>
                  <span className={`rounded-full px-2 py-0.5 text-lg font-bold ${complianceTone(x.pct)}`}>{show(x.pct)}</span>
                  <span className="text-[11px] text-slate-400">
                    {x.ok} / {x.checks} {t("checks compliant")}
                  </span>
                </button>
              );
            })}
          </div>

          {kpi && <BundleKpis kpi={kpi} ssi={bundleType === "ssi_bundle" || bundleType === "ward_surgery"} byWard={bundleType === "ward_surgery"} t={t} />}

          {cur && (
            <div className="flex flex-col gap-3">
              <h3 className="text-sm font-semibold text-slate-700">
                {t(cfg.label)} — {periodName}
              </h3>
              <Table
                head={["", ...months.map(monthLabel), ...(multi ? [t("Total")] : [])]}
                rows={[
                  [t("Patients checked"), ...cur.rows.map((r) => r.patients), ...(multi ? [""] : [])],
                  [t("Daily checks"), ...cur.rows.map((r) => r.checks), ...(multi ? [cur.total.checks] : [])],
                  [t("Fully compliant"), ...cur.rows.map((r) => r.ok), ...(multi ? [cur.total.ok] : [])],
                  [t("Compliance %"), ...cur.rows.map((r) => <Pct key={r.month} p={r.pct} />), ...(multi ? [<Pct key="t" p={cur.total.pct} />] : [])],
                  ...(cfg.insertionChecklist?.length
                    ? [
                        [t("Insertions checked"), ...cur.rows.map((r) => r.ins), ...(multi ? [cur.total.ins] : [])],
                        [t("Insertion compliance %"), ...cur.rows.map((r) => <Pct key={r.month} p={r.insPct} />), ...(multi ? [<Pct key="t" p={cur.total.insPct} />] : [])],
                      ]
                    : []),
                ]}
              />
              {multi && (
                <div className="h-52 w-full">
                  <ResponsiveContainer>
                    <ComposedChart data={cur.rows.map((r) => ({ m: monthLabel(r.month), a: r.checks, p: r.pct }))} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                      <XAxis dataKey="m" tick={{ fontSize: 11 }} />
                      <YAxis yAxisId="l" tick={{ fontSize: 11 }} allowDecimals={false} />
                      <YAxis yAxisId="r" orientation="right" domain={[0, 100]} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar yAxisId="l" dataKey="a" name={t("Daily checks")} fill="#2a9d8f" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                      <Line yAxisId="r" dataKey="p" name={t("Compliance %")} stroke="#c2410c" strokeWidth={2} dot={{ r: 3 }} connectNulls isAnimationActive={false} />
                      <ReferenceLine yAxisId="r" y={BUNDLE_TARGET} stroke="#16a34a" strokeDasharray="5 4" label={{ value: `Target ${BUNDLE_TARGET}%`, fontSize: 10, fill: "#16a34a", position: "insideBottomLeft" }} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}

              <h4 className="text-xs font-semibold text-slate-600">{t("Compliance per step (lowest first)")}</h4>
              <Table
                head={[t("Step"), t("Yes / answered"), "%"]}
                rows={[...cur.steps, ...cur.insSteps.map((s) => ({ ...s, label: `${t("Insertion")}: ${s.label}` }))]
                  .filter((s) => s.total > 0)
                  .sort((a, b) => a.pct - b.pct)
                  .map((s) => [t(s.label), `${s.yes} / ${s.total}`, <Pct key={s.key} p={s.pct} />])}
                empty={t("No checks recorded in this period.")}
              />

              {cur.total.failed.length > 0 && (
                <div>
                  <button type="button" onClick={() => setShowFailed((v) => !v)} className="text-xs font-semibold text-red-700 underline decoration-dotted">
                    {showFailed ? t("Hide") : t("Show")} {t("non-compliant checks")} ({cur.total.failed.length})
                  </button>
                  {showFailed && (
                    <Table
                      head={[t("Patient Name"), t("Patient File No"), t("Date"), t("Missed steps")]}
                      rows={cur.total.failed.map((f) => [
                        f.form.header?.patient_name || "—",
                        f.form.header?.file_no || "—",
                        `${fmtDate(f.date)}${f.shift ? ` (${f.shift})` : ""}`,
                        f.missed.map((m) => t(m)).join(" · "),
                      ])}
                    />
                  )}
                </div>
              )}
              <p className="text-[11px] italic text-slate-400">
                {t("A check is compliant only when every step answered is Yes (all-or-none). N/A and blank steps are not counted. Target")} {BUNDLE_TARGET}%.
              </p>
            </div>
          )}
          {bundleType === "ssi_bundle" && <SsiDetails ssi={ssi} months={months} multi={multi} periodName={periodName} t={t} />}
          {bundleType === "ward_surgery" && <SsiDetails ssi={wardSsi} months={months} multi={multi} periodName={periodName} t={t} title="Ward Surgery (MW / FW)" />}
          {!cur && bundleType !== "ssi_bundle" && bundleType !== "ward_surgery" && <p className="text-xs text-slate-400">{t("Pick one of the device bundles above to see its details.")}</p>}
        </>
      )}
    </div>
  );
}

function SsiDetails({ ssi, months, multi, periodName, t, title = "SSI Care Bundle" }) {
  const [open, setOpen] = useState(false);
  const c = (k) => [...ssi.rows.map((r) => r[k]), ...(multi ? [ssi.total[k]] : [])];
  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold text-slate-700">
        {t(title)} — {periodName}
      </h3>
      <Table
        head={["", ...months.map(monthLabel), ...(multi ? [t("Total")] : [])]}
        rows={[
          [t("Operations (bundle forms)"), ...c("forms")],
          [t("Fully compliant"), ...c("ok")],
          [t("Not compliant"), ...c("no")],
          [t("IPC review not finished"), ...c("pending")],
          [t("Compliance %"), ...ssi.rows.map((r) => <Pct key={r.month} p={r.pct} />), ...(multi ? [<Pct key="t" p={ssi.total.pct} />] : [])],
        ]}
      />
      <h4 className="text-xs font-semibold text-slate-600">{t("Compliance per step (lowest first)")}</h4>
      <Table
        head={[t("Step"), t("Yes / answered"), t("Blank"), "%"]}
        rows={[...ssi.steps]
          .filter((s) => s.total > 0 || s.blank > 0)
          .sort((a, b) => (a.pct ?? 101) - (b.pct ?? 101))
          .map((s) => [t(s.label), `${s.yes} / ${s.total}`, s.blank, <Pct key={s.key} p={s.pct} />])}
        empty={t("No SSI bundle forms in this period.")}
      />
      {ssi.failed.length > 0 && (
        <div>
          <button type="button" onClick={() => setOpen((v) => !v)} className="text-xs font-semibold text-red-700 underline decoration-dotted">
            {open ? t("Hide") : t("Show")} {t("operations not compliant or not finished")} ({ssi.failed.length})
          </button>
          {open && (
            <Table
              head={[t("Patient Name"), t("Patient File No"), t("Date of surgery"), t("Status"), t("Missed steps")]}
              rows={ssi.failed.map((f) => [
                f.form.header?.patient_name || "—",
                f.form.header?.file_no || "—",
                fmtDate(f.date),
                f.status === "no" ? t("Not compliant") : t("IPC review not finished"),
                f.missed.map((m) => t(m)).join(" · "),
              ])}
            />
          )}
        </div>
      )}
      <p className="text-[11px] italic text-slate-400">
        {t("An operation is compliant when the IPC Department Review marks all 7 components Yes or N/A. Counted in the month of surgery. Target")} {BUNDLE_TARGET}%.
      </p>
    </div>
  );
}

// KPIs of the bundle in view and, in plain words, where the problems are.
function BundleKpis({ kpi, ssi, byWard, t }) {
  const trend = kpi.pct != null && kpi.prevPct != null ? Math.round((kpi.pct - kpi.prevPct) * 10) / 10 : null;
  const problems = [];
  if (kpi.documented != null && kpi.documented < 100)
    problems.push(`${ssi ? t("IPC review finished for") : t("Checks recorded for")} ${kpi.documented}% ${ssi ? t("of operations") : t("of device days")} — ${kpi.rows - kpi.checked} ${ssi ? t("operations not reviewed yet") : t("device days with no check")}.`);
  kpi.misses.slice(0, 3).forEach((m) => problems.push(`${t("Most missed")}: ${t(m.label)} (${m.count} ${t("times")})`));
  const worstUnit = kpi.byUnit.find((u) => u.pct != null && u.pct < BUNDLE_TARGET);
  if (worstUnit) problems.push(`${byWard ? t("Lowest ward") : ssi ? t("Lowest surgeon") : t("Lowest unit")}: ${worstUnit.name} — ${worstUnit.pct}% (${worstUnit.ok}/${worstUnit.checks})`);
  const worstShift = kpi.byShift.find((u) => u.pct != null && u.pct < BUNDLE_TARGET);
  if (worstShift) problems.push(`${t("Lowest shift")}: ${worstShift.name} — ${worstShift.pct}%`);
  if (trend != null && trend < 0) problems.push(`${t("Compliance dropped")} ${Math.abs(trend)}% ${t("from the previous period")}.`);

  const Tile = ({ label, value, sub, tone }) => (
    <div className="flex flex-col gap-0.5 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
      <span className="text-[11px] text-slate-500">{label}</span>
      <span className={`w-fit rounded-full px-2 py-0.5 text-lg font-bold ${tone ?? "text-slate-800"}`}>{value}</span>
      {sub && <span className="text-[11px] text-slate-400">{sub}</span>}
    </div>
  );
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-teal-100 bg-teal-50/30 p-3">
      <h3 className="text-sm font-semibold text-slate-700">{t("Key performance indicators")}</h3>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Tile
          label={t("Compliance")}
          value={show(kpi.pct)}
          tone={complianceTone(kpi.pct)}
          sub={trend == null ? t("No previous period") : `${trend >= 0 ? "▲" : "▼"} ${Math.abs(trend)}% ${t("vs previous period")} (${show(kpi.prevPct)})`}
        />
        <Tile label={ssi ? t("IPC review done") : t("Documentation")} value={show(kpi.documented)} tone={complianceTone(kpi.documented)} sub={`${kpi.checked} / ${kpi.rows}`} />
        <Tile label={ssi ? t("Operations") : t("Patients")} value={kpi.patients} />
        <Tile label={t("Target")} value={`${BUNDLE_TARGET}%`} sub={kpi.pct == null ? "—" : kpi.pct >= BUNDLE_TARGET ? t("Met") : t("Not met")} />
      </div>
      <div>
        <h4 className="mb-1 text-xs font-semibold text-red-700">{t("Where the problems are")}</h4>
        {problems.length ? (
          <ul className="list-disc ps-5 text-xs text-slate-700">
            {problems.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-emerald-700">{kpi.checked ? t("No problems — every check met the bundle.") : t("No checks recorded in this period.")}</p>
        )}
      </div>
      {(kpi.byUnit.length > 1 || kpi.byShift.length > 0) && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {kpi.byUnit.length > 0 && (
            <Table
              head={[byWard ? t("Ward") : ssi ? t("Surgeon") : t("Unit"), t("Compliant / checks"), "%"]}
              rows={kpi.byUnit.map((u) => [u.name, `${u.ok} / ${u.checks}`, <Pct key={u.name} p={u.pct} />])}
            />
          )}
          {kpi.byShift.length > 0 && (
            <Table head={[t("Shift"), t("Compliant / checks"), "%"]} rows={kpi.byShift.map((u) => [u.name, `${u.ok} / ${u.checks}`, <Pct key={u.name} p={u.pct} />])} />
          )}
        </div>
      )}
    </div>
  );
}

function Pct({ p }) {
  return <span className={`rounded-full px-2 py-0.5 font-semibold ${complianceTone(p)}`}>{show(p)}</span>;
}

function Table({ head, rows, empty }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i} className="border border-slate-200 bg-slate-50 px-2 py-1.5 text-start font-semibold text-slate-600">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((c, j) => (
                <td key={j} className={`border border-slate-200 px-2 py-1.5 ${j === 0 ? "font-medium text-slate-700" : "text-slate-600"}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
          {rows.length === 0 && empty && (
            <tr>
              <td colSpan={head.length} className="border border-slate-200 px-2 py-3 text-center text-slate-400">
                {empty}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
