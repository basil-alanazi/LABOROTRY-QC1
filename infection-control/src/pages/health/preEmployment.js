// Pre-Employment Assessment (Rabia Hospital paper form): the data kept per
// employee, and the default the IPC team asked for — the employee's details
// and vaccines from the system, everything else recorded as normal. The
// physician edits any employee who is not normal.

export const CONDITIONS = [
  ["asthma", "Asthma"],
  ["skin_disease", "Skin disease"],
  ["diabetes", "Diabetes mellitus"],
  ["hypertension", "Hypertension"],
  ["hepatitis", "Hepatitis"],
];
export const EXAMS = [
  ["cvs", "CVS"],
  ["rs", "RS"],
  ["abdomen", "Abdomen"],
  ["cns", "CNS"],
  ["eyes", "EYES"],
  ["ent", "ENT"],
];
export const LABS = [
  ["hep_b", "Hepatitis B"],
  ["hep_c", "Hepatitis C"],
  ["hiv", "HIV"],
];
export const DESIGNATIONS = ["Physician", "Nurse", "Technician", "Pharmacist"];

export function designationOf(emp) {
  const s = `${emp.job_title || ""} ${emp.department || ""}`;
  if (/nurs/i.test(s)) return ["Nurse", ""];
  if (/physician|doctor|\bdr\b|consultant|specialist|resident|surgeon|gp\b/i.test(s)) return ["Physician", ""];
  if (/pharm/i.test(s)) return ["Pharmacist", ""];
  if (/tech/i.test(s)) return ["Technician", ""];
  return ["", emp.job_title || emp.department || ""];
}

// vaccine flags from the employee's health records (by item name)
export function vaccinesOf(records, itemTypes) {
  const nameOf = Object.fromEntries((itemTypes ?? []).map((t) => [t.id, t.name || ""]));
  const names = (records ?? []).map((r) => r.item_name || nameOf[r.item_type_id] || "");
  const has = (re) => names.some((n) => re.test(n));
  return { hbv: has(/hepatitis b/i), mmr: has(/mmr|measles/i), varicella: has(/varicella|chickenpox/i) };
}

export function defaultAssessment(emp, records, itemTypes) {
  const [designation, designation_other] = designationOf(emp);
  return {
    file_no: emp.file_no || "",
    name: emp.name || "",
    sex: "",
    nationality: "",
    employee_no: emp.employee_no || "",
    phone: emp.phone || "",
    designation,
    designation_other,
    conditions: Object.fromEntries(CONDITIONS.map(([k]) => [k, false])),
    other_illness: "None",
    medication: "None",
    allergy_drugs: "None",
    allergy_latex: "None",
    injury_surgery: "None",
    blood_group: "",
    transfusion: "No",
    transfusion_year: "",
    transfusion_reason: "",
    transfusion_component: "",
    transfusion_units: "",
    vaccines: vaccinesOf(records, itemTypes),
    hbv_immune: "",
    other_info: "",
    exam: Object.fromEntries(EXAMS.map(([k]) => [k, "Normal"])),
    labs: Object.fromEntries(LABS.map(([k]) => [k, "Negative"])),
    physician_name: "",
    date: "",
  };
}
