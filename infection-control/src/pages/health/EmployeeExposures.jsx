import { useEffect, useMemo, useRef, useState } from "react";
import SignaturePad from "../../components/SignaturePad";
import { AlertTriangle, ChevronDown, ChevronRight, FileSpreadsheet, Pencil, Pill, Plus, Printer, Trash2, X } from "lucide-react";
import { supabase } from "../../lib/supabaseClient";
import { useAuth } from "../../lib/auth.jsx";
import { useLanguage } from "../../lib/i18n.jsx";
import { fmtDate } from "../../lib/dates";
import { downloadExcel } from "../../lib/exportExcel";
import { printExposureForms, printExposureList } from "./exposurePrint.js";
import { DISEASES } from "../../lib/diseaseList.js";
import DateInput from "../../components/DateInput.jsx";

// Employees exposed to a communicable disease: the disease, whether the
// source case is confirmed or suspected, the medicine given (prophylaxis),
// and the follow-up visits until the employee is cleared.
const todayStr = () => new Date().toISOString().slice(0, 10);
const addDays = (d, n) => {
  const x = new Date(d + "T00:00:00");
  x.setDate(x.getDate() + n);
  return x.toISOString().slice(0, 10);
};

const CASE_STATUS = [
  { key: "suspected", label: "Suspected", cls: "bg-amber-50 text-amber-700" },
  { key: "confirmed", label: "Confirmed", cls: "bg-red-50 text-red-700" },
  { key: "ruled_out", label: "Ruled out", cls: "bg-slate-100 text-slate-500" },
];
const OUTCOMES = [
  { key: "open", label: "Under follow-up", cls: "bg-amber-50 text-amber-700" },
  { key: "cleared", label: "Cleared — no infection", cls: "bg-emerald-50 text-emerald-700" },
  { key: "infected", label: "Became infected", cls: "bg-red-50 text-red-700" },
];
const EXPOSURE_TYPES = ["Close contact (no PPE)", "Respiratory / droplet", "Airborne (same room)", "Lab specimen handling", "Blood / body fluid", "Needle-stick / sharp", "Other"];

const emptyForm = () => ({
  employee_id: "",
  exposure_date: todayStr(),
  disease_type_id: "",
  disease_name: "",
  case_status: "suspected",
  source: "",
  exposure_type: "",
  prophylaxis: [],
  followups: [],
  next_followup: "",
  outcome: "open",
  notes: "",
  refused: false,
  refusal_what: "",
  refusal_reason: "",
  refusal_witness: "",
  refusal_signature_path: null,
  refused_at: null,
});

const badge = (list, key) => list.find((x) => x.key === key) || list[0];

const SIG_BUCKET = "employee-health-attachments";
const sigUrl = (path) => (path ? supabase.storage.from(SIG_BUCKET).getPublicUrl(path).data.publicUrl : null);
const REFUSAL_WHAT = ["Medication / prophylaxis", "Follow-up visits", "Tests / investigations", "All of the above"];

