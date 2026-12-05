import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Circle, FileSpreadsheet, Paperclip, Pencil, Plus, Printer, Search, Trash2, Upload, X } from "lucide-react";
import { supabase } from "../../lib/supabaseClient";
import { useAuth } from "../../lib/auth.jsx";
import { useLanguage } from "../../lib/i18n.jsx";
import { fetchAllRows } from "../../lib/fetchAll";
import { fmtDate } from "../../lib/dates";
import { compressImage } from "../../lib/compressImage";
import { downloadExcel } from "../../lib/exportExcel";
import DateInput from "../../components/DateInput.jsx";

// ICA (Infection Control Assessment) visits: each visit's findings per
// department, in English and Arabic, with the action plan, who is
// responsible, the target date, evidence files and a "closed" tick.
const BUCKET = "tracker-attachments";
const fileUrl = (path) => supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
const todayStr = () => new Date().toISOString().slice(0, 10);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const isImg = (p) => /\.(jpe?g|png|webp|gif|heic)$/i.test(p || "");

async function uploadFiles(files, prefix) {
  const out = [];
  for (const f of files) {
    const small = f.type?.startsWith("image/") ? await compressImage(f) : f;
    const path = `${prefix}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${small.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    const { error } = await supabase.storage.from(BUCKET).upload(path, small);
    if (error) throw error;
    out.push({ path, name: f.name });
  }
  return out;
}

export default function IcaVisits() {
  const { session } = useAuth();
  const { t } = useLanguage();
  const [visits, setVisits] = useState([]);
  const [visitId, setVisitId] = useState("");
  const [findings, setFindings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [dept, setDept] = useState("");
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState(null); // finding being edited / added
  const [newVisit, setNewVisit] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  function flash(m) {
    setMessage(m);
    setTimeout(() => setMessage(null), 4000);
  }

  async function loadVisits(selectId) {
    const { data } = await supabase.from("ica_visits").select("*").eq("deleted", false).order("visit_date", { ascending: false });
    setVisits(data ?? []);
    setVisitId((cur) => selectId || cur || data?.[0]?.id || "");
    if (!data?.length) setLoading(false);
  }
  async function loadFindings(id) {
    if (!id) return setFindings([]);
    setLoading(true);
    const { data } = await fetchAllRows((from, to) =>
      supabase.from("ica_visit_findings").select("*").eq("visit_id", id).eq("deleted", false).order("sort").range(from, to)
    );
    setFindings(data ?? []);
    setLoading(false);
  }
  useEffect(() => {
    loadVisits();
  }, []);
  useEffect(() => {
    loadFindings(visitId);
    setDept("");
  }, [visitId]);

  const visit = visits.find((v) => v.id === visitId);
  const depts = useMemo(() => {
    const m = new Map();
    for (const f of findings) {
      const e = m.get(f.department) || { name: f.department, ar: f.department_ar, total: 0, closed: 0 };
      e.total++;
      if (f.closed) e.closed++;
      m.set(f.department, e);
    }
    return [...m.values()];
  }, [findings]);
  const totals = { total: findings.length, closed: findings.filter((f) => f.closed).length };
  const pctClosed = totals.total ? Math.round((totals.closed / totals.total) * 100) : 0;

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return findings.filter(
      (f) =>
        (!dept || f.department === dept) &&
        (status === "all" || (status === "closed" ? f.closed : !f.closed)) &&
        (!q || `${f.code} ${f.comment_en} ${f.comment_ar} ${f.action_en} ${f.action_ar} ${f.responsible}`.toLowerCase().includes(q))
    );
  }, [findings, dept, status, search]);
  const groups = useMemo(() => {
    const out = [];
    for (const f of visible) {
      let g = out.find((x) => x.name === f.department);
      if (!g) out.push((g = { name: f.department, ar: f.department_ar, items: [] }));
      g.items.push(f);
    }
    return out;
  }, [visible]);

  const stamp = () => ({ updated_by: session?.username, updated_at: new Date().toISOString() });

  async function toggleClosed(f) {
    const closed = !f.closed;
    const patch = { closed, closed_at: closed ? new Date().toISOString() : null, closed_by: closed ? session?.username : null, ...stamp() };
    setFindings((prev) => prev.map((x) => (x.id === f.id ? { ...x, ...patch } : x)));
    const { error } = await supabase.from("ica_visit_findings").update(patch).eq("id", f.id);
    if (error) {
      flash({ type: "error", text: t("Could not save: ") + error.message });
      loadFindings(visitId);
    }
  }

  async function addEvidence(f, files) {
    if (!files.length) return;
    setBusy(true);
    try {
      const added = await uploadFiles(files, `ica-visits/${visitId}/${f.id}`);
      const evidence = [...(f.evidence ?? []), ...added];
      const { error } = await supabase.from("ica_visit_findings").update({ evidence, ...stamp() }).eq("id", f.id);
      if (error) throw error;
      setFindings((prev) => prev.map((x) => (x.id === f.id ? { ...x, evidence } : x)));
      flash({ type: "success", text: t("File uploaded") });
    } catch (err) {
      flash({ type: "error", text: t("Could not save: ") + err.message });
    } finally {
      setBusy(false);
    }
  }
  async function removeEvidence(f, k) {
    if (!confirm(t("Remove this file?"))) return;
    const evidence = (f.evidence ?? []).filter((_, i) => i !== k);
    await supabase.from("ica_visit_findings").update({ evidence, ...stamp() }).eq("id", f.id);
    setFindings((prev) => prev.map((x) => (x.id === f.id ? { ...x, evidence } : x)));
  }

  async function saveFinding() {
    const f = editing;
    if (!f.department.trim()) return flash({ type: "error", text: t("Enter the department") });
    if (!f.comment_en.trim() && !f.comment_ar.trim()) return flash({ type: "error", text: t("Enter the auditor comment") });
    const row = {
      department: f.department.trim(),
      department_ar: f.department_ar.trim(),
      code: f.code.trim(),
      comment_en: f.comment_en.trim(),
      comment_ar: f.comment_ar.trim(),
      action_en: f.action_en.trim(),
      action_ar: f.action_ar.trim(),
      responsible: f.responsible.trim(),
      target_date: f.target_date || null,
      notes: f.notes.trim(),
      ...stamp(),
    };
    const res = f.id
      ? await supabase.from("ica_visit_findings").update(row).eq("id", f.id)
      : await supabase.from("ica_visit_findings").insert({ ...row, visit_id: visitId, sort: (findings.reduce((m, x) => Math.max(m, x.sort || 0), 0) || 0) + 1 });
    if (res.error) return flash({ type: "error", text: t("Could not save: ") + res.error.message });
    setEditing(null);
    loadFindings(visitId);
  }
  async function deleteFinding(f) {
    if (!confirm(`${t("Delete")} ${f.code || ""}?`)) return;
    await supabase.from("ica_visit_findings").update({ deleted: true, deleted_by: session?.username, deleted_at: new Date().toISOString() }).eq("id", f.id);
    setFindings((prev) => prev.filter((x) => x.id !== f.id));
  }

  async function createVisit() {
    if (!newVisit.visit_date) return;
    const { data, error } = await supabase
      .from("ica_visits")
      .insert({ visit_date: newVisit.visit_date, title: newVisit.title.trim(), created_by: session?.username })
      .select()
      .single();
    if (error) return flash({ type: "error", text: t("Could not save: ") + error.message });
    setNewVisit(null);
    loadVisits(data?.id);
  }
  async function addVisitFiles(files) {
    if (!files.length || !visit) return;
    setBusy(true);
    try {
      const added = await uploadFiles(files, `ica-visits/${visit.id}`);
      const attachments = [...(visit.attachments ?? []), ...added];
      const { error } = await supabase.from("ica_visits").update({ attachments, ...stamp() }).eq("id", visit.id);
      if (error) throw error;
      setVisits((prev) => prev.map((v) => (v.id === visit.id ? { ...v, attachments } : v)));
      flash({ type: "success", text: t("File uploaded") });
    } catch (err) {
      flash({ type: "error", text: t("Could not save: ") + err.message });
    } finally {
      setBusy(false);
    }
  }
  async function removeVisitFile(k) {
    if (!confirm(t("Remove this file?"))) return;
    const attachments = (visit.attachments ?? []).filter((_, i) => i !== k);
    await supabase.from("ica_visits").update({ attachments, ...stamp() }).eq("id", visit.id);
    setVisits((prev) => prev.map((v) => (v.id === visit.id ? { ...v, attachments } : v)));
  }

  function blank(department = "", department_ar = "") {
    return { id: null, department, department_ar, code: "", comment_en: "", comment_ar: "", action_en: "", action_ar: "", responsible: "", target_date: "", notes: "" };
  }

  function exportExcel() {
    downloadExcel(`ICA-visit-${visit?.visit_date || ""}`, [
      {
        name: "Action plan",
        headers: ["Department", "القسم", "No", "Auditor comment", "ملاحظة المدقق", "Action plan", "خطة العمل", "Responsible", "Target date", "Status", "Closed on", "Evidence files"],
        rows: visible.map((f) => [
          f.department,
          f.department_ar,
          f.code,
          f.comment_en,
          f.comment_ar,
          f.action_en,
          f.action_ar,
          f.responsible,
          f.target_date ? fmtDate(f.target_date) : "",
          f.closed ? "Closed" : "Open",
          f.closed_at ? fmtDate(f.closed_at.slice(0, 10)) : "",
          (f.evidence ?? []).length,
        ]),
      },
    ]);
  }

  function printPlan() {
    const body = groups
      .map(
        (g) => `<h2>${esc(g.name)} <span class="ar">${esc(g.ar)}</span> <small>${g.items.filter((f) => f.closed).length}/${g.items.length} closed</small></h2>
<table><thead><tr><th class="n">No</th><th>Auditor comment / ملاحظة المدقق</th><th>Action plan / خطة العمل</th><th class="w">Responsible</th><th class="w">Target</th><th class="s">Status</th></tr></thead><tbody>${g.items
          .map(
            (f) => `<tr><td class="n">${esc(f.code)}</td><td>${esc(f.comment_en)}<div class="ar">${esc(f.comment_ar)}</div></td><td>${esc(f.action_en)}<div class="ar">${esc(f.action_ar)}</div></td><td>${esc(f.responsible)}</td><td>${f.target_date ? esc(fmtDate(f.target_date)) : ""}</td><td class="s ${f.closed ? "ok" : "open"}">${f.closed ? "✔ Closed" : "Open"}</td></tr>`
          )
          .join("")}</tbody></table>`
      )
      .join("");
    const w = window.open("", "_blank");
    if (!w) return alert("Allow pop-ups to print");
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>ICA Visit ${esc(fmtDate(visit?.visit_date))} — Action Plan</title>
<style>@page{size:A4 landscape;margin:10mm}body{font-family:Arial,Tahoma,sans-serif;font-size:11px;color:#111}
h1{font-size:16px;margin:0 0 4px}h2{font-size:13px;margin:14px 0 4px}h2 small{font-weight:normal;color:#555}
table{width:100%;border-collapse:collapse}th,td{border:1px solid #888;padding:4px 5px;vertical-align:top;text-align:start}
th{background:#e8eef0}.n{width:52px}.w{width:90px}.s{width:62px;text-align:center}.ok{color:#047857;font-weight:bold}.open{color:#b45309}
.ar{direction:rtl;text-align:right;color:#333;margin-top:3px}tr{page-break-inside:avoid}</style></head><body>
<h1>Rabia Hospital — ICA Visit ${esc(fmtDate(visit?.visit_date))} — Action Plan <span class="ar" style="display:inline">خطة العمل لزيارة ICA</span></h1>
<p>${totals.closed} / ${totals.total} closed (${pctClosed}%)</p>${body}
<script>window.onload=()=>window.print()</script></body></html>`);
    w.document.close();
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-800">
            {t("ICA Visits")} <span className="text-base font-semibold text-slate-500" dir="rtl">زيارات ICA</span>
          </h1>
          <p className="text-sm text-slate-500">{t("Each visit's findings per department in English and Arabic, with the action plan, evidence files and a tick when closed.")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select className="input w-56" value={visitId} onChange={(e) => setVisitId(e.target.value)}>
            {visits.length === 0 && <option value="">{t("No visits yet")}</option>}
            {visits.map((v) => (
              <option key={v.id} value={v.id}>
                {fmtDate(v.visit_date)} {v.title ? `— ${v.title}` : ""}
              </option>
            ))}
          </select>
          <button onClick={() => setNewVisit({ visit_date: todayStr(), title: "" })} className="flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-2 text-sm font-medium text-white hover:bg-teal-700">
            <Plus className="h-4 w-4" />
            {t("New visit")}
          </button>
        </div>
      </div>

      {newVisit && (
        <div className="flex flex-wrap items-end gap-2 rounded-xl border border-teal-200 bg-teal-50/50 p-3">
          <label className="flex flex-col gap-1 text-xs text-slate-600">
            {t("Visit date")}
            <DateInput className="input" value={newVisit.visit_date} onChange={(e) => setNewVisit({ ...newVisit, visit_date: e.target.value })} />
          </label>
          <label className="flex flex-1 flex-col gap-1 text-xs text-slate-600">
            {t("Title (optional)")}
            <input className="input" value={newVisit.title} onChange={(e) => setNewVisit({ ...newVisit, title: e.target.value })} placeholder="ICA" />
          </label>
          <button onClick={createVisit} className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-medium text-white hover:bg-teal-700">{t("Save")}</button>
          <button onClick={() => setNewVisit(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-600 hover:bg-slate-50">{t("Cancel")}</button>
        </div>
      )}

      {message && <p className={`rounded-lg px-3 py-2 text-sm ${message.type === "error" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>{message.text}</p>}

      {visit && (
        <>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            <div className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="relative h-16 w-16 shrink-0">
                <svg viewBox="0 0 36 36" className="h-16 w-16 -rotate-90">
                  <circle cx="18" cy="18" r="15.9" fill="none" stroke="#e2e8f0" strokeWidth="3.5" />
                  <circle cx="18" cy="18" r="15.9" fill="none" stroke="#0d9488" strokeWidth="3.5" strokeDasharray={`${pctClosed} 100`} strokeLinecap="round" />
                </svg>
                <span className="absolute inset-0 flex items-center justify-center text-sm font-bold text-slate-700">{pctClosed}%</span>
              </div>
              <div className="text-sm">
                <p className="font-semibold text-slate-700">
                  {totals.closed} / {totals.total} {t("closed")}
                </p>
                <p className="text-xs text-slate-500">
                  {totals.total - totals.closed} {t("still open")} · {depts.length} {t("departments")}
                </p>
                <p className="text-xs text-slate-400">
                  {t("Visit date")}: {fmtDate(visit.visit_date)}
                </p>
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-2">
              <div className="mb-2 flex items-center gap-2">
                <Paperclip className="h-4 w-4 text-slate-400" />
                <span className="text-sm font-semibold text-slate-700">{t("Visit files (report, letters…)")}</span>
                <label className={`ms-auto flex cursor-pointer items-center gap-1 rounded-lg border border-teal-600 px-3 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50 ${busy ? "opacity-50" : ""}`}>
                  <Upload className="h-3.5 w-3.5" />
                  {t("Upload")}
                  <input type="file" multiple className="hidden" disabled={busy} onChange={(e) => (addVisitFiles([...e.target.files]), (e.target.value = ""))} />
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                {(visit.attachments ?? []).length === 0 && <span className="text-xs text-slate-400">{t("No files uploaded yet.")}</span>}
                {(visit.attachments ?? []).map((a, k) => (
                  <span key={k} className="flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-xs">
                    <a href={fileUrl(a.path)} target="_blank" rel="noreferrer" className="text-teal-700 hover:underline">
                      📎 {a.name}
                    </a>
                    <button onClick={() => removeVisitFile(k)} className="text-slate-400 hover:text-red-600">
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button onClick={() => setDept("")} className={`rounded-full border px-3 py-1 text-xs font-medium ${!dept ? "border-teal-600 bg-teal-600 text-white" : "border-slate-200 bg-white text-slate-600"}`}>
              {t("All")} ({totals.closed}/{totals.total})
            </button>
            {depts.map((d) => (
              <button
                key={d.name}
                onClick={() => setDept(d.name === dept ? "" : d.name)}
                className={`rounded-full border px-3 py-1 text-xs font-medium ${dept === d.name ? "border-teal-600 bg-teal-600 text-white" : d.closed === d.total ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-white text-slate-600"}`}
              >
                {d.name} <span className="opacity-70">({d.closed}/{d.total})</span>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-72">
              <Search className="absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input className="input ps-9" placeholder={t("Search...")} value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <div className="flex rounded-lg border border-slate-200 p-0.5 text-xs">
              {[
                ["all", t("All")],
                ["open", t("Open")],
                ["closed", t("Closed")],
              ].map(([k, l]) => (
                <button key={k} onClick={() => setStatus(k)} className={`rounded-md px-3 py-1 font-medium ${status === k ? "bg-teal-600 text-white" : "text-slate-500"}`}>
                  {l}
                </button>
              ))}
            </div>
            <div className="ms-auto flex gap-2">
              <button onClick={() => setEditing(blank(dept, depts.find((d) => d.name === dept)?.ar || ""))} className="flex items-center gap-1 rounded-lg border border-teal-600 px-3 py-1.5 text-xs font-medium text-teal-700 hover:bg-teal-50">
                <Plus className="h-3.5 w-3.5" />
                {t("Add finding")}
              </button>
              <button onClick={exportExcel} className="flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50">
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Excel
              </button>
              <button onClick={printPlan} className="flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700">
                <Printer className="h-3.5 w-3.5" />
                {t("Print action plan")}
              </button>
            </div>
          </div>

          {loading && <p className="p-6 text-center text-sm text-slate-400">{t("Loading...")}</p>}
          {!loading && groups.length === 0 && <p className="p-6 text-center text-sm text-slate-400">{t("No findings match.")}</p>}

          {groups.map((g) => (
            <div key={g.name} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2">
                <h2 className="text-sm font-semibold text-slate-700">{g.name}</h2>
                {g.ar && (
                  <span className="text-sm text-slate-500" dir="rtl">
                    {g.ar}
                  </span>
                )}
                <span className="ms-auto text-xs text-slate-500">
                  {g.items.filter((f) => f.closed).length} / {g.items.length} {t("closed")}
                </span>
              </div>
              <div className="divide-y divide-slate-100">
                {g.items.map((f) => (
                  <div key={f.id} className={`flex flex-col gap-2 px-4 py-3 sm:flex-row ${f.closed ? "bg-emerald-50/40" : ""}`}>
                    <button
                      onClick={() => toggleClosed(f)}
                      title={f.closed ? t("Closed — tap to reopen") : t("Tap when closed")}
                      className={`flex shrink-0 items-center gap-1.5 self-start rounded-lg border px-2 py-1 text-xs font-semibold ${f.closed ? "border-emerald-300 bg-emerald-100 text-emerald-800" : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                    >
                      {f.closed ? <CheckCircle2 className="h-4 w-4" /> : <Circle className="h-4 w-4" />}
                      {f.closed ? t("Closed") : t("Open")}
                    </button>
                    <div className="grid flex-1 grid-cols-1 gap-3 text-sm md:grid-cols-2">
                      <div>
                        <p className="mb-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                          <span className="me-1 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] normal-case text-white">{f.code || "—"}</span>
                          {t("Auditor comment")}
                        </p>
                        <p className="text-slate-700">{f.comment_en}</p>
                        {f.comment_ar && (
                          <p className="mt-1 text-slate-600" dir="rtl">
                            {f.comment_ar}
                          </p>
                        )}
                      </div>
                      <div>
                        <p className="mb-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{t("Action plan")}</p>
                        <p className="text-slate-700">{f.action_en || <span className="text-slate-400">—</span>}</p>
                        {f.action_ar && (
                          <p className="mt-1 text-slate-600" dir="rtl">
                            {f.action_ar}
                          </p>
                        )}
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                          {f.responsible && (
                            <span>
                              <b>{t("Responsible")}:</b> {f.responsible}
                            </span>
                          )}
                          {f.target_date && (
                            <span className={!f.closed && f.target_date < todayStr() ? "font-semibold text-red-600" : ""}>
                              <b>{t("Target")}:</b> {fmtDate(f.target_date)}
                            </span>
                          )}
                          {f.closed && f.closed_at && (
                            <span className="text-emerald-700">
                              ✔ {fmtDate(f.closed_at.slice(0, 10))} {f.closed_by ? `· ${f.closed_by}` : ""}
                            </span>
                          )}
                        </div>
                        {f.notes && <p className="mt-1 text-xs text-slate-500">↳ {f.notes}</p>}
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {(f.evidence ?? []).map((a, k) => (
                            <span key={k} className="relative">
                              <a href={fileUrl(a.path)} target="_blank" rel="noreferrer">
                                {isImg(a.path) ? (
                                  <img src={fileUrl(a.path)} alt="" className="h-12 w-12 rounded border border-slate-200 object-cover" />
                                ) : (
                                  <span className="flex h-12 max-w-[120px] items-center truncate rounded border border-slate-200 bg-slate-50 px-2 text-[10px] text-teal-700">📎 {a.name}</span>
                                )}
                              </a>
                              <button onClick={() => removeEvidence(f, k)} className="absolute -end-1 -top-1 rounded-full bg-white p-0.5 text-red-600 shadow">
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          ))}
                          <label className={`flex h-12 cursor-pointer items-center gap-1 rounded border border-dashed border-slate-300 px-2 text-[10px] text-slate-500 hover:bg-slate-50 ${busy ? "opacity-50" : ""}`}>
                            <Upload className="h-3.5 w-3.5" />
                            {t("Evidence")}
                            <input type="file" multiple accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx" className="hidden" disabled={busy} onChange={(e) => (addEvidence(f, [...e.target.files]), (e.target.value = ""))} />
                          </label>
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 gap-1 self-start">
                      <button onClick={() => setEditing({ ...blank(), ...f, target_date: f.target_date || "", notes: f.notes || "" })} title={t("Edit")} className="rounded-lg p-1.5 text-slate-400 hover:bg-amber-50 hover:text-amber-700">
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button onClick={() => deleteFinding(f)} title={t("Delete")} className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </>
      )}

      {!visit && !loading && <p className="p-8 text-center text-sm text-slate-400">{t("No visits yet — add the first one with “New visit”.")}</p>}

      {editing && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/30 p-4" onClick={() => setEditing(null)}>
          <div className="mt-8 flex w-full max-w-3xl flex-col gap-3 rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center">
              <h3 className="text-sm font-bold text-slate-800">{editing.id ? t("Edit finding") : t("Add finding")}</h3>
              <button onClick={() => setEditing(null)} className="ms-auto rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <F label={t("Department")}>
                <input className="input" list="ica-depts" value={editing.department} onChange={(e) => setEditing({ ...editing, department: e.target.value, department_ar: depts.find((d) => d.name === e.target.value)?.ar ?? editing.department_ar })} />
                <datalist id="ica-depts">
                  {depts.map((d) => (
                    <option key={d.name} value={d.name} />
                  ))}
                </datalist>
              </F>
              <F label="القسم (عربي)">
                <input className="input" dir="rtl" value={editing.department_ar} onChange={(e) => setEditing({ ...editing, department_ar: e.target.value })} />
              </F>
              <F label={t("Standard No.")}>
                <input className="input" value={editing.code} onChange={(e) => setEditing({ ...editing, code: e.target.value })} placeholder="F-1.7" />
              </F>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <F label={t("Auditor comment (English)")}>
                <textarea className="input min-h-[70px]" value={editing.comment_en} onChange={(e) => setEditing({ ...editing, comment_en: e.target.value })} />
              </F>
              <F label="ملاحظة المدقق (عربي)">
                <textarea className="input min-h-[70px]" dir="rtl" value={editing.comment_ar} onChange={(e) => setEditing({ ...editing, comment_ar: e.target.value })} />
              </F>
              <F label={t("Action plan (English)")}>
                <textarea className="input min-h-[70px]" value={editing.action_en} onChange={(e) => setEditing({ ...editing, action_en: e.target.value })} />
              </F>
              <F label="خطة العمل (عربي)">
                <textarea className="input min-h-[70px]" dir="rtl" value={editing.action_ar} onChange={(e) => setEditing({ ...editing, action_ar: e.target.value })} />
              </F>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <F label={t("Responsible")}>
                <input className="input" value={editing.responsible} onChange={(e) => setEditing({ ...editing, responsible: e.target.value })} />
              </F>
              <F label={t("Target date")}>
                <DateInput className="input" value={editing.target_date} onChange={(e) => setEditing({ ...editing, target_date: e.target.value })} />
              </F>
              <F label={t("Notes")}>
                <input className="input" value={editing.notes} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} />
              </F>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setEditing(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-600 hover:bg-slate-50">{t("Cancel")}</button>
              <button onClick={saveFinding} className="rounded-lg bg-teal-600 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-700">{t("Save")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function F({ label, children }) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
      {label}
      {children}
    </label>
  );
}
