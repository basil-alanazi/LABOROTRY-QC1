import { useMemo, useState } from "react";
import { CalendarDays, ChevronDown, ChevronRight, FileSpreadsheet } from "lucide-react";
import { useLanguage } from "../../lib/i18n.jsx";
import { fmtDate } from "../../lib/dates";
import { downloadExcel } from "../../lib/exportExcel";
import { MONTH_NAMES, patientMonth } from "../../pages/hai/haiStats.js";

// Monthly ICU/NICU sheet: every patient who was in the unit during the month
// — including those admitted last month and still in (or with a device still
// in) — with their patient days and device days for that month worked out
// from the dates. Nothing to type: it follows the surveillance records.
export default function IcuMonthSheet({ patients, unitLabel }) {
  const { t } = useLanguage();
  const now = new Date();
  const [open, setOpen] = useState(true);
  const [mk, setMk] = useState(now.toISOString().slice(0, 7));
  const months = useMemo(() => {
    const out = [];
    for (let i = 0; i < 12; i++) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      out.push(d.toISOString().slice(0, 7));
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const label = (m) => `${t(MONTH_NAMES[Number(m.slice(5, 7)) - 1])} ${m.slice(0, 4)}`;

  const rows = useMemo(
    () =>
      patients
        .map((p) => ({ p, d: patientMonth(p, mk) }))
        .filter((r) => r.d.present)
        .sort((a, b) => String(a.p.unit_admission_date || "").localeCompare(String(b.p.unit_admission_date || ""))),
    [patients, mk]
  );
  const tot = rows.reduce(
    (s, r) => ({ pd: s.pd + r.d.patientDays, uc: s.uc + r.d.CAUTI, cl: s.cl + r.d.CLABSI, v: s.v + r.d.VAE, carried: s.carried + (r.d.fromBefore ? 1 : 0) }),
    { pd: 0, uc: 0, cl: 0, v: 0, carried: 0 }
  );

  function exportExcel() {
    downloadExcel(`${unitLabel}-device-days-${mk}`, [
      {
        name: `${unitLabel} ${mk}`,
        headers: ["Patient", "MRN", "Unit admission", "Discharge", "From previous month", "Patient days", "Urinary catheter days", "Central line days", "Ventilator days"],
        rows: [
          ...rows.map(({ p, d }) => [p.patient_name, p.mrn, fmtDate(p.unit_admission_date), p.date_of_discharge ? fmtDate(p.date_of_discharge) : "Still in", d.fromBefore ? "Yes" : "", d.patientDays, d.CAUTI, d.CLABSI, d.VAE]),
          ["Total", "", "", "", tot.carried, tot.pd, tot.uc, tot.cl, tot.v],
        ],
      },
    ]);
  }

  const cell = (n) => (n ? <b className="text-slate-800">{n}</b> : <span className="text-slate-300">0</span>);
  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <button onClick={() => setOpen((v) => !v)} className="flex items-center gap-2 text-sm font-semibold text-slate-700">
          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4 rtl:rotate-180" />}
          <CalendarDays className="h-4 w-4 text-slate-400" />
          {t("Monthly days sheet")} — {unitLabel}
        </button>
        <select className="input-cell w-auto" value={mk} onChange={(e) => setMk(e.target.value)}>
          {months.map((m) => (
            <option key={m} value={m}>
              {label(m)}
            </option>
          ))}
        </select>
        <span className="text-xs text-slate-500">
          {rows.length} {t("patients")} · {tot.carried} {t("carried over from the previous month")}
        </span>
        <button onClick={exportExcel} className="ms-auto flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50">
          <FileSpreadsheet className="h-3.5 w-3.5" />
          Excel
        </button>
      </div>
      {open && (
        <div className="overflow-x-auto border-t border-slate-100">
          <table className="w-full min-w-[46rem] text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                {["Patient Name", "MRN", "Unit admission", "Discharge", "Patient days", "Urinary catheter days", "Central line days", "Ventilator days"].map((h) => (
                  <th key={h} className="px-2 py-1.5 text-start font-medium">
                    {t(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ p, d }) => (
                <tr key={p.id} className={`border-t border-slate-100 ${d.fromBefore ? "bg-amber-50/50" : ""}`}>
                  <td className="px-2 py-1.5">
                    {p.patient_name}
                    {d.fromBefore && <span className="ms-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">{t("from last month")}</span>}
                  </td>
                  <td className="px-2 py-1.5">{p.mrn}</td>
                  <td className="px-2 py-1.5">{fmtDate(p.unit_admission_date)}</td>
                  <td className="px-2 py-1.5">{p.date_of_discharge ? fmtDate(p.date_of_discharge) : <span className="font-semibold text-teal-700">{t("Still in")}</span>}</td>
                  <td className="px-2 py-1.5 text-center">{cell(d.patientDays)}</td>
                  <td className="px-2 py-1.5 text-center">{cell(d.CAUTI)}</td>
                  <td className="px-2 py-1.5 text-center">{cell(d.CLABSI)}</td>
                  <td className="px-2 py-1.5 text-center">{cell(d.VAE)}</td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-2 py-4 text-center text-slate-400">
                    {t("No patients in this month.")}
                  </td>
                </tr>
              )}
            </tbody>
            {rows.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-slate-700">
                  <td className="px-2 py-1.5" colSpan={4}>
                    {t("Total")}
                  </td>
                  <td className="px-2 py-1.5 text-center">{tot.pd}</td>
                  <td className="px-2 py-1.5 text-center">{tot.uc}</td>
                  <td className="px-2 py-1.5 text-center">{tot.cl}</td>
                  <td className="px-2 py-1.5 text-center">{tot.v}</td>
                </tr>
              </tfoot>
            )}
          </table>
          <p className="px-4 py-2 text-[11px] text-slate-400">
            {t("Days are counted from the dates: the start day counts, the end day doesn't. A device with no removal date stops when the patient leaves the unit; a patient still in counts up to today.")}
          </p>
        </div>
      )}
    </div>
  );
}
