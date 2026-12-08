// This private report is aggregate-only. Never return patient/form rows.
import { ApiError } from "./query.js";
import { isLscs, monthKeys } from "../../src/pages/hai/haiStats.js";

const CHECKLIST = [
  "antibiotic_1h_before", "prophylaxis_policy_consistent", "discontinued_24h",
  "hair_removal_appropriate", "glucose_control", "normothermia", "antiseptic_solution",
];

function auditReview(serialized) {
  const sections = JSON.parse(serialized || "[]");
  if (!Array.isArray(sections)) return { status: "pending", answers: CHECKLIST.map(() => undefined) };
  const review = sections.find((s) => CHECKLIST.some((k) => Object.hasOwn(s?.checklist ?? {}, k))) ?? sections[4];
  const answers = CHECKLIST.map((k) => review?.checklist?.[k]?.value);
  if (review?.fields?.overall_compliance === "no" || answers.includes("no") || answers.includes("not_documented")) {
    return { status: "noncompliant", answers };
  }
  const status = answers.includes("yes") && answers.every((x) => x === "yes" || x === "na")
    ? "compliant" : "pending";
  return { status, answers };
}

export async function readYaminSsiDashboard(db, session, yearParam) {
  if (!session) throw new ApiError("Sign in required", "AUTH");
  // role, username and password-change status come from the active D1 account,
  // not from browser session fields or parameters supplied by the caller.
  if (session.role !== "owner" || session.username?.toLowerCase() !== "yamin" || session.mustChangePassword) {
    throw new ApiError("Not allowed", "FORBIDDEN");
  }

  const thisYear = new Date().getUTCFullYear();
  const year = Number(yearParam);
  if (!/^[0-9]{4}$/.test(yearParam ?? "") || year < 2000 || year > thisYear) {
    throw new ApiError("Invalid reporting year", "INVALID_YEAR");
  }
  const start = `${year}-01-01`;
  const end = `${year + 1}-01-01`;
  const [surgeryResult, bundleResult] = await db.batch([
    db.prepare(`
      SELECT substr(date_of_procedure, 1, 7) AS month, surgical_procedure_type AS procedure_type,
             count(*) AS operations, sum(CASE WHEN ssi_detected = 1 THEN 1 ELSE 0 END) AS flagged
        FROM hai_ssi_surveillance
       WHERE deleted = 0 AND date_of_procedure >= ? AND date_of_procedure < ?
       GROUP BY 1, 2
    `).bind(start, end),
    db.prepare(`
      SELECT substr(json_extract(header, '$.surgery_date'), 1, 7) AS month, sections
        FROM hai_care_bundle_forms
       WHERE bundle_type = 'ssi_bundle' AND deleted = 0
         AND json_extract(header, '$.surgery_date') >= ?
         AND json_extract(header, '$.surgery_date') < ?
    `).bind(start, end),
  ]);

  const months = monthKeys(year).map((month) => ({
    month, operations: 0, flagged: 0, unclassified: 0, compliant: 0, noncompliant: 0, pending: 0,
    checks: CHECKLIST.map((key) => ({ key, blank: 0, notDocumented: 0, no: 0 })),
  }));
  const byMonth = new Map(months.map((m) => [m.month, m]));
  for (const { month, procedure_type, operations, flagged } of surgeryResult.results) {
    const row = byMonth.get(month);
    if (!row) continue;
    if (!procedure_type?.trim()) row.unclassified += operations;
    else if (isLscs(procedure_type)) {
      row.operations += operations;
      row.flagged += flagged;
    }
  }
  for (const { month, sections } of bundleResult.results) {
    const row = byMonth.get(month);
    if (!row) continue;
    const { status, answers } = auditReview(sections);
    row[status]++;
    answers.forEach((value, i) => {
      if (value === "no") row.checks[i].no++;
      else if (value === "not_documented") row.checks[i].notDocumented++;
      else if (value !== "yes" && value !== "na") row.checks[i].blank++;
    });
  }
  return { year, months };
}
