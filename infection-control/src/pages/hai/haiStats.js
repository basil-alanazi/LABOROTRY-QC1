// HAI report numbers, computed from the surveillance data (no manual counting).
//
// Days are counted per calendar day the patient / device was present:
// from the start date up to the day before the end date (the start day counts,
// the end day doesn't), and at least one day. A device with no removal date
// stops when the patient left the unit (discharge / transfer to an
// unmonitored ward); if the patient is still in, it runs to today.

export const BENCHMARKS = {
  // Same targets as the Monthly IPC Indicator page.
  cauti_icu: { nhsn: 1.71, moh: 0.54 },
  clabsi_icu: { nhsn: 0.8, moh: 0.95 },
  vae_icu: { nhsn: 1.71, moh: 0.54 },
  clabsi_nicu: { nhsn: 0.8, moh: 0.95 },
  vae_nicu: { nhsn: 7.76, moh: 2.57 },
};

const DAY = 86400000;
const toDay = (iso) => (iso ? Math.floor(Date.parse(String(iso).slice(0, 10) + "T00:00:00Z") / DAY) : null);
const todayDay = () => toDay(new Date().toISOString().slice(0, 10));

export function monthKeys(year) {
  return Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`);
}
export const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function periodMonths(year, period) {
  const all = monthKeys(year);
  if (period === "year") return all;
  if (period.startsWith("Q")) {
    const q = Number(period[1]) - 1;
    return all.slice(q * 3, q * 3 + 3);
  }
  return [`${year}-${period}`];
}
function monthRange(mk) {
  const [y, m] = mk.split("-").map(Number);
  const start = Date.UTC(y, m - 1, 1) / DAY;
  const end = Date.UTC(y, m, 1) / DAY; // exclusive
  return [start, end];
}
// days of [a, b) that fall in month mk
function overlap(a, b, mk) {
  const [s, e] = monthRange(mk);
  return Math.max(0, Math.min(b, e) - Math.max(a, s));
}

function stayOf(p) {
  const start = toDay(p.unit_admission_date || p.hospital_admission_date);
  if (start == null) return null;
  let end = toDay(p.date_of_discharge);
  if (end == null) end = todayDay() + 1;
  if (end <= start) end = start + 1;
  return [start, end];
}
// Device days only count while the patient is in the unit: a device put in
// before the unit admission starts counting on the admission day, and one
// removed after the patient left stops on the day they left.
function deviceOf(p, ins, rem) {
  let start = toDay(p[ins]);
  if (start == null) return null;
  const stay = stayOf(p);
  let end = toDay(p[rem]);
  if (end == null) end = stay ? stay[1] : todayDay() + 1;
  if (end <= start) end = start + 1;
  if (!stay) return [start, end];
  const s = Math.max(start, stay[0]);
  const e = Math.min(end, stay[1]);
  if (e > s) return [s, e];
  // Put in / taken out on the admission or discharge day itself: still one
  // device day, if the device dates touch the stay at all.
  const lastStayDay = stay[1] - 1;
  const devLast = toDay(p[rem]) ?? start;
  if (start <= lastStayDay + 1 && devLast >= stay[0]) {
    const day = Math.min(Math.max(start, stay[0]), lastStayDay);
    return [day, day + 1];
  }
  return null;
}

const DEVICES = {
  CAUTI: ["urinary_catheter_insertion", "urinary_catheter_removed"],
  CLABSI: ["central_line_insertion", "central_line_removed"],
  VAE: ["ventilator_insertion", "ventilator_removed"],
};

function eventMonth(p) {
  return String(p.date_onset_symptoms || p.unit_admission_date || "").slice(0, 7);
}

// Per-month figures for one ICU unit (list of its patients).
export function icuMonthly(patients, months) {
  return months.map((mk) => {
    const row = { month: mk, admissions: 0, patientDays: 0, patients: [], admitted: [] };
    for (const [ev] of Object.entries(DEVICES)) row[ev] = { days: 0, cases: 0, patients: [], casesList: [] };
    for (const p of patients) {
      const stay = stayOf(p);
      if (!stay) continue;
      const pd = overlap(stay[0], stay[1], mk);
      if (pd > 0) {
        row.patientDays += pd;
        row.patients.push(p);
      }
      if (String(p.unit_admission_date || "").slice(0, 7) === mk) {
        row.admissions++;
        row.admitted.push(p);
      }
      for (const [ev, [ins, rem]] of Object.entries(DEVICES)) {
        const dv = deviceOf(p, ins, rem);
        if (dv) {
          const d = overlap(dv[0], dv[1], mk);
          if (d > 0) {
            row[ev].days += d;
            row[ev].patients.push(p);
          }
        }
        if (p.hai_detected && (p.hai_event_types ?? []).includes(ev) && eventMonth(p) === mk) {
          row[ev].cases++;
          row[ev].casesList.push(p);
        }
      }
    }
    return row;
  });
}

export const rate = (cases, days) => (days > 0 ? Math.round((cases / days) * 1000 * 100) / 100 : 0);
export const ratio = (a, b) => (b > 0 ? Math.round((a / b) * 100) / 100 : 0);
export const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

export function sumRows(rows) {
  const t = { admissions: 0, patientDays: 0, patients: new Set(), admitted: [] };
  for (const ev of Object.keys(DEVICES)) t[ev] = { days: 0, cases: 0, patients: new Set(), casesList: [] };
  for (const r of rows) {
    t.admissions += r.admissions;
    t.patientDays += r.patientDays;
    r.patients.forEach((p) => t.patients.add(p));
    t.admitted.push(...r.admitted);
    for (const ev of Object.keys(DEVICES)) {
      t[ev].days += r[ev].days;
      t[ev].cases += r[ev].cases;
      r[ev].patients.forEach((p) => t[ev].patients.add(p));
      t[ev].casesList.push(...r[ev].casesList);
    }
  }
  t.patients = [...t.patients];
  for (const ev of Object.keys(DEVICES)) t[ev].patients = [...t[ev].patients];
  return t;
}

// Caesarean sections are typed many ways ("LSCS 2ND TIME", "C-section"…);
// a blank type counts as LSCS because only LSCS is under surveillance so far.
export function isLscs(type) {
  const t = String(type || "").trim();
  return !t || /lscs|c[\s-]*s(ection)?\b|caesar|cesar/i.test(t);
}
export function procedureGroup(type) {
  const t = String(type || "").trim();
  if (isLscs(t)) return "LSCS";
  return t.replace(/\s+/g, " ");
}

// SSI: procedures by the month of the operation.
export function ssiMonthly(cases, months) {
  return months.map((mk) => {
    const list = cases.filter((c) => String(c.date_of_procedure || "").slice(0, 7) === mk);
    const ssi = list.filter((c) => c.ssi_detected);
    return { month: mk, total: list.length, ssi: ssi.length, list, ssiList: ssi };
  });
}
export function ssiByProcedure(cases, months) {
  const set = new Set(months);
  const by = new Map();
  for (const c of cases) {
    if (!set.has(String(c.date_of_procedure || "").slice(0, 7))) continue;
    const k = procedureGroup(c.surgical_procedure_type);
    const e = by.get(k) || { type: k, total: 0, ssi: 0, list: [], ssiList: [] };
    e.total++;
    e.list.push(c);
    if (c.ssi_detected) e.ssi++, e.ssiList.push(c);
    by.set(k, e);
  }
  return [...by.values()].sort((a, b) => b.total - a.total);
}

// Hand hygiene: correct actions ÷ opportunities, per month.
export function hhMonthly(obs, months) {
  return months.map((mk) => {
    const list = obs.filter((o) => String(o.date || "").slice(0, 7) === mk);
    const opp = list.reduce((n, o) => n + (Number(o.total_opportunities) || 0), 0);
    const ok = list.reduce((n, o) => n + (Number(o.compliant) || 0), 0);
    return { month: mk, sessions: list.length, opportunities: opp, compliant: ok, pct: pct(ok, opp) };
  });
}

// MDRO isolates per classification for the period (first isolate per patient + organism).
export function mdroSummary(isolates, months) {
  const set = new Set(months);
  const seen = new Set();
  const by = new Map();
  for (const iso of isolates) {
    const d = iso.data || {};
    const m = String(d.collectedAt || iso.collected_at || "").slice(0, 7);
    if (!set.has(m) || !d.mdro || d.screening || d.contaminant) continue;
    const key = `${d.mrn}|${d.organism}|${d.mdro}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const e = by.get(d.mdro) || { mdro: d.mdro, total: 0, organisms: new Map() };
    e.total++;
    e.organisms.set(d.organism, (e.organisms.get(d.organism) || 0) + 1);
    by.set(d.mdro, e);
  }
  return [...by.values()].sort((a, b) => b.total - a.total);
}

// One patient's days inside one month (for the monthly ICU sheet): stay days
// and each device's days, counted the same way as the report.
export function patientMonth(p, mk) {
  const stay = stayOf(p);
  const out = { patientDays: stay ? overlap(stay[0], stay[1], mk) : 0, fromBefore: false, stillIn: !p.date_of_discharge };
  if (stay) out.fromBefore = stay[0] < monthRange(mk)[0];
  for (const [ev, [ins, rem]] of Object.entries(DEVICES)) {
    const dv = deviceOf(p, ins, rem);
    out[ev] = dv ? overlap(dv[0], dv[1], mk) : 0;
  }
  out.present = out.patientDays > 0 || out.CAUTI > 0 || out.CLABSI > 0 || out.VAE > 0;
  return out;
}
