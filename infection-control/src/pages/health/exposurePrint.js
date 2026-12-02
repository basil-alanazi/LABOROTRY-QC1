// Printable exposure follow-up: one page per employee, or a list of many.
import { fmtDate } from "../../lib/dates";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const d = (v) => (v ? fmtDate(v) : "");
const STATUS = { suspected: "Suspected", confirmed: "Confirmed", ruled_out: "Ruled out" };
const OUTCOME = { open: "Under follow-up", cleared: "Cleared — no infection", infected: "Became infected" };

const CSS = `
@page{size:A4;margin:12mm}
body{font-family:Arial,Tahoma,sans-serif;font-size:11.5px;color:#111;margin:0}
h1{font-size:16px;margin:0}h2{font-size:13px;margin:2px 0 10px;color:#333;font-weight:normal}
.head{display:flex;justify-content:space-between;border-bottom:2px solid #333;padding-bottom:6px;margin-bottom:10px}
table{width:100%;border-collapse:collapse;margin:6px 0 10px}
th,td{border:1px solid #888;padding:4px 6px;text-align:left;vertical-align:top}
th{background:#eef2f3}
.grid td:first-child{width:28%;background:#f7f7f7;font-weight:bold}
.sec{font-weight:bold;margin-top:10px}
.sig{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-top:28px}
.sig div{border-top:1px solid #333;padding-top:3px}
.page{page-break-after:always}.page:last-child{page-break-after:auto}
`;

function header(title) {
  return `<div class="head"><div><h1>Rabia Hospital — Infection Control Department</h1><h2>${esc(title)}</h2></div><div>Printed: ${esc(fmtDate(new Date().toISOString().slice(0, 10)))}</div></div>`;
}

function onePage(r, e) {
  const meds = r.prophylaxis ?? [];
  const visits = r.followups ?? [];
  return `<div class="page">${header("Employee Exposure to Communicable Disease — Follow-up Form")}
<table class="grid">
<tr><td>Employee</td><td>${esc(e?.name)}</td></tr>
<tr><td>Employee No. / Department</td><td>${esc(e?.employee_no)} / ${esc(e?.department)}</td></tr>
<tr><td>Disease</td><td>${esc(r.disease_name)}</td></tr>
<tr><td>Source case status</td><td>${esc(STATUS[r.case_status] || r.case_status)}</td></tr>
<tr><td>Date of exposure</td><td>${esc(d(r.exposure_date))}</td></tr>
<tr><td>Type of exposure</td><td>${esc(r.exposure_type)}</td></tr>
<tr><td>Source</td><td>${esc(r.source)}</td></tr>
<tr><td>Outcome</td><td>${esc(OUTCOME[r.outcome] || r.outcome)}${r.next_followup ? ` — next follow-up ${esc(d(r.next_followup))}` : ""}</td></tr>
</table>
<div class="sec">Medication / prophylaxis given</div>
<table><tr><th>Medicine</th><th>Dose / how often</th><th>From</th><th>To</th></tr>
${meds.length ? meds.map((p) => `<tr><td>${esc(p.drug)}</td><td>${esc(p.dose)}</td><td>${esc(d(p.start))}</td><td>${esc(d(p.end))}</td></tr>`).join("") : `<tr><td colspan="4">None recorded</td></tr>`}
<tr><td>&nbsp;</td><td></td><td></td><td></td></tr></table>
<div class="sec">Follow-up visits</div>
<table><tr><th style="width:18%">Date</th><th style="width:30%">Result</th><th>Notes</th></tr>
${visits.map((f) => `<tr><td>${esc(d(f.date))}</td><td>${esc(f.result)}</td><td>${esc(f.note)}</td></tr>`).join("")}
<tr><td>&nbsp;</td><td></td><td></td></tr><tr><td>&nbsp;</td><td></td><td></td></tr></table>
${r.notes ? `<p><b>Notes:</b> ${esc(r.notes)}</p>` : ""}
${
  r.refused
    ? `<div class="sec" style="color:#b91c1c">Refusal</div>
<table class="grid"><tr><td>Refused</td><td>${esc(r.refusal_what)}</td></tr><tr><td>Reason</td><td>${esc(r.refusal_reason)}</td></tr>
<tr><td>Witness</td><td>${esc(r.refusal_witness)}</td></tr><tr><td>Date</td><td>${esc(d(r.refused_at))}</td></tr></table>
<p>I was informed about my exposure, the risks, and the recommended medicine / follow-up, and I refuse it of my own will. I take responsibility for this decision.</p>
${r.refusal_signature_path ? `<p><b>Employee signature:</b><br><img src="${location.origin}/files/employee-health-attachments/${r.refusal_signature_path.split("/").map(encodeURIComponent).join("/")}" style="height:70px;border:1px solid #ccc"></p>` : ""}`
    : ""
}
<div class="sig"><div>Employee signature</div><div>Employee Health physician</div><div>Infection Control</div></div>
</div>`;
}

function listPage(rows, empById, title) {
  return `<div class="page">${header(title)}
<table><tr><th>#</th><th>Employee</th><th>Emp No</th><th>Department</th><th>Disease</th><th>Status</th><th>Exposure date</th><th>Type</th><th>Medicine</th><th>Next follow-up</th><th>Outcome</th><th>Refused</th></tr>
${rows
  .map((r, i) => {
    const e = empById[r.employee_id];
    return `<tr><td>${i + 1}</td><td>${esc(e?.name)}</td><td>${esc(e?.employee_no)}</td><td>${esc(e?.department)}</td><td>${esc(r.disease_name)}</td><td>${esc(STATUS[r.case_status] || "")}</td><td>${esc(d(r.exposure_date))}</td><td>${esc(r.exposure_type)}</td><td>${esc((r.prophylaxis ?? []).map((p) => `${p.drug} ${p.dose || ""}`.trim()).join("; "))}</td><td>${esc(d(r.next_followup))}</td><td>${esc(OUTCOME[r.outcome] || "")}</td><td>${r.refused ? "Yes — " + esc(r.refusal_what) : ""}</td></tr>`;
  })
  .join("")}
</table>
<div class="sig"><div>Prepared by</div><div>Employee Health physician</div><div>Infection Control</div></div></div>`;
}

function openPrint(body, title) {
  const w = window.open("", "_blank");
  if (!w) return alert("Allow pop-ups to print");
  w.document.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>${body}<script>window.onload=()=>window.print()</script></body></html>`);
  w.document.close();
}

export function printExposureForms(rows, empById) {
  openPrint(rows.map((r) => onePage(r, empById[r.employee_id])).join(""), "Exposure follow-up forms");
}

export function printExposureList(rows, empById) {
  openPrint(listPage(rows, empById, "Employees Exposed to Communicable Disease — List"), "Exposure list");
}
