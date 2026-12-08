import { useEffect, useMemo, useState } from "react";
import { FileSpreadsheet, FileText } from "lucide-react";
import { supabase } from "../../lib/supabaseClient";
import { useAuth } from "../../lib/auth.jsx";
import { useLanguage } from "../../lib/i18n.jsx";
import { downloadExcel } from "../../lib/exportExcel";
import { downloadPdf } from "../../lib/exportPdf";
import { fetchAllRows } from "../../lib/fetchAll";
import { icuMonthly, isLscs } from "../../pages/hai/haiStats.js";

const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function fmtPct(v) {
  return v === null || v === undefined || Number.isNaN(v) ? "—" : `${v.toFixed(1)}%`;
}
function fmtNum(v, digits = 2) {
  return v === null || v === undefined || Number.isNaN(v) ? "—" : v.toFixed(digits);
}
function fmtTarget(v) {
  return v === null ? "—" : v ? "✓" : "✗";
}

function bundleFields() {
  return [
    { key: "bundle_done", label: "Bundle Done", type: "number" },
    { key: "total_patients", label: "Total Patients", type: "number" },
    {
      key: "bundle_compliance",
      label: "Bundle Compliance",
      type: "computed",
      compute: (d) => (Number(d.total_patients) ? (Number(d.bundle_done || 0) / Number(d.total_patients)) * 100 : null),
      format: fmtPct,
    },
    {
      key: "target_met",
      label: "Target Met (100%)",
      type: "computed",
      compute: (d) => (Number(d.total_patients) ? (Number(d.bundle_done || 0) / Number(d.total_patients)) * 100 >= 100 : null),
      format: fmtTarget,
    },
  ];
}

function deviceRateCategory(deviceLabel, rateLabel, benchmark) {
  return {
    benchmark,
    fields: [
      { key: "cases", label: `No. of ${rateLabel} cases detected`, type: "number" },
      { key: "device_days", label: deviceLabel, type: "number" },
      { key: "patient_days", label: "Total Patient Days", type: "number" },
      {
        key: "rate",
        label: `${rateLabel} Rate (per 1000 device-days)`,
        type: "computed",
        compute: (d) => (Number(d.device_days) ? (Number(d.cases || 0) / Number(d.device_days)) * 1000 : 0),
        format: (v) => fmtNum(v),
      },
      {
        key: "utilization",
        label: "Utilization Ratio",
        type: "computed",
        compute: (d) => (Number(d.patient_days) ? Number(d.device_days || 0) / Number(d.patient_days) : 0),
        format: (v) => fmtNum(v),
      },
      ...bundleFields(),
    ],
  };
}

const SURGERY_TYPE_KEYS = [
  ["appendectomy", "Appendectomy"],
  ["hernia_repair", "Hernia Repair"],
  ["laparotomy", "Laparotomy"],
  ["laparoscopy", "Laparoscopy"],
  ["lapchole", "Lap Chole"],
  ["caesarian_section", "Caesarian Section"],
  ["ureteroscopic", "Ureteroscopic Procedures"],
  ["id_procedure", "I&D"],
  ["orif", "ORIF"],
  ["others", "Others"],
];

