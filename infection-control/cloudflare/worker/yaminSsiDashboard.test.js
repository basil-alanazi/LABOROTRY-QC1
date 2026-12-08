import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import worker from "./index.js";
import { signToken, passwordFingerprint } from "./auth.js";

const year = new Date().getUTCFullYear() - 1;
const pw = "test-only-not-a-password-hash";
const secret = "fake-secret-for-local-unit-tests-only";
const store = new DatabaseSync(":memory:");
store.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
const users = store.prepare("INSERT INTO users (id, username, password_hash, role, active, must_change_password) VALUES (?, ?, ?, ?, ?, ?)");
users.run("y", "Yamin", pw, "owner", 1, 0);
users.run("o", "owner", pw, "owner", 1, 0);
users.run("i", "infection", pw, "ic", 1, 0);
users.run("e", "staff", pw, "staff", 1, 0);
let analyticsQueries = 0;
const DB = {
  prepare(sql) {
    const statement = store.prepare(sql);
    return { bind: (...args) => ({
      first: () => statement.get(...args),
      all: () => ({ results: statement.all(...args) }),
    }) };
  },
  async batch(stmts) {
    analyticsQueries++;
    return stmts.map((stmt) => stmt.all());
  },
};
async function request(uid, query = String(year), method = "GET") {
  // Deliberately use spoofed role/username claims for non-Yamin accounts:
  // worker must rely on verified live account fields, not these claims.
  const headers = uid ? { authorization: "Bearer " + await signToken({
    uid, u: "yamin", role: "owner", pv: passwordFingerprint(pw),
  }, secret) } : {};
  const url = "https://ipcambr.com/api/reports/yamin-ssi?year=" + encodeURIComponent(query);
  return worker.fetch(new Request(url, { method, headers }), { SESSION_SECRET: secret, DB });
}
const surge = store.prepare(
  "INSERT INTO hai_ssi_surveillance (id, patient_name, surgical_procedure_type, date_of_procedure, ssi_detected, deleted) VALUES (?, 'PRIVATE-SYNTHETIC-PATIENT', ?, ?, ?, ?)"
);
for (const [i, label, day, flagged, deleted] of [
  [1, "LSCS", `${year}-01-02`, 1, 0], [2, "C-section", `${year}-01-03`, 0, 0],
  [3, "Other", `${year}-01-04`, 1, 0], [4, "  ", `${year}-01-04`, 0, 0],
  [5, "LSCS", `${year}-01-04`, 1, 1], [6, "LSCS", `${year + 1}-01-01`, 0, 0],
  [7, "Cesarean", `${year}-12-31`, 0, 0],
]) surge.run(String(i), label, day, flagged, deleted);
const keys = [
  "antibiotic_1h_before", "prophylaxis_policy_consistent", "discontinued_24h",
  "hair_removal_appropriate", "glucose_control", "normothermia", "antiseptic_solution",
];
const insertForm = store.prepare(
  "INSERT INTO hai_care_bundle_forms (id, bundle_type, header, sections, deleted) VALUES (?, ?, ?, ?, ?)"
);
for (const [id, values, type, deleted] of [
  [1, ["yes","yes","na","yes","yes","yes","yes"], "ssi_bundle", 0],
  [2, ["no","yes","yes","yes","yes","yes","yes"], "ssi_bundle", 0],
  [3, ["yes","not_documented"], "ssi_bundle", 0],
  [4, [], "ssi_bundle", 1],
  [5, [], "other", 0],
  [6, ["yes"], "ssi_bundle", 0],
]) {
  const sections = [{ fields: { overall_compliance: "yes", comment: "PRIVATE-SYNTHETIC-NOTE" },
    checklist: Object.fromEntries(values.map((value, n) => [keys[n], { value }])) }];
  insertForm.run(String(id), type, JSON.stringify({ surgery_date: `${year}-01-01`, file_no: "SYNTHETIC-MRN" }), JSON.stringify(sections), deleted);
}

test("signed-out and non-Yamin accounts cannot read dashboard data or trigger analytics queries", async () => {
  const before = analyticsQueries;
  assert.equal((await request(null)).status, 401);
  assert.equal((await request("o")).status, 403);
  assert.equal((await request("i")).status, 403);
  assert.equal((await request("e")).status, 403);
  assert.equal((await request("y", String(year), "POST")).status, 404);
  assert.equal(analyticsQueries, before);
});

test("the current owner's account state is enforced after token issuance", async () => {
  store.exec("UPDATE users SET must_change_password = 1 WHERE id = 'y'");
  assert.equal((await request("y")).status, 403);
  store.exec("UPDATE users SET must_change_password = 0, active = 0 WHERE id = 'y'");
  assert.equal((await request("y")).status, 401);
  store.exec("UPDATE users SET active = 1, username = 'renamed' WHERE id = 'y'");
  assert.equal((await request("y")).status, 403);
  store.exec("UPDATE users SET username = 'Yamin' WHERE id = 'y'");
});

test("Yamin gets aggregate-only monthly counts without the previous outcome override", async () => {
  const res = await request("y");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const text = await res.text();
  assert.doesNotMatch(text, /PRIVATE-SYNTHETIC|SYNTHETIC-MRN|procedure_type/i);
  const { data } = JSON.parse(text);
  assert.equal(data.year, year);
  assert.equal(data.months.length, 12);
  const { checks, ...jan } = data.months[0];
  assert.deepEqual(jan, {
    month: `${year}-01`, operations: 2, flagged: 1, unclassified: 1, compliant: 1, noncompliant: 2, pending: 1,
  });
  assert.deepEqual(checks[0], { key: keys[0], blank: 0, notDocumented: 0, no: 1 });
  assert.deepEqual(checks[1], { key: keys[1], blank: 1, notDocumented: 1, no: 0 });
  assert.deepEqual(checks[2], { key: keys[2], blank: 2, notDocumented: 0, no: 0 });
  assert.equal(data.months[11].operations, 1);
  assert.equal(data.months[1].operations, 0);
  assert.equal((await request("y", "invalid")).status, 400);
});
