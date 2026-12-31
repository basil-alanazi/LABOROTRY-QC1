import { useState } from "react";
import { Printer } from "lucide-react";
import { useLanguage } from "../lib/i18n.jsx";
import { fmtDate } from "../lib/dates";
import { isPurulentYes, woundDepthText } from "../lib/ssiWoundDepth.js";
import rabiaLogo from "../assets/rabia-logo.jpg";
import PrintPortal from "./PrintPortal";

// One record printed on its own page: everything that was written for the
// patient, when it was entered and by whom, and when it was last changed.

const HIDDEN = new Set(["lab_reports", "attachments", "id", "deleted", "deleted_by", "deleted_at", "scan_path", "surv_id", "employee_id", "disease_type_id", "icu_surveillance_id", "visit_id"]);
// stored file locations, not something to read on paper
const FILE_KEY = /_path$|^attachment\d*_name$|^attachment\d*_not_required$/;
const META = ["created_at", "created_by", "done_by", "updated_at", "updated_by", "edited_at", "edited_by"];
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const labelOf = (k) =>
  String(k)
    .replace(/_/g, " ")
    .replace(/\b(icu|ssi|mrn|hai|mdro|vae|asa|or|dr|fw|seha|id|ppd|ob)\b/gi, (m) => m.toUpperCase())
    .replace(/^./, (c) => c.toUpperCase());

