import { useEffect, useMemo, useState } from "react";
import { Check, CheckCheck, ChevronDown, ChevronRight, EyeOff, Plus, Printer, RotateCcw, Trash2, X } from "lucide-react";
import { supabase } from "../../lib/supabaseClient";
import { useAuth } from "../../lib/auth.jsx";
import { useLanguage } from "../../lib/i18n.jsx";
import { fetchAllRows } from "../../lib/fetchAll";
import { fmtDate } from "../../lib/dates";
import { CHECKLISTS, CHECKLIST_BY_KEY, blankItems, complianceColor, departmentName, score } from "./checklists/index.js";
import { printChecklist } from "./checklistPrint.js";

const BUCKET = "ic-round-attachments";
const OTHER = "__other__";
const todayStr = () => new Date().toISOString().slice(0, 10);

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

export default function ChecklistRound({ rounds, loading, reload, onSaved }) {
  const { session, isAdmin, canSubmitIcRounds } = useAuth();
  const { t, lang } = useLanguage();
  const L = (o) => (lang === "ar" ? o.ar || o.en : o.en);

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
  const [files, setFiles] = useState([]);
  const [message, setMessage] = useState(null);
  const [saving, setSaving] = useState(false);
  const [rememberedNa, setRememberedNa] = useState(0);

  const tpl = CHECKLIST_BY_KEY[template];
  const area = tpl?.areas ? (areaPick === OTHER ? areaOther.trim() : areaPick) : "";
  const department = template ? departmentName(template, area) : "";
  const s = useMemo(() => score(items, extra), [items, extra]);
  const canSubmit = isAdmin || canSubmitIcRounds;

  // Starting a department: items switched off in its last round start switched off again.
  useEffect(() => {
    if (!template || (tpl?.areas && !area)) {
      setItems(template ? blankItems(template) : []);
      setRememberedNa(0);
      return;
    }
    const last = rounds.find((r) => r.template === template && (r.area || "") === area);
    const naIds = new Set((last?.items ?? []).filter((i) => i.status === "na").map((i) => i.id));
    setItems(blankItems(template, naIds));
    setRememberedNa(naIds.size);
    setExtra([]);
  }, [template, area]);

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
  function resetForm() {
    setItems(template ? blankItems(template) : []);
    setExtra([]);
    setNotes("");
    setFollowUp("");
    setFiles([]);
  }

  function addExtra() {
    const text = newExtra.trim();
    if (!text) return;
    setExtra((prev) => [...prev, { text, status: null, note: "" }]);
    setNewExtra("");
  }

  async function save() {
    if (!template) return flash({ type: "error", text: t("Choose the department first") });
    if (tpl?.areas && !area) return flash({ type: "error", text: t("Choose the clinic / ward") });
    if (s.unanswered > 0) return flash({ type: "error", text: `${s.unanswered} ${t("items are not answered — mark them ✔ / ✘ or switch them off")}` });
    if (s.met + s.notMet === 0) return flash({ type: "error", text: t("Nothing to score — every item is switched off") });
    setSaving(true);
    try {
      const uploaded = [];
      for (const f of files) {
        const path = `checklists/${template}/${Date.now()}-${f.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
        const { error } = await supabase.storage.from(BUCKET).upload(path, f);
        if (error) throw error;
        uploaded.push({ path, name: f.name });
      }
      const roundDate = isAdmin ? date : todayStr();
      const row = {
        date: roundDate,
        template,
        department,
        area: area || null,
        items: items.map(({ id, n, sec_en, en, status, note }) => ({ id, n, sec_en, en, status, note: note.trim() })),
        extra: extra.map((x) => ({ text: x.text, status: x.status, note: x.note.trim() })),
        met: s.met,
        not_met: s.notMet,
        na: s.na,
        compliance: s.compliance,
        notes: notes.trim(),
        follow_up_date: followUp || null,
        dept_head: deptHead.trim() || null,
        done_by: session?.username || "",
        attachments: uploaded,
      };
      const { data, error } = await supabase.from("ic_round_checklists").insert(row).select().single();
      if (error) throw error;
      // Every NOT MET item also goes to the findings list, so it can be followed up and closed.
      const findings = [
        ...items.filter((i) => i.status === "not_met").map((i) => ({ text: `#${i.n} ${i.en}`, note: i.note })),
        ...extra.filter((x) => x.status === "not_met").map((x) => ({ text: x.text, note: x.note })),
      ];
      if (findings.length) {
        const { error: fErr } = await supabase.from("ic_rounds").insert(
          findings.map((f) => ({
            date: roundDate,
            department,
            result: "not_met",
            finding: f.text,
            corrective_action: f.note.trim(),
            date_of_discussion: followUp || null,
            status: "open",
            done_by: session?.username || "",
            checklist_id: data?.id ?? null,
          }))
        );
        if (fErr) throw fErr;
      }
      flash({ type: "success", text: `${t("Round saved")} — ${t("compliance")} ${s.compliance}%` });
      setTemplate("");
      setAreaPick("");
      setAreaOther("");
      setDeptHead("");
      resetForm();
      reload();
      onSaved?.();
    } catch (err) {
      flash({ type: "error", text: t("Could not save: ") + err.message });
    } finally {
      setSaving(false);
    }
  }

  async function removeRound(r) {
    if (!confirm(`${t("Delete this round?")} ${fmtDate(r.date)} — ${r.department}`)) return;
    const stamp = { deleted: true, deleted_by: session?.username, deleted_at: new Date().toISOString() };
    await supabase.from("ic_round_checklists").update(stamp).eq("id", r.id);
    await supabase.from("ic_rounds").update(stamp).eq("checklist_id", r.id);
    reload();
    onSaved?.();
  }

  const sections = useMemo(() => {
    const out = [];
    for (const i of items) {
      let sec = out.find((x) => x.en === i.sec_en);
      if (!sec) out.push((sec = { en: i.sec_en, ar: i.sec_ar, items: [] }));
      sec.items.push(i);
    }
    return out;
  }, [items]);

  return (
    <div className="flex flex-col gap-6">
      {!canSubmit && <p className="text-xs text-slate-500">{t("Your account can view rounds only.")}</p>}
      {canSubmit && (
        <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <h2 className="text-sm font-semibold text-slate-700">{t("New Checklist Round")}</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <Field label={t("Date")}>
              <input type="date" className="input disabled:bg-slate-50" value={isAdmin ? date : todayStr()} onChange={(e) => setDate(e.target.value)} disabled={!isAdmin} />
            </Field>
            <Field label={t("Department")}>
              <select
                className="input"
                value={template}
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
                <select className="input" value={areaPick} onChange={(e) => setAreaPick(e.target.value)}>
                  <option value="">{t("Select")}</option>
                  {tpl.areas.map(([en, ar]) => (
                    <option key={en} value={en}>
                      {lang === "ar" ? ar : en}
                    </option>
                  ))}
                  <option value={OTHER}>{t("Other…")}</option>
                </select>
                {areaPick === OTHER && <input className="input mt-1" placeholder={t("Type the name")} value={areaOther} onChange={(e) => setAreaOther(e.target.value)} />}
              </Field>
            )}
            <Field label={t("Department in-charge")}>
              <input className="input" value={deptHead} onChange={(e) => setDeptHead(e.target.value)} placeholder={t("Optional")} />
            </Field>
          </div>

          {tpl && (!tpl.areas || area) && (
            <>
              <div className="sticky top-0 z-10 -mx-4 flex flex-wrap items-center gap-2 border-y border-slate-100 bg-white/95 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6">
                <button type="button" onClick={markAllMet} className="flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700">
                  <CheckCheck className="h-4 w-4" />
                  {t("Mark all MET")}
                </button>
                <button type="button" onClick={resetForm} className="flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50">
                  <RotateCcw className="h-3.5 w-3.5" />
                  {t("Clear")}
                </button>
                <span className="text-xs text-slate-500">
                  ✔ {s.met} · ✘ {s.notMet} · {t("Off")} {s.na}
                  {s.unanswered > 0 && <span className="ms-1 font-semibold text-amber-600">· {s.unanswered} {t("left")}</span>}
                </span>
                <span className={`ms-auto rounded-full px-3 py-1 text-sm font-bold ${complianceColor(s.compliance)}`}>
                  {s.compliance == null ? "—" : `${s.compliance}%`}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                {t("Ref.")} {tpl.ref} · {t("Tap ✔ or ✘ for each item. Use the eye button to switch off an item that does not exist in this department — it is not counted.")}
                {rememberedNa > 0 && ` ${rememberedNa} ${t("items are switched off like the last round of this department.")}`}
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
                        {t("Switch off section")}
                      </button>
                    </div>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {sec.items.map((i) => (
                      <ItemRow
                        key={i.id}
                        n={i.n}
                        text={lang === "ar" ? i.ar : i.en}
                        status={i.status}
                        note={i.note}
                        onStatus={(st) => setItem(i.id, { status: st })}
                        onNote={(v) => setItem(i.id, { note: v })}
                      />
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
                      status={x.status}
                      note={x.note}
                      onStatus={(st) => setExtraItem(idx, { status: st })}
                      onNote={(v) => setExtraItem(idx, { note: v })}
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
                    <input type="date" className="input" value={followUp} onChange={(e) => setFollowUp(e.target.value)} />
                  </Field>
                  <Field label={t("Attachment(s)")}>
                    <input type="file" multiple accept="image/*,application/pdf" className="input" onChange={(e) => setFiles((p) => [...p, ...Array.from(e.target.files ?? [])])} />
                    {files.length > 0 && <span className="text-xs text-slate-500">{files.map((f) => f.name).join(", ")}</span>}
                  </Field>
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
                {saving ? t("Saving…") : `${t("Save Round")} (${s.compliance == null ? "—" : s.compliance + "%"})`}
              </button>
            </>
          )}
          {!(tpl && (!tpl.areas || area)) && message && <Msg m={message} />}
        </div>
      )}

      <RoundHistory rounds={rounds} loading={loading} canDelete={isAdmin} onDelete={removeRound} />
    </div>
  );
}

function ItemRow({ n, text, status, note, onStatus, onNote, onRemove }) {
  const { t } = useLanguage();
  const off = status === "na";
  return (
    <div className={`flex flex-col gap-2 px-3 py-2 sm:flex-row sm:items-start ${off ? "bg-slate-50" : status === "not_met" ? "bg-red-50/40" : ""}`}>
      <div className={`flex flex-1 gap-2 text-sm ${off ? "text-slate-400 line-through" : "text-slate-700"}`}>
        <span className="w-6 shrink-0 text-xs font-semibold text-slate-400">{n}</span>
        <span>{text}</span>
      </div>
      <div className="flex shrink-0 items-center gap-1 ps-8 sm:ps-0">
        <button
          type="button"
          title={t("MET")}
          disabled={off}
          onClick={() => onStatus(status === "met" ? null : "met")}
          className={`h-8 w-10 rounded-lg border text-sm font-bold disabled:opacity-30 ${status === "met" ? "border-emerald-500 bg-emerald-500 text-white" : "border-slate-200 text-emerald-600 hover:bg-emerald-50"}`}
        >
          ✔
        </button>
        <button
          type="button"
          title={t("NOT MET")}
          disabled={off}
          onClick={() => onStatus(status === "not_met" ? null : "not_met")}
          className={`h-8 w-10 rounded-lg border text-sm font-bold disabled:opacity-30 ${status === "not_met" ? "border-red-500 bg-red-500 text-white" : "border-slate-200 text-red-600 hover:bg-red-50"}`}
        >
          ✘
        </button>
        <button
          type="button"
          title={off ? t("Switch on") : t("Not applicable — switch off")}
          onClick={() => onStatus(off ? null : "na")}
          className={`flex h-8 w-10 items-center justify-center rounded-lg border ${off ? "border-slate-400 bg-slate-500 text-white" : "border-slate-200 text-slate-400 hover:bg-slate-100"}`}
        >
          <EyeOff className="h-4 w-4" />
        </button>
        {onRemove && (
          <button type="button" onClick={onRemove} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
      {status === "not_met" && (
        <input className="input text-xs sm:w-64" placeholder={t("Notes / corrective action")} value={note} onChange={(e) => onNote(e.target.value)} />
      )}
    </div>
  );
}

function RoundHistory({ rounds, loading, canDelete, onDelete }) {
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
              <th className="px-3 py-2 text-start font-medium">✔ / ✘ / {t("Off")}</th>
              <th className="px-3 py-2 text-start font-medium">{t("By")}</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {list.map((r) => {
              const isOpen = open === r.id;
              const failed = [...(r.items ?? []).filter((i) => i.status === "not_met"), ...(r.extra ?? []).filter((x) => x.status === "not_met")];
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
                      {r.met} / <span className={r.not_met ? "font-semibold text-red-600" : ""}>{r.not_met}</span> / {r.na}
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-500">{r.done_by}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-end" onClick={(e) => e.stopPropagation()}>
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
                          <ul className="flex flex-col gap-1">
                            {failed.map((f, i) => (
                              <li key={i} className="flex flex-col">
                                <span className="font-medium text-red-700">✘ {f.n ? `#${f.n} ` : ""}{f.en || f.text}</span>
                                {f.note && <span className="ps-4 text-slate-500">↳ {f.note}</span>}
                              </li>
                            ))}
                          </ul>
                        )}
                        {r.notes && <p className="mt-2"><b>{t("Notes")}:</b> {r.notes}</p>}
                        {r.follow_up_date && <p className="mt-1"><b>{t("Follow-up required on")}:</b> {fmtDate(r.follow_up_date)}</p>}
                        {r.dept_head && <p className="mt-1"><b>{t("Department in-charge")}:</b> {r.dept_head}</p>}
                        {(r.attachments ?? []).length > 0 && (
                          <p className="mt-1 flex flex-wrap gap-2">
                            {r.attachments.map((a, i) => (
                              <a key={i} className="text-teal-700 hover:underline" target="_blank" rel="noreferrer" href={supabase.storage.from(BUCKET).getPublicUrl(a.path).data.publicUrl}>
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
