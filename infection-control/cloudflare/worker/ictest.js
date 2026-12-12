// IC knowledge test, run on the server so the phone never holds the answers.
//
//   POST /api/ic-test/lookup  {dept, employee_no}  -> {employee_id}      (department QR)
//   POST /api/ic-test/info    {employee_id}        -> test summary for the start screen
//   POST /api/ic-test/start   {employee_id}        -> {attempt_id, questions (no answers), seconds_per_question}
//   POST /api/ic-test/submit  {attempt_id, answers, left_count} -> {score, total, passed}
//   POST /api/ic-test/retake  {employee_id, code}  -> unlocks one more attempt
//
// Starting a test uses up the attempt at once, so a second page (or a reload)
// can't start another one; Infection Control issues a retake code for that.
// Department names are matched loosely ("NurseICU" = "ICU", "Lab" =
// "Laboratory"), and a test can also list extra departments it covers.
import { ApiError } from "./query.js";

const QUESTIONS_PER_TEST = 20;
// The whole test has one time limit (10 minutes), not a timer per question.
export const TEST_SECONDS = 600;
// Shared infection-control questions added to every nurse's test, whatever
// their department, so the test covers more than one topic.
const NURSING_POOL = "Nursing Pool";
const MAX_HAND_HYGIENE = 2; // at most this many hand-hygiene questions per test
const EXIT_REASONS = new Set(["tab_hidden", "window_blur", "fullscreen_exit", "back_button", "page_closed", "time_up"]);
const GRACE_SECONDS = 90;

const SYNONYMS = { laboratory: "lab", er: "emergency", ertriage: "emergency", emergencyroom: "emergency", operatingroom: "or", theatre: "or", housekeeping: "housekeeping" };
export function deptKey(s) {
  let k = String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (k.startsWith("nurse") && k.length > 5) k = k.slice(5);
  return SYNONYMS[k] || k;
}

const parseList = (v) => {
  if (Array.isArray(v)) return v;
  try {
    const x = JSON.parse(v || "[]");
    return Array.isArray(x) ? x : [];
  } catch {
    return [];
  }
};

async function activeSets(env) {
  const { results } = await env.DB.prepare(`SELECT * FROM ic_test_sets WHERE active = 1`).all();
  return results || [];
}

// The test set an employee of department `dept` takes.
export async function setForDepartment(env, dept) {
  const k = deptKey(dept);
  const sets = await activeSets(env);
  return sets.find((s) => deptKey(s.department) === k) || sets.find((s) => parseList(s.covers).some((c) => deptKey(c) === k)) || null;
}

// Anyone whose department or job title mentions nursing is a nurse.
export const isNurse = (emp) => /nurs/i.test(`${emp?.department || ""} ${emp?.job_title || ""}`);

// The test set for an employee: by department; a nurse whose department has
// no test of its own takes the general nursing (Wards) test.
// Clinical nursing areas keep their own test; any other nurse (e.g. a nurse
// listed under OPD, Pedia, Doctor…, or with "Nurse" only in the job title)
// takes the nursing (Wards) test.
const NURSING_SETS = new Set(["icu", "nicu", "or", "emergency", "wards"]);
export async function setForEmployee(env, emp) {
  // Department first; if the department has no test, the job title decides.
  const set = (await setForDepartment(env, emp.department)) || (emp.job_title ? await setForDepartment(env, emp.job_title) : null);
  if (!isNurse(emp)) return set;
  if (set && NURSING_SETS.has(deptKey(set.department))) return set;
  return (await setForDepartment(env, "Wards")) || set;
}

async function employeeById(env, id) {
  if (!id || typeof id !== "string") throw new ApiError("Employee not found", "NOT_FOUND");
  const emp = await env.DB.prepare(`SELECT id, name, department, job_title, active FROM employees WHERE id = ?`).bind(id).first();
  if (!emp || emp.active === 0) throw new ApiError("Employee not found", "NOT_FOUND");
  return emp;
}

async function attemptState(env, emp) {
  const acc = await env.DB.prepare(`SELECT id, max_attempts, retake_code FROM ic_test_access WHERE employee_id = ?`).bind(emp.id).first();
  const { results } = await env.DB.prepare(`SELECT id, score, total, passed, status, created_at FROM ic_test_attempts WHERE employee_id = ? ORDER BY created_at DESC`).bind(emp.id).all();
  const attempts = results || [];
  return { acc, attempts, used: attempts.length, max: acc?.max_attempts ?? 1 };
}