const CATEGORIES = [
  {
    key: "hand_hygiene",
    label: "Hand Hygiene",
    fields: [
      { key: "total_opportunities", label: "Total HH Opportunities (observed)", type: "number" },
      { key: "hw", label: "HW", type: "number" },
      { key: "hr", label: "HR", type: "number" },
      { key: "total_correct", label: "Total Correct HH Actions (done correctly)", type: "number" },
      {
        key: "percent",
        label: "Total %",
        type: "computed",
        compute: (d) => (Number(d.total_opportunities) ? (Number(d.total_correct || 0) / Number(d.total_opportunities)) * 100 : null),
        format: fmtPct,
      },
    ],
  },
  { key: "clabsi_icu", label: "CLABSI — ICU", ...deviceRateCategory("Central Line Days", "CLABSI", "NHSN 0.8 · MOH 0.95") },
  { key: "cauti_icu", label: "CAUTI — ICU", ...deviceRateCategory("Urinary Catheter Days", "CAUTI", "NHSN 1.71 · MOH 0.54") },
  { key: "clabsi_nicu", label: "CLABSI — NICU", ...deviceRateCategory("Central Line Days", "CLABSI", "NHSN 0.8 · MOH 0.95") },
  { key: "vae_icu", label: "VAE — ICU", ...deviceRateCategory("Ventilator Days", "VAE", "NHSN 1.71 · MOH 0.54") },
  { key: "vae_nicu", label: "VAE — NICU", ...deviceRateCategory("Ventilator Days", "VAE", "NHSN 7.76 · MOH 2.57") },
  {
    key: "ssi_lscs",
    label: "SSI — LSCS (C-Section)",
    benchmark: "MOH 0.59%",
    fields: [
      { key: "cases", label: "No. of SSI cases detected", type: "number" },
      { key: "total_procedures", label: "Total Procedures", type: "number" },
      {
        key: "rate",
        label: "SSI Rate (%)",
        type: "computed",
        compute: (d) => (Number(d.total_procedures) ? (Number(d.cases || 0) / Number(d.total_procedures)) * 100 : 0),
        format: fmtPct,
      },
      ...bundleFields(),
    ],
  },
  {
    key: "surgery_count",
    label: "Surgery Count",
    fields: [
      ...SURGERY_TYPE_KEYS.map(([key, label]) => ({ key, label, type: "number" })),
      {
        key: "total",
        label: "No. of Surgeries",
        type: "computed",
        compute: (d) => SURGERY_TYPE_KEYS.reduce((sum, [key]) => sum + Number(d[key] || 0), 0),
        format: (v) => String(v),
      },
    ],
  },
];

const THIS_YEAR = new Date().getFullYear();
const YEAR_OPTIONS = [THIS_YEAR - 1, THIS_YEAR, THIS_YEAR + 1];

// Numbers the page fills in by itself from the surveillance records. A
// number typed by hand for a month always wins; empty fields show these.
const ICU_AUTO = {
  cauti_icu: ["adult", "CAUTI"],
  clabsi_icu: ["adult", "CLABSI"],
  vae_icu: ["adult", "VAE"],
  clabsi_nicu: ["ped", "CLABSI"],
  vae_nicu: ["ped", "VAE"],
};
const AUTO_CATEGORIES = new Set([...Object.keys(ICU_AUTO), "ssi_lscs", "hand_hygiene"]);

// "Bundle Done" from the care bundle forms: SSI — SSI bundle forms of the
// month (by date of surgery); devices — patients with a daily bundle check
// recorded in the month (CLABSI split ICU / NICU by the form's department).
const BUNDLE_FORM = { cauti_icu: "cauti", clabsi_icu: "clabsi", clabsi_nicu: "clabsi", vae_icu: "vae_icu", vae_nicu: "vae_nicu" };
// SSI bundle counts as done only when the IPC Department Review says so:
// overall compliance Yes, or all 7 components ticked Yes / N/A.
const SSI_IPC_ITEMS = ["antibiotic_1h_before", "prophylaxis_policy_consistent", "discontinued_24h", "hair_removal_appropriate", "glucose_control", "normothermia", "antiseptic_solution"];
function ipcCompliant(f) {
  const sec = (f.sections ?? []).find((x) => x?.checklist && SSI_IPC_ITEMS.some((k) => k in x.checklist)) || (f.sections ?? [])[4];
  if (!sec) return false;
  const overall = sec.fields?.overall_compliance;
  if (overall) return overall === "yes";
  return SSI_IPC_ITEMS.every((k) => ["yes", "na"].includes(sec.checklist?.[k]?.value));
}
function bundleDone(cat, mk, src) {
  const forms = src.cb ?? [];
  if (cat === "ssi_lscs") return forms.filter((f) => f.bundle_type === "ssi_bundle" && String(f.header?.surgery_date || "").slice(0, 7) === mk && ipcCompliant(f)).length;
  const type = BUNDLE_FORM[cat];
  if (!type) return 0;
  const nicu = (f) => /nicu|picu|neonat/i.test(`${f.header?.department || ""} ${f.header?.unit || ""} ${f.header?.ward_unit || ""}`);
  const people = new Set();
  for (const f of forms) {
    if (f.bundle_type !== type) continue;
    if (cat === "clabsi_icu" && nicu(f)) continue;
    if (cat === "clabsi_nicu" && !nicu(f)) continue;
    if ((f.daily_rows ?? []).some((d) => String(d.date || "").slice(0, 7) === mk)) people.add(f.header?.file_no || f.header?.patient_name || f.id);
  }
  return people.size;
}

