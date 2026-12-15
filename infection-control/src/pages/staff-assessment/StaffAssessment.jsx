import { Fragment, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, FileSpreadsheet, Search, UserPlus } from "lucide-react";
import { supabase } from "../../lib/supabaseClient";
import { useAuth } from "../../lib/auth.jsx";
import { useLanguage } from "../../lib/i18n.jsx";
import { downloadExcel } from "../../lib/exportExcel";
import { fmtDate } from "../../lib/dates";
import DateInput from "../../components/DateInput.jsx";
import { AREAS, AREA_BY_KEY, MARKS, employeeInArea, questionsFor, scoreOf } from "./questions.js";

const todayStr = () => new Date().toISOString().slice(0, 10);
const thisMonth = () => todayStr().slice(0, 7);
const pctClass = (p) => (p == null ? "text-slate-400" : p >= 85 ? "text-emerald-700" : p >= 70 ? "text-amber-600" : "text-red-600");

// Staff knowledge assessment during IC rounds: pick the area, its staff are
// listed (anyone else is found by employee number or typed in), ask each
// person the questions and mark the answers. Results show who and which
// questions need training.
export default function StaffAssessment() {
  const { t, lang } = useLanguage();
  const L = (pair) => (Array.isArray(pair) ? (lang === "ar" ? pair[1] : pair[0]) : pair);
  const [tab, setTab] = useState("new");
  const [employees, setEmployees] = useState([]);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);

  // Only the first load shows "Loading..."; a reload after saving keeps the
  // chosen department and staff list on screen.
  async function load() {
    const [{ data: emps }, { data: done }] = await Promise.all([
      supabase.from("employees").select("id, employee_no, name, department, job_title").eq("active", true).order("name"),
      supabase.from("staff_assessments").select("*").order("date", { ascending: false }).order("created_at", { ascending: false }),
    ]);
    setEmployees(emps ?? []);
    setRows(done ?? []);
    setLoading(false);
  }
  useEffect(() => {
    load();
  }, []);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold text-slate-800">{t("Staff Knowledge Assessment")}</h1>
        <p className="text-sm text-slate-500">{t("Ask staff during the round and mark each answer against our IPC policies.")}</p>
      </div>
      <div className="tab-bar flex w-fit rounded-lg border border-slate-200 p-0.5 text-sm">
        {[
          { key: "new", label: "New assessment" },
          { key: "results", label: "Results" },
        ].map((x) => (
          <button key={x.key} onClick={() => setTab(x.key)} className={`rounded-md px-3 py-1 font-medium ${tab === x.key ? "bg-teal-600 text-white" : "text-slate-500"}`}>
            {t(x.label)}
          </button>
        ))}
      </div>
      {loading ? (
        <p className="text-sm text-slate-400">{t("Loading...")}</p>
      ) : tab === "new" ? (
        <NewAssessment employees={employees} rows={rows} L={L} onSaved={load} />
      ) : (
        <Results rows={rows} L={L} />
      )}
    </div>
  );
}