function shuffle(a) {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}

const nowIso = () => new Date().toISOString();

async function questionPool(env, set, emp) {
  const depts = [set.department];
  if (isNurse(emp) && set.department !== NURSING_POOL) depts.push(NURSING_POOL);
  const marks = depts.map(() => "?").join(",");
  const { results } = await env.DB.prepare(`SELECT id, question_text, options, question_text_ar, options_ar FROM ic_test_questions WHERE department IN (${marks}) AND active = 1`).bind(...depts).all();
  return results || [];
}

// Random questions, with no more than MAX_HAND_HYGIENE about hand hygiene.
function pickQuestions(pool) {
  const out = [];
  let hh = 0;
  for (const q of shuffle(pool)) {
    if (out.length >= QUESTIONS_PER_TEST) break;
    const isHh = /hand\s*(hygiene|rub|wash)|hand\b/i.test(q.question_text);
    if (isHh && hh >= MAX_HAND_HYGIENE) continue;
    if (isHh) hh++;
    out.push(q);
  }
  return out;
}

async function lookup(env, body) {
  const no = String(body.employee_no || "").trim();
  if (!no || !body.dept) throw new ApiError("Employee number not found", "NOT_FOUND");
  const set = await setForDepartment(env, body.dept);
  const { results } = await env.DB.prepare(`SELECT id, department, job_title, active FROM employees WHERE employee_no = ?`).bind(no).all();
  const target = set ? set.id : null;
  for (const e of results || []) {
    if (e.active === 0) continue;
    // The link opens for an employee whose department OR job title belongs to
    // it (e.g. an ER doctor from the ER link or the doctors' link), and for
    // any nurse from the nursing (Wards) link. The test they get is their own.
    const mine = await setForEmployee(env, e);
    const byDept = await setForDepartment(env, e.department);
    const byTitle = e.job_title ? await setForDepartment(env, e.job_title) : null;
    const nursingLink = isNurse(e) && set && deptKey(set.department) === "wards";
    const ids = [mine, byDept, byTitle].filter(Boolean).map((x) => x.id);
    const sameName = [e.department, e.job_title].some((v) => v && deptKey(v) === deptKey(body.dept));
    if (nursingLink || (target && ids.includes(target)) || (!target && sameName)) return { employee_id: e.id };
  }
  throw new ApiError("Employee number not found in this department", "NOT_FOUND");
}

async function info(env, body) {
  const emp = await employeeById(env, body.employee_id);
  const set = await setForEmployee(env, emp);
  const st = await attemptState(env, emp);
  let count = 0;
  if (set) count = Math.min((await questionPool(env, set, emp)).length, QUESTIONS_PER_TEST);
  const last = st.attempts[0];
  return {
    employee: { name: emp.name, department: emp.department },
    set: set ? { title: set.title, policy_no: set.policy_no, pass_score: Math.min(set.pass_score, count || set.pass_score), questions: count } : null,
    test_seconds: TEST_SECONDS,
    attempts_used: st.used,
    max_attempts: st.max,
    last: last ? { score: last.score, total: last.total, passed: !!last.passed, unfinished: last.status === "started" } : null,
  };
}

async function start(env, body) {
  const emp = await employeeById(env, body.employee_id);
  const set = await setForEmployee(env, emp);
  if (!set) throw new ApiError("No test is configured for your department", "NOT_FOUND");
  const st = await attemptState(env, emp);
  if (st.used >= st.max) throw new ApiError("You have already used your attempt. Ask Infection Control for a retake code.", "LOCKED");
  const picked = pickQuestions(await questionPool(env, set, emp));
  if (!picked.length) throw new ApiError("No test is configured for your department", "NOT_FOUND");
  const id = crypto.randomUUID();
  // The attempt is recorded the moment the test starts.
  await env.DB.prepare(
    `INSERT INTO ic_test_attempts (id, employee_id, department, answers, left_page_count, score, total, passed, status, started_at, question_ids, test_department, created_at)
     VALUES (?, ?, ?, '{}', 0, 0, ?, 0, 'started', ?, ?, ?, ?)`
  )
    .bind(id, emp.id, emp.department, picked.length, nowIso(), JSON.stringify(picked.map((q) => q.id)), set.department, nowIso())
    .run();
  return {
    attempt_id: id,
    test_seconds: TEST_SECONDS,
    // Arabic text where it exists (shown when the person switches language);
    // the answer is the option index either way.
    questions: picked.map((q) => {
      const ar = parseList(q.options_ar);
      return {
        id: q.id,
        text: q.question_text,
        text_ar: q.question_text_ar || null,
        options: shuffle(parseList(q.options).map((text, i) => ({ i, text, text_ar: ar[i] || null }))),
      };
    }),
  };
}

