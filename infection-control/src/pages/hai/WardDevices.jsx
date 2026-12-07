import { useEffect, useMemo, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { supabase } from "../../lib/supabaseClient";
import { useAuth } from "../../lib/auth.jsx";
import { useLanguage } from "../../lib/i18n.jsx";
import { fetchAllRows } from "../../lib/fetchAll";
import { fmtDate } from "../../lib/dates";
import DateInput from "../../components/DateInput.jsx";

// Patients moved from the ICU to a ward with a device still in: the ward
// enters the removal date, so the device days keep counting until then.
const WARDS = [
  ["MW", "Male Ward"],
  ["FW", "Female Ward"],
];
const COLS =
  "id,patient_name,mrn,icu_type,unit_admission_date,date_of_discharge,current_status,transferred_to,urinary_catheter_insertion,urinary_catheter_removed,central_line_insertion,central_line_removed,ventilator_insertion,ventilator_removed,deleted";
const DEVICES = [
  ["urinary_catheter", "Urinary catheter"],
  ["central_line", "Central line"],
  ["ventilator", "Ventilator"],
];
const DAY = 86400000;
const daysBetween = (a, b) => Math.max(1, Math.round((Date.parse(b) - Date.parse(a)) / DAY));

export const wardOf = (session) => {
  const d = String(session?.department || "").trim().toUpperCase();
  return WARDS.some(([k]) => k === d) ? d : null;
};

export default function WardDevices() {
  const { session, isAdmin } = useAuth();
  const { t } = useLanguage();
  const myWard = wardOf(session);
  const [ward, setWard] = useState(myWard || "MW");
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showDone, setShowDone] = useState(false);
  const [message, setMessage] = useState(null);

  async function load() {
    setLoading(true);
    const { data } = await fetchAllRows((from, to) =>
      supabase.from("hai_icu_surveillance").select(COLS).eq("transferred_to", ward).eq("deleted", false).order("date_of_discharge", { ascending: false }).range(from, to)
    );
    setRows((data ?? []).filter((p) => DEVICES.some(([k]) => p[`${k}_insertion`])));
    setLoading(false);
  }
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ward]);

  const open = (p) => DEVICES.some(([k]) => p[`${k}_insertion`] && !p[`${k}_removed`]);
  const list = useMemo(() => rows.filter((p) => showDone || open(p)), [rows, showDone]);
  const openCount = rows.filter(open).length;

  async function setRemoved(p, key, value) {
    const col = `${key}_removed`;
    if (value && p[`${key}_insertion`] && value < p[`${key}_insertion`]) {
      setMessage({ type: "error", text: t("The removal date can't be before the insertion date.") });
      return;
    }
    setRows((prev) => prev.map((x) => (x.id === p.id ? { ...x, [col]: value || null } : x)));
    const { error } = await supabase.from("hai_icu_surveillance").update({ [col]: value || null }).eq("id", p.id).eq("transferred_to", ward);
    setMessage(error ? { type: "error", text: t("Could not save: ") + error.message } : { type: "success", text: t("Saved") });
    setTimeout(() => setMessage(null), 2500);
    if (error) load();
  }

  if (!isAdmin && !myWard) return <p className="p-8 text-center text-sm text-slate-500">{t("This page is for the Male and Female Ward accounts.")}</p>;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-bold text-slate-800">{t("ICU devices — ward follow-up")}</h1>
        <p className="text-sm text-slate-500">
          {t("Patients transferred from the ICU to this ward with a device still in. Enter the date the device was removed — the device days keep counting until then.")}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {isAdmin ? (
          <div className="flex rounded-lg border border-slate-200 p-0.5 text-xs">
            {WARDS.map(([k, l]) => (
              <button key={k} onClick={() => setWard(k)} className={`rounded-md px-3 py-1 font-medium ${ward === k ? "bg-teal-600 text-white" : "text-slate-500"}`}>
                {t(l)}
              </button>
            ))}
          </div>
        ) : (
          <span className="rounded-lg bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">{t(WARDS.find(([k]) => k === ward)?.[1])}</span>
        )}
        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${openCount ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>
          {openCount} {t("patients with a device still in")}
        </span>
        <label className="ms-auto flex items-center gap-1.5 text-xs text-slate-600">
          <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
          {t("Show finished too")}
        </label>
      </div>

      {message && <p className={`rounded-lg px-3 py-2 text-sm ${message.type === "error" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>{message.text}</p>}

      <div className="flex flex-col gap-3">
        {loading && <p className="p-6 text-center text-sm text-slate-400">{t("Loading...")}</p>}
        {!loading && list.length === 0 && (
          <p className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400">{t("No patients with a device to follow up.")}</p>
        )}
        {list.map((p) => (
          <div key={p.id} className={`rounded-2xl border bg-white p-4 shadow-sm ${open(p) ? "border-amber-200" : "border-slate-200"}`}>
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <span className="text-sm font-semibold text-slate-800">{p.patient_name}</span>
              <span className="text-xs text-slate-500">
                {t("MRN")}: <b>{p.mrn}</b>
              </span>
              <span className="text-xs text-slate-500">
                {t("Transferred from ICU on")} <b>{fmtDate(p.date_of_discharge)}</b>
              </span>
              {!open(p) && (
                <span className="flex items-center gap-1 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {t("All devices removed")}
                </span>
              )}
            </div>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {DEVICES.filter(([k]) => p[`${k}_insertion`]).map(([k, l]) => {
                const ins = p[`${k}_insertion`];
                const rem = p[`${k}_removed`];
                const today = new Date().toISOString().slice(0, 10);
                return (
                  <div key={k} className={`rounded-xl border p-3 ${rem ? "border-slate-200 bg-slate-50" : "border-amber-200 bg-amber-50/60"}`}>
                    <p className="text-xs font-semibold text-slate-700">{t(l)}</p>
                    <p className="text-[11px] text-slate-500">
                      {t("Inserted")}: {fmtDate(ins)} · {rem ? `${daysBetween(ins, rem)} ${t("days")}` : `${daysBetween(ins, today)} ${t("days so far")}`}
                    </p>
                    <label className="mt-2 flex flex-col gap-1 text-[11px] font-medium text-slate-600">
                      {t("Removal date")}
                      <DateInput className="input" value={rem || ""} onChange={(e) => setRemoved(p, k, e.target.value)} />
                    </label>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