export default function EmployeeExposures({ employees }) {
  const { session } = useAuth();
  const { t } = useLanguage();
  const [rows, setRows] = useState([]);
  const [diseases, setDiseases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(null); // null = closed
  const [editingId, setEditingId] = useState(null);
  const [open, setOpen] = useState(null);
  const [filter, setFilter] = useState("open");
  const [search, setSearch] = useState("");
  const [empSearch, setEmpSearch] = useState("");
  const [message, setMessage] = useState(null);
  const sigRef = useRef(null);
  const [selected, setSelected] = useState(() => new Set());
  const [bulk, setBulk] = useState(null); // { kind: "medicine" | "followup", drug, dose, start, end, date }
  const [bulkBusy, setBulkBusy] = useState(false);

  const empById = useMemo(() => Object.fromEntries(employees.map((e) => [e.id, e])), [employees]);

  async function load() {
    setLoading(true);
    const [{ data }, { data: dt }] = await Promise.all([
      supabase.from("employee_exposures").select("*").eq("deleted", false).order("exposure_date", { ascending: false }),
      supabase.from("disease_types").select("*").eq("active", true).order("sort_order"),
    ]);
    setRows(data ?? []);
    setDiseases(dt ?? []);
    setLoading(false);
  }
  useEffect(() => {
    load();
  }, []);

  function flash(m) {
    setMessage(m);
    setTimeout(() => setMessage(null), 3500);
  }

  const due = (r) => r.outcome === "open" && r.next_followup && r.next_followup <= todayStr();
  const visible = useMemo(() => {
    let list = rows;
    if (filter === "open") list = list.filter((r) => r.outcome === "open");
    else if (filter === "due") list = list.filter(due);
    else if (filter === "closed") list = list.filter((r) => r.outcome !== "open");
    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter((r) => {
        const e = empById[r.employee_id];
        return [e?.name, e?.employee_no, e?.department, r.disease_name, r.source].some((v) => String(v || "").toLowerCase().includes(q));
      });
    }
    return list;
  }, [rows, filter, search, empById]);
  const dueCount = rows.filter(due).length;
  const openCount = rows.filter((r) => r.outcome === "open").length;

  function startNew() {
    setEditingId(null);
    setForm(emptyForm());
    setEmpSearch("");
  }
  function startEdit(r) {
    setEditingId(r.id);
    setForm({ ...emptyForm(), ...r, prophylaxis: r.prophylaxis ?? [], followups: r.followups ?? [], refusal_reason: r.refusal_reason ?? "", refusal_witness: r.refusal_witness ?? "" });
    setEmpSearch("");
  }

  async function save(e) {
    e.preventDefault();
    if (!form.employee_id) return flash({ type: "error", text: t("Choose the employee") });
    if (!form.disease_name.trim()) return flash({ type: "error", text: t("Write or choose the disease") });
    // Refusal: the employee signs on the screen (needed unless already signed).
    let refusalSig = form.refused ? form.refusal_signature_path : null;
    if (form.refused) {
      if (!form.refusal_what) return flash({ type: "error", text: t("Choose what the employee refused") });
      if (sigRef.current?.hasSignature()) {
        const blob = await sigRef.current.toBlob();
        const path = `exposure-refusals/${form.employee_id}/${Date.now()}.png`;
        const { error: upErr } = await supabase.storage.from(SIG_BUCKET).upload(path, blob);
        if (upErr) return flash({ type: "error", text: t("Could not save: ") + upErr.message });
        refusalSig = path;
      }
      if (!refusalSig) return flash({ type: "error", text: t("The employee must sign the refusal") });
    }
    const payload = {
      refused: !!form.refused,
      refusal_what: form.refused ? form.refusal_what : "",
      refusal_reason: form.refused ? form.refusal_reason.trim() : "",
      refusal_witness: form.refused ? form.refusal_witness.trim() : "",
      refusal_signature_path: refusalSig,
      refused_at: form.refused ? form.refused_at || new Date().toISOString() : null,
      employee_id: form.employee_id,
      exposure_date: form.exposure_date || null,
      disease_type_id: form.disease_type_id || null,
      disease_name: form.disease_name.trim(),
      case_status: form.case_status,
      source: form.source.trim(),
      exposure_type: form.exposure_type,
      prophylaxis: form.prophylaxis.filter((p) => p.drug?.trim()),
      followups: form.followups.filter((f) => f.date),
      next_followup: form.outcome === "open" ? form.next_followup || null : null,
      outcome: form.outcome,
      notes: form.notes.trim(),
      updated_by: session?.username,
      updated_at: new Date().toISOString(),
    };
    const { error } = editingId
      ? await supabase.from("employee_exposures").update(payload).eq("id", editingId)
      : await supabase.from("employee_exposures").insert({ ...payload, done_by: session?.username || "" });
    if (error) return flash({ type: "error", text: t("Could not save: ") + error.message });
    flash({ type: "success", text: t("Saved") });
    setForm(null);
    setEditingId(null);
    load();
  }

  async function remove(r) {
    if (!confirm(t("Delete this exposure record?"))) return;
    await supabase.from("employee_exposures").update({ deleted: true, deleted_by: session?.username, deleted_at: new Date().toISOString() }).eq("id", r.id);
    load();
  }

  const selectedRows = rows.filter((r) => selected.has(r.id));
  const toggle = (id) =>
    setSelected((prev) => {
      const n = new Set(prev);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  // Same medicine / same next follow-up for every selected employee at once.
  async function applyBulk() {
    if (!bulk || !selectedRows.length) return;
    if (bulk.kind === "medicine" && !bulk.drug?.trim()) return flash({ type: "error", text: t("Write the medicine name") });
    if (bulk.kind === "followup" && !bulk.date) return flash({ type: "error", text: t("Choose the date") });
    setBulkBusy(true);
    try {
      for (const r of selectedRows) {
        const patch =
          bulk.kind === "medicine"
            ? { prophylaxis: [...(r.prophylaxis ?? []), { drug: bulk.drug.trim(), dose: bulk.dose?.trim() || "", start: bulk.start || "", end: bulk.end || "", given_by: session?.username || "" }] }
            : { next_followup: bulk.date };
        const { error } = await supabase
          .from("employee_exposures")
          .update({ ...patch, updated_by: session?.username, updated_at: new Date().toISOString() })
          .eq("id", r.id);
        if (error) throw error;
      }
      flash({ type: "success", text: `${t("Updated")} ${selectedRows.length} ${t("employees")}` });
      setBulk(null);
      load();
    } catch (err) {
      flash({ type: "error", text: t("Could not save: ") + err.message });
    } finally {
      setBulkBusy(false);
    }
  }

  function exportExcel() {
    downloadExcel(`employee-exposures-${todayStr()}`, [
      {
        name: "Exposures",
        headers: ["Employee", "Emp No", "Department", "Exposure date", "Disease", "Case status", "Source", "Exposure type", "Medication", "Follow-ups", "Next follow-up", "Outcome", "Notes"],
        rows: visible.map((r) => {
          const e = empById[r.employee_id];
          return [
            e?.name || "",
            e?.employee_no || "",
            e?.department || "",
            r.exposure_date || "",
            r.disease_name,
            badge(CASE_STATUS, r.case_status).label,
            r.source,
            r.exposure_type,
            (r.prophylaxis ?? []).map((p) => [p.drug, p.dose, p.start && `from ${p.start}`, p.end && `to ${p.end}`].filter(Boolean).join(" ")).join("; "),
            (r.followups ?? []).map((f) => `${f.date}: ${f.result || ""}${f.note ? " — " + f.note : ""}`).join("; "),
            r.next_followup || "",
            badge(OUTCOMES, r.outcome).label,
            r.notes,
          ];
        }),
      },
    ]);
  }

  const empMatches = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    if (!q) return [];
    return employees.filter((e) => e.active !== false && [e.name, e.employee_no, e.department].some((v) => String(v || "").toLowerCase().includes(q))).slice(0, 8);
  }, [empSearch, employees]);

  const setF = (patch) => setForm((f) => ({ ...f, ...patch }));
  const setRow = (key, idx, patch) => setForm((f) => ({ ...f, [key]: f[key].map((x, i) => (i === idx ? { ...x, ...patch } : x)) }));
  const delRow = (key, idx) => setForm((f) => ({ ...f, [key]: f[key].filter((_, i) => i !== idx) }));

  return (
    <div className="flex flex-col gap-4">
      {dueCount > 0 && (
        <div className="flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">
          <AlertTriangle className="h-4 w-4" />
          {dueCount} {t("exposed employees have a follow-up due today or overdue")}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="tab-bar flex rounded-lg border border-slate-200 p-0.5 text-xs">
          {[
            { key: "open", label: `${t("Under follow-up")} (${openCount})` },
            { key: "due", label: `${t("Follow-up due")} (${dueCount})` },
            { key: "closed", label: t("Closed") },
            { key: "", label: t("All") },
          ].map((o) => (
            <button key={o.key} onClick={() => setFilter(o.key)} className={`rounded-md px-3 py-1 font-medium ${filter === o.key ? "bg-teal-600 text-white" : "text-slate-500"}`}>
              {o.label}
            </button>
          ))}
        </div>
        <input className="input w-56" placeholder={t("Search name, number, disease…")} value={search} onChange={(e) => setSearch(e.target.value)} />
        <button onClick={exportExcel} disabled={!visible.length} className="flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-40">
          <FileSpreadsheet className="h-3.5 w-3.5" />
          {t("Export Excel")}
        </button>
        <button onClick={() => printExposureList(visible, empById)} disabled={!visible.length} className="flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-40">
          <Printer className="h-3.5 w-3.5" />
          {t("Print list")}
        </button>
        <button onClick={startNew} className="ms-auto flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-teal-700">
          <Plus className="h-4 w-4" />
          {t("New exposure")}
        </button>
      </div>

      {message && <p className={`rounded-lg px-3 py-2 text-sm ${message.type === "error" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>{message.text}</p>}

      {selected.size > 0 && (
        <div className="flex flex-col gap-2 rounded-2xl border border-teal-200 bg-teal-50/50 p-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold text-teal-800">
              {selected.size} {t("selected")}
            </span>
            <button onClick={() => setBulk({ kind: "medicine", drug: "", dose: "", start: todayStr(), end: "" })} className="flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700">
              <Pill className="h-3.5 w-3.5" />
              {t("Add medicine to selected")}
            </button>
            <button onClick={() => setBulk({ kind: "followup", date: "" })} className="rounded-lg border border-teal-600 px-3 py-1.5 text-xs font-semibold text-teal-700 hover:bg-white">
              {t("Set next follow-up")}
            </button>
            <button onClick={() => printExposureForms(selectedRows, empById)} className="flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-white">
              <Printer className="h-3.5 w-3.5" />
              {t("Print forms")}
            </button>
            <button onClick={() => setSelected(new Set())} className="ms-auto text-xs text-slate-500 hover:underline">
              {t("Clear selection")}
            </button>
          </div>
          {bulk?.kind === "medicine" && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-[2fr_1.5fr_1fr_1fr_auto]">
              <input className="input" placeholder={t("Medicine")} value={bulk.drug} onChange={(e) => setBulk({ ...bulk, drug: e.target.value })} />
              <input className="input" placeholder={t("Dose / how often")} value={bulk.dose} onChange={(e) => setBulk({ ...bulk, dose: e.target.value })} />
              <DateInput className="input" title={t("From")} value={bulk.start} onChange={(e) => setBulk({ ...bulk, start: e.target.value })} />
              <DateInput className="input" title={t("To")} value={bulk.end} onChange={(e) => setBulk({ ...bulk, end: e.target.value })} />
              <button onClick={applyBulk} disabled={bulkBusy} className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                {bulkBusy ? t("Saving…") : t("Save")}
              </button>
            </div>
          )}
          {bulk?.kind === "followup" && (
            <div className="flex flex-wrap items-center gap-2">
              <DateInput className="input w-44" value={bulk.date} onChange={(e) => setBulk({ ...bulk, date: e.target.value })} />
              {[3, 7, 14, 21].map((n) => (
                <button type="button" key={n} onClick={() => setBulk({ ...bulk, date: addDays(todayStr(), n) })} className="rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-600">
                  +{n} {t("days")}
                </button>
              ))}
              <button onClick={applyBulk} disabled={bulkBusy} className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                {bulkBusy ? t("Saving…") : t("Save")}
              </button>
            </div>
          )}
        </div>
      )}

      {form && (
        <form onSubmit={save} className="flex flex-col gap-4 rounded-2xl border border-teal-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex items-center">
            <h3 className="text-sm font-semibold text-slate-700">{editingId ? t("Edit exposure") : t("New exposure")}</h3>
            <button type="button" onClick={() => setForm(null)} className="ms-auto rounded-lg p-1 text-slate-400 hover:bg-slate-100">
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* employee */}
          <div className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-slate-600">{t("Employee")}</span>
            {form.employee_id ? (
              <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                <span className="font-medium text-slate-800">{empById[form.employee_id]?.name}</span>
                <span className="text-xs text-slate-500">
                  #{empById[form.employee_id]?.employee_no} · {empById[form.employee_id]?.department}
                </span>
                {!editingId && (
                  <button type="button" onClick={() => setF({ employee_id: "" })} className="ms-auto text-xs text-red-600 hover:underline">
                    {t("Change")}
                  </button>
                )}
              </div>
            ) : (
              <div className="relative">
                <input className="input w-full" autoFocus placeholder={t("Type name or employee number")} value={empSearch} onChange={(e) => setEmpSearch(e.target.value)} />
                {empMatches.length > 0 && (
                  <div className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
                    {empMatches.map((e) => (
                      <button
                        type="button"
                        key={e.id}
                        onClick={() => {
                          setF({ employee_id: e.id });
                          setEmpSearch("");
                        }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-start text-sm hover:bg-slate-50"
                      >
                        <span className="font-medium">{e.name}</span>
                        <span className="text-xs text-slate-500">
                          #{e.employee_no} · {e.department}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <Field label={t("Exposure date")}>
              <DateInput className="input" value={form.exposure_date || ""} onChange={(e) => setF({ exposure_date: e.target.value })} />
            </Field>
            <Field as="div" label={t("Disease")}>
              <DiseasePicker
                value={form.disease_name}
                dbDiseases={diseases}
                onChange={(name) => {
                  const d = diseases.find((x) => x.name.toLowerCase() === name.trim().toLowerCase());
                  setF({ disease_name: name, disease_type_id: d ? d.id : "" });
                }}
              />
            </Field>
            <Field as="div" label={t("Case status")}>
              <div className="flex gap-1">
                {CASE_STATUS.map((c) => (
                  <button
                    type="button"
                    key={c.key}
                    onClick={() => setF({ case_status: c.key })}
                    className={`flex-1 rounded-lg border px-2 py-2 text-xs font-semibold ${form.case_status === c.key ? "border-transparent " + c.cls + " ring-2 ring-teal-500" : "border-slate-200 text-slate-500"}`}
                  >
                    {t(c.label)}
                  </button>
                ))}
              </div>
            </Field>
            <Field label={t("Type of exposure")}>
              <select className="input" value={form.exposure_type} onChange={(e) => setF({ exposure_type: e.target.value })}>
                <option value="">{t("Select")}</option>
                {EXPOSURE_TYPES.map((x) => (
                  <option key={x} value={x}>
                    {t(x)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label={t("Source (patient / case / place)")}>
            <input className="input" value={form.source} onChange={(e) => setF({ source: e.target.value })} placeholder={t("e.g. patient in ICU bed 3, file no …")} />
          </Field>

          {/* medicine */}
          <div className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3">
            <div className="flex items-center">
              <span className="text-sm font-semibold text-slate-700">{t("Medication / prophylaxis given")}</span>
              <button
                type="button"
                onClick={() => setF({ prophylaxis: [...form.prophylaxis, { drug: "", dose: "", start: todayStr(), end: "", given_by: session?.username || "" }] })}
                className="ms-auto flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline"
              >
                <Plus className="h-3.5 w-3.5" />
                {t("Add medicine")}
              </button>
            </div>
            {form.prophylaxis.length === 0 && <p className="text-xs text-slate-400">{t("No medicine recorded")}</p>}
            {form.prophylaxis.map((p, i) => (
              <div key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-[2fr_1.5fr_1fr_1fr_auto]">
                <input className="input" placeholder={t("Medicine")} value={p.drug} onChange={(e) => setRow("prophylaxis", i, { drug: e.target.value })} />
                <input className="input" placeholder={t("Dose / how often")} value={p.dose} onChange={(e) => setRow("prophylaxis", i, { dose: e.target.value })} />
                <DateInput className="input" title={t("From")} value={p.start || ""} onChange={(e) => setRow("prophylaxis", i, { start: e.target.value })} />
                <DateInput className="input" title={t("To")} value={p.end || ""} onChange={(e) => setRow("prophylaxis", i, { end: e.target.value })} />
                <button type="button" onClick={() => delRow("prophylaxis", i)} className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>

          {/* follow-up visits */}
          <div className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3">
            <div className="flex items-center">
              <span className="text-sm font-semibold text-slate-700">{t("Follow-up visits")}</span>
              <button
                type="button"
                onClick={() => setF({ followups: [...form.followups, { date: todayStr(), result: "No symptoms", note: "", by: session?.username || "" }] })}
                className="ms-auto flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline"
              >
                <Plus className="h-3.5 w-3.5" />
                {t("Add visit")}
              </button>
            </div>
            {form.followups.length === 0 && <p className="text-xs text-slate-400">{t("No visits yet")}</p>}
            {form.followups.map((f, i) => (
              <div key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1.5fr_3fr_auto]">
                <DateInput className="input" value={f.date || ""} onChange={(e) => setRow("followups", i, { date: e.target.value })} />
                <select className="input" value={f.result} onChange={(e) => setRow("followups", i, { result: e.target.value })}>
                  {["No symptoms", "Symptoms — under watch", "Test done — negative", "Test done — positive", "Referred to doctor"].map((x) => (
                    <option key={x} value={x}>
                      {t(x)}
                    </option>
                  ))}
                </select>
                <input className="input col-span-2 sm:col-span-1" placeholder={t("Notes (symptoms, test, temperature…)")} value={f.note} onChange={(e) => setRow("followups", i, { note: e.target.value })} />
                <button type="button" onClick={() => delRow("followups", i)} className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label={t("Next follow-up date")}>
              <DateInput className="input disabled:bg-slate-50" disabled={form.outcome !== "open"} value={form.next_followup || ""} onChange={(e) => setF({ next_followup: e.target.value })} />
              {form.outcome === "open" && (
                <div className="mt-1 flex gap-1">
                  {[3, 7, 14, 21].map((n) => (
                    <button type="button" key={n} onClick={() => setF({ next_followup: addDays(todayStr(), n) })} className="rounded border border-slate-200 px-1.5 py-0.5 text-[11px] text-slate-500 hover:bg-slate-50">
                      +{n} {t("days")}
                    </button>
                  ))}
                </div>
              )}
            </Field>
            <Field label={t("Outcome")}>
              <select className="input" value={form.outcome} onChange={(e) => setF({ outcome: e.target.value })}>
                {OUTCOMES.map((o) => (
                  <option key={o.key} value={o.key}>
                    {t(o.label)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t("Notes")}>
              <input className="input" value={form.notes} onChange={(e) => setF({ notes: e.target.value })} />
            </Field>
          </div>

          <div className={`flex flex-col gap-3 rounded-xl border p-3 ${form.refused ? "border-red-300 bg-red-50/50" : "border-slate-200"}`}>
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
              <input type="checkbox" className="accent-red-600" checked={!!form.refused} onChange={(e) => setF({ refused: e.target.checked })} />
              {t("Employee refused (medicine / follow-up)")}
            </label>
            {form.refused && (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Field label={t("Refused")}>
                    <select className="input" value={form.refusal_what} onChange={(e) => setF({ refusal_what: e.target.value })}>
                      <option value="">{t("Select")}</option>
                      {REFUSAL_WHAT.map((x) => (
                        <option key={x} value={x}>
                          {t(x)}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={t("Reason given by the employee")}>
                    <input className="input" value={form.refusal_reason} onChange={(e) => setF({ refusal_reason: e.target.value })} />
                  </Field>
                  <Field label={t("Witness (staff name)")}>
                    <input className="input" value={form.refusal_witness} onChange={(e) => setF({ refusal_witness: e.target.value })} />
                  </Field>
                </div>
                <p className="rounded-lg bg-white px-3 py-2 text-xs text-slate-600">
                  {t("I was informed about my exposure, the risks, and the recommended medicine / follow-up, and I refuse it of my own will. I take responsibility for this decision.")}
                </p>
                {form.refusal_signature_path ? (
                  <div className="flex items-center gap-3">
                    <img src={sigUrl(form.refusal_signature_path)} alt="" className="h-20 rounded border border-slate-200 bg-white" />
                    <button type="button" onClick={() => setF({ refusal_signature_path: null })} className="text-xs text-red-600 hover:underline">
                      {t("Sign again")}
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center">
                      <span className="text-xs font-semibold text-slate-600">{t("Employee signature")}</span>
                      <button type="button" onClick={() => sigRef.current?.clear()} className="ms-auto text-xs text-slate-400 hover:text-red-500">
                        {t("Clear")}
                      </button>
                    </div>
                    <SignaturePad ref={sigRef} />
                  </div>
                )}
              </>
            )}
          </div>

          <button type="submit" className="self-start rounded-lg bg-teal-600 px-6 py-2 text-sm font-semibold text-white hover:bg-teal-700">
            {t("Save")}
          </button>
        </form>
      )}

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr>
              <th className="px-3 py-2">
                <input
                  type="checkbox"
                  checked={visible.length > 0 && visible.every((r) => selected.has(r.id))}
                  onChange={(e) => setSelected(e.target.checked ? new Set(visible.map((r) => r.id)) : new Set())}
                />
              </th>
              <th className="px-3 py-2"></th>
              <th className="px-3 py-2 text-start font-medium">{t("Employee")}</th>
              <th className="px-3 py-2 text-start font-medium">{t("Disease")}</th>
              <th className="px-3 py-2 text-start font-medium">{t("Case status")}</th>
              <th className="px-3 py-2 text-start font-medium">{t("Exposure date")}</th>
              <th className="px-3 py-2 text-start font-medium">{t("Next follow-up")}</th>
              <th className="px-3 py-2 text-start font-medium">{t("Outcome")}</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => {
              const e = empById[r.employee_id];
              const cs = badge(CASE_STATUS, r.case_status);
              const oc = badge(OUTCOMES, r.outcome);
              const isOpen = open === r.id;
              return (
                <Rows key={r.id}>
                  <tr className={`cursor-pointer border-t border-slate-100 hover:bg-slate-50 ${selected.has(r.id) ? "bg-teal-50/40" : ""}`} onClick={() => setOpen(isOpen ? null : r.id)}>
                    <td className="px-3 py-2" onClick={(ev) => ev.stopPropagation()}>
                      <input type="checkbox" checked={selected.has(r.id)} onChange={() => toggle(r.id)} />
                    </td>
                    <td className="px-3 py-2 text-slate-400">{isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4 rtl:rotate-180" />}</td>
                    <td className="px-3 py-2">
                      <p className="font-medium text-slate-800">{e?.name || "—"}</p>
                      <p className="text-xs text-slate-400">
                        #{e?.employee_no} · {e?.department}
                      </p>
                    </td>
                    <td className="px-3 py-2">
                      {r.disease_name}
                      {r.refused && <span className="ms-1 rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white">{t("Refused")}</span>}
                    </td>
                    <td className="px-3 py-2">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${cs.cls}`}>{t(cs.label)}</span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs">{r.exposure_date ? fmtDate(r.exposure_date) : "—"}</td>
                    <td className={`whitespace-nowrap px-3 py-2 text-xs ${due(r) ? "font-bold text-red-600" : ""}`}>{r.next_followup ? fmtDate(r.next_followup) : "—"}</td>
                    <td className="px-3 py-2">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${oc.cls}`}>{t(oc.label)}</span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-end" onClick={(ev) => ev.stopPropagation()}>
                      <button onClick={() => printExposureForms([r], empById)} title={t("Print")} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                        <Printer className="h-4 w-4" />
                      </button>
                      <button onClick={() => startEdit(r)} title={t("Edit")} className="rounded-lg p-1.5 text-slate-400 hover:bg-amber-50 hover:text-amber-700">
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button onClick={() => remove(r)} title={t("Delete")} className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className="border-t border-slate-100 bg-slate-50/60">
                      <td colSpan={9} className="px-4 py-3 text-xs text-slate-600">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <p className="mb-1 font-semibold text-slate-700">{t("Medication / prophylaxis given")}</p>
                            {(r.prophylaxis ?? []).length === 0 ? (
                              <p className="text-slate-400">{t("No medicine recorded")}</p>
                            ) : (
                              <ul className="list-disc ps-4">
                                {r.prophylaxis.map((p, i) => (
                                  <li key={i}>
                                    <b>{p.drug}</b> {p.dose} {p.start && `· ${fmtDate(p.start)}`}
                                    {p.end && ` → ${fmtDate(p.end)}`}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                          <div>
                            <p className="mb-1 font-semibold text-slate-700">{t("Follow-up visits")}</p>
                            {(r.followups ?? []).length === 0 ? (
                              <p className="text-slate-400">{t("No visits yet")}</p>
                            ) : (
                              <ul className="list-disc ps-4">
                                {r.followups.map((f, i) => (
                                  <li key={i}>
                                    {fmtDate(f.date)} — {t(f.result)}
                                    {f.note && ` · ${f.note}`}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        </div>
                        {(r.source || r.exposure_type) && (
                          <p className="mt-2">
                            {r.exposure_type && (
                              <>
                                <b>{t("Type of exposure")}:</b> {t(r.exposure_type)}{" "}
                              </>
                            )}
                            {r.source && (
                              <>
                                · <b>{t("Source")}:</b> {r.source}
                              </>
                            )}
                          </p>
                        )}
                        {r.notes && (
                          <p className="mt-1">
                            <b>{t("Notes")}:</b> {r.notes}
                          </p>
                        )}
                        {r.refused && (
                          <div className="mt-2 flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-2 text-red-800">
                            <span>
                              <b>{t("Refused")}:</b> {t(r.refusal_what)}
                              {r.refusal_reason && ` — ${r.refusal_reason}`}
                              {r.refusal_witness && ` · ${t("Witness (staff name)")}: ${r.refusal_witness}`}
                              {r.refused_at && ` · ${fmtDate(r.refused_at)}`}
                            </span>
                            {r.refusal_signature_path && <img src={sigUrl(r.refusal_signature_path)} alt="" className="h-12 rounded border border-red-200 bg-white" />}
                          </div>
                        )}
                        <p className="mt-1 text-slate-400">
                          {t("Recorded by")}: {r.done_by}
                          {r.updated_by && r.updated_by !== r.done_by && ` · ${t("updated by")} ${r.updated_by}`}
                        </p>
                      </td>
                    </tr>
                  )}
                </Rows>
              );
            })}
          </tbody>
        </table>
        {!loading && visible.length === 0 && <p className="p-6 text-center text-sm text-slate-400">{t("No exposures recorded")}</p>}
        {loading && <p className="p-6 text-center text-sm text-slate-400">{t("Loading...")}</p>}
      </div>
    </div>
  );
}

// Type a few letters (English or Arabic) and matching diseases drop down at once;
// anything not in the list can still be typed as is.
function DiseasePicker({ value, dbDiseases, onChange }) {
  const { t, lang } = useLanguage();
  const [open, setOpen] = useState(false);
  const options = useMemo(() => {
    const seen = new Set();
    const out = [];
    for (const d of dbDiseases) {
      const k = d.name.toLowerCase();
      if (!seen.has(k)) seen.add(k), out.push({ en: d.name, ar: "" });
    }
    for (const [en, ar] of DISEASES) {
      const k = en.toLowerCase();
      if (!seen.has(k)) seen.add(k), out.push({ en, ar });
    }
    return out;
  }, [dbDiseases]);
  const q = (value || "").trim().toLowerCase();
  const matches = (q ? options.filter((o) => o.en.toLowerCase().includes(q) || o.ar.includes(value.trim())) : options).slice(0, 12);
  return (
    <div className="relative">
      <input
        className="input w-full"
        placeholder={t("Type to search diseases…")}
        value={value}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
        }}
      />
      {open && matches.length > 0 && !(matches.length === 1 && matches[0].en === value) && (
        <div className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
          {matches.map((o) => (
            <button
              type="button"
              key={o.en}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange(o.en);
                setOpen(false);
              }}
              className="flex w-full items-baseline justify-between gap-2 px-3 py-1.5 text-start text-sm hover:bg-teal-50"
            >
              <span>{o.en}</span>
              {o.ar && <span className="text-xs text-slate-400">{lang === "ar" || /[\u0600-\u06FF]/.test(value) ? o.ar : ""}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Rows({ children }) {
  return <>{children}</>;
}

function Field({ label, children, as = "label" }) {
  const Tag = as;
  return (
    <Tag className="flex flex-col gap-1 text-sm">
      <span className="font-medium text-slate-600">{label}</span>
      {children}
    </Tag>
  );
}
