import { useMemo, useState } from "react";
import { AlertTriangle, CalendarDays, ChevronDown, ChevronRight, FileSpreadsheet, MessageCircle } from "lucide-react";
import { useLanguage } from "../../lib/i18n.jsx";
import { fmtDate } from "../../lib/dates";
import { downloadExcel } from "../../lib/exportExcel";
import { MONTH_NAMES, procedureGroup } from "../../pages/hai/haiStats.js";
import { followUpStatus, possibleSsi, whatsappLink, WHATSAPP_FROM } from "../../pages/hai/ssiFollowUp";

// Monthly SSI sheet for the IC team: every operation of the month (by date of
// surgery, whatever its status now), the SSI count and rate, per procedure,
// and how many of the three post-op follow-ups were done. Nothing to type.
export default function SsiMonthSheet({ cases }) {
  const { t } = useLanguage();
  const now = new Date();
  const [open, setOpen] = useState(true);
  const [mk, setMk] = useState(now.toISOString().slice(0, 7));
  const months = useMemo(() => Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)).toISOString().slice(0, 7)), []); // eslint-disable-line react-hooks/exhaustive-deps
  const label = (m) => `${t(MONTH_NAMES[Number(m.slice(5, 7)) - 1])} ${m.slice(0, 4)}`;

  const rows = useMemo(
    () =>
      cases
        .filter((c) => String(c.date_of_procedure || "").slice(0, 7) === mk)
        .map((c) => ({ c, proc: procedureGroup(c.surgical_procedure_type), fu: [0, 1, 2].map((i) => followUpStatus(c, i).key) }))
        .sort((a, b) => String(a.c.date_of_procedure).localeCompare(String(b.c.date_of_procedure))),
    [cases, mk]
  );
  const ssi = rows.filter((r) => r.c.ssi_detected).length;
  const rate = rows.length ? Math.round((ssi / rows.length) * 1000) / 10 : 0;
  const byProc = useMemo(() => {
    const m = new Map();
    for (const r of rows) {
      const e = m.get(r.proc) || { n: 0, ssi: 0 };
      e.n++;
      if (r.c.ssi_detected) e.ssi++;
      m.set(r.proc, e);
    }
    return [...m.entries()].sort((a, b) => b[1].n - a[1].n);
  }, [rows]);
  const fuDone = [0, 1, 2].map((i) => rows.filter((r) => r.fu[i] === "done").length);
  const fuOverdue = rows.reduce((n, r) => n + r.fu.filter((k) => k === "overdue").length, 0);

  function exportExcel() {
    downloadExcel(`SSI-${mk}`, [
      {
        name: `SSI ${mk}`,
        headers: ["Patient", "MRN", "Procedure", "Date of surgery", "Doctor", "SSI", "Type of SSI", "1st follow-up", "2nd follow-up", "3rd follow-up"],
        rows: [
          ...rows.map(({ c, proc, fu }) => [c.patient_name, c.mrn, proc, fmtDate(c.date_of_procedure), c.treating_doctor, c.ssi_detected ? "Yes" : "No", c.type_of_ssi, ...fu]),
          [],
          ["Total operations", rows.length],
          ["SSI", ssi],
          ["SSI rate %", rate],
        ],
      },
    ]);
  }

  const fuMark = { done: "✔", overdue: "✘", soon: "…", upcoming: "·", nodate: "" };
  const fuColor = { done: "text-emerald-700", overdue: "text-red-600 font-bold", soon: "text-amber-600", upcoming: "text-slate-400", nodate: "" };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <button onClick={() => setOpen((v) => !v)} className="flex items-center gap-2 text-sm font-semibold text-slate-700">
          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4 rtl:rotate-180" />}
          <CalendarDays className="h-4 w-4 text-slate-400" />
          {t("Monthly SSI sheet")}
        </button>
        <select className="input-cell w-auto" value={mk} onChange={(e) => setMk(e.target.value)}>
          {months.map((m) => (
            <option key={m} value={m}>
              {label(m)}
            </option>
          ))}
        </select>
        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
          {rows.length} {t("operations")}
        </span>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${ssi ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-800"}`}>
          SSI {ssi} · {rate}%
        </span>
        {byProc.map(([p, e]) => (
          <span key={p} className="text-xs text-slate-500">
            {p}: <b>{e.n}</b>
            {e.ssi ? <span className="text-red-600"> ({e.ssi} SSI)</span> : null}
          </span>
        ))}
        <button onClick={exportExcel} className="ms-auto flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50">
          <FileSpreadsheet className="h-3.5 w-3.5" />
          Excel
        </button>
      </div>
      {open && (
        <div className="overflow-x-auto border-t border-slate-100">
          <p className="px-4 pt-2 text-[11px] text-slate-500">
            {t("Follow-ups done")}: 1st {fuDone[0]}/{rows.length} · 2nd {fuDone[1]}/{rows.length} · 3rd {fuDone[2]}/{rows.length}
            {fuOverdue > 0 && <span className="ms-2 font-semibold text-red-600">· {fuOverdue} {t("overdue")}</span>}
          </p>
          <table className="w-full min-w-[46rem] text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                {["#", "Patient Name", "MRN", "Procedure", "Date of surgery", "Doctor", "SSI", "1st", "2nd", "3rd", "WhatsApp"].map((h) => (
                  <th key={h} className="px-2 py-1.5 text-start font-medium">
                    {t(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ c, proc, fu }, i) => (
                <tr key={c.id} className={`border-t border-slate-100 ${c.ssi_detected ? "bg-red-50/60" : ""}`}>
                  <td className="px-2 py-1.5 text-slate-400">{i + 1}</td>
                  <td className="px-2 py-1.5">
                    {c.patient_name}
                    {possibleSsi(c).length > 0 && !c.ssi_detected && (
                      <span className="ms-1 inline-flex items-center gap-0.5 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">
                        <AlertTriangle className="h-3 w-3" />
                        {t("Possible SSI")}
                      </span>
                    )}
                  </td>
                  <td className="px-2 py-1.5">{c.mrn}</td>
                  <td className="px-2 py-1.5">{proc}</td>
                  <td className="px-2 py-1.5">{fmtDate(c.date_of_procedure)}</td>
                  <td className="px-2 py-1.5">{c.treating_doctor}</td>
                  <td className="px-2 py-1.5 font-semibold">{c.ssi_detected ? <span className="text-red-600">{t("Yes")} {c.type_of_ssi ? `(${c.type_of_ssi})` : ""}</span> : <span className="text-slate-400">{t("No")}</span>}</td>
                  {fu.map((k, j) => (
                    <td key={j} className={`px-2 py-1.5 text-center ${fuColor[k]}`}>
                      {fuMark[k]}
                    </td>
                  ))}
                  <td className="px-2 py-1.5">
                    {c.date_of_procedure >= WHATSAPP_FROM && whatsappLink(c.mobile) ? (
                      <a href={whatsappLink(c.mobile)} target="_blank" rel="noreferrer" className="inline-flex rounded-md bg-emerald-600 p-1 text-white hover:bg-emerald-700" title="WhatsApp">
                        <MessageCircle className="h-3.5 w-3.5" />
                      </a>
                    ) : null}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={11} className="px-2 py-4 text-center text-slate-400">
                    {t("No operations in this month.")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <p className="px-4 py-2 text-[11px] text-slate-400">{t("Operations are counted in the month of the surgery, whatever their status now. ✔ done · ✘ overdue · … due soon · · not due yet. SSI rate = SSI ÷ operations × 100.")}</p>
        </div>
      )}
    </div>
  );
}
