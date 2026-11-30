// Who may run which query.
//
// Signed-in accounts keep the same access they had on Supabase (the pages
// themselves decide what each role sees), with two server-side tightenings:
//   * password hashes are never readable or filterable, and
//   * only Owner/IC accounts can create, edit or delete user accounts —
//     everyone else may only change their own password.
// Without a session, only what the public QR pages need is allowed
// (employee profile + taking the IC knowledge test).
import { ApiError } from "./query.js";

const ADMIN_ROLES = new Set(["owner", "ic"]);
const SELF_EDITABLE_USER_COLS = new Set(["password_hash", "must_change_password"]);

// table -> filter column(s) that must be pinned with eq (null = any read
// allowed; an array means any one of them)
const ANON_READ = {
  app_config: null,
  health_item_types: null,
  baladiya_licenses: null,
  employees: ["id", "employee_no"],
  employee_health_records: "employee_id",
  employee_vaccine_requests: "employee_id",
  employee_clinic_status: "employee_id",
  employee_nsi_followups: "employee_id",
  employee_refusal_forms: "employee_id",
  employee_acceptance_forms: "employee_id",
  ic_test_sets: "department",
  ic_test_questions: "department",
  ic_test_access: "employee_id",
  ic_test_attempts: "employee_id",
  // The lecture attendance page (public QR) shows the lecture it is for.
  lectures: "id",
};

// Infection Control team pages: only Owner/IC accounts may read or change
// them (the public attendance page only adds a signed row, see below).
const IC_ONLY = new Set(["lectures", "lecture_attendance", "ic_team_records", "duty_rosters", "material_requests"]);
const ATTENDANCE_COLS = new Set(["lecture_id", "employee_no", "employee_name", "department", "signature_path"]);

// Looking an employee up by employee number without signing in (IC test
// start, lecture attendance) returns only these fields — never the Iqama
// no., phone, date of birth or documents. The employee id comes back only
// when the department is given too (the department test QR).
const ANON_EMPLOYEE_NO_COLS = new Set(["name", "department", "active", "employee_no"]);

function eqValue(q, col) {
  const f = (q.filters || []).find((f) => f[0] === "eq" && f[1] === col);
  return f ? f[2] : undefined;
}

function forbid(msg = "Not allowed") {
  throw new ApiError(msg, "FORBIDDEN");
}

// Employee health data: only Owner/IC accounts and accounts given "can view
// employee health" (the employee health clinic). Anyone else, signed in or
// not, gets only what the public QR pages get (the anonymous rules below).
const EMPLOYEE_HEALTH = new Set([
  "employees",
  "employee_health_records",
  "employee_clinic_status",
  "employee_nsi_followups",
  "employee_refusal_forms",
  "employee_acceptance_forms",
  "employee_vaccine_requests",
]);

// True when this query should be limited to kitchen staff: the account has
// employee health access with scope "kitchen", and the query is not one the
// public QR pages could make anyway (an employee's own profile by id).
export function kitchenScoped(q, session) {
  if (!session || !EMPLOYEE_HEALTH.has(q.table) || ADMIN_ROLES.has(session.role)) return false;
  if (!session.empHealth || session.empScope !== "kitchen") return false;
  if ((q.op || "select") === "select") {
    try {
      checkAccess(q, null);
      return false;
    } catch {
      return true;
    }
  }
  return true;
}

// Staff (non Owner/IC) accounts: which tables each permission opens. The
// sidebar already hides other pages; this makes the server refuse them too,
// so a staff password can't be used to read or change data from pages that
// account was never given.
const STAFF_EVERYONE = new Set([
  "app_config", // site settings (read only, see below)
  "users", // names for messages (no password hashes; writes limited below)
  "messages",
  "ipc_calendar_tasks",
  "stock_items",
  "stock_requests",
  "stock_daily_checks",
  "vaccine_lots",
  "health_item_types",
  "baladiya_licenses",
]);
const STAFF_READ_ONLY = new Set(["app_config", "health_item_types", "baladiya_licenses"]);
const STAFF_BY_FLAG = [
  { flag: "hai", tables: ["hai_ssi_surveillance", "hai_icu_surveillance", "hai_ob_surveillance", "hai_vae_monitoring", "hai_monthly_indicators", "hai_care_bundle_forms"] },
  { flag: "icRounds", tables: ["ic_rounds", "ic_round_checklists"] },
  { flag: "nursingRounds", tables: ["nursing_rounds"] },
  { flag: "qualityRounds", tables: ["quality_rounds", "quality_policy_tracker"] },
];

