import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, Check, CheckCheck, ChevronDown, ChevronRight, Eye, EyeOff, Pencil, Plus, Printer, RotateCcw, Trash2, X } from "lucide-react";
import { supabase } from "../../lib/supabaseClient";
import { useAuth } from "../../lib/auth.jsx";
import { useLanguage } from "../../lib/i18n.jsx";
import { fetchAllRows } from "../../lib/fetchAll";
import { fmtDate } from "../../lib/dates";
import { compressImage } from "../../lib/compressImage";
import { CHECKLISTS, CHECKLIST_BY_KEY, blankItems, complianceColor, departmentName, score } from "./checklists/index.js";
import { printChecklist } from "./checklistPrint.js";
import DateInput from "../../components/DateInput.jsx";

const BUCKET = "ic-round-attachments";
const OTHER = "__other__";
const todayStr = () => new Date().toISOString().slice(0, 10);
const fileUrl = (path) => supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;

export function useChecklistRounds() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  async function reload() {
    setLoading(true);
    const { data } = await fetchAllRows((from, to) =>
      supabase.from("ic_round_checklists").select("*").eq("deleted", false).order("date", { ascending: false }).order("created_at", { ascending: false }).range(from, to)
    );
    setRows(data ?? []);
    setLoading(false);
  }
  useEffect(() => {
    reload();
  }, []);
  return { rows, loading, reload };
}

