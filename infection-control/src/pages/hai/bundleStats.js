// Care bundle compliance, computed from the saved bundle forms.
//
// Each daily (or per-shift) row of a form is one check. A check counts as
// compliant only when every step answered was "Yes" (all-or-none): one "No"
// makes the whole check non-compliant. "N/A" and blank steps are left out; a
// row with no Yes/No answer at all is not counted.
// The insertion checklist is counted once per form, the same way, in the
// month the device was inserted.

import { BUNDLE_TYPES } from "../../components/hai/careBundleConfigs";

export const BUNDLE_TARGET = 95;
export const DAILY_BUNDLES = BUNDLE_TYPES.filter((b) => b.dailyItems?.length);

const pctOf = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

function judge(values, items) {
  let answered = 0;
  const missed = [];
  for (const it of items) {
    const v = values?.[it.key];
    if (v === "yes") answered++;
    else if (v === "no") {
      answered++;
      missed.push(it);
    }
  }
  return answered ? { ok: missed.length === 0, missed } : null;
}

function insertionMonth(form) {
  const h = form.header ?? {};
  const d = h.inserted_date || h.insertion_date || h.admission_date || form.daily_rows?.[0]?.date || form.created_at;
  return String(d || "").slice(0, 7);
}

// One bundle type → per-month figures, a total, and per-step compliance.
export function bundleCompliance(forms, cfg, months) {
  const set = new Set(months);
  const rows = months.map((m) => ({ month: m, checks: 0, ok: 0, failed: [], ins: 0, insOk: 0, patients: new Set() }));
  const byMonth = Object.fromEntries(rows.map((r) => [r.month, r]));
  const steps = cfg.dailyItems.map((it) => ({ ...it, yes: 0, total: 0 }));
  const insSteps = (cfg.insertionChecklist ?? []).map((it) => ({ ...it, yes: 0, total: 0 }));

  for (const f of forms) {
    const who = f.header?.patient_name || f.header?.file_no || f.id;
    for (const d of f.daily_rows ?? []) {
      const m = String(d.date || "").slice(0, 7);
      if (!set.has(m)) continue;
      const res = judge(d.values, cfg.dailyItems);
      if (!res) continue;
      const r = byMonth[m];
      r.checks++;
      r.patients.add(who);
      if (res.ok) r.ok++;
      else r.failed.push({ form: f, date: d.date, shift: d.shift, missed: res.missed.map((x) => x.label) });
      for (const s of steps) {
        const v = d.values?.[s.key];
        if (v === "yes" || v === "no") {
          s.total++;
          if (v === "yes") s.yes++;
        }
      }
    }
    if (cfg.insertionChecklist?.length) {
      const m = insertionMonth(f);
      const res = set.has(m) ? judge(f.insertion_checklist, cfg.insertionChecklist) : null;
      if (res) {
        byMonth[m].ins++;
        if (res.ok) byMonth[m].insOk++;
        for (const s of insSteps) {
          const v = f.insertion_checklist?.[s.key];
          if (v === "yes" || v === "no") {
            s.total++;
            if (v === "yes") s.yes++;
          }
        }
      }
    }
  }

  for (const r of rows) {
    r.pct = pctOf(r.ok, r.checks);
    r.insPct = pctOf(r.insOk, r.ins);
    r.patients = r.patients.size;
  }
  const total = {
    checks: rows.reduce((n, r) => n + r.checks, 0),
    ok: rows.reduce((n, r) => n + r.ok, 0),
    ins: rows.reduce((n, r) => n + r.ins, 0),
    insOk: rows.reduce((n, r) => n + r.insOk, 0),
    failed: rows.flatMap((r) => r.failed),
  };
  total.pct = pctOf(total.ok, total.checks);
  total.insPct = pctOf(total.insOk, total.ins);
  for (const s of [...steps, ...insSteps]) s.pct = pctOf(s.yes, s.total);
  return { rows, total, steps, insSteps };
}

export const complianceTone = (p) =>
  p == null ? "bg-slate-100 text-slate-500" : p >= BUNDLE_TARGET ? "bg-emerald-100 text-emerald-800" : p >= 80 ? "bg-amber-100 text-amber-800" : "bg-red-100 text-red-700";

