import { useEffect, useMemo, useState } from "react";
import { FileSpreadsheet, Printer, X } from "lucide-react";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { supabase } from "../../lib/supabaseClient";
import { useAuth } from "../../lib/auth.jsx";
import { useLanguage } from "../../lib/i18n.jsx";
import { fetchAllRows } from "../../lib/fetchAll";
import { fmtDate } from "../../lib/dates";
import { downloadExcel } from "../../lib/exportExcel";
import {
  BENCHMARKS,
  MONTH_NAMES,
  hhMonthly,
  icuMonthly,
  mdroSummary,
  pct,
  periodMonths,
  rate,
  ratio,
  ssiByProcedure,
  ssiMonthly,
  sumRows,
} from "./haiStats.js";
import { BUNDLE_TARGET, DAILY_BUNDLES, bundleCompliance, complianceTone } from "./bundleStats.js";

const C = { bar: "#2a9d8f", rate: "#c2410c", nhsn: "#6366f1", moh: "#dc2626", ok: "#16a34a" };
const monthLabel = (mk) => MONTH_NAMES[Number(mk.slice(5, 7)) - 1];

// Monthly / quarterly / yearly HAI report, laid out like the IPC committee
// report: device surveillance per unit, SSI, hand hygiene and MDROs, with
// charts, all computed from the surveillance data.
export default function HaiReport() {
  const { config } = useAuth();
  const { t } = useLanguage();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [period, setPeriod] = useState(`Q${Math.floor(now.getMonth() / 3) + 1}`);
  const [data, setData] = useState(null);
  const [drill, setDrill] = useState(null); // { title, rows, kind }

  useEffect(() => {
    (async () => {
      const all = (table, order) => fetchAllRows((from, to) => supabase.from(table).select("*").eq("deleted", false).order(order).range(from, to));
      const [icu, ssi, hh, iso, cb] = await Promise.all([
        all("hai_icu_surveillance", "unit_admission_date"),
        all("hai_ssi_surveillance", "date_of_procedure"),
        all("hh_observations", "date"),
        fetchAllRows((from, to) => supabase.from("antibiogram_isolates").select("*").range(from, to)),
        fetchAllRows((from, to) => supabase.from("hai_care_bundle_forms").select("*").eq("deleted", false).range(from, to)),
      ]);
      setData({ icu: icu.data ?? [], ssi: ssi.data ?? [], hh: hh.data ?? [], iso: iso.data ?? [], cb: cb.data ?? [] });
    })();
  }, []);

  const months = useMemo(() => periodMonths(year, period), [year, period]);
  const adultTypes = config?.hai_icu_types_adult ?? [];
  const pedTypes = config?.hai_icu_types_pediatric ?? [];

  const r = useMemo(() => {
    if (!data) return null;
    const adult = data.icu.filter((p) => adultTypes.includes(p.icu_type));
    const ped = data.icu.filter((p) => pedTypes.includes(p.icu_type));
    const adultRows = icuMonthly(adult, months);
    const pedRows = icuMonthly(ped, months);
    const ssiRows = ssiMonthly(data.ssi, months);
    return {
      adultRows,
      pedRows,
      adultTotal: sumRows(adultRows),
      pedTotal: sumRows(pedRows),
      ssiRows,
      ssiTotal: { total: ssiRows.reduce((n, x) => n + x.total, 0), ssi: ssiRows.reduce((n, x) => n + x.ssi, 0), list: ssiRows.flatMap((x) => x.list), ssiList: ssiRows.flatMap((x) => x.ssiList) },
      ssiProc: ssiByProcedure(data.ssi, months),
      hhRows: hhMonthly(data.hh, months),
      mdro: mdroSummary(data.iso, months),
      bundles: DAILY_BUNDLES.map((b) => ({ b, ...bundleCompliance(data.cb.filter((f) => f.bundle_type === b.key), b, months) })),
      untyped: data.icu.filter((p) => !adultTypes.includes(p.icu_type) && !pedTypes.includes(p.icu_type)).length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, months, adultTypes.join(), pedTypes.join()]);

  const periodName = period === "year" ? `${year}` : period.startsWith("Q") ? `${period} ${year}` : `${monthLabel(`${year}-${period}`)} ${year}`;
  const multi = months.length > 1;
  const open = (title, rows, kind = "icu") => rows?.length && setDrill({ title, rows, kind });

  function exportExcel() {
    if (!r) return;
    const head = ["", ...months.map(monthLabel), ...(multi ? ["Total"] : [])];
    const devSheet = (name, rows, tot, ev, bm) => ({
      name,
      headers: head,
      rows: [
        [ev, ...rows.map((x) => x[ev].cases), ...(multi ? [tot[ev].cases] : [])],
        ["Device days", ...rows.map((x) => x[ev].days), ...(multi ? [tot[ev].days] : [])],
        ["Rate /1000", ...rows.map((x) => rate(x[ev].cases, x[ev].days)), ...(multi ? [rate(tot[ev].cases, tot[ev].days)] : [])],
        ["Utilization ratio", ...rows.map((x) => ratio(x[ev].days, x.patientDays)), ...(multi ? [ratio(tot[ev].days, tot.patientDays)] : [])],
        ["NHSN", ...rows.map(() => bm.nhsn), ...(multi ? [bm.nhsn] : [])],
        ["MOH", ...rows.map(() => bm.moh), ...(multi ? [bm.moh] : [])],
      ],
    });
    downloadExcel(`HAI-report-${periodName.replace(/\s/g, "-")}`, [
      {
        name: "Summary",
        headers: head,
        rows: [
          ["ICU admissions", ...r.adultRows.map((x) => x.admissions), ...(multi ? [r.adultTotal.admissions] : [])],
          ["ICU patient days", ...r.adultRows.map((x) => x.patientDays), ...(multi ? [r.adultTotal.patientDays] : [])],
          ["NICU/PICU admissions", ...r.pedRows.map((x) => x.admissions), ...(multi ? [r.pedTotal.admissions] : [])],
          ["NICU/PICU patient days", ...r.pedRows.map((x) => x.patientDays), ...(multi ? [r.pedTotal.patientDays] : [])],
          ["Operations", ...r.ssiRows.map((x) => x.total), ...(multi ? [r.ssiTotal.total] : [])],
          ["SSI", ...r.ssiRows.map((x) => x.ssi), ...(multi ? [r.ssiTotal.ssi] : [])],
          ["Hand hygiene %", ...r.hhRows.map((x) => x.pct ?? ""), ""],
        ],
      },
      devSheet("ICU CAUTI", r.adultRows, r.adultTotal, "CAUTI", BENCHMARKS.cauti_icu),
      devSheet("ICU CLABSI", r.adultRows, r.adultTotal, "CLABSI", BENCHMARKS.clabsi_icu),
      devSheet("ICU VAE", r.adultRows, r.adultTotal, "VAE", BENCHMARKS.vae_icu),
      devSheet("NICU CLABSI", r.pedRows, r.pedTotal, "CLABSI", BENCHMARKS.clabsi_nicu),
      devSheet("NICU VAE", r.pedRows, r.pedTotal, "VAE", BENCHMARKS.vae_nicu),
      {
        name: "Care bundles",
        headers: ["Bundle", ...months.map(monthLabel), ...(multi ? ["Total"] : [])],
        rows: r.bundles.map((x) => [x.b.label, ...x.rows.map((m) => (m.checks ? m.pct : "")), ...(multi ? [x.total.checks ? x.total.pct : ""] : [])]),
      },
      { name: "SSI by procedure", headers: ["Procedure", "Operations", "SSI", "Rate %"], rows: r.ssiProc.map((p) => [p.type, p.total, p.ssi, pct(p.ssi, p.total) ?? 0]) },
      { name: "MDRO", headers: ["MDRO", "Cases"], rows: r.mdro.map((m) => [m.mdro, m.total]) },
    ]);
  }

  return (
    <div className="hai-report flex flex-col gap-6">
      <div className="flex flex-wrap items-end gap-3 print:hidden">
        <div className="me-auto">
          <h1 className="text-xl font-bold text-slate-800">{t("HAI Surveillance Report")}</h1>
          <p className="text-sm text-slate-500">{t("Computed automatically from the surveillance data — device days, rates, SSI, hand hygiene and MDROs.")}</p>
        </div>
        <select className="input w-28" value={year} onChange={(e) => setYear(Number(e.target.value))}>
          {[now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1].map((y) => (
            <option key={y}>{y}</option>
          ))}
        </select>
        <div className="tab-bar flex rounded-lg border border-slate-200 p-0.5 text-xs">
          {["Q1", "Q2", "Q3", "Q4", "year"].map((p) => (
            <button key={p} onClick={() => setPeriod(p)} className={`rounded-md px-3 py-1 font-medium ${period === p ? "bg-teal-600 text-white" : "text-slate-500"}`}>
              {p === "year" ? t("Year") : p}
            </button>
          ))}
        </div>
        <select className="input w-32" value={period.length === 2 && !period.startsWith("Q") ? period : ""} onChange={(e) => e.target.value && setPeriod(e.target.value)}>
          <option value="">{t("Month…")}</option>
          {MONTH_NAMES.map((m, i) => (
            <option key={m} value={String(i + 1).padStart(2, "0")}>
              {m}
            </option>
          ))}
        </select>
        <button onClick={exportExcel} className="flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50">
          <FileSpreadsheet className="h-3.5 w-3.5" />
          Excel
        </button>
        <button onClick={() => window.print()} className="flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700">
          <Printer className="h-3.5 w-3.5" />
          {t("Print / PDF")}
        </button>
      </div>

      <div className="hidden border-b-2 border-slate-700 pb-2 print:block">
        <h1 className="text-lg font-bold">HAIs Surveillance and Care Bundle Report — {periodName}</h1>
        <p className="text-xs">Infection Prevention & Control Department · printed {fmtDate(now.toISOString().slice(0, 10))}</p>
      </div>

      {!r && <p className="p-8 text-center text-sm text-slate-400">{t("Loading...")}</p>}
      {r && (
        <>
          {r.untyped > 0 && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 print:hidden">
              {r.untyped} {t("ICU record(s) have no ICU type and are not counted — complete them in HAI Surveillance.")}
            </p>
          )}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            <Stat label={t("ICU admissions")} value={r.adultTotal.admissions} onClick={() => open(`ICU admissions — ${periodName}`, r.adultTotal.admitted)} />
            <Stat label={t("NICU/PICU admissions")} value={r.pedTotal.admissions} onClick={() => open(`NICU/PICU admissions — ${periodName}`, r.pedTotal.admitted)} />
            <Stat label={t("ICU patient days")} value={r.adultTotal.patientDays} />
            <Stat
              label={t("Patients with a device")}
              value={new Set([...["CAUTI", "CLABSI", "VAE"].flatMap((ev) => [...r.adultTotal[ev].patients, ...r.pedTotal[ev].patients])]).size}
            />
            <Stat
              label={t("HAI cases")}
              value={["CAUTI", "CLABSI", "VAE"].reduce((n, ev) => n + r.adultTotal[ev].cases + r.pedTotal[ev].cases, 0)}
              tone="red"
              onClick={() => open(`HAI cases — ${periodName}`, ["CAUTI", "CLABSI", "VAE"].flatMap((ev) => [...r.adultTotal[ev].casesList, ...r.pedTotal[ev].casesList]))}
            />
            <Stat label={t("Operations / SSI")} value={`${r.ssiTotal.total} / ${r.ssiTotal.ssi}`} onClick={() => open(`SSI — ${periodName}`, r.ssiTotal.ssiList.length ? r.ssiTotal.ssiList : r.ssiTotal.list, "ssi")} />
            <Stat label={t("Hand hygiene")} value={(() => {
              const o = r.hhRows.reduce((n, x) => n + x.opportunities, 0);
              const c = r.hhRows.reduce((n, x) => n + x.compliant, 0);
              const v = pct(c, o);
              return v == null ? "—" : `${v}%`;
            })()} />
          </div>

          <Unit title={`Device Surveillance — ICU (Adult) — ${periodName}`} rows={r.adultRows} tot={r.adultTotal} multi={multi} open={open}>
            <Device ev="CAUTI" name="CAUTI — Catheter-associated UTI" bm={BENCHMARKS.cauti_icu} {...{ rows: r.adultRows, tot: r.adultTotal, multi, open }} />
            <Device ev="CLABSI" name="CLABSI — Central line-associated BSI" bm={BENCHMARKS.clabsi_icu} {...{ rows: r.adultRows, tot: r.adultTotal, multi, open }} />
            <Device ev="VAE" name="VAE — Ventilator-associated event" bm={BENCHMARKS.vae_icu} {...{ rows: r.adultRows, tot: r.adultTotal, multi, open }} />
          </Unit>

          <Unit title={`Device Surveillance — NICU / PICU — ${periodName}`} rows={r.pedRows} tot={r.pedTotal} multi={multi} open={open}>
            <Device ev="CLABSI" name="CLABSI — Central line-associated BSI" bm={BENCHMARKS.clabsi_nicu} {...{ rows: r.pedRows, tot: r.pedTotal, multi, open }} />
            <Device ev="VAE" name="VAE / VAP — Ventilator-associated" bm={BENCHMARKS.vae_nicu} {...{ rows: r.pedRows, tot: r.pedTotal, multi, open }} />
          </Unit>

          <Section title={`Surgical Site Infection (SSI) — ${periodName}`}>
            <Table
              head={["", ...months.map(monthLabel), ...(multi ? ["Total"] : [])]}
              rows={[
                ["No. of SSI", ...r.ssiRows.map((x) => <Cell key={x.month} v={x.ssi} red onClick={() => open(`SSI — ${monthLabel(x.month)}`, x.ssiList, "ssi")} />), ...(multi ? [<Cell key="t" v={r.ssiTotal.ssi} red onClick={() => open(`SSI — ${periodName}`, r.ssiTotal.ssiList, "ssi")} />] : [])],
                ["Total operations", ...r.ssiRows.map((x) => <Cell key={x.month} v={x.total} onClick={() => open(`Operations — ${monthLabel(x.month)}`, x.list, "ssi")} />), ...(multi ? [r.ssiTotal.total] : [])],
                ["SSI rate %", ...r.ssiRows.map((x) => pct(x.ssi, x.total) ?? 0), ...(multi ? [pct(r.ssiTotal.ssi, r.ssiTotal.total) ?? 0] : [])],
              ]}
            />
            <Chart data={r.ssiRows.map((x) => ({ m: monthLabel(x.month), a: x.total, r: pct(x.ssi, x.total) ?? 0 }))} barName="Operations" lineName="SSI rate %" />
            <p className="mt-3 text-xs font-semibold text-slate-600">By procedure</p>
            <Table
              head={["Procedure", "Operations", "SSI", "Rate %"]}
              rows={r.ssiProc.map((p) => [p.type, <Cell key="o" v={p.total} onClick={() => open(`${p.type} — ${periodName}`, p.list, "ssi")} />, <Cell key="s" v={p.ssi} red onClick={() => open(`SSI ${p.type}`, p.ssiList, "ssi")} />, pct(p.ssi, p.total) ?? 0])}
            />
            <Formula>SSI rate = No. of SSI ÷ total operations × 100</Formula>
          </Section>

          <Section title={`Care Bundle Compliance — ${periodName}`}>
            <Table
              head={["Bundle", ...months.map(monthLabel), ...(multi ? ["Total"] : [])]}
              rows={r.bundles.map((x) => [
                x.b.label,
                ...x.rows.map((m) => <BundlePct key={m.month} p={m.pct} n={m.checks} />),
                ...(multi ? [<BundlePct key="t" p={x.total.pct} n={x.total.checks} />] : []),
              ])}
            />
            <Formula>
              Compliance = fully compliant daily checks ÷ all daily checks × 100 (all-or-none: one missed step makes the check non-compliant). Target {BUNDLE_TARGET}%. Details per step on the IPC Care Bundles page.
            </Formula>
          </Section>

          <Section title={`Hand Hygiene Compliance — ${periodName}`}>
            <Table
              head={["", ...months.map(monthLabel)]}
              rows={[
                ["Observations", ...r.hhRows.map((x) => x.sessions)],
                ["Opportunities", ...r.hhRows.map((x) => x.opportunities)],
                ["Correct actions", ...r.hhRows.map((x) => x.compliant)],
                ["Compliance %", ...r.hhRows.map((x) => (x.pct == null ? "—" : x.pct))],
              ]}
            />
            <Chart data={r.hhRows.map((x) => ({ m: monthLabel(x.month), a: x.opportunities, r: x.pct ?? 0 }))} barName="Opportunities" lineName="Compliance %" target={90} />
          </Section>

          <Section title={`Multi-drug Resistant Organisms (MDRO) — ${periodName}`}>
            {r.mdro.length === 0 ? (
              <p className="text-sm text-slate-500">{t("No MDRO isolates in this period.")}</p>
            ) : (
              <Table head={["MDRO", "Cases", "Organisms"]} rows={r.mdro.map((m) => [m.mdro, m.total, [...m.organisms].map(([o, n]) => `${o} (${n})`).join(", ")])} />
            )}
            <Formula>First isolate per patient per organism; screening and contaminant isolates excluded (from the Antibiogram).</Formula>
          </Section>

          <div className="mt-6 hidden grid-cols-2 gap-10 text-sm print:grid">
            <div className="border-t border-slate-700 pt-1">Infection Control Director / IPC Committee Co-Chairman</div>
            <div className="border-t border-slate-700 pt-1">General Manager / IPC Committee Chairman</div>
          </div>
        </>
      )}

      {drill && <Drill drill={drill} onClose={() => setDrill(null)} />}
      <style>{`@media print { .hai-report section { break-inside: avoid; } }`}</style>
    </div>
  );
}

