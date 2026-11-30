// Prints a saved checklist round laid out like the paper IC rounds form.
import { CHECKLIST_BY_KEY } from "./checklists/index.js";
import { fmtDate } from "../../lib/dates";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

export function printChecklist(r, lang = "en") {
  const ar = lang === "ar";
  const tpl = CHECKLIST_BY_KEY[r.template];
  const textOf = {};
  const secOf = {};
  for (const s of tpl?.sections ?? []) {
    for (const it of s.items) {
      textOf[it.id] = ar ? it.ar : it.en;
      secOf[it.id] = ar ? s.ar : s.en;
    }
  }
  const L = ar
    ? { item: "البند", notes: "ملاحظات / إجراء تصحيحي", date: "التاريخ", insp: "المفتش", head: "مسؤول القسم", ref: "المرجع", comp: "نسبة الالتزام", other: "بنود أخرى", off: "غير منطبق", follow: "متابعة مطلوبة بتاريخ", sign: "التوقيع", general: "ملاحظات عامة" }
    : { item: "Item", notes: "Notes / corrective action", date: "Date", insp: "Inspector", head: "Department in-charge", ref: "Ref.", comp: "Compliance", other: "Other items", off: "N/A", follow: "Follow-up required on", sign: "Signature", general: "General notes" };

  const groups = [];
  for (const i of r.items ?? []) {
    const sec = secOf[i.id] || i.sec_en || "";
    let g = groups.find((x) => x.sec === sec);
    if (!g) groups.push((g = { sec, rows: [] }));
    g.rows.push({ n: i.n, text: textOf[i.id] || i.en, status: i.status, note: i.note });
  }
  if ((r.extra ?? []).length) groups.push({ sec: L.other, rows: r.extra.map((x) => ({ n: "+", text: x.text, status: x.status, note: x.note })) });

  const cell = (st, want) => (st === "na" ? (want === "met" ? `<span class="na">${L.off}</span>` : "") : st === want ? "●" : "");
  const body = groups
    .map(
      (g) => `<table><thead><tr><th class="n">#</th><th>${esc(g.sec)}</th><th class="c">✔</th><th class="c">✘</th><th class="note">${L.notes}</th></tr></thead><tbody>${g.rows
        .map(
          (x) =>
            `<tr class="${x.status === "na" ? "off" : ""}"><td class="n">${esc(x.n)}</td><td>${esc(x.text)}</td><td class="c ok">${cell(x.status, "met")}</td><td class="c bad">${cell(x.status, "not_met")}</td><td class="note">${esc(x.note)}</td></tr>`
        )
        .join("")}</tbody></table>`
    )
    .join("");

  const html = `<!doctype html><html lang="${lang}" dir="${ar ? "rtl" : "ltr"}"><head><meta charset="utf-8"><title>${esc(r.department)} — ${esc(r.date)}</title>
<style>
@page{size:A4;margin:12mm}
body{font-family:Arial,Tahoma,sans-serif;font-size:11px;color:#111;margin:0}
h1{font-size:16px;margin:0 0 2px}h2{font-size:12px;margin:0 0 8px;color:#444;font-weight:normal}
.meta{display:grid;grid-template-columns:repeat(4,1fr);gap:4px 12px;border:1px solid #999;padding:6px;margin-bottom:8px}
.meta b{color:#333}
table{width:100%;border-collapse:collapse;margin-bottom:8px;page-break-inside:auto}
tr{page-break-inside:avoid}
th,td{border:1px solid #888;padding:3px 5px;vertical-align:top;text-align:start}
th{background:#e8eef0}
.n{width:22px;text-align:center}.c{width:26px;text-align:center;font-size:13px}
.ok{color:#047857}.bad{color:#b91c1c}.note{width:28%}
tr.off td{color:#999}.na{font-size:9px;color:#666}
.sum{font-size:13px;font-weight:bold;margin:6px 0}
.sig{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:18px}
.sig div{border-top:1px solid #333;padding-top:3px}
</style></head><body>
<h1>${ar ? "مستشفى ربيعة — قسم مكافحة العدوى" : "Rabia Hospital — Infection Control Department"}</h1>
<h2>${ar ? "جولة مكافحة العدوى" : "Infection Control Round"}: <b>${esc(ar && tpl ? tpl.ar + (r.area ? " — " + r.area : "") : r.department)}</b> · ${L.ref} ${esc(tpl?.ref || "")}</h2>
<div class="meta"><span><b>${L.date}:</b> ${esc(fmtDate(r.date))}</span><span><b>${L.insp}:</b> ${esc(r.done_by)}</span><span><b>${L.head}:</b> ${esc(r.dept_head || "")}</span><span><b>${L.comp}:</b> ${r.compliance == null ? "—" : r.compliance + "%"}</span></div>
${body}
<p class="sum">✔ ${r.met} · ✘ ${r.not_met} · ${L.off} ${r.na} — ${L.comp}: ${r.compliance == null ? "—" : r.compliance + "%"}</p>
${r.notes ? `<p><b>${L.general}:</b> ${esc(r.notes)}</p>` : ""}
<div class="sig"><div>${L.follow}: ${esc(r.follow_up_date ? fmtDate(r.follow_up_date) : "")}</div><div>${L.head} — ${L.sign}</div><div>${L.insp} — ${L.sign}</div></div>
<script>window.onload=()=>{window.print()}</script>
</body></html>`;
  const w = window.open("", "_blank");
  if (!w) return alert("Allow pop-ups to print");
  w.document.write(html);
  w.document.close();
}