function fmtTime(v) {
  if (!v) return "";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return `${fmtDate(v.slice(0, 10))} ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
}

function show(v) {
  if (v == null || v === "") return "";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "string") {
    if (ISO_TIME.test(v)) return fmtTime(v);
    if (ISO_DATE.test(v)) return fmtDate(v);
    return v;
  }
  if (Array.isArray(v)) {
    const parts = v.map((x) => (x && typeof x === "object" ? objLine(x) : show(x))).filter(Boolean);
    return parts.join(" · ");
  }
  if (typeof v === "object") return objLine(v);
  return String(v);
}
function objLine(o) {
  const normalized = isPurulentYes(o?.purulent_discharge) ? { ...o, purulent_wound_depth: woundDepthText(o) } : o;
  return Object.entries(normalized)
    .map(([k, v]) => {
      const s = v && typeof v === "object" && !Array.isArray(v) && "value" in v ? show(v.value) + (v.date ? ` (${fmtDate(v.date)})` : "") + (v.detail ? ` — ${v.detail}` : "") : show(v);
      return s ? `${labelOf(k)}: ${s}` : "";
    })
    .filter(Boolean)
    .join(", ");
}

const cell = "border border-slate-400 px-2 py-1 align-top";

export function RecordSheet({ title, record, extra }) {
  const rows = Object.entries(record)
    .filter(([k, v]) => !HIDDEN.has(k) && !FILE_KEY.test(k) && !META.includes(k) && !["header", "sections", "daily_rows", "insertion_checklist"].includes(k) && show(v) !== "")
    .map(([k, v]) => [labelOf(k), show(v)]);
  const enteredBy = record.done_by || record.created_by || "";
  const editedAt = record.edited_at || record.updated_at || "";
  const editedBy = record.edited_by || record.updated_by || "";
  return (
    <div className="p-8" style={{ fontFamily: "Arial, sans-serif", fontSize: "12px", color: "#111" }}>
      <div className="flex items-center justify-between border-b border-slate-400 pb-2">
        <img src={rabiaLogo} alt="Rabia Hospital" className="h-12" />
        <div className="text-end">
          <p className="text-[15px] font-bold">{title}</p>
          <p className="text-[11px]">Infection Prevention &amp; Control — printed {fmtTime(new Date().toISOString())}</p>
        </div>
      </div>
      <table className="mt-3 w-full border-collapse">
        <tbody>
          <tr>
            <td className={`${cell} w-1/4 bg-slate-100 font-semibold`}>Entered on</td>
            <td className={cell}>{fmtTime(record.created_at) || "—"}</td>
            <td className={`${cell} w-1/4 bg-slate-100 font-semibold`}>Entered by</td>
            <td className={cell}>{enteredBy || "—"}</td>
          </tr>
          <tr>
            <td className={`${cell} bg-slate-100 font-semibold`}>Last changed</td>
            <td className={cell}>{fmtTime(editedAt) || "—"}</td>
            <td className={`${cell} bg-slate-100 font-semibold`}>Changed by</td>
            <td className={cell}>{editedBy || "—"}</td>
          </tr>
        </tbody>
      </table>
      {rows.length > 0 && (
        <table className="mt-3 w-full border-collapse">
          <tbody>
            {rows.map(([k, v]) => (
              <tr key={k}>
                <td className={`${cell} w-1/3 bg-slate-50 font-semibold`}>{k}</td>
                <td className={cell}>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {extra}
    </div>
  );
}

// Care bundle form: header, insertion checklist, daily checks, sections.
export function BundleExtra({ form, config }) {
  const h = form.header ?? {};
  const headRows = Object.entries(h).filter(([k, v]) => !HIDDEN.has(k) && show(v) !== "");
  const label = (list, k) => list?.find((x) => x.key === k)?.label || labelOf(k);
  const daily = form.daily_rows ?? [];
  const items = config?.dailyItems ?? [];
  return (
    <>
      {headRows.length > 0 && (
        <>
          <p className="mt-3 font-bold">Patient / device</p>
          <table className="w-full border-collapse">
            <tbody>
              {headRows.map(([k, v]) => (
                <tr key={k}>
                  <td className={`${cell} w-1/3 bg-slate-50 font-semibold`}>{label(config?.headerFields, k)}</td>
                  <td className={cell}>{show(v)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {Object.keys(form.insertion_checklist ?? {}).length > 0 && (
        <>
          <p className="mt-3 font-bold">Insertion checklist</p>
          <table className="w-full border-collapse">
            <tbody>
              {Object.entries(form.insertion_checklist).map(([k, v]) => (
                <tr key={k}>
                  <td className={`${cell} w-2/3`}>{label(config?.insertionChecklist, k)}</td>
                  <td className={cell}>{show(v)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {daily.length > 0 && items.length > 0 && (
        <>
          <p className="mt-3 font-bold">Daily checks</p>
          <table className="w-full border-collapse text-[10px]">
            <thead>
              <tr className="bg-slate-100">
                <th className={cell}>Date</th>
                {config?.shifts && <th className={cell}>Shift</th>}
                {items.map((it) => (
                  <th key={it.key} className={cell}>
                    {it.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {daily.map((d, i) => (
                <tr key={i}>
                  <td className={cell}>{fmtDate(d.date)}</td>
                  {config?.shifts && <td className={cell}>{d.shift}</td>}
                  {items.map((it) => (
                    <td key={it.key} className={`${cell} text-center`}>
                      {show(d.values?.[it.key]) || "—"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {(form.sections ?? []).map((s, i) => {
        const def = config?.sections?.[i];
        const lines = [
          ...Object.entries(s?.fields ?? {}).map(([k, v]) => [def?.fields?.find((f) => f.key === k)?.label || labelOf(k), show(v)]),
          ...Object.entries(s?.checklist ?? {}).map(([k, v]) => [def?.checklist?.find((f) => f.key === k)?.label || labelOf(k), show(v?.value) + (v?.date ? ` (${fmtDate(v.date)})` : "") + (v?.detail ? ` — ${v.detail}` : "")]),
        ].filter(([, v]) => v);
        if (!lines.length) return null;
        return (
          <div key={i}>
            <p className="mt-3 font-bold">{def?.title || `Section ${i + 1}`}</p>
            <table className="w-full border-collapse">
              <tbody>
                {lines.map(([k, v], j) => (
                  <tr key={j}>
                    <td className={`${cell} w-2/3`}>{k}</td>
                    <td className={cell}>{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
      {form.comments && (
        <p className="mt-3">
          <b>Comments:</b> {form.comments}
        </p>
      )}
    </>
  );
}

// Small printer button that prints one record.
export default function PrintRecordButton({ title, record, extra, className = "" }) {
  const { t } = useLanguage();
  const [printing, setPrinting] = useState(false);
  function go(e) {
    e.stopPropagation();
    setPrinting(true);
    setTimeout(() => {
      window.print();
      setPrinting(false);
    }, 300);
  }
  return (
    <>
      <button type="button" onClick={go} title={t("Print patient record")} className={`rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-teal-700 ${className}`}>
        <Printer className="h-4 w-4" />
      </button>
      {printing && (
        <PrintPortal>
          <RecordSheet title={title} record={record} extra={extra} />
        </PrintPortal>
      )}
    </>
  );
}