function Stat({ label, value, tone, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={`rounded-2xl border bg-white p-3 text-start shadow-sm ${onClick ? "hover:border-teal-400" : "cursor-default"} ${tone === "red" && value ? "border-red-200" : "border-slate-200"}`}
    >
      <p className="text-[11px] font-medium text-slate-500">{label}</p>
      <p className={`mt-1 text-2xl font-bold ${tone === "red" && value ? "text-red-600" : "text-slate-800"}`}>{value}</p>
    </button>
  );
}

function Section({ title, children }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="mb-3 text-sm font-bold text-slate-800">{title}</h2>
      {children}
    </section>
  );
}

function Unit({ title, rows, tot, multi, open, children }) {
  return (
    <Section title={title}>
      <Table
        head={["", ...rows.map((x) => monthLabel(x.month)), ...(multi ? ["Total"] : [])]}
        rows={[
          ["Admissions", ...rows.map((x) => <Cell key={x.month} v={x.admissions} onClick={() => open(`Admissions — ${monthLabel(x.month)}`, x.admitted)} />), ...(multi ? [<Cell key="t" v={tot.admissions} onClick={() => open("Admissions", tot.admitted)} />] : [])],
          ["Patient days", ...rows.map((x) => x.patientDays), ...(multi ? [tot.patientDays] : [])],
          ["Patients in unit", ...rows.map((x) => <Cell key={x.month} v={x.patients.length} onClick={() => open(`Patients — ${monthLabel(x.month)}`, x.patients)} />), ...(multi ? [tot.patients.length] : [])],
        ]}
      />
      <div className="mt-4 flex flex-col gap-6">{children}</div>
    </Section>
  );
}

