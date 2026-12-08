// Care bundle forms made from the ICU surveillance: every device a patient
// had in the ICU gets its bundle form (patient details + one row per device
// day), so the IPC team only ticks the checks.
//
// planBundleSync() is pure: it compares the surveillance with the existing
// forms and returns the forms to insert and the forms to update. Rows that
// already exist are never changed; new rows are added with blank answers
// (or all "yes" when fillYes is set, used once for back-filling a month).

import { BUNDLE_TYPES } from "../../components/hai/careBundleConfigs.js";
import { deviceOf } from "./haiStats.js";

const DAY = 86400000;
const dayStr = (d) => new Date(d * DAY).toISOString().slice(0, 10);
const todayDay = () => Math.floor(Date.parse(new Date().toISOString().slice(0, 10) + "T00:00:00Z") / DAY);

// [bundle type, insertion column, removal column, which ICU types]
const DEVICES = [
  ["cauti", "urinary_catheter_insertion", "urinary_catheter_removed", "all"],
  ["clabsi", "central_line_insertion", "central_line_removed", "all"],
  ["vae_icu", "ventilator_insertion", "ventilator_removed", "adult"],
  ["vae_nicu", "ventilator_insertion", "ventilator_removed", "ped"],
];

export const AUTO_BY = "auto (ICU surveillance)";

function header(type, p, ins, rem) {
  const h = { file_no: p.mrn || "", patient_name: p.patient_name || "", department: p.icu_type || "", surv_id: p.id };
  const insDate = String(p[ins] || "").slice(0, 10);
  const remDate = String(p[rem] || "").slice(0, 10);
  const adm = String(p.unit_admission_date || p.hospital_admission_date || "").slice(0, 10);
  if (type === "cauti") Object.assign(h, { admission_date: adm, insertion_date: insDate, removal_date: remDate, place_of_insertion: p.icu_type || "" });
  if (type === "clabsi") Object.assign(h, { inserted_date: insDate, inserted_department: p.icu_type || "" });
  if (type === "vae_icu") Object.assign(h, { insertion_date: insDate, removal_date: remDate, inserted_department: p.icu_type || "" });
  if (type === "vae_nicu") Object.assign(h, { unit: p.icu_type || "", admission_date: adm, insertion_date: insDate });
  return h;
}

function rowsFor(cfg, from, to, fillYes) {
  const rows = [];
  for (let d = from; d < to; d++) {
    for (const shift of cfg.shifts ?? [null]) {
      const r = { date: dayStr(d), values: {} };
      if (shift) r.shift = shift;
      cfg.dailyTextFields?.forEach((f) => (r[f.key] = ""));
      if (fillYes) cfg.dailyItems.forEach((it) => (r.values[it.key] = "yes"));
      rows.push(r);
    }
  }
  return rows;
}

// icu: surveillance rows; forms: existing bundle forms (all types);
// types: { adult: [...], ped: [...] } ICU types; opts.from / opts.to: ISO
// dates limiting which device days get rows (to is exclusive, default today+1).
export function planBundleSync(icu, forms, types, { from, to, fillYes = false } = {}) {
  const fromDay = from ? Date.parse(from + "T00:00:00Z") / DAY : -Infinity;
  const toDay = to ? Date.parse(to + "T00:00:00Z") / DAY : todayDay() + 1;
  // One form per patient device per month, like the paper sheets.
  const formMonth = (f) => f.header?.month || String(f.daily_rows?.[0]?.date || f.created_at || "").slice(0, 7);
  const bySurv = new Map();
  for (const f of forms) if (f.header?.surv_id && !f.deleted) bySurv.set(`${f.bundle_type}|${f.header.surv_id}|${formMonth(f)}`, f);
  const inserts = [];
  const updates = [];
  for (const p of icu) {
    if (p.deleted) continue;
    for (const [type, ins, rem, which] of DEVICES) {
      if (which === "adult" && !(types.adult ?? []).includes(p.icu_type)) continue;
      if (which === "ped" && !(types.ped ?? []).includes(p.icu_type)) continue;
      const range = deviceOf(p, ins, rem);
      if (!range) continue;
      const a = Math.max(range[0], fromDay);
      const b = Math.min(range[1], toDay);
      if (b <= a) continue;
      const cfg = BUNDLE_TYPES.find((x) => x.key === type);
      const byMonth = new Map();
      for (const r of rowsFor(cfg, a, b, fillYes)) {
        const mk = r.date.slice(0, 7);
        if (!byMonth.has(mk)) byMonth.set(mk, []);
        byMonth.get(mk).push(r);
      }
      for (const [mk, want] of byMonth) {
        const h = { ...header(type, p, ins, rem), month: mk };
        const existing = bySurv.get(`${type}|${p.id}|${mk}`);
        if (!existing) {
          inserts.push({ bundle_type: type, header: h, insertion_checklist: {}, daily_rows: want, comments: "", staff_name: "", created_by: AUTO_BY, updated_by: AUTO_BY });
          continue;
        }
        const have = new Set((existing.daily_rows ?? []).map((r) => `${r.date}|${r.shift ?? ""}`));
        const add = want.filter((r) => !have.has(`${r.date}|${r.shift ?? ""}`));
        const headerChanged = Object.entries(h).some(([k, v]) => v && !existing.header?.[k]);
        if (add.length || headerChanged) {
          const merged = { ...h, ...Object.fromEntries(Object.entries(existing.header ?? {}).filter(([, v]) => v)) };
          updates.push({ id: existing.id, header: merged, daily_rows: [...(existing.daily_rows ?? []), ...add] });
        }
      }
    }
  }
  return { inserts, updates };
}
