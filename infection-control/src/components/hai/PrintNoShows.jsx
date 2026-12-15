import { useMemo, useState } from "react";
import { Printer } from "lucide-react";
import PrintPortal from "../PrintPortal";
import DateInput from "../DateInput.jsx";
import { useLanguage } from "../../lib/i18n.jsx";
import { fmtDate } from "../../lib/dates";
import { FOLLOW_UP_LABELS, followUpStatus, todayIso, addDays } from "../../pages/hai/ssiFollowUp";

// Prints the patients who did not come to a follow-up visit: a visit that was
// due on a day in the period the user picks and is still not done. One line
// per patient with the visits missed and the case's notes, oldest missed
// visit first.
export default function PrintNoShows({ cases, doctor = "", sameDoctor = () => true, showMobile = false }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(addDays(todayIso(), -30));
  const [to, setTo] = useState(todayIso());
  const [printing, setPrinting] = useState(false);
  // Which visit to list: 0 = 1st (default), 1 = 2nd, 2 = 3rd, "all".
  const [visit, setVisit] = useState("0");

  const rows = useMemo(() => {
    if (!open && !printing) return [];
    const today = todayIso();
    const out = [];
    for (const c of cases) {
      if (c.deleted || !c.date_of_procedure || !sameDoctor(c)) continue;
      const missed = (visit === "all" ? [0, 1, 2] : [Number(visit)]).map((i) => ({ i, s: followUpStatus(c, i, today) })).filter((v) => v.s.key === "overdue" && v.s.due >= from && v.s.due <= to);
      if (missed.length) out.push({ c, missed });
    }
    // Oldest missed visit first, then by file no.
    return out.sort((a, b) => a.missed[0].s.due.localeCompare(b.missed[0].s.due) || String(a.c.mrn || "").localeCompare(String(b.c.mrn || ""), undefined, { numeric: true }));
  }, [cases, from, to, visit, open, printing, sameDoctor]);

  function go() {
    setPrinting(true);
    setTimeout(() => {
      window.print();
      setPrinting(false);
    }, 300);
  }

  return (
    <div className="relative">
      <button onClick={() => setOpen((v) => !v)} className="flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50">
        <Printer className="h-3.5 w-3.5" />
        {t("Print no-shows")}
      </button>
      {open && (
        <div className="absolute end-0 z-30 mt-1 w-72 rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
          <p className="mb-2 text-xs font-semibold text-slate-700">{t("Patients who did not come — visit due date from / to")}</p>
          <select className="input mb-2 w-full text-xs" value={visit} onChange={(e) => setVisit(e.target.value)}>
            <option value="0">{t("1st Follow Up")}</option>
            <option value="1">{t("2nd Follow Up")}</option>
            <option value="2">{t("3rd Follow Up")}</option>
            <option value="all">{t("All visits")}</option>
          </select>
          <div className="flex gap-2">
            <DateBox value={from} onChange={setFrom} />
            <DateBox value={to} onChange={setTo} />
          </div>
          <p className="mt-2 text-xs text-slate-500">
            {rows.length} {t("patients")}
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
            <h1 className="text-lg font-bold">OB/GYN follow-up — patients who did not come ({visit === "all" ? "all visits" : FOLLOW_UP_LABELS[Number(visit)]})</h1>
            <p className="text-xs">
              Visit due {fmtDate(from)} – {fmtDate(to)}
              {doctor ? ` · ${doctor}` : ""} · {rows.length} patients · printed {fmtDate(todayIso())}
            </p>
            <table className="mt-3 w-full border-collapse text-[12px]">
              <thead>
                <tr>
                  {["#", "File No", "Name", ...(showMobile ? ["Mobile"] : []), "Doctor", "Date of surgery", "Missed visit (due date)", "Notes"].map((h) => (
                    <th key={h} className="border border-black px-1.5 py-1 text-start">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(({ c, missed }, n) => (
                  <tr key={c.id}>
                    <td className="border border-black px-1.5 py-1">{n + 1}</td>
                    <td className="border border-black px-1.5 py-1 font-semibold">{c.mrn || "—"}</td>
                    <td className="border border-black px-1.5 py-1">{c.patient_name}</td>
                    {showMobile && <td className="border border-black px-1.5 py-1">{c.mobile || ""}</td>}
                    <td className="border border-black px-1.5 py-1">{c.treating_doctor || ""}</td>
                    <td className="border border-black px-1.5 py-1">{fmtDate(c.date_of_procedure)}</td>
                    <td className="border border-black px-1.5 py-1">{missed.map((m) => `${FOLLOW_UP_LABELS[m.i]} (${fmtDate(m.s.due)})`).join(", ")}</td>
                    <td className="border border-black px-1.5 py-1">{c.comments || ""}</td>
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

function DateBox({ value, onChange }) {
  return <DateInput className="input w-full text-xs" value={value} max={todayIso()} onChange={(e) => onChange(e.target.value)} />;
}
