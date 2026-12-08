import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Plus, Trash2 } from "lucide-react";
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
const COLS = "id,patient_name,mrn,icu_type,unit_admission_date,date_of_discharge,current_status,transferred_to,urinary_catheter_insertion,urinary_catheter_removed,deleted";
// Only the urinary catheter is followed up on the ward.
const DEVICES = [["urinary_catheter", "Urinary catheter"]];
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
        <h1 className="text-xl font-bold text-slate-800">{t("Ward devices")}</h1>
        <p className="text-sm text-slate-500">
          {t("Register a device put in on this ward (urinary catheter, central line or other), and enter the removal date when it comes out. Below: ICU patients transferred here with a urinary catheter still in.")}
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
          {openCount} {t("patients with a catheter still in")}
        </span>
        <label className="ms-auto flex items-center gap-1.5 text-xs text-slate-600">
          <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
          {t("Show finished too")}
        </label>
      </div>

      {message && <p className={`rounded-lg px-3 py-2 text-sm ${message.type === "error" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>{message.text}</p>}

      <OwnWardDevices ward={ward} />

      <h2 className="mt-2 text-sm font-semibold text-slate-700">{t("Patients transferred from the ICU")}</h2>
      <div className="flex flex-col gap-3">
        {loading && <p className="p-6 text-center text-sm text-slate-400">{t("Loading...")}</p>}
        {!loading && list.length === 0 && (
          <p className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400">{t("No patients with a catheter to follow up.")}</p>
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
                  {t("Catheter removed")}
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

const WARD_DEVICE_TYPES = [
  ["urinary_catheter", "Urinary catheter"],
  ["central_line", "Central line"],
  ["ventilator", "Ventilator"],
  ["other", "Other"],
];
const deviceName = (d, t) => (d.device === "other" ? d.device_other || t("Other") : t(WARD_DEVICE_TYPES.find(([k]) => k === d.device)?.[1] || d.device));
const BLANK = { patient_name: "", mrn: "", age: "", gender: "", admission_date: "", device: "urinary_catheter", device_other: "", insertion_date: "", inserted_by: "", notes: "" };

// Devices put in on the ward itself: the ward registers the patient and the
// device, then enters the removal date.
function OwnWardDevices({ ward }) {
  const { session } = useAuth();
  const { t } = useLanguage();
  const [rows, setRows] = useState([]);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(BLANK);
  const [showDone, setShowDone] = useState(false);
  const [msg, setMsg] = useState(null);
  const today = new Date().toISOString().slice(0, 10);

  async function load() {
    const { data } = await supabase.from("hai_ward_devices").select("*").eq("ward", ward).eq("deleted", false).order("insertion_date", { ascending: false });
    setRows(data ?? []);
  }
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ward]);

  function flash(m) {
    setMsg(m);
    setTimeout(() => setMsg(null), 2500);
  }
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  async function add(e) {
    e.preventDefault();
    if (!form.patient_name.trim() || !form.insertion_date) return flash({ type: "error", text: t("Enter the patient name and the insertion date.") });
    if (form.device === "other" && !form.device_other.trim()) return flash({ type: "error", text: t("Write which device.") });
    const { error } = await supabase.from("hai_ward_devices").insert({ ...form, ward, admission_date: form.admission_date || null, done_by: session?.username || "" });
    if (error) return flash({ type: "error", text: t("Could not save: ") + error.message });
    setForm(BLANK);
    setAdding(false);
    flash({ type: "success", text: t("Saved") });
    load();
  }
  async function setRemoval(d, value) {
    if (value && value < d.insertion_date) return flash({ type: "error", text: t("The removal date can't be before the insertion date.") });
    setRows((prev) => prev.map((x) => (x.id === d.id ? { ...x, removal_date: value || null } : x)));
    const { error } = await supabase.from("hai_ward_devices").update({ removal_date: value || null, updated_by: session?.username, updated_at: new Date().toISOString() }).eq("id", d.id).eq("ward", ward);
    flash(error ? { type: "error", text: t("Could not save: ") + error.message } : { type: "success", text: t("Saved") });
  }
  async function remove(d) {
    if (!confirm(t("Delete this device record?"))) return;
    await supabase.from("hai_ward_devices").update({ deleted: true, deleted_by: session?.username, deleted_at: new Date().toISOString() }).eq("id", d.id).eq("ward", ward);
    load();
  }

  const list = rows.filter((d) => showDone || !d.removal_date);
  const openCount = rows.filter((d) => !d.removal_date).length;

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="me-auto text-sm font-semibold text-slate-700">{t("Devices put in on this ward")}</h2>
        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${openCount ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>
          {openCount} {t("devices still in")}
        </span>
        <label className="flex items-center gap-1.5 text-xs text-slate-600">
          <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
          {t("Show removed too")}
        </label>
        <button type="button" onClick={() => setAdding((v) => !v)} className="flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700">
          <Plus className="h-3.5 w-3.5" />
          {t("New patient device")}
        </button>
      </div>

      {msg && <p className={`rounded-lg px-3 py-2 text-sm ${msg.type === "error" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>{msg.text}</p>}

      {adding && (
        <form onSubmit={add} className="grid grid-cols-1 gap-2 rounded-xl border border-teal-200 bg-teal-50/40 p-3 sm:grid-cols-3">
          <Field label={t("Patient Name")} required>
            <input className="input" value={form.patient_name} onChange={(e) => set("patient_name", e.target.value)} />
          </Field>
          <Field label={t("MRN")}>
            <input className="input" value={form.mrn} onChange={(e) => set("mrn", e.target.value)} />
          </Field>
          <Field label={t("Age")}>
            <input className="input" value={form.age} onChange={(e) => set("age", e.target.value)} />
          </Field>
          <Field label={t("Device")} required>
            <select className="input" value={form.device} onChange={(e) => set("device", e.target.value)}>
              {WARD_DEVICE_TYPES.map(([k, l]) => (
                <option key={k} value={k}>
                  {t(l)}
                </option>
              ))}
            </select>
          </Field>
          {form.device === "other" && (
            <Field label={t("Which device")} required>
              <input className="input" value={form.device_other} onChange={(e) => set("device_other", e.target.value)} />
            </Field>
          )}
          <Field label={t("Insertion date")} required>
            <DateInput className="input" value={form.insertion_date} max={today} onChange={(e) => set("insertion_date", e.target.value)} />
          </Field>
          <Field label={t("Admission date")}>
            <DateInput className="input" value={form.admission_date} max={today} onChange={(e) => set("admission_date", e.target.value)} />
          </Field>
          <Field label={t("Inserted by")}>
            <input className="input" value={form.inserted_by} onChange={(e) => set("inserted_by", e.target.value)} />
          </Field>
          <Field label={t("Notes")}>
            <input className="input" value={form.notes} onChange={(e) => set("notes", e.target.value)} />
          </Field>
          <div className="flex items-end gap-2 sm:col-span-3">
            <button type="submit" className="rounded-lg bg-teal-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-teal-700">
              {t("Save")}
            </button>
            <button type="button" onClick={() => setAdding(false)} className="rounded-lg border border-slate-200 px-4 py-1.5 text-sm text-slate-600">
              {t("Cancel")}
            </button>
          </div>
        </form>
      )}

      {list.length === 0 ? (
        <p className="py-4 text-center text-sm text-slate-400">{t("No devices registered on this ward.")}</p>
      ) : (
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {list.map((d) => (
            <div key={d.id} className={`rounded-xl border p-3 ${d.removal_date ? "border-slate-200 bg-slate-50" : "border-amber-200 bg-amber-50/60"}`}>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="text-sm font-semibold text-slate-800">{d.patient_name}</span>
                {d.mrn && (
                  <span className="text-xs text-slate-500">
                    {t("MRN")}: <b>{d.mrn}</b>
                  </span>
                )}
                <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200">{deviceName(d, t)}</span>
                <button type="button" onClick={() => remove(d)} className="ms-auto text-slate-300 hover:text-red-500" title={t("Delete")}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                {t("Inserted")}: {fmtDate(d.insertion_date)} · {d.removal_date ? `${daysBetween(d.insertion_date, d.removal_date)} ${t("days")}` : `${daysBetween(d.insertion_date, today)} ${t("days so far")}`}
              </p>
              <label className="mt-2 flex flex-col gap-1 text-[11px] font-medium text-slate-600">
                {t("Removal date")}
                <DateInput className="input" value={d.removal_date || ""} onChange={(e) => setRemoval(d, e.target.value)} />
              </label>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Field({ label, required, children }) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
      <span>
        {label}
        {required && <span className="text-red-500"> *</span>}
      </span>
      {children}
    </label>
  );
}
