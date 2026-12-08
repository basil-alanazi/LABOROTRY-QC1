import { useEffect, useState } from "react";
import { Printer, X } from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import { useAuth } from "../lib/auth.jsx";
import { useLanguage } from "../lib/i18n.jsx";
import { fmtDate } from "../lib/dates";
import rabiaLogo from "../assets/rabia-logo.jpg";
import PrintPortal from "./PrintPortal";
import DateInput from "./DateInput.jsx";
import { CONDITIONS, DESIGNATIONS, EXAMS, LABS, defaultAssessment } from "../pages/health/preEmployment.js";

const Box = ({ on }) => <span className="inline-block h-3.5 w-3.5 border border-slate-700 text-center align-middle text-[10px] leading-3">{on ? "✓" : ""}</span>;
const Line = ({ children, w = "auto" }) => (
  <span className="inline-block border-b border-slate-700 px-1" style={{ minWidth: w }}>
    {children || " "}
  </span>
);

// Employee forms on paper: the Pre-Employment Assessment (kept per employee,
// editable) and the PPD / TB questionnaire (printed from the recorded PPD).
export default function PreEmploymentModal({ emp, records, itemTypes, status, onClose, flash }) {
  const { session } = useAuth();
  const { t } = useLanguage();
  const [tab, setTab] = useState("pre");
  const [rowId, setRowId] = useState(null);
  const [data, setData] = useState(null);
  const [saving, setSaving] = useState(false);
  const [printing, setPrinting] = useState(null);

  useEffect(() => {
    (async () => {
      const { data: rows } = await supabase.from("employee_preemployment").select("*").eq("employee_id", emp.id).eq("deleted", false);
      const row = rows?.[0];
      setRowId(row?.id ?? null);
      setData(row ? { ...defaultAssessment(emp, records, itemTypes), ...row.data } : defaultAssessment(emp, records, itemTypes));
    })();
  }, [emp, records, itemTypes]);

  const set = (k, v) => setData((d) => ({ ...d, [k]: v }));
  const setIn = (g, k, v) => setData((d) => ({ ...d, [g]: { ...d[g], [k]: v } }));

  async function save() {
    setSaving(true);
    const now = new Date().toISOString();
    const res = rowId
      ? await supabase.from("employee_preemployment").update({ data, updated_by: session?.username, updated_at: now }).eq("id", rowId)
      : await supabase.from("employee_preemployment").insert({ employee_id: emp.id, data, entered_by: session?.username, updated_by: session?.username, updated_at: now });
    setSaving(false);
    if (res.error) return flash?.({ type: "error", text: t("Could not save: ") + res.error.message });
    if (!rowId) {
      const { data: rows } = await supabase.from("employee_preemployment").select("id").eq("employee_id", emp.id).eq("deleted", false);
      setRowId(rows?.[0]?.id ?? null);
    }
    flash?.({ type: "success", text: t("Saved") });
  }

  function print(which) {
    setPrinting(which);
    setTimeout(() => {
      window.print();
      setPrinting(null);
    }, 300);
  }

  const ppdNeg = /neg/i.test(status?.ppd_result || "");
  const ppdPos = /pos/i.test(status?.ppd_result || "");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 print:hidden" onClick={onClose}>
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-3">
          <h2 className="me-auto text-sm font-bold text-slate-800">
            {emp.name} <span className="font-normal text-slate-500">· {emp.employee_no}</span>
          </h2>
          <div className="flex rounded-lg border border-slate-200 p-0.5 text-xs">
            {[
              ["pre", "Pre-Employment Assessment"],
              ["ppd", "PPD / TB form"],
            ].map(([k, l]) => (
              <button key={k} onClick={() => setTab(k)} className={`rounded-md px-3 py-1 font-medium ${tab === k ? "bg-teal-600 text-white" : "text-slate-500"}`}>
                {t(l)}
              </button>
            ))}
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 text-sm">
          {tab === "pre" && !data && <p className="text-center text-slate-400">{t("Loading...")}</p>}
          {tab === "pre" && data && (
            <div className="flex flex-col gap-4">
              {!rowId && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{t("Not saved yet — filled from the employee's record; everything else is set to normal. Change anything that is not, then Save.")}</p>}
              <Group title="Part A: Employee Information">
                <Grid>
                  <In label="Employee Name" v={data.name} on={(v) => set("name", v)} />
                  <In label="Employee File No." v={data.file_no} on={(v) => set("file_no", v)} />
                  <In label="Employee ID" v={data.employee_no} on={(v) => set("employee_no", v)} />
                  <In label="Nationality" v={data.nationality} on={(v) => set("nationality", v)} />
                  <In label="Phone No." v={data.phone} on={(v) => set("phone", v)} />
                  <Sel label="Sex" v={data.sex} on={(v) => set("sex", v)} opts={["", "Female", "Male"]} />
                  <Sel label="Designation" v={data.designation} on={(v) => set("designation", v)} opts={["", ...DESIGNATIONS]} />
                  {!data.designation && <In label="Others" v={data.designation_other} on={(v) => set("designation_other", v)} />}
                </Grid>
              </Group>
              <Group title="Part B: Medical History">
                <div className="flex flex-wrap gap-3">
                  {CONDITIONS.map(([k, l]) => (
                    <label key={k} className="flex items-center gap-1.5 text-xs">
                      <input type="checkbox" checked={!!data.conditions?.[k]} onChange={(e) => setIn("conditions", k, e.target.checked)} />
                      {t(l)}
                    </label>
                  ))}
                </div>
                <In label="Any other illness" v={data.other_illness} on={(v) => set("other_illness", v)} />
              </Group>
              <Group title="Part C: Medication and Allergies">
                <Grid>
                  <In label="Current Medication" v={data.medication} on={(v) => set("medication", v)} />
                  <In label="Allergies: Drugs" v={data.allergy_drugs} on={(v) => set("allergy_drugs", v)} />
                  <In label="Latex" v={data.allergy_latex} on={(v) => set("allergy_latex", v)} />
                  <In label="Serious injury or surgeries (last 5 years)" v={data.injury_surgery} on={(v) => set("injury_surgery", v)} />
                  <In label="Blood Group" v={data.blood_group} on={(v) => set("blood_group", v)} />
                  <Sel label="Blood transfusion in the past" v={data.transfusion} on={(v) => set("transfusion", v)} opts={["No", "Yes"]} />
                  {data.transfusion === "Yes" && (
                    <>
                      <In label="Year" v={data.transfusion_year} on={(v) => set("transfusion_year", v)} />
                      <In label="Reason" v={data.transfusion_reason} on={(v) => set("transfusion_reason", v)} />
                      <In label="Component" v={data.transfusion_component} on={(v) => set("transfusion_component", v)} />
                      <In label="Number of units" v={data.transfusion_units} on={(v) => set("transfusion_units", v)} />
                    </>
                  )}
                </Grid>
                <div className="flex flex-wrap gap-3">
                  {[
                    ["hbv", "HBV vaccine"],
                    ["mmr", "MMR Vaccine"],
                    ["varicella", "Varicella vaccine"],
                  ].map(([k, l]) => (
                    <label key={k} className="flex items-center gap-1.5 text-xs">
                      <input type="checkbox" checked={!!data.vaccines?.[k]} onChange={(e) => setIn("vaccines", k, e.target.checked)} />
                      {t(l)}
                    </label>
                  ))}
                </div>
                <Grid>
                  <In label="Immune status for HBV (if known)" v={data.hbv_immune} on={(v) => set("hbv_immune", v)} />
                  <In label="Other health information" v={data.other_info} on={(v) => set("other_info", v)} />
                </Grid>
              </Group>
              <Group title="Clinical Examination">
                <Grid>
                  {EXAMS.map(([k, l]) => (
                    <In key={k} label={l} v={data.exam?.[k]} on={(v) => setIn("exam", k, v)} />
                  ))}
                </Grid>
              </Group>
              <Group title="Investigation">
                <Grid>
                  {LABS.map(([k, l]) => (
                    <In key={k} label={l} v={data.labs?.[k]} on={(v) => setIn("labs", k, v)} />
                  ))}
                </Grid>
              </Group>
              <Grid>
                <In label="Employee Health Physician" v={data.physician_name} on={(v) => set("physician_name", v)} />
                <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
                  {t("Date")}
                  <DateInput className="input" value={data.date || ""} onChange={(e) => set("date", e.target.value)} />
                </label>
              </Grid>
            </div>
          )}

          {tab === "ppd" && (
            <div className="flex flex-col gap-2 text-sm">
              <p>
                {t("PPD status")}: <b>{status?.ppd_status || "—"}</b> · {t("Result")}: <b>{status?.ppd_result || "—"}</b> · {t("Test date")}: <b>{fmtDate(status?.ppd_test_date) || "—"}</b>
              </p>
              {!status?.ppd_test_date && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{t("No PPD test recorded for this employee — the form prints blank for the result.")}</p>}
              <p className="text-xs text-slate-500">{t("The form is printed from the PPD result recorded in the system. A negative result is written as within the normal range.")}</p>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-4 py-3">
          {tab === "pre" && (
            <button onClick={save} disabled={saving || !data} className="rounded-lg bg-teal-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50">
              {saving ? t("Saving...") : t("Save")}
            </button>
          )}
          <button onClick={() => print(tab)} disabled={tab === "pre" && !data} className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-4 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
            <Printer className="h-4 w-4" />
            {t("Print")}
          </button>
        </div>
      </div>

      {printing === "pre" && data && (
        <PrintPortal>
          <PrePrint d={data} />
        </PrintPortal>
      )}
      {printing === "ppd" && (
        <PrintPortal>
          <PpdPrint emp={emp} status={status} neg={ppdNeg} pos={ppdPos} />
        </PrintPortal>
      )}
    </div>
  );
}

function Group({ title, children }) {
  const { t } = useLanguage();
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3">
      <h3 className="text-xs font-bold text-teal-800">{t(title)}</h3>
      {children}
    </div>
  );
}
const Grid = ({ children }) => <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{children}</div>;
function In({ label, v, on }) {
  const { t } = useLanguage();
  return (
    <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
      {t(label)}
      <input className="input" value={v ?? ""} onChange={(e) => on(e.target.value)} />
    </label>
  );
}
function Sel({ label, v, on, opts }) {
  const { t } = useLanguage();
  return (
    <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
      {t(label)}
      <select className="input" value={v ?? ""} onChange={(e) => on(e.target.value)}>
        {opts.map((o) => (
          <option key={o} value={o}>
            {o ? t(o) : "—"}
          </option>
        ))}
      </select>
    </label>
  );
}