function Device({ ev, name, bm, rows, tot, multi, open }) {
  const head = ["", ...rows.map((x) => monthLabel(x.month)), ...(multi ? ["Total"] : [])];
  return (
    <div>
      <p className="mb-2 text-xs font-bold text-slate-700">{name}</p>
      <Table
        head={head}
        rows={[
          [ev, ...rows.map((x) => <Cell key={x.month} v={x[ev].cases} red onClick={() => open(`${ev} cases — ${monthLabel(x.month)}`, x[ev].casesList)} />), ...(multi ? [<Cell key="t" v={tot[ev].cases} red onClick={() => open(`${ev} cases`, tot[ev].casesList)} />] : [])],
          ["Device days", ...rows.map((x) => x[ev].days), ...(multi ? [tot[ev].days] : [])],
          ["Patients with device", ...rows.map((x) => <Cell key={x.month} v={x[ev].patients.length} onClick={() => open(`${ev} device — ${monthLabel(x.month)}`, x[ev].patients)} />), ...(multi ? [<Cell key="t" v={tot[ev].patients.length} onClick={() => open(`${ev} device`, tot[ev].patients)} />] : [])],
          ["Rate / 1000 device days", ...rows.map((x) => rate(x[ev].cases, x[ev].days)), ...(multi ? [rate(tot[ev].cases, tot[ev].days)] : [])],
          ["Utilization ratio", ...rows.map((x) => ratio(x[ev].days, x.patientDays)), ...(multi ? [ratio(tot[ev].days, tot.patientDays)] : [])],
          ["NHSN", ...rows.map(() => bm.nhsn), ...(multi ? [bm.nhsn] : [])],
          ["MOH", ...rows.map(() => bm.moh), ...(multi ? [bm.moh] : [])],
        ]}
      />
      <Chart data={rows.map((x) => ({ m: monthLabel(x.month), a: x[ev].days, r: rate(x[ev].cases, x[ev].days) }))} barName="Device days" lineName="Rate /1000" bm={bm} />
      <Formula>
        {ev} rate = No. of {ev} ÷ device days × 1000 · Utilization ratio = device days ÷ patient days
      </Formula>
    </div>
  );
}