function NewAssessment({ employees, rows, L, onSaved }) {
  const { t } = useLanguage();
  const [area, setArea] = useState("");
  const [date, setDate] = useState(todayStr());
  const [person, setPerson] = useState(null);
  const [empNo, setEmpNo] = useState("");
  const [manual, setManual] = useState({ name: "", job: "" });
  const [msg, setMsg] = useState("");

  const staff = useMemo(() => (area ? employees.filter((e) => employeeInArea(e, area)) : []), [employees, area]);
  const doneToday = useMemo(() => {
    const m = new Map();
    for (const r of rows) if (r.date === date && r.area === area) m.set(r.employee_id || `${r.employee_no}|${r.employee_name}`, r);
    return m;
  }, [rows, date, area]);

  function findByNo() {
    const no = empNo.trim();
    if (!no) return;
    const e = employees.find((x) => String(x.employee_no).trim() === no);
    if (!e) return setMsg(t("No employee with this number — type the name below."));
    setMsg("");
    setEmpNo("");
    setPerson({ id: e.id, employee_no: e.employee_no, name: e.name, department: e.department, job_title: e.job_title });
  }

  if (person) return <AssessForm person={person} area={area} date={date} L={L} onDone={() => { setPerson(null); onSaved(); }} onCancel={() => setPerson(null)} />;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-slate-600">
          {t("Department")}
          <select className="input w-60" value={area} onChange={(e) => setArea(e.target.value)}>
            <option value="">{t("Select...")}</option>
            {AREAS.map((a) => (
              <option key={a.key} value={a.key}>{L(a.label)}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-slate-600">
          {t("Date")}
          <DateInput className="input w-40" value={date} max={todayStr()} onChange={(e) => setDate(e.target.value)} />
        </label>
      </div>

      {area && (
        <>
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-100 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-500">
              {L(AREA_BY_KEY[area].label)} — {staff.length} {t("staff")} · {questionsFor(area).length} {t("questions")}
            </div>
            {staff.length === 0 ? (
              <p className="px-3 py-4 text-sm text-slate-400">{t("No staff listed for this department — add by employee number or by name below.")}</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {staff.map((e) => {
                  const done = doneToday.get(e.id);
                  return (
                    <li key={e.id}>
                      <button
                        type="button"
                        onClick={() => setPerson({ id: e.id, employee_no: e.employee_no, name: e.name, department: e.department, job_title: e.job_title })}
                        className="flex w-full items-center gap-3 px-3 py-2 text-start hover:bg-slate-50"
                      >
                        <span className="flex-1">
                          <span className="block text-sm font-medium text-slate-800">{e.name}</span>
                          <span className="block text-xs text-slate-500">{[e.employee_no, e.job_title].filter(Boolean).join(" · ")}</span>
                        </span>
                        {done ? (
                          <span className={`flex items-center gap-1 text-sm font-semibold ${pctClass(done.score)}`}>
                            <Check className="h-4 w-4" /> {done.score ?? "—"}%
                          </span>
                        ) : (
                          <span className="text-xs text-teal-700">{t("Assess")}</span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <p className="mb-2 text-xs font-medium text-slate-600">{t("Someone not on the list? Employee number:")}</p>
              <div className="flex gap-2">
                <input className="input flex-1" value={empNo} onChange={(e) => setEmpNo(e.target.value)} onKeyDown={(e) => e.key === "Enter" && findByNo()} placeholder="e.g. 976" />
                <button type="button" onClick={findByNo} className="flex items-center gap-1 rounded-lg bg-teal-600 px-3 text-sm text-white">
                  <Search className="h-4 w-4" /> {t("Find")}
                </button>
              </div>
              {msg && <p className="mt-1 text-xs text-amber-700">{msg}</p>}
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <p className="mb-2 text-xs font-medium text-slate-600">{t("Or type the name:")}</p>
              <div className="flex flex-wrap gap-2">
                <input className="input min-w-0 flex-1" value={manual.name} onChange={(e) => setManual({ ...manual, name: e.target.value })} placeholder={t("Name")} />
                <input className="input w-32" value={manual.job} onChange={(e) => setManual({ ...manual, job: e.target.value })} placeholder={t("Job title")} />
                <button
                  type="button"
                  disabled={!manual.name.trim()}
                  onClick={() => {
                    setPerson({ id: null, employee_no: "", name: manual.name.trim(), department: "", job_title: manual.job.trim() });
                    setManual({ name: "", job: "" });
                  }}
                  className="flex items-center gap-1 rounded-lg bg-teal-600 px-3 text-sm text-white disabled:opacity-40"
                >
                  <UserPlus className="h-4 w-4" /> {t("Assess")}
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function AssessForm({ person, area, date, L, onDone, onCancel }) {
  const { t } = useLanguage();
  const { session } = useAuth();
  const questions = useMemo(() => questionsFor(area), [area]);
  const [marks, setMarks] = useState({});
  const [notes, setNotes] = useState({});
  const [general, setGeneral] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  const items = questions.map((q) => ({ id: q.id, question: q.text[0], mark: marks[q.id] || "", note: notes[q.id] || "" }));
  const score = scoreOf(items);
  const unanswered = items.filter((i) => !i.mark).length;

  async function save() {
    if (unanswered && !confirm(`${unanswered} ${t("question(s) not marked. Save anyway?")}`)) return;
    setSaving(true);
    setErr("");
    const { error } = await supabase.from("staff_assessments").insert({
      date,
      area,
      employee_id: person.id,
      employee_no: person.employee_no || "",
      employee_name: person.name,
      department: person.department || "",
      job_title: person.job_title || "",
      items: items.filter((i) => i.mark),
      score: score.pct,
      max_score: score.max,
      notes: general.trim(),
      assessor: session?.displayName || session?.username || "",
    });
    setSaving(false);
    if (error) return setErr(t("Could not save: ") + error.message);
    onDone();
  }

  return (
    <div className="flex flex-col gap-3">
      <button type="button" onClick={onCancel} className="flex w-fit items-center gap-1 text-sm text-teal-700">
        <ArrowLeft className="h-4 w-4" /> {t("Back to staff list")}
      </button>
      <div className="sticky top-16 z-10 flex flex-wrap items-center gap-x-6 gap-y-1 rounded-xl bg-teal-700 p-3 text-sm text-white">
        <span className="font-semibold">{person.name}</span>
        {person.employee_no && <span>#{person.employee_no}</span>}
        {person.job_title && <span>{person.job_title}</span>}
        <span>{L(AREA_BY_KEY[area].label)}</span>
        <span>{fmtDate(date)}</span>
        <span className="ms-auto text-base font-bold">{score.pct == null ? "—" : `${score.pct}%`}</span>
      </div>

      <ol className="flex flex-col gap-2">
        {questions.map((q, i) => (
          <li key={q.id} className="rounded-xl border border-slate-200 bg-white p-3">
            <p className="text-sm font-semibold text-slate-800">
              {i + 1}. {L(q.text)}
            </p>
            <p className="mt-1 rounded-lg bg-slate-50 px-2 py-1 text-xs text-slate-600">
              <span className="font-medium text-slate-700">{t("Expected answer")}: </span>
              {L(q.expect)}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {MARKS.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setMarks({ ...marks, [q.id]: marks[q.id] === m.key ? "" : m.key })}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${marks[q.id] === m.key ? m.cls : "bg-slate-100 text-slate-600"}`}
                >
                  {L(m.label)}
                </button>
              ))}
              {(marks[q.id] === "wrong" || marks[q.id] === "partial") && (
                <input className="input min-w-0 flex-1 text-xs" value={notes[q.id] || ""} onChange={(e) => setNotes({ ...notes, [q.id]: e.target.value })} placeholder={t("What was missing (optional)")} />
              )}
            </div>
          </li>
        ))}
      </ol>

      <textarea className="input min-h-[4rem]" value={general} onChange={(e) => setGeneral(e.target.value)} placeholder={t("Notes / training needed (optional)")} />
      {err && <p className="text-sm text-red-600">{err}</p>}
      <div className="flex items-center gap-3">
        <button type="button" disabled={saving} onClick={save} className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {saving ? t("Saving...") : t("Save assessment")}
        </button>
        <span className="text-xs text-slate-500">
          {items.length - unanswered}/{items.length} {t("marked")}
        </span>
      </div>
    </div>
  );
}

function Results({ rows, L }) {
  const { t } = useLanguage();
  const [from, setFrom] = useState(thisMonth());
  const [to, setTo] = useState(thisMonth());
  const [area, setArea] = useState("");
  const [open, setOpen] = useState(null);

  const list = useMemo(() => rows.filter((r) => r.date.slice(0, 7) >= from && r.date.slice(0, 7) <= to && (!area || r.area === area)), [rows, from, to, area]);

  const byArea = useMemo(() => {
    const m = new Map();
    for (const r of list) {
      const d = m.get(r.area) || { area: r.area, n: 0, sum: 0, low: 0 };
      d.n++;
      d.sum += r.score ?? 0;
      if ((r.score ?? 0) < 70) d.low++;
      m.set(r.area, d);
    }
    return [...m.values()].map((d) => ({ ...d, avg: d.n ? Math.round((d.sum / d.n) * 10) / 10 : null })).sort((a, b) => a.avg - b.avg);
  }, [list]);

  // Questions answered wrong most often: where training is needed.
  const weak = useMemo(() => {
    const m = new Map();
    for (const r of list)
      for (const it of r.items || []) {
        if (it.mark === "na") continue;
        const d = m.get(it.id) || { id: it.id, area: r.area, asked: 0, got: 0 };
        d.asked++;
        d.got += it.mark === "correct" ? 1 : it.mark === "partial" ? 0.5 : 0;
        m.set(it.id, d);
      }
    const textOf = (id, a) => questionsFor(a).find((q) => q.id === id)?.text;
    return [...m.values()]
      .map((d) => ({ ...d, pct: Math.round((d.got / d.asked) * 1000) / 10, text: textOf(d.id, d.area) }))
      .filter((d) => d.pct < 100)
      .sort((a, b) => a.pct - b.pct)
      .slice(0, 10);
  }, [list]);

  function exportExcel() {
    downloadExcel(`staff-assessment-${from}-to-${to}`, [
      {
        name: "Assessments",
        headers: ["Date", "Department", "Employee No", "Name", "Job title", "Score %", "Marked", "Assessor", "Notes"],
        rows: list.map((r) => [r.date, L(AREA_BY_KEY[r.area]?.label) || r.area, r.employee_no, r.employee_name, r.job_title, r.score, r.max_score, r.assessor, r.notes]),
      },
      {
        name: "Answers",
        headers: ["Date", "Department", "Name", "Question", "Mark", "Note"],
        rows: list.flatMap((r) => (r.items || []).map((it) => [r.date, L(AREA_BY_KEY[r.area]?.label) || r.area, r.employee_name, it.question, it.mark, it.note || ""])),
      },
    ]);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-slate-600">
          {t("From")}
          <input type="month" className="input w-40" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-slate-600">
          {t("To")}
          <input type="month" className="input w-40" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-slate-600">
          {t("Department")}
          <select className="input w-52" value={area} onChange={(e) => setArea(e.target.value)}>
            <option value="">{t("All")}</option>
            {AREAS.map((a) => (
              <option key={a.key} value={a.key}>{L(a.label)}</option>
            ))}
          </select>
        </label>
        <button type="button" onClick={exportExcel} disabled={!list.length} className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 disabled:opacity-40">
          <FileSpreadsheet className="h-4 w-4" /> {t("Export Excel")}
        </button>
      </div>

      {list.length === 0 ? (
        <p className="text-sm text-slate-400">{t("No assessments in this period.")}</p>
      ) : (
        <>
          <div className="grid gap-3 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <p className="mb-2 text-sm font-semibold text-slate-700">{t("By department")}</p>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-slate-500">
                    <th className="py-1 text-start font-medium">{t("Department")}</th>
                    <th className="py-1 text-end font-medium">{t("Staff assessed")}</th>
                    <th className="py-1 text-end font-medium">{t("Average")}</th>
                    <th className="py-1 text-end font-medium">{t("Below 70%")}</th>
                  </tr>
                </thead>
                <tbody>
                  {byArea.map((d) => (
                    <tr key={d.area} className="border-t border-slate-100">
                      <td className="py-1">{L(AREA_BY_KEY[d.area]?.label) || d.area}</td>
                      <td className="py-1 text-end">{d.n}</td>
                      <td className={`py-1 text-end font-semibold ${pctClass(d.avg)}`}>{d.avg}%</td>
                      <td className="py-1 text-end">{d.low}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <p className="mb-2 text-sm font-semibold text-slate-700">{t("Questions needing training")}</p>
              {weak.length === 0 ? (
                <p className="text-xs text-slate-400">{t("All questions answered correctly.")}</p>
              ) : (
                <ul className="flex flex-col gap-1 text-sm">
                  {weak.map((w) => (
                    <li key={w.id} className="flex items-start gap-2 border-t border-slate-100 pt-1">
                      <span className={`w-14 shrink-0 font-semibold ${pctClass(w.pct)}`}>{w.pct}%</span>
                      <span className="flex-1 text-slate-700">{w.text ? L(w.text) : w.id}</span>
                      <span className="text-xs text-slate-400">{w.asked}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-xs text-slate-500">
                  {["Date", "Department", "Employee No", "Name", "Score", "Assessor"].map((h) => (
                    <th key={h} className="border-b border-slate-200 px-3 py-2 text-start font-medium">{t(h)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {list.map((r) => (
                  <Fragment key={r.id}>
                    <tr onClick={() => setOpen(open === r.id ? null : r.id)} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50">
                      <td className="px-3 py-2">{fmtDate(r.date)}</td>
                      <td className="px-3 py-2">{L(AREA_BY_KEY[r.area]?.label) || r.area}</td>
                      <td className="px-3 py-2">{r.employee_no || "—"}</td>
                      <td className="px-3 py-2">{r.employee_name}</td>
                      <td className={`px-3 py-2 font-semibold ${pctClass(r.score)}`}>{r.score == null ? "—" : `${r.score}%`}</td>
                      <td className="px-3 py-2 text-xs text-slate-500">{r.assessor}</td>
                    </tr>
                    {open === r.id && (
                      <tr className="bg-slate-50/60">
                        <td colSpan={6} className="px-3 py-2">
                          <ul className="flex flex-col gap-1 text-xs">
                            {(r.items || []).map((it) => {
                              const m = MARKS.find((x) => x.key === it.mark);
                              const qText = questionsFor(r.area).find((q) => q.id === it.id)?.text;
                              return (
                                <li key={it.id} className="flex items-start gap-2">
                                  <span className={`shrink-0 rounded px-1.5 py-0.5 font-semibold ${m?.cls || ""}`}>{m ? L(m.label) : it.mark}</span>
                                  <span className="text-slate-700">
                                    {qText ? L(qText) : it.question}
                                    {it.note && <span className="text-slate-500"> — {it.note}</span>}
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                          {r.notes && <p className="mt-2 text-xs text-slate-600">{t("Notes")}: {r.notes}</p>}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