const Logo = () => (
  <div className="flex justify-center">
    <img src={rabiaLogo} alt="Rabia Hospital" className="h-16" />
  </div>
);

export function PrePrint({ d }) {
  const row = "mt-3";
  return (
    <div style={{ fontFamily: "Times New Roman, serif", fontSize: "13px", color: "#111" }}>
      <div className="border border-slate-700 p-8" style={{ pageBreakAfter: "always" }}>
        <Logo />
        <p className={row}>
          Employee File No. <Line w="140px">{d.file_no}</Line>
        </p>
        <p className="mt-2 text-center text-[15px] font-bold">Pre-Employment Assessment</p>
        <p className="mt-3 font-semibold italic underline">Part A: Employee Information</p>
        <p className={row}>
          Employee Name: <Line w="300px">{d.name}</Line> &nbsp; Sex: <Box on={d.sex === "Female"} /> Female <Box on={d.sex === "Male"} /> Male
        </p>
        <p className={row}>
          Nationality: <Line w="220px">{d.nationality}</Line> Employee ID: <Line w="160px">{d.employee_no}</Line>
        </p>
        <p className={row}>
          Phone No. : <Line w="220px">{d.phone}</Line>
        </p>
        <p className={row}>
          Designation: {DESIGNATIONS.map((x) => (
            <span key={x} className="me-3">
              <Box on={d.designation === x} /> {x}
            </span>
          ))}
          others <Line w="140px">{!d.designation ? d.designation_other : ""}</Line>
        </p>
        <p className="mt-4 font-semibold italic underline">Part B: Medical History:</p>
        <p className={row}>Any current medical problems requiring treatment or follow up:</p>
        <p className="mt-2">
          {CONDITIONS.map(([k, l]) => (
            <span key={k} className="me-4">
              <Box on={d.conditions?.[k]} /> {l}
            </span>
          ))}
        </p>
        <p className={row}>
          Any other illness <Line w="260px">{d.other_illness}</Line>
        </p>
        <p className="mt-4 font-semibold italic underline">Part C: Medication and Allergies</p>
        <p className={row}>
          Current Medication (if any): <Line w="400px">{d.medication}</Line>
        </p>
        <p className={row}>
          Any allergies: Drugs <Line w="220px">{d.allergy_drugs}</Line> Latex <Line w="120px">{d.allergy_latex}</Line>
        </p>
        <p className={row}>
          Any serious injury or surgeries in the last 5 years: <Line w="220px">{d.injury_surgery}</Line>
        </p>
        <p className={row}>
          Blood Group: <Line w="160px">{d.blood_group}</Line>
        </p>
        <p className={row}>
          Any blood transfusion received in the past: <b>{d.transfusion || "No"}</b> (if Yes give details)
        </p>
        <p className="mt-2 ps-10">
          Year when transfusion received: <Line w="100px">{d.transfusion_year}</Line> Reason: <Line w="160px">{d.transfusion_reason}</Line>
        </p>
        <p className="mt-2 ps-10">
          Component transfused: <Line w="140px">{d.transfusion_component}</Line> Number of units: <Line w="80px">{d.transfusion_units}</Line>
        </p>
        <p className={row}>
          Vaccination history (tick if vaccinated): <Box on={d.vaccines?.hbv} /> HBV vaccine &nbsp; <Box on={d.vaccines?.mmr} /> MMR Vaccine &nbsp; <Box on={d.vaccines?.varicella} /> Varicella vaccine
        </p>
        <p className={row}>
          Immune status for HBV (if known): <Line w="200px">{d.hbv_immune}</Line>
        </p>
        <p className={row}>
          Any other health related information you would like to disclose: <Line w="200px">{d.other_info}</Line>
        </p>
        <p className="mt-4 text-center font-bold">Part D: Employee acknowledgement and signature</p>
        <p className="italic">I declare that the information provided above is true to the best of my knowledge and I understand that this information will be held strictly confidential.</p>
        <p className={row}>
          Employee Signature: <Line w="300px" /> Date: <Line w="140px">{fmtDate(d.date)}</Line>
        </p>
      </div>
      <div className="mt-6 border border-slate-700 p-8">
        <Logo />
        <p className="mt-4">
          Employee Name: <Line w="300px">{d.name}</Line> &nbsp; Employee File No. <Line w="120px">{d.file_no}</Line>
        </p>
        <p className="mt-4 font-semibold italic underline">Clinical Examination:</p>
        <ul className="ms-6 list-disc">
          {EXAMS.map(([k, l]) => (
            <li key={k} className="mt-3">
              <b>{l}:</b> <Line w="420px">{d.exam?.[k]}</Line>
            </li>
          ))}
        </ul>
        <p className="mt-4 font-semibold italic underline">Investigation:</p>
        <ul className="ms-6 list-disc">
          {LABS.map(([k, l]) => (
            <li key={k} className="mt-3">
              <b>{l} :</b> <Line w="360px">{d.labs?.[k]}</Line>
            </li>
          ))}
        </ul>
        <p className="mt-16 font-bold">
          Employee Health Physician Name and Signature: <Line w="260px">{d.physician_name}</Line>
        </p>
      </div>
    </div>
  );
}

