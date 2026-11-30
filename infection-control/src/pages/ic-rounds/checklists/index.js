// Department checklists for IC rounds + helpers to score a round.
import { PART1 } from "./part1.js";
import { PART2 } from "./part2.js";

// Every item gets a stable id "<department>-<n>" (n = its number on the paper form).
export const CHECKLISTS = [...PART1, ...PART2].map((c) => {
  let n = 0;
  return {
    ...c,
    sections: c.sections.map((s) => ({
      en: s.t[0],
      ar: s.t[1],
      items: s.items.map(([en, ar]) => ({ id: `${c.key}-${++n}`, n, en, ar })),
    })),
  };
});

export const CHECKLIST_BY_KEY = Object.fromEntries(CHECKLISTS.map((c) => [c.key, c]));

// The name a round is filed under, e.g. "Outpatient Clinics (OPD) — Pediatrics".
export function departmentName(template, area) {
  const c = CHECKLIST_BY_KEY[template];
  const base = c ? c.en : template;
  return area ? `${base} — ${area}` : base;
}

// Fresh answers for a checklist: every item unanswered. `naIds` = items to start switched off.
export function blankItems(template, naIds = new Set()) {
  const c = CHECKLIST_BY_KEY[template];
  if (!c) return [];
  return c.sections.flatMap((s) =>
    s.items.map((it) => ({ id: it.id, n: it.n, sec_en: s.en, sec_ar: s.ar, en: it.en, ar: it.ar, status: naIds.has(it.id) ? "na" : null, note: "" }))
  );
}

// met / not met / switched off counts and compliance % (switched-off items do not count).
export function score(items, extra = []) {
  const all = [...items, ...extra];
  const met = all.filter((i) => i.status === "met").length;
  const notMet = all.filter((i) => i.status === "not_met").length;
  const na = all.filter((i) => i.status === "na").length;
  const unanswered = all.filter((i) => !i.status).length;
  const compliance = met + notMet > 0 ? Math.round((met / (met + notMet)) * 1000) / 10 : null;
  return { met, notMet, na, unanswered, compliance };
}

export function complianceColor(pct) {
  if (pct == null) return "bg-slate-100 text-slate-500";
  if (pct >= 90) return "bg-emerald-50 text-emerald-700";
  if (pct >= 75) return "bg-amber-50 text-amber-700";
  return "bg-red-50 text-red-700";
}