// SSI bundle: one form per operation, judged by the IPC Department Review.
// Compliant when overall compliance is Yes, or all 7 components are Yes / N/A.
export const SSI_IPC_ITEMS = [
  ["antibiotic_1h_before", "Antibiotic within 1 h before incision"],
  ["prophylaxis_policy_consistent", "Antibiotic consistent with policy"],
  ["discontinued_24h", "Antibiotic stopped within 24 h"],
  ["hair_removal_appropriate", "Appropriate hair removal"],
  ["glucose_control", "Glucose control"],
  ["normothermia", "Normothermia"],
  ["antiseptic_solution", "Appropriate antiseptic solution"],
];
function ipcSection(f) {
  const secs = f.sections ?? [];
  return secs.find((x) => x?.checklist && SSI_IPC_ITEMS.some(([k]) => k in x.checklist)) || secs[4] || null;
}
// "yes" | "no" | "pending" (some component still blank)
export function ssiIpcStatus(f) {
  const sec = ipcSection(f);
  const vals = SSI_IPC_ITEMS.map(([k]) => sec?.checklist?.[k]?.value);
  // a component marked No / Not documented always makes it non-compliant,
  // whatever the overall box says
  if (vals.some((v) => v === "no" || v === "not_documented")) return "no";
  const overall = sec?.fields?.overall_compliance;
  if (overall === "yes" || overall === "no") return overall;
  return vals.every((v) => v === "yes" || v === "na") ? "yes" : "pending";
}
export const ssiIpcCompliant = (f) => ssiIpcStatus(f) === "yes";

export function ssiCompliance(forms, months) {
  const set = new Set(months);
  const rows = months.map((m) => ({ month: m, forms: 0, ok: 0, no: 0, pending: 0, pct: null }));
  const byMonth = Object.fromEntries(rows.map((r) => [r.month, r]));
  const steps = SSI_IPC_ITEMS.map(([key, label]) => ({ key, label, yes: 0, total: 0, blank: 0 }));
  const failed = [];
  for (const f of forms) {
    const m = String(f.header?.surgery_date || "").slice(0, 7);
    if (!set.has(m)) continue;
    const r = byMonth[m];
    r.forms++;
    const st = ssiIpcStatus(f);
    if (st === "yes") r.ok++;
    else if (st === "no") r.no++;
    else r.pending++;
    const sec = ipcSection(f);
    const missed = [];
    for (const s of steps) {
      const v = sec?.checklist?.[s.key]?.value;
      if (v === "yes" || v === "no" || v === "not_documented") {
        s.total++;
        if (v === "yes") s.yes++;
        else missed.push(s.label);
      } else if (v !== "na") {
        s.blank++;
        missed.push(`${s.label} (blank)`);
      }
    }
    if (st !== "yes") failed.push({ form: f, date: f.header?.surgery_date, status: st, missed });
  }
  for (const r of rows) r.pct = pctOf(r.ok, r.forms);
  const sum = (k) => rows.reduce((n, r) => n + r[k], 0);
  const total = { forms: sum("forms"), ok: sum("ok"), no: sum("no"), pending: sum("pending") };
  total.pct = pctOf(total.ok, total.forms);
  for (const s of steps) s.pct = pctOf(s.yes, s.total);
  failed.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return { rows, total, steps, failed };
}

// --- Key performance indicators -------------------------------------------
// What the bundle summary shows as KPIs and "where the problems are": how many
// device days were actually checked, compliance against the previous period,
// and compliance split by unit, by shift and by step.

const unitOf = (f) => String(f.header?.department || f.header?.unit || f.header?.ward_unit || f.header?.inserted_department || "—").trim() || "—";

function judgeRow(values, items) {
  let answered = 0;
  const missed = [];
  for (const it of items) {
    const v = values?.[it.key];
    if (v === "yes" || v === "no") answered++;
    if (v === "no") missed.push(it.key);
  }
  return answered ? { ok: missed.length === 0, missed } : null;
}

function groupPct(map) {
  return [...map.entries()]
    .map(([name, g]) => ({ name, checks: g.checks, ok: g.ok, pct: pctOf(g.ok, g.checks) }))
    .filter((g) => g.checks > 0)
    .sort((a, b) => a.pct - b.pct);
}