export function PpdPrint({ emp, status, neg, pos }) {
  const cell = "border border-slate-700 px-3 py-2";
  const tested = !!status?.ppd_test_date;
  return (
    <div className="p-8" style={{ fontFamily: "Arial, sans-serif", fontSize: "13px", color: "#111" }}>
      <Logo />
      <p className="mt-2 text-center font-bold">TUBERCULIN SKIN TEST (PPD) / TB EXPOSURE RISK QUESTIONNAIRE</p>
      <p className="mt-4 font-bold underline">Patient Information</p>
      <p className="ms-4">Name : {emp.name}</p>
      <p className="ms-4">EMP ID : {emp.employee_no}</p>
      <p className="ms-4">FILE NO : {emp.file_no}</p>
      <table className="mt-3 w-full border-collapse">
        <tbody>
          {[
            "1. Do you have a persistent cough (3 weeks or more), fever, night sweats, fatigue, loss of appetite, or weight loss?",
            "2. Have you ever lived with or been in close contact with a person known or suspected of being sick with TB?",
          ].map((q) => (
            <tr key={q}>
              <td className={`${cell} text-center font-semibold`}>{q}</td>
              <td className={`${cell} w-20 text-center`}>Yes</td>
              <td className={`${cell} w-20 text-center font-semibold`}>{tested ? "✓ No" : "No"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table className="mt-5 w-full border-collapse">
        <tbody>
          <tr>
            <td colSpan={3} className={`${cell} bg-slate-200 text-center font-bold`}>
              Test Administration &amp; Results
            </td>
          </tr>
          <tr>
            <td className={`${cell} text-center font-semibold`}>Date of test administered</td>
            <td colSpan={2} className={`${cell} text-center`}>
              {fmtDate(status?.ppd_test_date)}
            </td>
          </tr>
          <tr>
            <td className={`${cell} text-center font-semibold`}>Date of Review</td>
            <td colSpan={2} className={`${cell} text-center`}></td>
          </tr>
          <tr>
            <td className={`${cell} text-center font-semibold`}>MM induration</td>
            <td colSpan={2} className={`${cell} text-center`}>
              {neg ? "Within normal range (< 10 mm)" : ""}
            </td>
          </tr>
          <tr>
            <td className={`${cell} text-center font-semibold`}>Result</td>
            <td className={`${cell} text-center font-bold`}>{pos ? "✓ " : ""}POSITIVE</td>
            <td className={`${cell} text-center font-bold`}>{neg ? "✓ " : ""}NEGATIVE</td>
          </tr>
        </tbody>
      </table>
      <p className="mt-5 font-bold underline">Clinical Staff</p>
      <table className="w-full border-collapse">
        <tbody>
          <tr>
            <td className={`${cell} bg-slate-200 text-center font-bold`}>Role</td>
            <td className={`${cell} bg-slate-200 text-center font-bold`}>Name</td>
            <td className={`${cell} bg-slate-200 text-center font-bold`}>ID Number</td>
          </tr>
          {["Given by", "Read by"].map((r) => (
            <tr key={r}>
              <td className={cell}>{r}</td>
              <td className={cell}></td>
              <td className={cell}></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-5 text-center font-bold underline">Physician Comment/s</p>
      <div className="h-32 border border-slate-700 p-3">{neg ? "Negative — repeat yearly" : pos ? "Positive — refer for evaluation" : ""}</div>
    </div>
  );
}