async function uploadFiles(files, prefix) {
  const out = [];
  for (const f of files) {
    const small = await compressImage(f);
    const path = `${prefix}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${small.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    const { error } = await supabase.storage.from(BUCKET).upload(path, small);
    if (error) throw error;
    out.push({ path, name: f.name });
  }
  return out;
}

export default function ChecklistRound({ rounds, loading, reload, onSaved }) {
  const { session, isAdmin, canSubmitIcRounds } = useAuth();
  const { t, lang } = useLanguage();
  const L = (o) => (lang === "ar" ? o.ar || o.en : o.en);

  const [editing, setEditing] = useState(null); // the saved round being edited
  const [date, setDate] = useState(todayStr());
  const [template, setTemplate] = useState("");
  const [areaPick, setAreaPick] = useState("");
  const [areaOther, setAreaOther] = useState("");
  const [deptHead, setDeptHead] = useState("");
  const [items, setItems] = useState([]);
  const [extra, setExtra] = useState([]);
  const [newExtra, setNewExtra] = useState("");
  const [notes, setNotes] = useState("");
  const [followUp, setFollowUp] = useState("");
  const [files, setFiles] = useState([]); // new round-level files
  const [attachments, setAttachments] = useState([]); // saved round-level files (when editing)
  const [message, setMessage] = useState(null);
  const [saving, setSaving] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [editKey, setEditKey] = useState(0);
  const pendingEdit = useRef(null);
  const formRef = useRef(null);

  const tpl = CHECKLIST_BY_KEY[template];
  const area = tpl?.areas ? (areaPick === OTHER ? areaOther.trim() : areaPick) : "";
  const department = template ? departmentName(template, area) : "";
  const s = useMemo(() => score(items, extra), [items, extra]);
  const canSubmit = isAdmin || canSubmitIcRounds;
  const ready = tpl && (!tpl.areas || area);

  // Choosing a department loads its checklist; items hidden for that
  // department stay hidden (and switched off) until someone shows them again.
  useEffect(() => {
    let cancelled = false;
    async function prepare() {
      if (pendingEdit.current) {
        const r = pendingEdit.current;
        pendingEdit.current = null;
        const saved = Object.fromEntries((r.items ?? []).map((i) => [i.id, i]));
        setItems(blankItems(r.template).map((i) => ({ ...i, status: saved[i.id]?.status ?? null, note: saved[i.id]?.note ?? "", photos: saved[i.id]?.photos ?? [], newPhotos: [] })));
        setExtra((r.extra ?? []).map((x) => ({ ...x, note: x.note ?? "", photos: x.photos ?? [], newPhotos: [] })));
        return;
      }
      if (!template || (tpl?.areas && !area)) {
        setItems(template ? blankItems(template).map((i) => ({ ...i, photos: [], newPhotos: [] })) : []);
        return;
      }
      const { data } = await supabase.from("ic_round_hidden").select("hidden").eq("template", template).eq("area", area || "").maybeSingle();
      if (cancelled) return;
      const hidden = new Set(data?.hidden ?? []);
      setItems(blankItems(template, hidden).map((i) => ({ ...i, photos: [], newPhotos: [] })));
      setExtra([]);
      setShowHidden(false);
    }
    prepare();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [template, area, editKey]);

  function flash(msg) {
    setMessage(msg);
    setTimeout(() => setMessage(null), 4000);
  }

  const setItem = (id, patch) => setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  const setExtraItem = (idx, patch) => setExtra((prev) => prev.map((x, i) => (i === idx ? { ...x, ...patch } : x)));

  function markAllMet() {
    setItems((prev) => prev.map((i) => (i.status === "na" ? i : { ...i, status: "met" })));
    setExtra((prev) => prev.map((x) => (x.status === "na" ? x : { ...x, status: "met" })));
  }
  function markSection(sec, status) {
    setItems((prev) => prev.map((i) => (i.sec_en !== sec ? i : status === "met" && i.status === "na" ? i : { ...i, status })));
  }
  function clearAnswers() {
    setItems((prev) => prev.map((i) => (i.status === "na" ? i : { ...i, status: null, note: "", photos: [], newPhotos: [] })));
    setExtra([]);
    setNotes("");
    setFollowUp("");
    setFiles([]);
  }
  function closeForm() {
    setEditing(null);
    setTemplate("");
    setAreaPick("");
    setAreaOther("");
    setDeptHead("");
    setDate(todayStr());
    setItems([]);
    setExtra([]);
    setNotes("");
    setFollowUp("");
    setFiles([]);
    setAttachments([]);
  }

  function addExtra() {
    const text = newExtra.trim();
    if (!text) return;
    setExtra((prev) => [...prev, { text, status: null, note: "", photos: [], newPhotos: [] }]);
    setNewExtra("");
  }

  function startEdit(r) {
    const c = CHECKLIST_BY_KEY[r.template];
    pendingEdit.current = r;
    setEditing(r);
    setDate(r.date);
    setDeptHead(r.dept_head || "");
    setNotes(r.notes || "");
    setFollowUp(r.follow_up_date || "");
    setAttachments(r.attachments ?? []);
    setFiles([]);
    if (c?.areas) {
      const known = c.areas.some(([en]) => en === r.area);
      setAreaPick(known ? r.area : OTHER);
      setAreaOther(known ? "" : r.area || "");
    } else {
      setAreaPick("");
      setAreaOther("");
    }
    setTemplate(r.template);
    setEditKey((k) => k + 1);
    setShowHidden(true);
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
  }

  async function save() {
    if (!template) return flash({ type: "error", text: t("Choose the department first") });
    if (tpl?.areas && !area) return flash({ type: "error", text: t("Choose the clinic / ward") });
    if (s.unanswered > 0) return flash({ type: "error", text: `${s.unanswered} ${t("items are not answered — mark them ✔ / ✘ or switch them off")}` });
    if (s.met + s.notMet === 0) return flash({ type: "error", text: t("Nothing to score — every item is switched off") });
    setSaving(true);
    try {
      const prefix = `checklists/${template}`;
      // Upload new photos (item by item), then the round-level files.
      const itemsOut = [];
      for (const i of items) {
        const added = i.status === "not_met" && i.newPhotos.length ? await uploadFiles(i.newPhotos, prefix) : [];
        const photos = i.status === "not_met" ? [...i.photos, ...added] : [];
        itemsOut.push({ id: i.id, n: i.n, sec_en: i.sec_en, en: i.en, status: i.status, note: i.note.trim(), ...(photos.length && { photos }) });
      }
      const extraOut = [];
      for (const x of extra) {
        const added = x.status === "not_met" && x.newPhotos.length ? await uploadFiles(x.newPhotos, prefix) : [];
        const photos = x.status === "not_met" ? [...x.photos, ...added] : [];
        extraOut.push({ text: x.text, status: x.status, note: x.note.trim(), ...(photos.length && { photos }) });
      }
      const roundFiles = [...attachments, ...(await uploadFiles(files, prefix))];
      const roundDate = isAdmin ? date : editing?.date || todayStr();
      const row = {
        date: roundDate,
        template,
        department,
        area: area || null,
        items: itemsOut,
        extra: extraOut,
        met: s.met,
        not_met: s.notMet,
        na: s.na,
        compliance: s.compliance,
        notes: notes.trim(),
        follow_up_date: followUp || null,
        dept_head: deptHead.trim() || null,
        attachments: roundFiles,
      };
      let id = editing?.id;
      if (editing) {
        const { error } = await supabase.from("ic_round_checklists").update(row).eq("id", id);
        if (error) throw error;
      } else {
        const { data, error } = await supabase
          .from("ic_round_checklists")
          .insert({ ...row, done_by: session?.username || "" })
          .select()
          .single();
        if (error) throw error;
        id = data?.id;
      }
      await syncFindings(id, roundDate, [
        ...itemsOut.filter((i) => i.status === "not_met").map((i) => ({ text: `#${i.n} ${i.en}`, note: i.note, photos: i.photos ?? [] })),
        ...extraOut.filter((x) => x.status === "not_met").map((x) => ({ text: x.text, note: x.note, photos: x.photos ?? [] })),
      ]);
      // Remember which items are hidden for this department.
      await supabase.from("ic_round_hidden").upsert(
        { template, area: area || "", hidden: itemsOut.filter((i) => i.status === "na").map((i) => i.id), updated_by: session?.username, updated_at: new Date().toISOString() },
        { onConflict: "template,area" }
      );
      flash({ type: "success", text: `${editing ? t("Round updated") : t("Round saved")} — ${t("compliance")} ${s.compliance}%` });
      closeForm();
      reload();
      onSaved?.();
    } catch (err) {
      flash({ type: "error", text: t("Could not save: ") + err.message });
    } finally {
      setSaving(false);
    }
  }

  // Every NOT MET item is also a finding (Findings & Follow-up tab). On an
  // edit, findings that still apply keep their status; ones no longer NOT MET
  // are removed, new ones added.
  async function syncFindings(checklistId, roundDate, wanted) {
    const { data: existing } = await supabase.from("ic_rounds").select("*").eq("checklist_id", checklistId).eq("deleted", false);
    const left = [...(existing ?? [])];
    for (const f of wanted) {
      const idx = left.findIndex((e) => e.finding === f.text);
      if (idx >= 0) {
        const e = left.splice(idx, 1)[0];
        const { error } = await supabase
          .from("ic_rounds")
          .update({ date: roundDate, department, corrective_action: f.note, attachments: f.photos, date_of_discussion: followUp || null })
          .eq("id", e.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("ic_rounds").insert({
          date: roundDate,
          department,
          result: "not_met",
          finding: f.text,
          corrective_action: f.note,
          attachments: f.photos,
          date_of_discussion: followUp || null,
          status: "open",
          done_by: editing?.done_by || session?.username || "",
          checklist_id: checklistId,
        });
        if (error) throw error;
      }
    }
    for (const e of left) {
      await supabase.from("ic_rounds").update({ deleted: true, deleted_by: session?.username, deleted_at: new Date().toISOString() }).eq("id", e.id);
    }
  }

  async function removeRound(r) {
    if (!confirm(`${t("Delete this round?")} ${fmtDate(r.date)} — ${r.department}`)) return;
    const stamp = { deleted: true, deleted_by: session?.username, deleted_at: new Date().toISOString() };
    await supabase.from("ic_round_checklists").update(stamp).eq("id", r.id);
    await supabase.from("ic_rounds").update(stamp).eq("checklist_id", r.id);
    if (editing?.id === r.id) closeForm();
    reload();
    onSaved?.();
  }

  const hiddenCount = items.filter((i) => i.status === "na").length;
  const sections = useMemo(() => {
    const out = [];
    for (const i of items) {
      if (i.status === "na" && !showHidden) continue;
      let sec = out.find((x) => x.en === i.sec_en);
      if (!sec) out.push((sec = { en: i.sec_en, ar: i.sec_ar, items: [] }));
      sec.items.push(i);
    }
    return out;
  }, [items, showHidden]);

  return (
    <div className="flex flex-col gap-6">
      {!canSubmit && <p className="text-xs text-slate-500">{t("Your account can view rounds only.")}</p>}
      {canSubmit && (
        <div ref={formRef} className={`flex flex-col gap-4 rounded-2xl border bg-white p-4 shadow-sm sm:p-6 ${editing ? "border-amber-300" : "border-slate-200"}`}>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-700">{editing ? t("Edit Round") : t("New Checklist Round")}</h2>
            {editing && (
              <button type="button" onClick={closeForm} className="ms-auto rounded-lg border border-slate-200 px-3 py-1 text-xs text-slate-600 hover:bg-slate-50">
                {t("Cancel edit")}
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <Field label={t("Date")}>
              <DateInput className="input disabled:bg-slate-50" value={isAdmin ? date : editing?.date || todayStr()} onChange={(e) => setDate(e.target.value)} disabled={!isAdmin} />
            </Field>
            <Field label={t("Department")}>
              <select
                className="input disabled:bg-slate-50"
                value={template}
                disabled={!!editing}
                onChange={(e) => {
                  setTemplate(e.target.value);
                  setAreaPick("");
                  setAreaOther("");
                }}
              >
                <option value="">{t("Select department")}</option>
                {CHECKLISTS.map((c) => (
                  <option key={c.key} value={c.key}>
                    {L(c)}
                  </option>
                ))}
              </select>
            </Field>
            {tpl?.areas && (
              <Field label={lang === "ar" ? tpl.areaLabel[1] : tpl.areaLabel[0]}>
                <select className="input disabled:bg-slate-50" value={areaPick} disabled={!!editing} onChange={(e) => setAreaPick(e.target.value)}>
                  <option value="">{t("Select")}</option>
                  {tpl.areas.map(([en, ar]) => (
                    <option key={en} value={en}>
                      {lang === "ar" ? ar : en}
                    </option>
                  ))}
                  <option value={OTHER}>{t("Other…")}</option>
                </select>
                {areaPick === OTHER && <input className="input mt-1" disabled={!!editing} placeholder={t("Type the name")} value={areaOther} onChange={(e) => setAreaOther(e.target.value)} />}
              </Field>
            )}
            <Field label={t("Department in-charge")}>
              <input className="input" value={deptHead} onChange={(e) => setDeptHead(e.target.value)} placeholder={t("Optional")} />
            </Field>
          </div>

          {ready && (
            <>
              <div className="sticky top-0 z-10 -mx-4 flex flex-wrap items-center gap-2 border-y border-slate-100 bg-white/95 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6">
                <button type="button" onClick={markAllMet} className="flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700">
                  <CheckCheck className="h-4 w-4" />
                  {t("Mark all MET")}
                </button>
                <button type="button" onClick={clearAnswers} className="flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50">
                  <RotateCcw className="h-3.5 w-3.5" />
                  {t("Clear")}
                </button>
                {hiddenCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowHidden((v) => !v)}
                    className="flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    {showHidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    {showHidden ? t("Hide hidden items") : `${t("Show hidden items")} (${hiddenCount})`}
                  </button>
                )}
                <span className="text-xs text-slate-500">
                  ✔ {s.met} · ✘ {s.notMet}
                  {s.unanswered > 0 && <span className="ms-1 font-semibold text-amber-600">· {s.unanswered} {t("left")}</span>}
                </span>
                <span className={`ms-auto rounded-full px-3 py-1 text-sm font-bold ${complianceColor(s.compliance)}`}>
                  {s.compliance == null ? "—" : `${s.compliance}%`}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                {t("Ref.")} {tpl.ref} ·{" "}
                {t("Tap ✔ or ✘ for each item. The eye button hides an item that does not exist in this department — it is not counted and stays hidden in the next rounds until you show it again.")}
              </p>

              {sections.map((sec) => (
                <div key={sec.en} className="overflow-hidden rounded-xl border border-slate-200">
                  <div className="flex flex-wrap items-center gap-2 bg-slate-50 px-3 py-2">
                    <h3 className="text-sm font-semibold text-slate-700">{L(sec)}</h3>
                    <div className="ms-auto flex gap-1">
                      <button type="button" onClick={() => markSection(sec.en, "met")} className="rounded-md px-2 py-0.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50">
                        {t("All MET")}
                      </button>
                      <button type="button" onClick={() => markSection(sec.en, "na")} className="rounded-md px-2 py-0.5 text-xs font-medium text-slate-500 hover:bg-slate-100">
                        {t("Hide section")}
                      </button>
                    </div>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {sec.items.map((i) => (
                      <ItemRow key={i.id} n={i.n} text={lang === "ar" ? i.ar : i.en} item={i} onChange={(patch) => setItem(i.id, patch)} />
                    ))}
                  </div>
                </div>
              ))}

              <div className="overflow-hidden rounded-xl border border-dashed border-slate-300">
                <div className="bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-700">{t("Other items (write your own)")}</div>
                <div className="divide-y divide-slate-100">
                  {extra.map((x, idx) => (
                    <ItemRow
                      key={idx}
                      n="+"
                      text={x.text}
                      item={x}
                      onChange={(patch) => setExtraItem(idx, patch)}
                      onRemove={() => setExtra((prev) => prev.filter((_, i) => i !== idx))}
                    />
                  ))}
                </div>
                <div className="flex gap-2 p-3">
                  <input
                    className="input flex-1"
                    placeholder={t("Write an item you checked…")}
                    value={newExtra}
                    onChange={(e) => setNewExtra(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addExtra())}
                  />
                  <button type="button" onClick={addExtra} className="flex items-center gap-1 rounded-lg border border-teal-600 px-3 text-sm font-medium text-teal-700 hover:bg-teal-50">
                    <Plus className="h-4 w-4" />
                    {t("Add")}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <Field label={t("General notes / corrective action")}>
                    <textarea className="input min-h-[60px]" value={notes} onChange={(e) => setNotes(e.target.value)} />
                  </Field>
                </div>
                <div className="flex flex-col gap-3">
                  <Field label={t("Follow-up required on")}>
                    <DateInput className="input" value={followUp} onChange={(e) => setFollowUp(e.target.value)} />
                  </Field>
                  <div className="flex flex-col gap-1 text-sm">
                    <span className="font-medium text-slate-600">{t("General photos / files")}</span>
                    <PhotoPicker
                      saved={attachments}
                      added={files}
                      accept="image/*,application/pdf"
                      onAdd={(fs) => setFiles((p) => [...p, ...fs])}
                      onRemoveSaved={(k) => setAttachments((p) => p.filter((_, i) => i !== k))}
                      onRemoveAdded={(k) => setFiles((p) => p.filter((_, i) => i !== k))}
                    />
                  </div>
                </div>
              </div>

              {message && <Msg m={message} />}
              <button
                type="button"
                onClick={save}
                disabled={saving}
                className="flex items-center gap-1 self-start rounded-lg bg-teal-600 px-6 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                <Check className="h-4 w-4" />
                {saving ? t("Saving…") : `${editing ? t("Save changes") : t("Save Round")} (${s.compliance == null ? "—" : s.compliance + "%"})`}
              </button>
            </>
          )}
          {!ready && message && <Msg m={message} />}
        </div>
      )}

      <RoundHistory
        rounds={rounds}
        loading={loading}
        canDelete={isAdmin}
        canEdit={(r) => canSubmit && (isAdmin || r.done_by === session?.username)}
        onEdit={startEdit}
        onDelete={removeRound}
      />
    </div>
  );
}