async function submit(env, body) {
  const att = await env.DB.prepare(`SELECT * FROM ic_test_attempts WHERE id = ?`).bind(String(body.attempt_id || "")).first();
  if (!att || att.status !== "started") throw new ApiError("This test was already submitted", "LOCKED");
  const ids = parseList(att.question_ids);
  const marks = ids.map(() => "?").join(",");
  const { results } = await env.DB.prepare(`SELECT id, correct_index FROM ic_test_questions WHERE id IN (${marks})`).bind(...ids).all();
  const correct = Object.fromEntries((results || []).map((q) => [q.id, q.correct_index]));
  const given = body.answers && typeof body.answers === "object" ? body.answers : {};
  const answers = {};
  let score = 0;
  for (const qid of ids) {
    const a = Number.isInteger(given[qid]) ? given[qid] : null;
    answers[qid] = a;
    if (a !== null && a === correct[qid]) score++;
  }
  const set = await env.DB.prepare(`SELECT pass_score FROM ic_test_sets WHERE department = ?`).bind(att.test_department).first();
  const total = ids.length;
  const passed = score >= Math.min(set?.pass_score ?? 8, total);
  const limitMs = (TEST_SECONDS + GRACE_SECONDS) * 1000;
  const late = Date.now() - Date.parse(att.started_at) > limitMs;
  const left = Math.max(0, Math.min(99, Number(body.left_count) || 0));
  // Why the test ended early, as the phone saw it (left the page, closed it...).
  const reasons = [].concat(body.exit_reasons || []).filter((r) => EXIT_REASONS.has(r)).slice(0, 10);
  await env.DB.prepare(
    `UPDATE ic_test_attempts SET answers = ?, score = ?, total = ?, passed = ?, left_page_count = ?, exit_reason = ?, status = 'submitted', submitted_at = ?, late = ? WHERE id = ? AND status = 'started'`
  )
    .bind(JSON.stringify(answers), score, total, passed ? 1 : 0, left, reasons.join(",") || null, nowIso(), late ? 1 : 0, att.id)
    .run();
  return { score, total, passed, late };
}

async function retake(env, body) {
  const emp = await employeeById(env, body.employee_id);
  const st = await attemptState(env, emp);
  const code = String(body.code || "").trim().toUpperCase();
  // 5 wrong codes lock retakes for this employee for 15 minutes.
  const key = "rc:" + emp.id;
  const lock = await env.DB.prepare(`SELECT fails, first_at, locked_until FROM login_attempts WHERE key = ?`).bind(key).first();
  if (lock && lock.locked_until > Date.now()) throw new ApiError("Too many wrong codes. Try again in 15 minutes.", "LOCKED");
  if (!st.acc?.retake_code || !code || code !== String(st.acc.retake_code).toUpperCase()) {
    const fresh = !lock || Date.now() - lock.first_at > 15 * 60000;
    const fails = fresh ? 1 : lock.fails + 1;
    await env.DB.prepare(
      `INSERT INTO login_attempts (key, fails, first_at, locked_until) VALUES (?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET fails = excluded.fails, first_at = excluded.first_at, locked_until = excluded.locked_until`
    )
      .bind(key, fails, fresh ? Date.now() : lock.first_at, fails >= 5 ? Date.now() + 15 * 60000 : 0)
      .run();
    throw new ApiError("Incorrect code", "BAD_CODE");
  }
  await env.DB.prepare(`DELETE FROM login_attempts WHERE key = ?`).bind(key).run();
  await env.DB.prepare(`UPDATE ic_test_access SET max_attempts = ?, retake_code = NULL, updated_at = ? WHERE id = ?`).bind(st.max + 1, nowIso(), st.acc.id).run();
  return { max_attempts: st.max + 1 };
}

const ROUTES = { lookup, info, start, submit, retake };

export async function handleIcTest(request, env, name) {
  const fn = ROUTES[name];
  if (!fn || request.method !== "POST") throw new ApiError("Not found", "404");
  const body = await request.json().catch(() => ({}));
  return fn(env, body || {});
}