function autoValues(cat, mk, src, types) {
  const base = autoBase(cat, mk, src, types);
  if (!base || !src) return base;
  const total = Number(base.total_patients) || 0;
  const done = Math.min(bundleDone(cat, mk, src), total);
  // Device bundles, past months with no bundle forms uploaded: counted as
  // done for every patient, the way the earlier months were recorded.
  const past = mk < new Date().toISOString().slice(0, 7);
  if (!done && past && cat !== "ssi_lscs") return { ...base, bundle_done: total };
  return done ? { ...base, bundle_done: done } : base;
}

function autoBase(cat, mk, src, types) {
  if (!src) return null;
  if (ICU_AUTO[cat]) {
    const [unit, ev] = ICU_AUTO[cat];
    const list = src.icu.filter((p) => (unit === "adult" ? types.adult : types.ped).includes(p.icu_type));
    const row = icuMonthly(list, [mk])[0];
    if (!row.patientDays) return null;
    return { cases: row[ev].cases, device_days: row[ev].days, patient_days: row.patientDays, total_patients: row[ev].patients.length };
  }
  if (cat === "ssi_lscs") {
    const list = src.ssi.filter((c) => String(c.date_of_procedure || "").slice(0, 7) === mk && isLscs(c.surgical_procedure_type));
    if (!list.length) return null;
    return { cases: list.filter((c) => c.ssi_detected).length, total_procedures: list.length, total_patients: list.length };
  }
  if (cat === "hand_hygiene") {
    const list = src.hh.filter((o) => String(o.date || "").slice(0, 7) === mk);
    const sum = (k) => list.reduce((n, o) => n + (Number(o[k]) || 0), 0);
    if (!sum("total_opportunities")) return null;
    return { total_opportunities: sum("total_opportunities"), total_correct: sum("compliant"), hw: sum("hand_wash"), hr: sum("hand_rub") };
  }
  return null;
}
const isBlank = (v) => v === undefined || v === null || v === "";

