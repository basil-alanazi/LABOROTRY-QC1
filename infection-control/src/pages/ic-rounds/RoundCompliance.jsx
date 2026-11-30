import { useMemo, useState } from "react";
import { FileSpreadsheet } from "lucide-react";
import { useLanguage } from "../../lib/i18n.jsx";
import { downloadExcel } from "../../lib/exportExcel";
import { fmtDate } from "../../lib/dates";
import { CHECKLIST_BY_KEY, complianceColor } from "./checklists/index.js";

const thisMonth = () => new Date().toISOString().slice(0, 7);
const pct = (met, notMet) => (met + notMet ? Math.round((met / (met + notMet)) * 1000) / 10 : null);

// Compliance per department for a period: met / (met + not met) over all its
// rounds' items, switched-off items left out.
export default function RoundCompliance({ rounds }) {
  const { t, lang } = useLanguage();
  const [from, setFrom] = useState(thisMonth());
  const [to, setTo] = useState(thisMonth());

  const inRange = useMemo(() => rounds.filter((r) => r.date.slice(0, 7) >= from && r.date.slice(0, 7) <= to), [rounds, from, to]);

  const rows = useMemo(() => {
    const by = new Map();
    for (const r of inRange) {
      const d = by.get(r.department) || { department: r.department, template: r.template, rounds: 0, met: 0, notMet: 0, na: 0, last: null };
      d.rounds++;
      d.met += r.met || 0;
      d.notMet += r.not_met || 0;
      d.na += r.na || 0;
      if (!d.last || r.date > d.last.date) d.last = r;
      by.set(r.department, d);
    }
    return [...by.values()].map((d) => ({ ...d, compliance: pct(d.met, d.notMet) })).sort((a, b) => (a.compliance ?? 101) - (b.compliance ?? 101));
  }, [inRange]);

  const total = rows.reduce((a, d) => ({ met: a.met + d.met, notMet: a.notMet + d.notMet }), { met: 0, notMet: 0 });
  const overall = pct(total.met, total.notMet);

  // Items failed most often in the period.
  const topFailed = useMemo(() => {
    const m = new Map();
    for (const r of inRange) {
      for (const i of r.items ?? []) {
        if (i.status !== "not_met") continue;
        const key = i.id;
        const tpl = CHECKLIST_BY_KEY[r.template];
        const it = tpl?.sections.flatMap((s) => s.items).find((x) => x.id === i.id);
        const e = m.get(key) || { text: it ? (lang === "ar" ? it.ar : it.en) : i.en, dept: tpl ? (lang === "ar" ? tpl.ar : tpl.en) : r.department, n: 0 };
        e.n++;
        m.set(key, e);
      }
    }
    return [...m.values()].sort((a, b) => b.n - a.n).slice(0, 10);
  }, [inRange, lang]);

  function exportExcel() {
    downloadExcel(`ic-rounds-compliance-${from}_${to}`, [
      {
        name: "Compliance",
        headers: ["Department", "Rounds", "Met", "Not met", "Switched off", "Compliance %", "Last round", "Last round %"],
        rows: rows.map((d) => [d.department, d.rounds, d.met, d.notMet, d.na, d.compliance ?? "", d.last?.date || "", d.last?.compliance ?? ""]),
      },
    ]);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
          {t("From month")}
          <input type="month" className="input w-40" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
          {t("To month")}
          <input type="month" className="input w-40" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <div className={`rounded-xl px-4 py-2 text-sm font-bold ${complianceColor(overall)}`}>
          {t("Overall compliance")}: {overall == null ? "—" : `${overall}%`} · {inRange.length} {t("rounds")}
        </div>
        <button
          onClick={exportExcel}
          disabled={!rows.length}
          className="ms-auto flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-40"
        >
          <FileSpreadsheet className="h-3.5 w-3.5" />
          {t("Export Excel")}
        </button>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr>
              <th className="px-3 py-2 text-start font-medium">{t("Department")}</th>
              <th className="px-3 py-2 text-start font-medium">{t("Rounds")}</th>
              <th className="px-3 py-2 text-start font-medium">✔ / ✘ / {t("Off")}</th>
              <th className="w-1/3 px-3 py-2 text-start font-medium">{t("Compliance")}</th>
              <th className="px-3 py-2 text-start font-medium">{t("Last round")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => (
              <tr key={d.department} className="border-t border-slate-100">
                <td className="px-3 py-2 font-medium text-slate-700">{d.department}</td>
                <td className="px-3 py-2">{d.rounds}</td>
                <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500">
                  {d.met} / {d.notMet} / {d.na}
                </td>
                <td className="px-3 py-2">
                  <div className="flex items-center gap-2">
                    <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={`h-full rounded-full ${d.compliance >= 90 ? "bg-emerald-500" : d.compliance >= 75 ? "bg-amber-500" : "bg-red-500"}`}
                        style={{ width: `${d.compliance ?? 0}%` }}
                      />
                    </div>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${complianceColor(d.compliance)}`}>{d.compliance == null ? "—" : `${d.compliance}%`}</span>
                  </div>
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500">
                  {fmtDate(d.last.date)} · {d.last.compliance == null ? "—" : `${d.last.compliance}%`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p className="p-6 text-center text-sm text-slate-400">{t("No checklist rounds in this period")}</p>}
      </div>

      {topFailed.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h3 className="mb-2 text-sm font-semibold text-slate-700">{t("Most frequent NOT MET items")}</h3>
          <ol className="flex flex-col gap-1 text-sm">
            {topFailed.map((f, i) => (
              <li key={i} className="flex gap-2">
                <span className="w-8 shrink-0 rounded bg-red-50 text-center text-xs font-bold leading-5 text-red-700">{f.n}×</span>
                <span className="text-slate-700">
                  {f.text} <span className="text-xs text-slate-400">— {f.dept}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