function staffMayUse(q, session) {
  const t = q.table;
  if (EMPLOYEE_HEALTH.has(t)) return true; // decided by the employee health rule above
  if (STAFF_EVERYONE.has(t)) return !(STAFF_READ_ONLY.has(t) && (q.op || "select") !== "select");
  return STAFF_BY_FLAG.some((g) => session.flags?.[g.flag] && g.tables.includes(t));
}

export function checkAccess(q, session) {
  const op = q.op || "select";
  for (const f of q.filters || []) if (f[1] === "password_hash") forbid();
  for (const o of q.order || []) if (o[0] === "password_hash") forbid();

  if (session && EMPLOYEE_HEALTH.has(q.table) && !ADMIN_ROLES.has(session.role) && !session.empHealth) {
    try {
      return checkAccess(q, null);
    } catch {
      forbid("Only the employee health clinic and Infection Control can see employee health data");
    }
  }

  if (!session) {
    if (op === "select") {
      if (!(q.table in ANON_READ)) throw new ApiError("Not signed in", "AUTH");
      const pins = ANON_READ[q.table] === null ? null : [].concat(ANON_READ[q.table]);
      const pinned = (c) => {
        const v = eqValue(q, c);
        return v !== undefined && v !== null && v !== "";
      };
      if (pins && !pins.some(pinned)) throw new ApiError("Not signed in", "AUTH");
      if (q.table === "employees" && !pinned("id")) {
        const cols = String(q.columns || "*").split(",").map((c) => c.trim()).filter(Boolean);
        const ok = (c) => ANON_EMPLOYEE_NO_COLS.has(c) || (c === "id" && pinned("department"));
        if (!cols.length || !cols.every(ok)) forbid();
      }
      return;
    }
    // The lecture attendance page adds one signed row (name, number, signature).
    if (op === "insert" && q.table === "lecture_attendance") {
      const rows = [].concat(q.payload || []);
      if (rows.length === 1 && Object.keys(rows[0]).every((k) => ATTENDANCE_COLS.has(k))) return;
    }
    // The public test page saves the attempt and can redeem a retake code.
    if (op === "insert" && q.table === "ic_test_attempts") return;
    // ...and attach the employee's signature to the attempt it just saved.
    if (op === "update" && q.table === "ic_test_attempts" && eqValue(q, "id")) {
      const keys = Object.keys(q.payload || {});
      if (keys.length && keys.every((k) => k === "employee_signature_path")) return;
    }
    if (op === "update" && q.table === "ic_test_access" && eqValue(q, "id")) {
      const keys = Object.keys(q.payload || {});
      if (keys.every((k) => k === "max_attempts" || k === "retake_code")) return;
    }
    throw new ApiError("Not signed in", "AUTH");
  }

  if (IC_ONLY.has(q.table) && !ADMIN_ROLES.has(session.role)) {
    try {
      return checkAccess(q, null); // e.g. a signed-in phone opening the lecture attendance QR
    } catch {
      forbid("Only the Infection Control team can open this page");
    }
  }

  if (!ADMIN_ROLES.has(session.role) && !staffMayUse(q, session)) {
    // Whatever the public QR pages may do (IC test, lecture attendance) stays
    // possible from a signed-in phone too.
    try {
      return checkAccess(q, null);
    } catch {
      forbid("This account does not have access to this page");
    }
  }

  if (q.table === "users" && op !== "select") {
    if (ADMIN_ROLES.has(session.role)) return;
    if (op === "update" && eqValue(q, "id") === session.uid && (q.filters || []).length === 1) {
      const keys = Object.keys(q.payload || {});
      if (keys.length && keys.every((k) => SELF_EDITABLE_USER_COLS.has(k))) return;
    }
    forbid("Only Owner/IC accounts can manage users");
  }
}