export function bundleKpis(forms, cfg, months, prevMonths) {
  const set = new Set(months);
  const prev = new Set(prevMonths ?? []);
  let rows = 0;
  let checked = 0;
  let ok = 0;
  let prevChecks = 0;
  let prevOk = 0;
  const byUnit = new Map();
  const byShift = new Map();
  const misses = new Map(cfg.dailyItems.map((it) => [it.key, 0]));
  const patients = new Set();
  for (const f of forms) {
    for (const d of f.daily_rows ?? []) {
      const m = String(d.date || "").slice(0, 7);
      const res = judgeRow(d.values, cfg.dailyItems);
      if (prev.has(m) && res) {
        prevChecks++;
        if (res.ok) prevOk++;
      }
      if (!set.has(m)) continue;
      rows++;
      if (!res) continue;
      checked++;
      if (res.ok) ok++;
      patients.add(f.header?.file_no || f.header?.patient_name || f.id);
      for (const k of res.missed) misses.set(k, misses.get(k) + 1);
      const u = unitOf(f);
      if (!byUnit.has(u)) byUnit.set(u, { checks: 0, ok: 0 });
      byUnit.get(u).checks++;
      if (res.ok) byUnit.get(u).ok++;
      if (d.shift) {
        if (!byShift.has(d.shift)) byShift.set(d.shift, { checks: 0, ok: 0 });
        byShift.get(d.shift).checks++;
        if (res.ok) byShift.get(d.shift).ok++;
      }
    }
  }
  const missList = cfg.dailyItems
    .map((it) => ({ key: it.key, label: it.label, count: misses.get(it.key) }))
    .filter((x) => x.count > 0)
    .sort((a, b) => b.count - a.count);
  return {
    rows,
    checked,
    documented: pctOf(checked, rows),
    pct: pctOf(ok, checked),
    prevPct: pctOf(prevOk, prevChecks),
    patients: patients.size,
    byUnit: groupPct(byUnit),
    byShift: groupPct(byShift),
    misses: missList,
  };
}

const surgeonOf = (f) => {
  for (const s of f.sections ?? []) if (s?.fields?.surgeon_name) return String(s.fields.surgeon_name).trim();
  return "—";
};

export function ssiKpis(forms, months, prevMonths, groupOf = surgeonOf) {
  const set = new Set(months);
  const prev = new Set(prevMonths ?? []);
  let n = 0;
  let ok = 0;
  let done = 0;
  let prevN = 0;
  let prevOk = 0;
  const bySurgeon = new Map();
  const misses = new Map(SSI_IPC_ITEMS.map(([k]) => [k, 0]));
  for (const f of forms) {
    const m = String(f.header?.surgery_date || "").slice(0, 7);
    const st = ssiIpcStatus(f);
    if (prev.has(m) && st !== "pending") {
      prevN++;
      if (st === "yes") prevOk++;
    }
    if (!set.has(m)) continue;
    n++;
    if (st === "pending") continue;
    done++;
    if (st === "yes") ok++;
    const s = groupOf(f);
    if (!bySurgeon.has(s)) bySurgeon.set(s, { checks: 0, ok: 0 });
    bySurgeon.get(s).checks++;
    if (st === "yes") bySurgeon.get(s).ok++;
    const sec = ipcSection(f);
    for (const [k] of SSI_IPC_ITEMS) {
      const v = sec?.checklist?.[k]?.value;
      if (v === "no" || v === "not_documented") misses.set(k, misses.get(k) + 1);
    }
  }
  return {
    rows: n,
    checked: done,
    documented: pctOf(done, n),
    pct: pctOf(ok, done),
    prevPct: pctOf(prevOk, prevN),
    patients: n,
    byUnit: groupPct(bySurgeon),
    byShift: [],
    misses: SSI_IPC_ITEMS.map(([key, label]) => ({ key, label, count: misses.get(key) })).filter((x) => x.count > 0).sort((a, b) => b.count - a.count),
  };
}

// the period just before `months`, same length
export const wardOfForm = (f) => String(f.header?.department || "—");

export function previousMonths(months) {
  if (!months.length) return [];
  const [y, m] = months[0].split("-").map(Number);
  return months.map((_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - months.length + i, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  });
}
