import { useMemo, useState } from "react";
import { Printer } from "lucide-react";
import PrintPortal from "../PrintPortal";
import DateInput from "../DateInput.jsx";
import { useLanguage } from "../../lib/i18n.jsx";
import { fmtDate } from "../../lib/dates";

const todayStr = () => new Date().toISOString().slice(0, 10);
const monthStart = () => todayStr().slice(0, 8) + "01";

// Prints the employees who had a PPD test (1st or 2nd reading date) in a
// period the user picks, oldest first.
export default function PrintPpdPeriod({ employees, statuses }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(todayStr());
  const [printing, setPrinting] = useState(false);

  const rows = useMemo(() => {
    if (!open && !printing) return [];
    const byId = new Map(employees.map((e) => [e.id, e]));
    const out = [];
    for (const s of statuses) {
      const e = byId.get(s.employee_id);
      if (!e) continue;
      const dates = [s.ppd_test_date, s.ppd_2nd_test_date].filter((d) => d && d >= from && d <= to);
      if (!dates.length) continue;
      out.push({ e, s, first: dates.sort()[0] });
    }
    return out.sort((a, b) => a.first.localeCompare(b.first) || String(a.e.name).localeCompare(String(b.e.name)));
  }, [employees, statuses, from, to, open, printing]);

  function go() {
    setPrinting(true);
    setTimeout(() => {
      window.print();
      setPrinting(false);
    }, 300);
  }

  const result = (r) => (r === "positive" ? "Positive" : r === "negative" ? "Negative" : r || "");

  return (
    <div className="relative">
      <button onClick={() => setOpen((v) => !v)} className="flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50">
        <Printer className="h-3.5 w-3.5" />
        {t("Print PPD done")}
      </button>
      {open && (
        <div className="absolute end-0 z-30 mt-1 w-72 rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
          <p className="mb-2 text-xs font-semibold text-slate-700">{t("Employees who had a PPD test — date from / to")}</p>
          <div className="flex gap-2">
            <DateInput className="input w-full text-xs" value={from} max={todayStr()} onChange={(e) => setFrom(e.target.value)} />
            <DateInput className="input w-full text-xs" value={to} max={todayStr()} onChange={(e) => setTo(e.target.value)} />
          </div>
          <p className="mt-2 text-xs text-slate-500">
            {rows.length} {t("employees")}
          </p>
          <div className="mt-2 flex gap-2">
            <button disabled={!rows.length} onClick={go} className="flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">
              <Printer className="h-3.5 w-3.5" /> {t("Print")}
            </button>
            <button onClick={() => setOpen(false)} className="rounded-lg px-3 py-1.5 text-xs text-slate-500">
              {t("Close")}
            </button>
          </div>
        </div>
      )}
      {printing && (
        <PrintPortal>
          <div className="p-6 text-black" dir="ltr">
            <h1 className="text-lg font-bold">Employee Health — PPD tests done</h1>
            <p className="text-xs">
              {fmtDate(from)} – {fmtDate(to)} · {rows.length} employees · printed {fmtDate(todayStr())}
            </p>
            <table className="mt-3 w-full border-collapse text-[12px]">
              <thead>
                <tr>
                  {["#", "Emp No", "Name", "Department", "Job title", "PPD date", "2nd reading", "Result", "Batch No"].map((h) => (
                    <th key={h} className="border border-black px-1.5 py-1 text-start">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(({ e, s }, n) => (
                  <tr key={e.id}>
                    <td className="border border-black px-1.5 py-1">{n + 1}</td>
                    <td className="border border-black px-1.5 py-1">{e.employee_no || ""}</td>
                    <td className="border border-black px-1.5 py-1 font-semibold">{e.name}</td>
                    <td className="border border-black px-1.5 py-1">{e.department || ""}</td>
                    <td className="border border-black px-1.5 py-1">{e.job_title || ""}</td>
                    <td className="border border-black px-1.5 py-1">{fmtDate(s.ppd_test_date)}</td>
                    <td className="border border-black px-1.5 py-1">{fmtDate(s.ppd_2nd_test_date)}</td>
                    <td className="border border-black px-1.5 py-1">{result(s.ppd_result)}</td>
                    <td className="border border-black px-1.5 py-1">{s.ppd_batch_no || ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </PrintPortal>
      )}
    </div>
  );
}
