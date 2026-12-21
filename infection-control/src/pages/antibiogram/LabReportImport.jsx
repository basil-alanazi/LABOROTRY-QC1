import { useRef, useState } from "react";
import { supabase } from "../../lib/supabaseClient";
import { useAuth } from "../../lib/auth.jsx";
import { useLanguage } from "../../lib/i18n.jsx";
import DateInput from "../../components/DateInput.jsx";
import { fmtDate } from "../../lib/dates";

const SPECIMENS = ["urine", "blood", "pus", "urethral", "sputum", "csf", "stool", "other"];
const LOCATIONS = ["unknown", "inpatient", "icu", "outpatient", "er"];
const LABEL = {
  urine: "Urine", blood: "Blood", pus: "Pus / wound", urethral: "Urethral", sputum: "Sputum / respiratory", csf: "CSF", stool: "Stool", other: "Other",
  unknown: "Not specified", inpatient: "Inpatient", icu: "ICU", outpatient: "Outpatient", er: "ER",
};

// "Import lab reports": pick one or more culture PDFs, review what was read,
// then add the checked isolates to the antibiogram in one save.
export default function LabReportImport({ frameRef }) {
  const { t } = useLanguage();
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState(null); // [{key, file, isolate, notes, include, duplicate}]
  const [fileNotes, setFileNotes] = useState([]);
  const [ssiMatches, setSsiMatches] = useState([]); // reports whose MRN is an SSI patient
  const { session } = useAuth();

  function app() {
    return frameRef.current?.contentWindow;
  }

  async function onFiles(e) {
    const files = [...(e.target.files || [])];
    e.target.value = "";
    const win = app();
    if (!files.length || !win?.AntibiogramEngine) return;
    setBusy(true);
    const { parseLabReport } = await import("../../lib/labReportParser");
    const engine = win.AntibiogramEngine;
    // Already saved isolates plus the ones earlier in this batch: a report is
    // refused when it duplicates any of them (see engine.findDuplicate).
    const known = win.AntibiogramApp.getIsolates();
    const out = [];
    const notes = [];
    const byMrn = []; // [{file, mrn, organisms, collected}]
    for (const f of files) {
      try {
        const res = await parseLabReport(f, win.AntibiogramEngine);
        const mrn = res.isolates[0]?.isolate.mrn || res.mrn || "";
        if (mrn) byMrn.push({ file: f, mrn, organisms: res.isolates.map((r) => r.isolate.organism + (r.isolate.mdro ? ` (${r.isolate.mdro})` : "")), collected: res.isolates[0]?.isolate.collectedAt || res.collected || "" });
        res.notes.forEach((n) => notes.push(`${f.name}: ${n}`));
        res.isolates.forEach((r, i) => {
          const dup = engine.findDuplicate ? engine.findDuplicate(known, r.isolate) : null;
          const duplicate = dup ? (win.AntibiogramDupMessage ? win.AntibiogramDupMessage(dup) : "Duplicate") : "";
          if (!dup) known.push({ ...r.isolate, id: `batch-${f.name}-${i}` });
          out.push({
            key: `${f.name}-${i}`,
            file: f.name,
            isolate: r.isolate,
            notes: r.notes,
            duplicate,
            include: !duplicate && !r.incomplete && !!r.isolate.mrn && !!r.isolate.collectedAt && Object.keys(r.isolate.results).length > 0,
          });
        });
      } catch (err) {
        notes.push(`${f.name}: ${t("Could not read this file")} (${err.message})`);
      }
    }
    setRows(out);
    setFileNotes(notes);
    setSsiMatches(await linkToSsi(byMrn));
    setBusy(false);
  }

  // A report whose MRN belongs to an SSI patient: warn at once and keep the
  // PDF with that patient's SSI case (hai_ssi_surveillance.lab_reports).
  async function linkToSsi(byMrn) {
    if (!byMrn.length) return [];
    const key = (v) => String(v || "").trim().replace(/^0+/, "").toUpperCase();
    const { data: cases } = await supabase.from("hai_ssi_surveillance").select("id, mrn, patient_name, date_of_procedure, treating_doctor, lab_reports");
    const byKey = new Map();
    for (const c of cases ?? []) if (c.mrn && !c.deleted) byKey.set(key(c.mrn), [...(byKey.get(key(c.mrn)) || []), c]);
    const found = [];
    for (const r of byMrn) {
      for (const c of byKey.get(key(r.mrn)) || []) {
        const list = Array.isArray(c.lab_reports) ? c.lab_reports : [];
        let attached = list.some((x) => x.name === r.file.name);
        if (!attached) {
          const path = `ssi-lab-reports/${c.id}/${Date.now()}-${r.file.name.replace(/[^\w.\-]+/g, "_")}`;
          const { error: upErr } = await supabase.storage.from("case-attachments").upload(path, r.file, { contentType: "application/pdf" });
          if (!upErr) {
            const next = [...list, { path, name: r.file.name, organisms: r.organisms, collected: r.collected, added_at: new Date().toISOString(), added_by: session?.username || "" }];
            const { error } = await supabase.from("hai_ssi_surveillance").update({ lab_reports: next }).eq("id", c.id);
            if (!error) {
              c.lab_reports = next;
              attached = true;
            }
          }
        }
        found.push({ key: `${c.id}-${r.file.name}`, mrn: c.mrn, name: c.patient_name, surgery: c.date_of_procedure, doctor: c.treating_doctor, file: r.file.name, organisms: r.organisms, attached });
      }
    }
    return found;
  }

  function update(key, patch) {
    // A duplicate stays refused.
    if (patch.include && rows.find((r) => r.key === key)?.duplicate) return;
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch, isolate: { ...r.isolate, ...(patch.isolate || {}) } } : r)));
  }

  function addSelected() {
    const win = app();
    const chosen = rows.filter((r) => r.include && !r.duplicate);
    if (!win || !chosen.length) return;
    const stamp = Date.now().toString(36);
    const added = chosen.map((r, i) => ({ ...r.isolate, id: `I${stamp}${i.toString(36)}` }));
    win.AntibiogramApp.setIsolates([...win.AntibiogramApp.getIsolates(), ...added]);
    setRows(null);
    setFileNotes([]);
  }

  const count = rows ? rows.filter((r) => r.include).length : 0;

  return (
    <>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        className="rounded-lg border border-teal-600 bg-white px-3 py-1.5 text-sm font-medium text-teal-700 hover:bg-teal-50 disabled:opacity-50"
      >
        {busy ? t("Reading...") : t("Import lab reports (PDF)")}
      </button>
      <input ref={inputRef} type="file" accept="application/pdf,.pdf" multiple hidden onChange={onFiles} />

      {rows && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3" role="dialog" aria-modal="true">
          <div className="flex max-h-[90vh] w-full max-w-6xl flex-col rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <h2 className="text-base font-semibold text-slate-800">{t("Review lab reports before adding")}</h2>
              <button type="button" aria-label="Close" onClick={() => setRows(null)} className="rounded px-2 text-slate-500 hover:bg-slate-100">✕</button>
            </div>
            <div className="overflow-auto px-4 py-3">
              {ssiMatches.length > 0 && (
                <div className="mb-3 rounded-xl border-2 border-red-400 bg-red-50 p-3">
                  <p className="text-sm font-bold text-red-700">⚠ {t("This lab report matches an SSI patient")}</p>
                  <ul className="mt-1 flex flex-col gap-1 text-xs text-red-800">
                    {ssiMatches.map((m) => (
                      <li key={m.key}>
                        <span className="font-semibold">{m.name}</span> — MRN {m.mrn}
                        {m.surgery ? ` · ${t("Date of surgery")} ${fmtDate(m.surgery)}` : ""}
                        {m.doctor ? ` · ${m.doctor}` : ""}
                        {m.organisms.length ? ` · ${m.organisms.join(", ")}` : ` · ${t("no growth")}`}
                        {" · "}
                        {m.attached ? <span className="font-semibold text-emerald-700">✓ {t("report attached to the SSI case")}</span> : <span className="font-semibold">{t("could not attach the report")}</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {fileNotes.length > 0 && (
                <ul className="mb-3 list-disc rounded-lg bg-amber-50 px-6 py-2 text-xs text-amber-800">
                  {fileNotes.map((n) => <li key={n}>{n}</li>)}
                </ul>
              )}
              {rows.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">{t("No isolates found in these files.")}</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                      <th className="p-2">{t("Add")}</th>
                      <th className="p-2">MRN</th>
                      <th className="p-2">{t("Collected")}</th>
                      <th className="p-2">{t("Specimen")}</th>
                      <th className="p-2">{t("Location")}</th>
                      <th className="p-2">{t("Organism")}</th>
                      <th className="p-2">{t("Results")}</th>
                      <th className="p-2">{t("Notes")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => {
                      const res = r.isolate.results;
                      const n = (v) => Object.values(res).filter((x) => x === v).length;
                      return (
                        <tr key={r.key} className={`border-b border-slate-100 align-top ${r.include ? "" : "opacity-60"}`}>
                          <td className="p-2"><input type="checkbox" checked={r.include} disabled={!!r.duplicate} onChange={(e) => update(r.key, { include: e.target.checked })} /></td>
                          <td className="p-2 font-mono text-xs">{r.isolate.mrn || "—"}<div className="text-[11px] text-slate-400">{r.isolate.orderId}</div></td>
                          <td className="p-2 whitespace-nowrap">
                            <DateInput value={r.isolate.collectedAt} onChange={(e) => update(r.key, { isolate: { collectedAt: e.target.value } })} className="rounded border border-slate-200 px-1 py-0.5 text-xs" />
                          </td>
                          <td className="p-2">
                            <select value={r.isolate.specimen} onChange={(e) => update(r.key, { isolate: { specimen: e.target.value } })} className="rounded border border-slate-200 px-1 py-0.5 text-xs">
                              {SPECIMENS.map((s) => <option key={s} value={s}>{t(LABEL[s])}</option>)}
                            </select>
                          </td>
                          <td className="p-2">
                            <select value={r.isolate.location} onChange={(e) => update(r.key, { isolate: { location: e.target.value } })} className="rounded border border-slate-200 px-1 py-0.5 text-xs">
                              {LOCATIONS.map((s) => <option key={s} value={s}>{t(LABEL[s])}</option>)}
                            </select>
                          </td>
                          <td className="p-2">
                            <i>{r.isolate.organism}</i>
                            {r.isolate.mdro && <span className="ml-1 rounded bg-red-100 px-1 text-[11px] text-red-700">{r.isolate.mdro}</span>}
                            <label className="mt-1 flex items-center gap-1 text-[11px] text-slate-500">
                              <input type="checkbox" checked={r.isolate.contaminant} onChange={(e) => update(r.key, { isolate: { contaminant: e.target.checked } })} />
                              {t("Possible contaminant")}
                            </label>
                          </td>
                          <td className="p-2 whitespace-nowrap text-xs">
                            <span className="text-emerald-700">S {n("S")}</span> · <span className="text-amber-700">I {n("I")}</span> · <span className="text-red-700">R {n("R")}</span>
                            <div className="max-w-[16rem] whitespace-normal text-[11px] text-slate-400">
                              {Object.entries(res).map(([k, v]) => `${k} ${v}`).join(", ")}
                            </div>
                          </td>
                          <td className="p-2 text-[11px] text-amber-700">
                            {r.duplicate && <div className="font-medium text-red-700">⛔ {r.duplicate}</div>}
                            {r.notes.map((x) => <div key={x}>{x}</div>)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-4 py-3">
              <button type="button" onClick={() => setRows(null)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50">{t("Cancel")}</button>
              <button type="button" onClick={addSelected} disabled={!count} className="rounded-lg bg-teal-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-700 disabled:opacity-50">
                {t("Add selected")} ({count})
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