function monthStr(year, monthIndex) {
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}-01`;
}

export default function MonthlyIndicatorsTab({ isAdmin }) {
  const { session, config } = useAuth();
  const { t } = useLanguage();
  const [src, setSrc] = useState(null); // surveillance records for the automatic numbers
  const [category, setCategory] = useState(CATEGORIES[0].key);
  const [year, setYear] = useState(THIS_YEAR);
  const [rowsByMonth, setRowsByMonth] = useState({});
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState(null);

  const activeCategory = CATEGORIES.find((c) => c.key === category);

  function flash(msg) {
    setMessage(msg);
    setTimeout(() => setMessage(null), 3000);
  }

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      const { data } = await supabase
        .from("hai_monthly_indicators")
        .select("*")
        .eq("category", category)
        .gte("month", `${year}-01-01`)
        .lte("month", `${year}-12-01`);
      if (cancelled) return;
      const map = {};
      (data ?? []).forEach((r) => {
        map[r.month] = r.data || {};
      });
      setRowsByMonth(map);
      setLoading(false);
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [category, year]);

  useEffect(() => {
    if (src || !AUTO_CATEGORIES.has(category)) return;
    (async () => {
      const all = (table) => fetchAllRows((from, to) => supabase.from(table).select("*").eq("deleted", false).range(from, to));
      const [icu, ssi, hh, cb] = await Promise.all([all("hai_icu_surveillance"), all("hai_ssi_surveillance"), all("hh_observations"), all("hai_care_bundle_forms")]);
      setSrc({ icu: icu.data ?? [], ssi: ssi.data ?? [], hh: hh.data ?? [], cb: cb.data ?? [] });
    })();
  }, [category, src]);
  const types = { adult: config?.hai_icu_types_adult ?? [], ped: config?.hai_icu_types_pediatric ?? [] };

  function fieldValue(data, key) {
    return data?.[key] ?? "";
  }

  function updateLocal(month, key, value) {
    setRowsByMonth((prev) => ({ ...prev, [month]: { ...prev[month], [key]: value } }));
  }

  async function saveMonth(month) {
    const data = rowsByMonth[month] || {};
    const { error } = await supabase
      .from("hai_monthly_indicators")
      .upsert({ category, month, data, updated_by: session?.username, updated_at: new Date().toISOString() }, { onConflict: "category,month" });
    if (error) flash({ type: "error", text: "Could not save: " + error.message });
  }

  const monthRows = useMemo(
    () =>
      MONTH_LABELS.map((label, i) => {
        const month = monthStr(year, i);
        const manual = rowsByMonth[month] || {};
        const auto = autoValues(category, month.slice(0, 7), src, types) || {};
        const data = { ...manual };
        const autoKeys = new Set();
        for (const [k, v] of Object.entries(auto)) {
          if (isBlank(manual[k])) {
            data[k] = v;
            autoKeys.add(k);
          }
        }
        return { label, month, data, manual, auto, autoKeys };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rowsByMonth, year, category, src, types.adult.join(), types.ped.join()]
  );

  function exportRows() {
    const headers = ["Month", ...activeCategory.fields.map((f) => t(f.label))];
    const rows = monthRows.map((r) => [
      `${t(r.label)} ${year}`,
      ...activeCategory.fields.map((f) => (f.type === "computed" ? f.format(f.compute(r.data)) : fieldValue(r.data, f.key))),
    ]);
    return { headers, rows };
  }

  function handleExportExcel() {
    const { headers, rows } = exportRows();
    downloadExcel(`${activeCategory.key}-${year}`, [{ name: activeCategory.label.slice(0, 28), headers, rows }]);
  }
  function handleExportPdf() {
    const { headers, rows } = exportRows();
    downloadPdf(`${activeCategory.key}-${year}`, `${t(activeCategory.label)} — ${year}`, [{ title: null, headers, rows }]);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <select className="input-cell w-auto" value={category} onChange={(e) => setCategory(e.target.value)}>
            {CATEGORIES.map((c) => (
              <option key={c.key} value={c.key}>
                {t(c.label)}
              </option>
            ))}
          </select>
          <select className="input-cell w-auto" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {YEAR_OPTIONS.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
          {activeCategory.benchmark && <span className="text-xs font-medium text-slate-500">{t("Benchmark")}: {activeCategory.benchmark}</span>}
        </div>
        <div className="flex items-center gap-2">
          <button onClick={handleExportExcel} className="flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50">
            <FileSpreadsheet className="h-3.5 w-3.5" />
            {t("Excel")}
          </button>
          <button onClick={handleExportPdf} className="flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50">
            <FileText className="h-3.5 w-3.5" />
            {t("PDF")}
          </button>
        </div>
      </div>

      {AUTO_CATEGORIES.has(category) && (
        <p className="flex items-center gap-2 text-xs text-slate-500">
          <span className="inline-block h-3 w-6 rounded bg-teal-50 ring-1 ring-teal-200" />
          {t("Shaded boxes = filled automatically from the surveillance records. A number you type always wins; clear it to go back to the automatic one.")}
        </p>
      )}

      {message && <p className={`rounded-lg px-3 py-2 text-sm ${message.type === "error" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>{message.text}</p>}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[60rem] text-xs">
          <thead>
            <tr className="bg-slate-50 text-slate-600">
              <th className="sticky left-0 z-10 border-b border-r border-slate-200 bg-slate-50 px-2 py-1.5 text-start font-medium">{t("Month")}</th>
              {activeCategory.fields.map((f) => (
                <th key={f.key} className="border-b border-slate-200 px-2 py-1.5 text-center font-medium whitespace-nowrap">
                  {t(f.label)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={activeCategory.fields.length + 1} className="px-3 py-4 text-center text-slate-400">
                  {t("Loading...")}
                </td>
              </tr>
            ) : (
              monthRows.map((r) => (
                <tr key={r.month} className="border-t border-slate-100">
                  <td className="sticky left-0 z-10 border-r border-slate-100 bg-white px-2 py-1 font-medium text-slate-700">{t(r.label)}</td>
                  {activeCategory.fields.map((f) => (
                    <td key={f.key} className="border-r border-slate-50 px-1.5 py-1 text-center">
                      {f.type === "computed" ? (
                        <span className="text-slate-500">{f.format(f.compute(r.data))}</span>
                      ) : (
                        <input
                          type="number"
                          className={`input-cell w-20 text-center ${r.autoKeys.has(f.key) ? "bg-teal-50 font-semibold text-teal-800" : ""}`}
                          title={r.autoKeys.has(f.key) ? t("Filled automatically from the surveillance records — type a number to override") : !isBlank(r.auto[f.key]) && String(r.auto[f.key]) !== String(r.manual[f.key]) ? `${t("Surveillance shows")} ${r.auto[f.key]}` : undefined}
                          disabled={!isAdmin}
                          value={fieldValue(r.data, f.key)}
                          onChange={(e) => updateLocal(r.month, f.key, e.target.value)}
                          onBlur={() => saveMonth(r.month)}
                        />
                      )}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