// Thumbnails of saved + newly picked photos, with a camera/gallery button.
// Each pick adds to the list (taking a second photo never drops the first).
function PhotoPicker({ saved = [], added = [], onAdd, onRemoveSaved, onRemoveAdded, accept = "image/*" }) {
  const { t } = useLanguage();
  const previews = useMemo(() => added.map((f) => (f.type?.startsWith("image/") ? URL.createObjectURL(f) : null)), [added]);
  useEffect(() => () => previews.forEach((u) => u && URL.revokeObjectURL(u)), [previews]);
  const thumb = "relative h-16 w-16 overflow-hidden rounded-lg border border-slate-200 bg-slate-50";
  return (
    <div className="flex flex-wrap items-center gap-2">
      {saved.map((a, k) => (
        <div key={"s" + k} className={thumb}>
          {/\.(jpe?g|png|webp|gif|heic)$/i.test(a.path) ? (
            <a href={fileUrl(a.path)} target="_blank" rel="noreferrer">
              <img src={fileUrl(a.path)} alt="" className="h-full w-full object-cover" />
            </a>
          ) : (
            <a href={fileUrl(a.path)} target="_blank" rel="noreferrer" className="flex h-full items-center justify-center p-1 text-center text-[10px] text-teal-700">
              {a.name}
            </a>
          )}
          {onRemoveSaved && (
            <button type="button" onClick={() => onRemoveSaved(k)} className="absolute end-0 top-0 rounded-bl bg-white/90 p-0.5 text-red-600">
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      ))}
      {added.map((f, k) => (
        <div key={"a" + k} className={thumb}>
          {previews[k] ? <img src={previews[k]} alt="" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center p-1 text-[10px]">{f.name}</span>}
          <button type="button" onClick={() => onRemoveAdded(k)} className="absolute end-0 top-0 rounded-bl bg-white/90 p-0.5 text-red-600">
            <X className="h-3 w-3" />
          </button>
        </div>
      ))}
      <label className="flex h-16 w-16 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg border border-dashed border-slate-300 text-[10px] text-slate-500 hover:bg-slate-50">
        <Camera className="h-5 w-5" />
        {t("Add photo")}
        <input
          type="file"
          multiple
          accept={accept}
          className="hidden"
          onChange={(e) => {
            const picked = Array.from(e.target.files ?? []);
            if (picked.length) onAdd(picked);
            e.target.value = "";
          }}
        />
      </label>
    </div>
  );
}

function ItemRow({ n, text, item, onChange, onRemove }) {
  const { t } = useLanguage();
  const { status, note } = item;
  const off = status === "na";
  return (
    <div className={`flex flex-col gap-2 px-3 py-2 ${off ? "bg-slate-50" : status === "not_met" ? "bg-red-50/40" : ""}`}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
        <div className={`flex flex-1 gap-2 text-sm ${off ? "text-slate-400 line-through" : "text-slate-700"}`}>
          <span className="w-6 shrink-0 text-xs font-semibold text-slate-400">{n}</span>
          <span>{text}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1 ps-8 sm:ps-0">
          <button
            type="button"
            title={t("MET")}
            disabled={off}
            onClick={() => onChange({ status: status === "met" ? null : "met" })}
            className={`h-8 w-10 rounded-lg border text-sm font-bold disabled:opacity-30 ${status === "met" ? "border-emerald-500 bg-emerald-500 text-white" : "border-slate-200 text-emerald-600 hover:bg-emerald-50"}`}
          >
            ✔
          </button>
          <button
            type="button"
            title={t("NOT MET")}
            disabled={off}
            onClick={() => onChange({ status: status === "not_met" ? null : "not_met" })}
            className={`h-8 w-10 rounded-lg border text-sm font-bold disabled:opacity-30 ${status === "not_met" ? "border-red-500 bg-red-500 text-white" : "border-slate-200 text-red-600 hover:bg-red-50"}`}
          >
            ✘
          </button>
          <button
            type="button"
            title={off ? t("Show this item again") : t("Not in this department — hide")}
            onClick={() => onChange({ status: off ? null : "na" })}
            className={`flex h-8 w-10 items-center justify-center rounded-lg border ${off ? "border-slate-400 bg-slate-500 text-white" : "border-slate-200 text-slate-400 hover:bg-slate-100"}`}
          >
            {off ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
          </button>
          {onRemove && (
            <button type="button" onClick={onRemove} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
      {status === "not_met" && (
        <div className="flex flex-col gap-2 ps-8">
          <input className="input text-xs" placeholder={t("Notes / corrective action")} value={note} onChange={(e) => onChange({ note: e.target.value })} />
          <PhotoPicker
            saved={item.photos}
            added={item.newPhotos}
            onAdd={(fs) => onChange({ newPhotos: [...item.newPhotos, ...fs] })}
            onRemoveSaved={(k) => onChange({ photos: item.photos.filter((_, i) => i !== k) })}
            onRemoveAdded={(k) => onChange({ newPhotos: item.newPhotos.filter((_, i) => i !== k) })}
          />
        </div>
      )}
    </div>
  );
}

function RoundHistory({ rounds, loading, canDelete, canEdit, onEdit, onDelete }) {
  const { t, lang } = useLanguage();
  const [open, setOpen] = useState(null);
  const [dept, setDept] = useState("");
  const depts = useMemo(() => [...new Set(rounds.map((r) => r.department))].sort(), [rounds]);
  const list = dept ? rounds.filter((r) => r.department === dept) : rounds;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-700">{t("Checklist rounds")}</h2>
        <select className="input w-64" value={dept} onChange={(e) => setDept(e.target.value)}>
          <option value="">{t("All Departments")}</option>
          {depts.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      </div>
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-start text-xs text-slate-500">
            <tr>
              <th className="px-3 py-2 text-start font-medium"></th>
              <th className="px-3 py-2 text-start font-medium">{t("Date")}</th>
              <th className="px-3 py-2 text-start font-medium">{t("Department")}</th>
              <th className="px-3 py-2 text-start font-medium">{t("Compliance")}</th>
              <th className="px-3 py-2 text-start font-medium">✔ / ✘</th>
              <th className="px-3 py-2 text-start font-medium">{t("By")}</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {list.map((r) => {
              const isOpen = open === r.id;
              const failed = [...(r.items ?? []).filter((i) => i.status === "not_met"), ...(r.extra ?? []).filter((x) => x.status === "not_met")];
              const photoCount = failed.reduce((n, f) => n + (f.photos?.length || 0), 0) + (r.attachments?.length || 0);
              return (
                <FragmentRow key={r.id}>
                  <tr className="cursor-pointer border-t border-slate-100 hover:bg-slate-50" onClick={() => setOpen(isOpen ? null : r.id)}>
                    <td className="px-3 py-2 text-slate-400">{isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4 rtl:rotate-180" />}</td>
                    <td className="whitespace-nowrap px-3 py-2">{fmtDate(r.date)}</td>
                    <td className="px-3 py-2">{r.department}</td>
                    <td className="px-3 py-2">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${complianceColor(r.compliance)}`}>{r.compliance == null ? "—" : `${r.compliance}%`}</span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500">
                      {r.met} / <span className={r.not_met ? "font-semibold text-red-600" : ""}>{r.not_met}</span>
                      {photoCount > 0 && <span className="ms-2">📷 {photoCount}</span>}
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-500">{r.done_by}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-end" onClick={(e) => e.stopPropagation()}>
                      {canEdit(r) && (
                        <button onClick={() => onEdit(r)} title={t("Edit")} className="rounded-lg p-1.5 text-slate-400 hover:bg-amber-50 hover:text-amber-700">
                          <Pencil className="h-4 w-4" />
                        </button>
                      )}
                      <button onClick={() => printChecklist(r, lang)} title={t("Print")} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                        <Printer className="h-4 w-4" />
                      </button>
                      {canDelete && (
                        <button onClick={() => onDelete(r)} className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className="border-t border-slate-100 bg-slate-50/60">
                      <td colSpan={7} className="px-4 py-3 text-xs text-slate-600">
                        {failed.length === 0 ? (
                          <p className="font-medium text-emerald-700">{t("All checked items were MET.")}</p>
                        ) : (
                          <ul className="flex flex-col gap-2">
                            {failed.map((f, i) => (
                              <li key={i} className="flex flex-col gap-1">
                                <span className="font-medium text-red-700">
                                  ✘ {f.n ? `#${f.n} ` : ""}
                                  {f.en || f.text}
                                </span>
                                {f.note && <span className="ps-4 text-slate-500">↳ {f.note}</span>}
                                {(f.photos ?? []).length > 0 && (
                                  <div className="flex flex-wrap gap-1.5 ps-4">
                                    {f.photos.map((p, k) => (
                                      <a key={k} href={fileUrl(p.path)} target="_blank" rel="noreferrer">
                                        <img src={fileUrl(p.path)} alt="" className="h-14 w-14 rounded border border-slate-200 object-cover" />
                                      </a>
                                    ))}
                                  </div>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                        {r.notes && (
                          <p className="mt-2">
                            <b>{t("Notes")}:</b> {r.notes}
                          </p>
                        )}
                        {r.follow_up_date && (
                          <p className="mt-1">
                            <b>{t("Follow-up required on")}:</b> {fmtDate(r.follow_up_date)}
                          </p>
                        )}
                        {r.dept_head && (
                          <p className="mt-1">
                            <b>{t("Department in-charge")}:</b> {r.dept_head}
                          </p>
                        )}
                        {(r.attachments ?? []).length > 0 && (
                          <p className="mt-1 flex flex-wrap gap-2">
                            {r.attachments.map((a, i) => (
                              <a key={i} className="text-teal-700 hover:underline" target="_blank" rel="noreferrer" href={fileUrl(a.path)}>
                                📎 {a.name}
                              </a>
                            ))}
                          </p>
                        )}
                      </td>
                    </tr>
                  )}
                </FragmentRow>
              );
            })}
          </tbody>
        </table>
        {!loading && list.length === 0 && <p className="p-6 text-center text-sm text-slate-400">{t("No rounds recorded")}</p>}
        {loading && <p className="p-6 text-center text-sm text-slate-400">{t("Loading...")}</p>}
      </div>
    </div>
  );
}

function FragmentRow({ children }) {
  return <>{children}</>;
}

function Msg({ m }) {
  return <p className={`rounded-lg px-3 py-2 text-sm ${m.type === "error" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>{m.text}</p>;
}

function Field({ label, children }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium text-slate-600">{label}</span>
      {children}
    </label>
  );
}