function Chart({ data, barName, lineName, bm, target }) {
  return (
    <div className="mt-3 h-56 w-full">
      <ResponsiveContainer>
        <ComposedChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
          <XAxis dataKey="m" tick={{ fontSize: 11 }} />
          <YAxis yAxisId="l" tick={{ fontSize: 11 }} allowDecimals={false} />
          <YAxis yAxisId="r" orientation="right" tick={{ fontSize: 11 }} />
          <Tooltip />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          <Bar yAxisId="l" dataKey="a" name={barName} fill={C.bar} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          <Line yAxisId="r" dataKey="r" name={lineName} stroke={C.rate} strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
          {bm && <ReferenceLine yAxisId="r" y={bm.nhsn} stroke={C.nhsn} strokeDasharray="5 4" label={{ value: `NHSN ${bm.nhsn}`, fontSize: 10, fill: C.nhsn, position: "insideTopLeft" }} />}
          {bm && <ReferenceLine yAxisId="r" y={bm.moh} stroke={C.moh} strokeDasharray="5 4" label={{ value: `MOH ${bm.moh}`, fontSize: 10, fill: C.moh, position: "insideBottomLeft" }} />}
          {target && <ReferenceLine yAxisId="r" y={target} stroke={C.ok} strokeDasharray="5 4" label={{ value: `Target ${target}%`, fontSize: 10, fill: C.ok, position: "insideTopLeft" }} />}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function Table({ head, rows }) {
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
        </tbody>
      </table>
    </div>
  );
}

function Cell({ v, red, onClick }) {
  if (!v) return <span>{v}</span>;
  return (
    <button type="button" onClick={onClick} className={`font-semibold underline decoration-dotted underline-offset-2 ${red ? "text-red-600" : "text-teal-700"}`}>
      {v}
    </button>
  );
}

function BundlePct({ p, n }) {
  if (!n) return <span className="text-slate-400">—</span>;
  return (
    <span>
      <span className={`rounded-full px-2 py-0.5 font-semibold ${complianceTone(p)}`}>{p}%</span> <span className="text-[10px] text-slate-400">({n})</span>
    </span>
  );
}

function Formula({ children }) {
  return <p className="mt-2 text-[11px] italic text-slate-400">{children}</p>;
}

function Drill({ drill, onClose }) {
  const ssi = drill.kind === "ssi";
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/30 p-4 print:hidden" onClick={onClose}>
      <div className="mt-10 w-full max-w-3xl rounded-2xl bg-white p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center">
          <h3 className="text-sm font-bold text-slate-800">
            {drill.title} ({drill.rows.length})
          </h3>
          <button onClick={onClose} className="ms-auto rounded-lg p-1 text-slate-400 hover:bg-slate-100">
            <X className="h-4 w-4" />
          </button>
        </div>
        <Table
          head={ssi ? ["#", "Patient", "MRN", "Procedure", "Date", "SSI"] : ["#", "Patient", "MRN", "Unit", "Admitted", "Discharged", "Devices", "HAI"]}
          rows={drill.rows.map((p, i) =>
            ssi
              ? [i + 1, p.patient_name, p.mrn, p.surgical_procedure_type, fmtDate(p.date_of_procedure), p.ssi_detected ? "Yes" : "No"]
              : [
                  i + 1,
                  p.patient_name,
                  p.mrn,
                  p.icu_type,
                  fmtDate(p.unit_admission_date),
                  fmtDate(p.date_of_discharge) || "—",
                  [p.central_line_insertion && "CL", p.urinary_catheter_insertion && "Foley", p.ventilator_insertion && "Vent"].filter(Boolean).join(", ") || "—",
                  p.hai_detected ? (p.hai_event_types ?? []).join(", ") || "Yes" : "No",
                ]
          )}
        />
      </div>
    </div>
  );
}
