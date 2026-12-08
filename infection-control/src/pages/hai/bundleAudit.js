// Owner-only checks on the device bundle forms, from the hidden stamps the
// server keeps on each daily row (_by = account, _at = when it was ticked).

import { BUNDLE_TYPES } from "../../components/hai/careBundleConfigs.js";

const DAY = 86400000;
const EVENT = { cauti: "CAUTI", clabsi: "CLABSI", vae_icu: "VAE", vae_nicu: "VAE" };

export function bundleAudit(forms, icu, { lateDays = 1, bulkMinutes = 10, bulkRows = 4, alwaysYesMin = 30, necessityDays = 14 } = {}) {
  const alerts = [];
  const byUser = new Map();
  const survById = new Map((icu ?? []).map((p) => [p.id, p]));
  for (const f of forms) {
    const cfg = BUNDLE_TYPES.find((b) => b.key === f.bundle_type);
    if (!cfg?.dailyItems) continue;
    const who = f.header?.patient_name || f.header?.file_no || "—";
    const base = { form: f, patient: who, file: f.header?.file_no || "", type: cfg.label };
    const rows = (f.daily_rows ?? []).filter((r) => r._by && r._at);
    // late entries
    for (const r of rows) {
      const lag = (Date.parse(r._at) - Date.parse(`${r.date}T23:59:59Z`)) / DAY;
      if (lag > lateDays) alerts.push({ ...base, kind: "late", user: r._by, detail: `${r.date}${r.shift ? ` ${r.shift}` : ""} ticked on ${r._at.slice(0, 16).replace("T", " ")} (${Math.round(lag)} days late)` });
    }
    // many days ticked at the same moment
    const sorted = [...rows].sort((a, b) => a._at.localeCompare(b._at));
    for (let i = 0; i < sorted.length; i++) {
      const start = Date.parse(sorted[i]._at);
      const group = sorted.filter((r) => r._by === sorted[i]._by && Math.abs(Date.parse(r._at) - start) <= bulkMinutes * 60000);
      const dates = new Set(group.map((r) => r.date));
      if (dates.size >= bulkRows) {
        alerts.push({ ...base, kind: "bulk", user: sorted[i]._by, detail: `${dates.size} different days ticked within ${bulkMinutes} min (${sorted[i]._at.slice(0, 16).replace("T", " ")})` });
        i += group.length - 1;
      }
    }
    // ticked after the device came out
    const removed = f.header?.removal_date;
    if (removed) {
      const after = rows.filter((r) => r.date > removed);
      if (after.length) alerts.push({ ...base, kind: "after_removal", user: after[0]._by, detail: `${after.length} check(s) after removal on ${removed}` });
    }
    // infection while every check said Yes
    const p = survById.get(f.header?.surv_id);
    if (p?.hai_detected && (p.hai_event_types ?? []).includes(EVENT[f.bundle_type]) && rows.length) {
      const allYes = rows.every((r) => cfg.dailyItems.every((it) => ["yes", "na", undefined, ""].includes(r.values?.[it.key])));
      if (allYes) alerts.push({ ...base, kind: "hai_all_yes", user: [...new Set(rows.map((r) => r._by))].join(", "), detail: `${EVENT[f.bundle_type]} recorded in surveillance, but every check was Yes` });
    }
    // catheter kept long while "necessity reviewed" ticked Yes daily
    if (f.bundle_type === "cauti") {
      const days = new Set(rows.filter((r) => r.values?.review_necessity === "yes").map((r) => r.date));
      if (days.size >= necessityDays) alerts.push({ ...base, kind: "necessity", user: [...new Set(rows.map((r) => r._by))].join(", "), detail: `"Review catheter necessity daily" ticked Yes on ${days.size} days while the catheter stayed in` });
    }
    // per-account totals
    for (const r of rows) {
      const u = byUser.get(r._by) ?? { user: r._by, checks: 0, allYes: 0 };
      u.checks++;
      if (cfg.dailyItems.every((it) => r.values?.[it.key] === "yes")) u.allYes++;
      byUser.set(r._by, u);
    }
  }
  const users = [...byUser.values()].map((u) => ({ ...u, pct: Math.round((u.allYes / u.checks) * 100) })).sort((a, b) => b.checks - a.checks);
  for (const u of users) if (u.checks >= alwaysYesMin && u.allYes === u.checks) alerts.push({ kind: "always_yes", user: u.user, patient: "—", type: "All bundles", detail: `${u.checks} checks, every single one all-Yes` });
  return { alerts, users };
}

export const AUDIT_LABELS = {
  late: "Filled late",
  bulk: "Filled in bulk",
  after_removal: "Ticked after removal",
  hai_all_yes: "Infection but all Yes",
  necessity: "Necessity always Yes",
  always_yes: "Always all-Yes",
};
