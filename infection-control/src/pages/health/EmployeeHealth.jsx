import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import EmployeeExposures from "./EmployeeExposures.jsx";
import { useSearchParams } from "react-router-dom";
import { AlertTriangle, Camera, Check, CheckCircle2, ClipboardList, FileSignature, FileSpreadsheet, FileText, Paperclip, Pencil, Plus, Printer, QrCode, Save, Trash2, Upload, UserPlus } from "lucide-react";
import QRCode from "qrcode";
import { supabase } from "../../lib/supabaseClient";
import { useAuth } from "../../lib/auth.jsx";
import { useLanguage } from "../../lib/i18n.jsx";
import { downloadExcel } from "../../lib/exportExcel";
import { downloadPdf } from "../../lib/exportPdf";
import { bloodFileMatches, pageSlice } from "../../lib/overviewMetrics.js";
import { fetchAllRows } from "../../lib/fetchAll";
import AttachmentMarkupModal from "../../components/AttachmentMarkupModal";
import RefusalFormModal from "../../components/RefusalFormModal";
import AcceptanceFormModal from "../../components/AcceptanceFormModal";
import PreEmploymentModal from "../../components/PreEmploymentModal";
import NsiFormModal from "../../components/NsiFormModal";
import PrintPortal from "../../components/PrintPortal";
import PrintPpdPeriod from "../../components/health/PrintPpdPeriod.jsx";
import CellDropdown from "../../components/CellDropdown";
import rabiaLogo from "../../assets/rabia-logo.jpg";
import { fmtDate } from "../../lib/dates";
const BarcodeScannerModal = lazy(() => import("../../components/BarcodeScannerModal.jsx"));
import { findLot, looksLikeLotCode, takeOneDose } from "../../lib/vaccineLots";
import DateInput from "../../components/DateInput.jsx";

const TABS = [
  { key: "compliance", label: "Overdue & Missing" },
  { key: "clinic", label: "Employee Clinic" },
  { key: "exposures", label: "Disease Exposures" },
  { key: "doctor-review", label: "Doctor Review" },
  { key: "records", label: "All Records" },
  { key: "employees", label: "Employees" },
];

const EMP_HEALTH_ATTACHMENTS_BUCKET = "employee-health-attachments";

function attachmentUrl(path) {
  if (!path) return null;
  return supabase.storage.from(EMP_HEALTH_ATTACHMENTS_BUCKET).getPublicUrl(path).data.publicUrl;
}

function isImageAttachment(a) {
  return /\.(png|jpe?g|gif|webp|bmp)$/i.test(a?.name || a?.path || "");
}

function isPdfAttachment(a) {
  return /\.pdf$/i.test(a?.name || a?.path || "");
}

const DOC_TYPE_LABELS = { vaccination: "Vaccination", blood_test: "Blood Test", other: "Other" };

const INVESTIGATION_STATUSES = [
  { value: "review_due", label: "Doctor review due" },
  { value: "sample_not_given", label: "Sample not given" },
  { value: "review_done", label: "Review done" },
];

const INVESTIGATION_TEST_NAMES = ["Rubella IgG", "Varicella Zoster IgG", "Measles IgG", "Mumps IgG", "HBs Ab", "HCV Ab", "HBs Ag", "HIV 1&2 Abs + P24 combo"];

const INVESTIGATION_TESTS = `Investigations covered: ${INVESTIGATION_TEST_NAMES.join(", ")}`;

function addMonths(dateStr, months) {
  const d = new Date(dateStr);
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
}

const todayStr = () => new Date().toISOString().slice(0, 10);

const emptyEmployeeForm = {
  employee_no: "",
  name: "",
  department: "",
  job_title: "",
  file_no: "",
  iqama_no: "",
  date_of_birth: "",
  phone: "",
  is_kitchen_staff: false,
};

const emptyStatus = {
  investigation_status: "review_due",
  ppd_status: "",
  ppd_result: "",
  ppd_test_date: "",
  ppd_2nd_test_date: "",
  ppd_next_due_date: "",
  ppd_batch_no: "",
  ppd_positive_attachments: [],
  stool_urine_status: "",
  stool_urine_test_date: "",
  stool_urine_next_due_date: "",
  icn_remarks: "",
  investigation_attachments: [],
};

export default function EmployeeHealth() {
  const { session, config, isAdmin } = useAuth();
  const { t } = useLanguage();
  // Doctor accounts (staff granted "Employee Health access only") can view
  // everything here but never edit — editing stays exclusive to IC/Owner.
  const canEdit = isAdmin;
  const [searchParams] = useSearchParams();
  // A doctor who signs in from the public QR employee profile page's
  // "Doctor Login" button is sent here as /employee-health?tab=doctor-review
  // so they land straight on their review queues instead of the default tab.
  const [tab, setTab] = useState(() => (TABS.some((td) => td.key === searchParams.get("tab")) ? searchParams.get("tab") : "compliance"));
  // Kitchen-only accounts (Settings -> Employee Health: kitchen staff only)
  // see just the kitchen group; the server returns no one else anyway.
  const kitchenOnly = !isAdmin && session?.employeeHealthScope === "kitchen";
  const [clinicGroup, setClinicGroup] = useState(kitchenOnly ? "kitchen" : "regular"); // regular | kitchen
  const [clinicDeptFilter, setClinicDeptFilter] = useState("");
  const [clinicSearch, setClinicSearch] = useState("");
  const [clinicPpdFilter, setClinicPpdFilter] = useState("");
  // Vaccination file uploaded to the employee's file on this site (doc_type "vaccination").
  const [clinicVaccineFileFilter, setClinicVaccineFileFilter] = useState("");
  const [clinicBloodFileFilter, setClinicBloodFileFilter] = useState(() => ["missing","uploaded"].includes(searchParams.get("blood")) ? searchParams.get("blood") : "");
  const [clinicPage, setClinicPage] = useState(1);
  const [clinicPageSize, setClinicPageSize] = useState(25);
  const [doctorReviewSearch, setDoctorReviewSearch] = useState("");
  const [onlyMissingAttachments, setOnlyMissingAttachments] = useState(false);
  const [clinicVaccineFilter, setClinicVaccineFilter] = useState("");
  const [clinicVaccineDoseFilter, setClinicVaccineDoseFilter] = useState("");
  const [pendingOnlyExport, setPendingOnlyExport] = useState(false);
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [employees, setEmployees] = useState([]);
  const [itemTypes, setItemTypes] = useState([]);
  const [records, setRecords] = useState([]);
  const [requests, setRequests] = useState([]);
  const [statuses, setStatuses] = useState([]);
  const [nsiCases, setNsiCases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [employeeForm, setEmployeeForm] = useState(emptyEmployeeForm);
  const [message, setMessage] = useState(null);
  const [filterDept, setFilterDept] = useState("");
  const [statusPopupEmployee, setStatusPopupEmployee] = useState(null);
  const [editingEmployee, setEditingEmployee] = useState(null);
  const [markupTarget, setMarkupTarget] = useState(null); // { kind: "investigation"|"nsi"|"document", emp?, nsiCase?, attachment }
  const [previewAttachment, setPreviewAttachment] = useState(null); // { name, path }
  const [statusDrafts, setStatusDrafts] = useState({}); // employee_id -> status fields
  const [doseDrafts, setDoseDrafts] = useState({}); // "empId|itemId|doseNum" -> { date, batch }
  const [qrEmployee, setQrEmployee] = useState(null);
  const [requisitionEmployee, setRequisitionEmployee] = useState(null);
  const [refusalEmployee, setRefusalEmployee] = useState(null);
  const [formsEmployee, setFormsEmployee] = useState(null);
  const [refusalPreselect, setRefusalPreselect] = useState(null);
  const [acceptanceModal, setAcceptanceModal] = useState(null); // { emp, item, batchNo, dateGiven }
  const [scanTarget, setScanTarget] = useState(null); // { emp, item, doseNum } while the camera is open
  const [scanBusy, setScanBusy] = useState(false);
  const [nsiFormTarget, setNsiFormTarget] = useState(null); // { nsiCase, emp } whose Form 293 is open
  const [ppdPopupEmployee, setPpdPopupEmployee] = useState(null); // employee id whose PPD dropdown is open
  const [vaccinePopup, setVaccinePopup] = useState(null); // { empId, itemId } of the open vaccine dropdown
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [qrDocForm, setQrDocForm] = useState({ docType: "vaccination", vaccineId: "", customName: "" });
  // Clinic grid rows start locked (read-only) even for an admin — a row's
  // pencil icon must be clicked to unlock its fields, so a stray tap/scroll
  // on the grid (especially on mobile) can't accidentally change a value.
  const [editingRows, setEditingRows] = useState({}); // employee id -> bool

  const departments = config?.employee_departments ?? [];

  async function loadAll() {
    setLoading(true);
    const [{ data: emp }, { data: types }, { data: recs }, { data: reqs }, { data: stat }, { data: nsi }] = await Promise.all([
      fetchAllRows((from, to) => supabase.from("employees").select("*").order("name").range(from, to)),
      supabase.from("health_item_types").select("*").order("sort_order"),
      fetchAllRows((from, to) => supabase.from("employee_health_records").select("*").order("date_given", { ascending: false }).range(from, to)),
      fetchAllRows((from, to) => supabase.from("employee_vaccine_requests").select("*").range(from, to)),
      fetchAllRows((from, to) => supabase.from("employee_clinic_status").select("*").range(from, to)),
      fetchAllRows((from, to) => supabase.from("employee_nsi_followups").select("*").eq("deleted", false).order("incident_date", { ascending: false }).range(from, to)),
    ]);
    setEmployees(emp ?? []);
    setItemTypes((types ?? []).map((t) => ({ ...t, dose_schedule: t.dose_schedule?.length ? t.dose_schedule : [0] })));
    setRecords(recs ?? []);
    setRequests(reqs ?? []);
    setStatuses(stat ?? []);
    setNsiCases(nsi ?? []);
    setLoading(false);
  }

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    const map = {};
    for (const s of statuses) map[s.employee_id] = { ...s };
    setStatusDrafts(map);
  }, [statuses]);

  useEffect(() => {
    const map = {};
    for (const r of records) map[`${r.employee_id}|${r.item_type_id}|${r.dose_number}`] = { date: r.date_given, batch: r.batch_no };
    setDoseDrafts(map);
  }, [records]);

  function flash(msg) {
    setMessage(msg);
    setTimeout(() => setMessage(null), 3000);
  }

  // Index the current authorised snapshot once, not for each table cell.
  const statusByEmployee = useMemo(() => new Map(statuses.map(s => [s.employee_id,s])), [statuses]);
  const recordsByPair = useMemo(() => {
    const index = new Map();
    for (const r of records) { const key = r.employee_id + "|" + r.item_type_id; if (!index.has(key)) index.set(key, []); index.get(key).push(r); }
    for (const list of index.values()) list.sort((a,b)=>a.dose_number-b.dose_number);
    return index;
  }, [records]);
  const requestsByEmployee = useMemo(() => {
    const index = new Map();
    for (const r of requests) { if (!index.has(r.employee_id)) index.set(r.employee_id, []); index.get(r.employee_id).push(r); }
    return index;
  }, [requests]);
  useEffect(() => { setClinicPage(1); }, [clinicGroup,clinicDeptFilter,clinicSearch,clinicPpdFilter,clinicVaccineFileFilter,clinicBloodFileFilter,clinicVaccineFilter,clinicVaccineDoseFilter,clinicPageSize]);
  const activeEmployees = useMemo(() => employees.filter((e) => e.active), [employees]);
  const activeItemTypes = useMemo(() => itemTypes.filter((t) => t.active), [itemTypes]);
  const regularEmployees = useMemo(() => activeEmployees.filter((e) => !e.is_kitchen_staff), [activeEmployees]);
  const kitchenEmployees = useMemo(() => activeEmployees.filter((e) => e.is_kitchen_staff), [activeEmployees]);
  const clinicDepartments = useMemo(
    () => Array.from(new Set((clinicGroup === "kitchen" ? kitchenEmployees : regularEmployees).map((e) => e.department))).sort(),
    [clinicGroup, regularEmployees, kitchenEmployees]
  );
  // PPD filter: taken (any / 1st / 2nd), not taken (at all / 2nd still
  // missing), refused (any / 1st / 2nd).
  function ppdFilterMatch(emp, f) {
    const st = statusByEmployee.get(emp.id) || {};
    const status = st.ppd_status || "";
    const refused = status.startsWith("refused");
    switch (f) {
      case "done": return status === "done";
      case "done_1st": return status === "done" && !!st.ppd_test_date;
      case "done_2nd": return status === "done" && !!st.ppd_2nd_test_date;
      case "not_done": return !status;
      case "not_2nd": return status === "done" && !!st.ppd_test_date && !st.ppd_2nd_test_date;
      case "refused": return refused;
      case "refused_1st": return status === "refused_1st";
      case "refused_2nd": return status === "refused_2nd";
      default: return true;
    }
  }
  function applyClinicFilters(list) {
    const q = clinicSearch.trim().toLowerCase();
    const vaccineItem = clinicVaccineFilter ? activeItemTypes.find((i) => i.id === clinicVaccineFilter) : null;
    const doseNum = clinicVaccineDoseFilter ? Number(clinicVaccineDoseFilter) : null;
    return list.filter((e) => {
      if (clinicDeptFilter && e.department !== clinicDeptFilter) return false;
      if (clinicPpdFilter && !ppdFilterMatch(e, clinicPpdFilter)) return false;
      if (!bloodFileMatches(e, clinicBloodFileFilter)) return false;
      if (clinicVaccineFileFilter) {
        // Most vaccination files were uploaded as "Other" with a label like
        // "All Vaccination", so the label / file name counts too.
        const hasFile = (e.employee_documents ?? []).some(
          (d) => d.doc_type === "vaccination" || (d.doc_type !== "blood_test" && /vaccin|لقاح|تطعيم/i.test(`${d.label || ""} ${d.name || ""}`))
        );
        if (clinicVaccineFileFilter === "uploaded" ? !hasFile : hasFile) return false;
      }
      if (vaccineItem) {
        // Only employees actually required for this vaccine count — someone
        // who was never requested for it is "Not Required", not "Missing".
        const isRequired = (requestsByEmployee.get(e.id) ?? []).some((r) => r.item_type_id === vaccineItem.id);
        if (!isRequired) return false;
        if (doseNum) {
          const hasDose = (recordsByPair.get(e.id + "|" + vaccineItem.id) ?? []).some((r) => r.dose_number === doseNum);
          if (hasDose) return false;
        } else if (doseState(e.id, vaccineItem).complete) {
          return false;
        }
      }
      if (
        q &&
        !(e.file_no || "").toLowerCase().includes(q) &&
        !(e.name || "").toLowerCase().includes(q) &&
        !(e.employee_no || "").toLowerCase().includes(q) &&
        !(e.department || "").toLowerCase().includes(q)
      )
        return false;
      return true;
    });
  }
  const visibleRegularEmployees = useMemo(
    () => applyClinicFilters(regularEmployees),
    [regularEmployees, clinicDeptFilter, clinicSearch, clinicPpdFilter, clinicVaccineFileFilter, clinicBloodFileFilter, clinicVaccineFilter, clinicVaccineDoseFilter, statuses, records, requests, activeItemTypes]
  );
  const visibleKitchenEmployees = useMemo(
    () => applyClinicFilters(kitchenEmployees),
    [kitchenEmployees, clinicDeptFilter, clinicSearch, clinicPpdFilter, clinicVaccineFileFilter, clinicBloodFileFilter, clinicVaccineFilter, clinicVaccineDoseFilter, statuses, records, requests, activeItemTypes]
  );
  const regularVaccines = useMemo(() => activeItemTypes.filter((t) => !t.kitchen_only), [activeItemTypes]);
  const kitchenVaccines = activeItemTypes; // kitchen staff get every normal vaccine plus the kitchen-only ones

  function doseState(empId, item) {
    const recs = recordsByPair.get(empId + "|" + item.id) ?? [];
    const schedule = item.dose_schedule?.length ? item.dose_schedule : [0];
    const dose1 = recs.find((r) => r.dose_number === 1);
    const highestGiven = recs.length ? Math.max(...recs.map((r) => r.dose_number)) : 0;
    const complete = highestGiven >= schedule.length;
    let nextDueDate = null;
    let renewalDue = false;
    if (!complete) {
      const nextDoseNumber = highestGiven + 1;
      if (nextDoseNumber > 1 && dose1) nextDueDate = addMonths(dose1.date_given, schedule[nextDoseNumber - 1]);
    } else if (item.recurrence_months) {
      const last = recs[recs.length - 1];
      const dueDate = last.next_due_date || addMonths(last.date_given, item.recurrence_months);
      if (dueDate <= todayStr()) {
        renewalDue = true;
        nextDueDate = dueDate;
      }
    }
    return { recs, complete, nextDueDate, renewalDue, nextDoseNumber: complete && !renewalDue ? null : (highestGiven || 0) + 1 };
  }

  // Quick per-employee status: red = something overdue or never started,
  // yellow = pending but not yet due, green = fully up to date.
  function employeeStatus(emp) {
    const today = todayStr();
    const st = statusByEmployee.get(emp.id);
    const issues = [];

    if (!st || st.investigation_status !== "review_done") {
      issues.push({ label: "Investigation", severity: "yellow", detail: INVESTIGATION_STATUSES.find((o) => o.value === st?.investigation_status)?.label || "Doctor review due" });
    }
    if (!st?.ppd_status) {
      issues.push({ label: "PPD", severity: "red", detail: "Not done" });
    } else if (st.ppd_status === "done" && st.ppd_next_due_date && st.ppd_next_due_date < today) {
      issues.push({ label: "PPD", severity: "red", detail: `Overdue since ${fmtDate(st.ppd_next_due_date)}` });
    }
    if (emp.is_kitchen_staff) {
      if (!st?.stool_urine_status) {
        issues.push({ label: "Stool & Urine Test", severity: "red", detail: "Not done" });
      } else if (st.stool_urine_status !== "not_applicable" && st.stool_urine_next_due_date && st.stool_urine_next_due_date < today) {
        issues.push({ label: "Stool & Urine Test", severity: "red", detail: `Overdue since ${fmtDate(st.stool_urine_next_due_date)}` });
      }
    }
    const empRequests = (requestsByEmployee.get(emp.id) ?? []);
    const visibleVaccines = activeItemTypes.filter((t) => !t.kitchen_only || emp.is_kitchen_staff);
    for (const item of visibleVaccines) {
      const reqRow = empRequests.find((r) => r.item_type_id === item.id);
      if (!reqRow || reqRow.refused) continue;
      const state = doseState(emp.id, item);
      if (state.complete && !state.renewalDue) continue;
      if (!state.nextDueDate) {
        issues.push({ label: item.name, severity: "red", detail: `Dose ${state.nextDoseNumber} not given` });
      } else if (state.nextDueDate < today) {
        issues.push({ label: item.name, severity: "red", detail: `Dose ${state.nextDoseNumber} overdue (was due ${state.nextDueDate})` });
      } else {
        issues.push({ label: item.name, severity: "yellow", detail: `Dose ${state.nextDoseNumber} due ${state.nextDueDate}` });
      }
    }

    const severity = issues.some((i) => i.severity === "red") ? "red" : issues.length ? "yellow" : "green";
    return { severity, issues };
  }

  const complianceRows = useMemo(() => {
    const today = todayStr();
    const rows = [];
    for (const emp of activeEmployees) {
      if (filterDept && emp.department !== filterDept) continue;
      const empRequests = (requestsByEmployee.get(emp.id) ?? []);
      for (const item of activeItemTypes) {
        if (item.kitchen_only && !emp.is_kitchen_staff) continue;
        const reqRow = empRequests.find((r) => r.item_type_id === item.id);
        if (!reqRow || reqRow.refused) continue;
        const state = doseState(emp.id, item);
        if (state.complete && !state.renewalDue) continue;
        const dueDate = state.nextDueDate;
        const status = dueDate && dueDate < today ? "overdue" : dueDate ? "upcoming" : "missing";
        if (status === "upcoming") continue;
        rows.push({ employee: emp, label: `${item.name} — Dose ${state.nextDoseNumber}${state.renewalDue ? " (renewal)" : ""}`, dueDate, status });
      }
      const s = statusByEmployee.get(emp.id);
      if (!s?.ppd_status) rows.push({ employee: emp, label: "PPD", dueDate: null, status: "missing" });
      else if (s.ppd_next_due_date && s.ppd_next_due_date < today) rows.push({ employee: emp, label: "PPD", dueDate: s.ppd_next_due_date, status: "overdue" });
      if (emp.is_kitchen_staff) {
        if (!s?.stool_urine_status) rows.push({ employee: emp, label: "Stool & Urine Test", dueDate: null, status: "missing" });
        else if (s.stool_urine_status !== "not_applicable" && s.stool_urine_next_due_date && s.stool_urine_next_due_date < today)
          rows.push({ employee: emp, label: "Stool & Urine Test", dueDate: s.stool_urine_next_due_date, status: "overdue" });
      }
    }
    return rows.sort((a, b) => (a.status === b.status ? a.employee.name.localeCompare(b.employee.name) : a.status === "overdue" ? -1 : 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeEmployees, activeItemTypes, records, requests, statuses, filterDept]);

  async function handleAddEmployee(e) {
    e.preventDefault();
    const name = employeeForm.name.trim();
    if (!name || !employeeForm.department) {
      flash({ type: "error", text: "Name and department are required" });
      return;
    }
    const { data, error } = await supabase
      .from("employees")
      .insert({
        employee_no: employeeForm.employee_no.trim(),
        name,
        department: employeeForm.department,
        job_title: employeeForm.job_title.trim(),
        file_no: employeeForm.file_no.trim(),
        iqama_no: employeeForm.iqama_no.trim(),
        date_of_birth: employeeForm.date_of_birth || null,
        phone: employeeForm.phone.trim(),
        is_kitchen_staff: employeeForm.is_kitchen_staff,
      })
      .select()
      .single();
    if (error) {
      flash({ type: "error", text: "Could not add employee" });
    } else {
      setEmployeeForm(emptyEmployeeForm);
      loadAll();
      flash({ type: "success", text: "Employee added" });
      setRequisitionEmployee(Array.isArray(data) ? data[0] : data);
    }
  }

  function updateEmployeeField(id, patch) {
    setEmployees((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  }

  async function saveEmployee(emp) {
    await supabase
      .from("employees")
      .update({
        employee_no: emp.employee_no,
        name: emp.name,
        department: emp.department,
        job_title: emp.job_title,
        file_no: emp.file_no,
        iqama_no: emp.iqama_no,
        date_of_birth: emp.date_of_birth || null,
        phone: emp.phone,
        is_kitchen_staff: emp.is_kitchen_staff,
        active: emp.active,
      })
      .eq("id", emp.id);
    flash({ type: "success", text: `${emp.name} saved` });
  }

  async function handleEditSave(e) {
    e.preventDefault();
    if (!editingEmployee) return;
    updateEmployeeField(editingEmployee.id, editingEmployee);
    await saveEmployee(editingEmployee);
    setEditingEmployee(null);
  }

  async function removeEmployee(emp) {
    if (!confirm(`Delete "${emp.name}" and their health records?`)) return;
    await supabase.from("employees").delete().eq("id", emp.id);
    loadAll();
  }

  // --- Clinic status (investigation / PPD / stool-urine / remarks) ---
  function statusFor(empId) {
    return statusDrafts[empId] || { ...emptyStatus };
  }
  function setStatusField(empId, patch) {
    setStatusDrafts((prev) => ({ ...prev, [empId]: { ...statusFor(empId), ...patch } }));
  }
  // patch is merged onto the current draft synchronously (not via setState,
  // which wouldn't be visible yet to a save call fired in the same handler)
  // so a select's onChange can update + persist a field in one step.
  async function saveStatus(emp, patch) {
    const merged = { ...statusFor(emp.id), ...patch };
    const existingStatus = statusByEmployee.get(emp.id);
    setStatusDrafts((prev) => ({ ...prev, [emp.id]: merged }));
    await supabase.from("employee_clinic_status").upsert(
      {
        employee_id: emp.id,
        investigation_status: merged.investigation_status || "review_due",
        ppd_status: merged.ppd_status || null,
        ppd_result: merged.ppd_result || "",
        ppd_test_date: merged.ppd_test_date || null,
        ppd_2nd_test_date: merged.ppd_2nd_test_date || null,
        ppd_next_due_date: merged.ppd_next_due_date || null,
        ppd_batch_no: merged.ppd_batch_no || "",
        ppd_positive_attachments: merged.ppd_positive_attachments || [],
        stool_urine_status: merged.stool_urine_status || null,
        stool_urine_test_date: merged.stool_urine_test_date || null,
        stool_urine_next_due_date: merged.stool_urine_next_due_date || null,
        icn_remarks: merged.icn_remarks || "",
        investigation_attachments: merged.investigation_attachments || [],
        updated_by: session?.username,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "employee_id" }
    );
    // A fresh Batch/Lot No just got entered for the PPD test — prompt the
    // employee to sign an acceptance acknowledgment for it right away.
    if ((merged.ppd_batch_no || "").trim() && (merged.ppd_batch_no || "").trim() !== (existingStatus?.ppd_batch_no || "").trim()) {
      setAcceptanceModal({
        emp,
        item: "PPD Test",
        batchNo: merged.ppd_batch_no.trim(),
        dateGiven: merged.ppd_2nd_test_date || merged.ppd_test_date || todayStr(),
      });
    }
    // PPD just turned positive — flag the Chest X-ray/PCR/AFB reports as
    // required so they don't get forgotten; the three upload slots stay
    // visible and marked missing in the popup until all are attached.
    if (merged.ppd_result === "positive" && existingStatus?.ppd_result !== "positive") {
      flash({ type: "error", text: t("PPD positive — upload the Chest X-ray, PCR and AFB reports") });
    }
    loadAll();
  }
  function saveStatusRow(emp) {
    return saveStatus(emp, {});
  }

  function openRefusalFor(emp, keys) {
    setRefusalPreselect(keys);
    setRefusalEmployee(emp);
    setPpdPopupEmployee(null);
    setVaccinePopup(null);
  }

  // Manual entry point for viewing/adding Acceptance Forms, mirroring
  // openRefusalFor — the modal's own history list already covers every
  // past acceptance for this employee regardless of which vaccine/PPD
  // dose triggered it, so this just needs a blank slate to open into.
  function openAcceptanceFor(emp) {
    setAcceptanceModal({ emp, item: "", batchNo: "", dateGiven: todayStr() });
  }

  function ppdBadgeInfo(s) {
    if (!s?.ppd_status) return { text: t("Pending"), cls: "bg-red-50 text-red-700" };
    if (s.ppd_status === "done") return { text: t("Done"), cls: "bg-emerald-50 text-emerald-700" };
    if (s.ppd_status === "refused_1st") return { text: t("Refused (1st)"), cls: "bg-amber-50 text-amber-700" };
    if (s.ppd_status === "refused_2nd") return { text: t("Refused (2nd)"), cls: "bg-amber-50 text-amber-700" };
    return { text: t("Refused"), cls: "bg-amber-50 text-amber-700" };
  }

  function vaccineBadgeInfo(emp, item) {
    const reqRow = (requestsByEmployee.get(emp.id) ?? []).find((r) => r.item_type_id === item.id);
    if (!reqRow) return { text: "—", cls: "text-slate-400" };
    if (reqRow.refused) return { text: t("Refused"), cls: "bg-amber-50 text-amber-700" };
    const state = doseState(emp.id, item);
    if (state.complete && !state.renewalDue) return { text: t("Complete"), cls: "bg-emerald-50 text-emerald-700" };
    if (!state.nextDueDate) return { text: `${t("Dose")} ${state.nextDoseNumber}`, cls: "bg-red-50 text-red-700" };
    if (state.nextDueDate < todayStr()) return { text: t("Overdue"), cls: "bg-red-50 text-red-700" };
    return { text: state.nextDueDate, cls: "bg-amber-50 text-amber-700" };
  }

  async function toggleVaccineRequest(emp, item, checked) {
    if (checked) await supabase.from("employee_vaccine_requests").insert({ employee_id: emp.id, item_type_id: item.id, requested_by: session?.username });
    else await supabase.from("employee_vaccine_requests").delete().eq("employee_id", emp.id).eq("item_type_id", item.id);
    loadAll();
  }

  // --- Per-dose grid cells ---
  function doseKey(empId, itemId, doseNum) {
    return `${empId}|${itemId}|${doseNum}`;
  }
  function getDoseField(empId, itemId, doseNum, field) {
    return doseDrafts[doseKey(empId, itemId, doseNum)]?.[field] || "";
  }
  function setDoseField(empId, itemId, doseNum, field, value) {
    const key = doseKey(empId, itemId, doseNum);
    setDoseDrafts((prev) => ({ ...prev, [key]: { ...prev[key], [field]: value } }));
  }
  async function saveDoseCell(emp, item, doseNum, override = {}) {
    const dateVal = override.date ?? getDoseField(emp.id, item.id, doseNum, "date");
    const batchVal = override.batch ?? getDoseField(emp.id, item.id, doseNum, "batch");
    const existing = (recordsByPair.get(emp.id + "|" + item.id) ?? []).find((r) => r.dose_number === doseNum);
    if (!dateVal) {
      if (existing) await supabase.from("employee_health_records").delete().eq("id", existing.id);
      else return;
      loadAll();
      return;
    }
    const schedule = item.dose_schedule?.length ? item.dose_schedule : [0];
    const dose1Date = doseNum === 1 ? dateVal : getDoseField(emp.id, item.id, 1, "date");
    let next_due_date = null;
    if (doseNum < schedule.length) next_due_date = dose1Date ? addMonths(dose1Date, schedule[doseNum]) : null;
    else if (item.recurrence_months) next_due_date = addMonths(dateVal, item.recurrence_months);
    const { error } = await supabase.from("employee_health_records").upsert(
      {
        employee_id: emp.id,
        item_type_id: item.id,
        item_name: item.name,
        dose_number: doseNum,
        batch_no: batchVal,
        date_given: dateVal,
        next_due_date,
        recorded_by: session?.username,
      },
      { onConflict: "employee_id,item_type_id,dose_number" }
    );
    if (error) {
      flash({ type: "error", text: "Could not save dose: " + error.message });
    } else if (batchVal.trim() && batchVal.trim() !== (existing?.batch_no || "").trim()) {
      // A fresh Batch/Lot No just got entered for this dose — prompt the
      // employee to sign an acceptance acknowledgment for it right away.
      setAcceptanceModal({ emp, item: `${item.name} — Dose ${doseNum}`, batchNo: batchVal.trim(), dateGiven: dateVal });
    }
    loadAll();
  }

  // A vaccine label from the Vaccination Stock page was scanned (phone
  // camera, or a USB scanner typing into the batch field): fill in the
  // batch no and take one dose off that batch and the vaccine's stock.
  async function handleLotScan(emp, item, doseNum, code) {
    if (scanBusy) return;
    setScanBusy(true);
    try {
      const found = await findLot(code);
      if (found.error) {
        setDoseField(emp.id, item.id, doseNum, "batch", "");
        flash({ type: "error", text: found.error });
        return;
      }
      const { lot } = found;
      const norm = (x) => String(x || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      const a = norm(lot.item_name);
      const b = norm(item.name);
      if (a && b && !a.includes(b) && !b.includes(a)) {
        if (!confirm(`This label is for "${lot.item_name}", not "${item.name}". Use it anyway?`)) {
          setDoseField(emp.id, item.id, doseNum, "batch", "");
          return;
        }
      }
      const existing = (recordsByPair.get(emp.id + "|" + item.id) ?? []).find((r) => r.dose_number === doseNum);
      if (existing?.batch_no && existing.batch_no.trim() === lot.batch_no.trim()) {
        if (!confirm(`Dose ${doseNum} is already recorded with batch ${lot.batch_no}. Take another dose from stock?`)) {
          setDoseField(emp.id, item.id, doseNum, "batch", lot.batch_no);
          return;
        }
      }
      const used = await takeOneDose(found, {
        by: session?.username,
        note: `${emp.name}${emp.employee_no ? ` (${emp.employee_no})` : ""} — ${item.name} D${doseNum}`,
      });
      if (used.error) {
        setDoseField(emp.id, item.id, doseNum, "batch", "");
        flash({ type: "error", text: used.error });
        return;
      }
      setDoseField(emp.id, item.id, doseNum, "batch", lot.batch_no);
      flash({ type: "success", text: `${lot.item_name} · batch ${lot.batch_no}: 1 dose taken from stock (${used.lotLeft} left in batch)` });
      if (getDoseField(emp.id, item.id, doseNum, "date")) await saveDoseCell(emp, item, doseNum, { batch: lot.batch_no });
    } finally {
      setScanBusy(false);
    }
  }

  // --- Doctor Review: investigation blood-test attachments ---
  async function uploadInvestigationFile(emp, file) {
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `${emp.id}/${Date.now()}-${safeName}`;
    const { error } = await supabase.storage.from(EMP_HEALTH_ATTACHMENTS_BUCKET).upload(path, file);
    if (error) throw error;
    return { path, name: file.name };
  }
  async function addInvestigationAttachments(emp, files) {
    try {
      const uploaded = await Promise.all(Array.from(files).map((f) => uploadInvestigationFile(emp, f)));
      const current = statusFor(emp.id).investigation_attachments || [];
      await saveStatus(emp, { investigation_attachments: [...current, ...uploaded] });
    } catch (err) {
      flash({ type: "error", text: "Could not upload: " + err.message });
    }
  }
  // --- PPD positive follow-up: Chest X-ray / PCR / AFB reports ---
  async function uploadPpdPositiveFile(emp, file, kind) {
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `${emp.id}/ppd-positive/${kind}-${Date.now()}-${safeName}`;
    const { error } = await supabase.storage.from(EMP_HEALTH_ATTACHMENTS_BUCKET).upload(path, file);
    if (error) throw error;
    return { path, name: file.name, kind };
  }
  async function setPpdPositiveAttachment(emp, file, kind) {
    try {
      const uploaded = await uploadPpdPositiveFile(emp, file, kind);
      const current = (statusFor(emp.id).ppd_positive_attachments || []).filter((a) => a.kind !== kind);
      await saveStatus(emp, { ppd_positive_attachments: [...current, uploaded] });
    } catch (err) {
      flash({ type: "error", text: "Could not upload: " + err.message });
    }
  }
  function removeInvestigationAttachment(emp, index) {
    const current = statusFor(emp.id).investigation_attachments || [];
    saveStatus(emp, { investigation_attachments: current.filter((_, i) => i !== index) });
  }
  function neededVaccines(emp) {
    const empRequests = (requestsByEmployee.get(emp.id) ?? []);
    const visible = activeItemTypes.filter((ty) => !ty.kitchen_only || emp.is_kitchen_staff);
    const out = [];
    for (const item of visible) {
      if (!empRequests.some((r) => r.item_type_id === item.id)) continue;
      const state = doseState(emp.id, item);
      if (state.complete && !state.renewalDue) continue;
      out.push(state.nextDueDate ? `${item.name} — Dose ${state.nextDoseNumber} (${state.nextDueDate})` : `${item.name} — Dose ${state.nextDoseNumber}`);
    }
    return out;
  }

  // --- Doctor Review: needle-stick injury (NSI) follow-ups ---
  async function addNsiCase(emp) {
    const { error } = await supabase.from("employee_nsi_followups").insert({
      employee_id: emp.id,
      incident_date: todayStr(),
      notes: "",
      done_by: session?.username,
    });
    if (error) {
      flash({ type: "error", text: "Could not add case" });
      return;
    }
    loadAll();
    flash({ type: "success", text: "NSI case added" });
  }
  function updateNsiField(id, patch) {
    setNsiCases((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }
  async function saveNsiCase(c, patch) {
    const merged = { ...c, ...patch };
    updateNsiField(c.id, patch);
    await supabase
      .from("employee_nsi_followups")
      .update({
        doctor_reviewed: merged.doctor_reviewed,
        report_1_date: merged.report_1_date || null,
        report_2_date: merged.report_2_date || null,
        report_3_date: merged.report_3_date || null,
        notes: merged.notes || "",
      })
      .eq("id", c.id);
  }
  async function uploadNsiFile(c, file) {
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `nsi/${c.id}/${Date.now()}-${safeName}`;
    const { error } = await supabase.storage.from(EMP_HEALTH_ATTACHMENTS_BUCKET).upload(path, file);
    if (error) throw error;
    return { path, name: file.name };
  }
  async function addNsiAttachments(c, files) {
    try {
      const uploaded = await Promise.all(Array.from(files).map((f) => uploadNsiFile(c, f)));
      const next = [...(c.form_attachments ?? []), ...uploaded];
      updateNsiField(c.id, { form_attachments: next });
      await supabase.from("employee_nsi_followups").update({ form_attachments: next }).eq("id", c.id);
    } catch (err) {
      flash({ type: "error", text: "Could not upload: " + err.message });
    }
  }
  async function removeNsiAttachment(c, index) {
    const next = (c.form_attachments ?? []).filter((_, i) => i !== index);
    updateNsiField(c.id, { form_attachments: next });
    await supabase.from("employee_nsi_followups").update({ form_attachments: next }).eq("id", c.id);
  }
  async function saveMarkupAnnotation(file) {
    if (!markupTarget) return;
    // Editing an attachment that's already a markup copy (not the original
    // source) updates that same entry in place instead of piling up another
    // copy — the true original (what the employee sees) is only ever
    // created once, the first time an attachment is marked up.
    const editingExistingMarkup = !!markupTarget.attachment.is_markup;
    try {
      if (markupTarget.kind === "investigation") {
        const { emp, index } = markupTarget;
        const uploaded = { ...(await uploadInvestigationFile(emp, file)), is_markup: true };
        const current = statusFor(emp.id).investigation_attachments || [];
        const next = editingExistingMarkup ? current.map((a, i) => (i === index ? uploaded : a)) : [...current, uploaded];
        await saveStatus(emp, { investigation_attachments: next });
      } else if (markupTarget.kind === "document") {
        const { emp, attachment, index } = markupTarget;
        const uploaded = { ...(await uploadEmployeeDocumentFile(emp, file)), doc_type: attachment.doc_type, label: attachment.label, internal: true, is_markup: true };
        const current = emp.employee_documents ?? [];
        const next = editingExistingMarkup ? current.map((a, i) => (i === index ? uploaded : a)) : [...current, uploaded];
        const { error } = await supabase.from("employees").update({ employee_documents: next }).eq("id", emp.id);
        if (error) throw error;
        setEmployees((prev) => prev.map((e) => (e.id === emp.id ? { ...e, employee_documents: next } : e)));
        setQrEmployee((prev) => (prev && prev.id === emp.id ? { ...prev, employee_documents: next } : prev));
      } else {
        const { nsiCase, index } = markupTarget;
        const uploaded = { ...(await uploadNsiFile(nsiCase, file)), is_markup: true };
        const current = nsiCase.form_attachments ?? [];
        const next = editingExistingMarkup ? current.map((a, i) => (i === index ? uploaded : a)) : [...current, uploaded];
        updateNsiField(nsiCase.id, { form_attachments: next });
        await supabase.from("employee_nsi_followups").update({ form_attachments: next }).eq("id", nsiCase.id);
      }
      flash({ type: "success", text: "Markup saved" });
    } catch (err) {
      flash({ type: "error", text: "Could not save markup: " + err.message });
    } finally {
      setMarkupTarget(null);
    }
  }
  async function removeNsiCase(c) {
    const emp = employees.find((e) => e.id === c.employee_id);
    if (!confirm(`Delete this NSI case for ${emp?.name || ""}?`)) return;
    await supabase.from("employee_nsi_followups").update({ deleted: true, deleted_by: session?.username, deleted_at: new Date().toISOString() }).eq("id", c.id);
    loadAll();
  }

  // --- QR employee profile badge ---
  function openQr(emp) {
    setQrEmployee(emp);
    setQrDocForm({ docType: "vaccination", vaccineId: "", customName: "" });
    const url = `${window.location.origin}/employee-profile/${emp.id}`;
    QRCode.toDataURL(url, { width: 320, margin: 1 })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(""));
  }
  function closeQr() {
    setQrEmployee(null);
    setQrDataUrl("");
  }
  async function uploadEmployeeDocumentFile(emp, file) {
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `documents/${emp.id}/${Date.now()}-${safeName}`;
    const { error } = await supabase.storage.from(EMP_HEALTH_ATTACHMENTS_BUCKET).upload(path, file);
    if (error) throw error;
    return { path, name: file.name };
  }
  async function addEmployeeDocument(emp, file, { docType, label }) {
    try {
      const uploaded = await uploadEmployeeDocumentFile(emp, file);
      const next = [...(emp.employee_documents ?? []), { ...uploaded, doc_type: docType, label }];
      const { error } = await supabase.from("employees").update({ employee_documents: next }).eq("id", emp.id);
      if (error) throw error;
      setEmployees((prev) => prev.map((e) => (e.id === emp.id ? { ...e, employee_documents: next } : e)));
      setQrEmployee((prev) => (prev && prev.id === emp.id ? { ...prev, employee_documents: next } : prev));
    } catch (err) {
      flash({ type: "error", text: "Could not upload: " + err.message });
    }
  }
  async function removeEmployeeDocument(emp, index) {
    const next = (emp.employee_documents ?? []).filter((_, i) => i !== index);
    const { error } = await supabase.from("employees").update({ employee_documents: next }).eq("id", emp.id);
    if (error) {
      flash({ type: "error", text: "Could not remove file: " + error.message });
      return;
    }
    setEmployees((prev) => prev.map((e) => (e.id === emp.id ? { ...e, employee_documents: next } : e)));
    setQrEmployee((prev) => (prev && prev.id === emp.id ? { ...prev, employee_documents: next } : prev));
  }

  function renderEmployeeDocuments(emp) {
    const docs = emp.employee_documents ?? [];
    if (docs.length === 0) return null;
    return (
      <div className="mt-2">
        <p className="text-[11px] font-semibold text-slate-400">{t("Employee Documents")}</p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {docs.map((a, i) =>
            isImageAttachment(a) ? (
              <div key={i} className="group relative">
                <button
                  type="button"
                  onClick={() => setMarkupTarget({ kind: "document", emp, attachment: a, index: i })}
                  className="block h-16 w-16 overflow-hidden rounded-lg border border-slate-200 hover:ring-2 hover:ring-teal-500"
                  title={t("Click to view & mark up")}
                >
                  <img src={attachmentUrl(a.path)} alt={a.name || ""} className="h-full w-full object-cover" />
                </button>
                <button
                  onClick={() => removeEmployeeDocument(emp, i)}
                  className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-white text-slate-400 shadow hover:text-red-500"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ) : (
              <span key={i} className="flex items-center gap-1 rounded-full bg-slate-50 px-2 py-0.5 text-xs text-slate-600">
                <button type="button" onClick={() => setPreviewAttachment(a)} className="flex items-center gap-1 font-medium text-teal-700 hover:underline">
                  <Paperclip className="h-3 w-3" />
                  {t(a.label) || a.name || t("View")}
                </button>
                <button onClick={() => removeEmployeeDocument(emp, i)} className="text-slate-400 hover:text-red-500">
                  <Trash2 className="h-3 w-3" />
                </button>
              </span>
            )
          )}
        </div>
      </div>
    );
  }

  function renderVaccinationRequiredTable(emp) {
    const visible = activeItemTypes.filter((t) => !t.kitchen_only || emp.is_kitchen_staff);
    if (visible.length === 0) return null;
    return (
      <div className="w-full max-w-xs overflow-hidden rounded-lg border border-slate-300 text-xs">
        <table className="w-full">
          <thead>
            <tr className="bg-slate-50">
              <th className="border-b border-slate-300 px-2 py-1 text-start font-semibold text-slate-700">{t("Vaccination required")}</th>
              <th className="w-12 border-b border-s border-slate-300 px-2 py-1 text-center font-semibold text-slate-700">{t("Click")}</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((item) => {
              const requested = requests.some((r) => r.employee_id === emp.id && r.item_type_id === item.id);
              return (
                <tr key={item.id}>
                  <td className="border-b border-slate-200 px-2 py-1 text-slate-700">{item.name}</td>
                  <td className="border-b border-s border-slate-200 px-2 py-1 text-center">
                    <input type="checkbox" disabled={!canEdit} checked={requested} onChange={(e) => toggleVaccineRequest(emp, item, e.target.checked)} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  const pendingReviewEmployees = useMemo(
    () => activeEmployees.filter((e) => statusFor(e.id).investigation_status !== "review_done").sort((a, b) => a.name.localeCompare(b.name)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeEmployees, statusDrafts]
  );
  const pendingPpdEmployees = useMemo(
    () => activeEmployees.filter((e) => !statusFor(e.id).ppd_status).sort((a, b) => a.name.localeCompare(b.name)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeEmployees, statusDrafts]
  );

  function matchesDoctorReviewSearch(emp) {
    const q = doctorReviewSearch.trim().toLowerCase();
    if (!q) return true;
    if (!emp) return false;
    return (emp.name || "").toLowerCase().includes(q) || (emp.employee_no || "").toLowerCase().includes(q) || (emp.file_no || "").toLowerCase().includes(q);
  }
  const visiblePendingReviewEmployees = useMemo(
    () =>
      pendingReviewEmployees
        .filter(matchesDoctorReviewSearch)
        .filter((emp) => !onlyMissingAttachments || (statusFor(emp.id).investigation_attachments || []).length === 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pendingReviewEmployees, doctorReviewSearch, onlyMissingAttachments, statusDrafts]
  );
  const visiblePendingPpdEmployees = useMemo(
    () => pendingPpdEmployees.filter(matchesDoctorReviewSearch),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pendingPpdEmployees, doctorReviewSearch]
  );

  // --- Grid <-> export shared column/row builders ---
  function vaccineSlots(vaccines) {
    return vaccines.map((item) => ({ item, doses: Array.from({ length: item.dose_schedule?.length || 1 }, (_, i) => i + 1) }));
  }
  const CLINIC_BASE_HEADERS = ["#", "Name", "Emp ID", "File No", "Iqama No", "DOB", "Phone", "Department", "Designation"];
  const CLINIC_INVEST_HEADERS = ["Investigation Status", "PPD Status", "PPD Result", "1st PPD", "2nd PPD", "PPD Next Due"];
  const CLINIC_STOOL_HEADERS = ["Stool/Urine Status", "Stool/Urine Test Date", "Stool/Urine Next Due"];

  function buildGridHeaders(vaccines, kitchenMode) {
    const vaccineHeaders = [];
    for (const { item, doses } of vaccineSlots(vaccines)) {
      vaccineHeaders.push(`${item.name} — Requested`);
      for (const d of doses) {
        vaccineHeaders.push(`${item.name} — Dose ${d} Date`);
        vaccineHeaders.push(`${item.name} — Dose ${d} Batch`);
      }
    }
    return [...CLINIC_BASE_HEADERS, ...CLINIC_INVEST_HEADERS, ...(kitchenMode ? CLINIC_STOOL_HEADERS : []), "ICN Remarks", ...vaccineHeaders];
  }
  function buildGridRow(emp, idx, vaccines, kitchenMode) {
    const s = statusByEmployee.get(emp.id);
    const base = [idx, emp.name, emp.employee_no, emp.file_no, emp.iqama_no, emp.date_of_birth || "", emp.phone, emp.department, emp.job_title];
    const invest = [
      INVESTIGATION_STATUSES.find((o) => o.value === s?.investigation_status)?.label || "",
      s?.ppd_status || "",
      s?.ppd_result || "",
      s?.ppd_test_date || "",
      s?.ppd_2nd_test_date || "",
      s?.ppd_next_due_date || "",
    ];
    const stool = kitchenMode ? [s?.stool_urine_status || "", s?.stool_urine_test_date || "", s?.stool_urine_next_due_date || ""] : [];
    const vals = [];
    for (const { item, doses } of vaccineSlots(vaccines)) {
      vals.push(requests.some((r) => r.employee_id === emp.id && r.item_type_id === item.id) ? "Yes" : "");
      for (const d of doses) {
        const rec = (recordsByPair.get(emp.id + "|" + item.id) ?? []).find((r) => r.dose_number === d);
        vals.push(rec?.date_given || "");
        vals.push(rec?.batch_no || "");
      }
    }
    return [...base, ...invest, ...stool, s?.icn_remarks || "", ...vals];
  }

  // PDF pages can't fit dozens of columns on one landscape sheet the way
  // Excel/the on-screen grid can — cramming them in makes autoTable shrink
  // columns until words break letter by letter. So the PDF export splits
  // the same data into several normal-width tables instead: one core table
  // (identity + investigations + PPD + stool/urine + remarks) plus one
  // small table per vaccine (# + Name + Requested + its dose columns).
  function buildCoreHeaders(kitchenMode) {
    // Shortened versions of CLINIC_INVEST_HEADERS/CLINIC_STOOL_HEADERS so a
    // single long word (e.g. "Investigation") never has to be force-split
    // mid-word just to fit a narrow PDF column.
    const investHeadersPdf = ["Invest.", "PPD Status", "PPD Result", "1st PPD", "2nd PPD", "PPD Next Due"];
    const stoolHeadersPdf = ["Stool Urine Status", "Stool Urine Test", "Stool Urine Due"];
    return [...CLINIC_BASE_HEADERS, ...investHeadersPdf, ...(kitchenMode ? stoolHeadersPdf : []), "Remarks"];
  }
  function buildCoreRow(emp, idx, kitchenMode) {
    const s = statusByEmployee.get(emp.id);
    const base = [idx, emp.name, emp.employee_no, emp.file_no, emp.iqama_no, emp.date_of_birth || "", emp.phone, emp.department, emp.job_title];
    const invest = [
      INVESTIGATION_STATUSES.find((o) => o.value === s?.investigation_status)?.label || "",
      s?.ppd_status || "",
      s?.ppd_result || "",
      s?.ppd_test_date || "",
      s?.ppd_2nd_test_date || "",
      s?.ppd_next_due_date || "",
    ];
    const stool = kitchenMode ? [s?.stool_urine_status || "", s?.stool_urine_test_date || "", s?.stool_urine_next_due_date || ""] : [];
    return [...base, ...invest, ...stool, s?.icn_remarks || ""];
  }
  function buildVaccineHeaders(item) {
    const headers = ["#", "Name", "Requested"];
    for (const d of vaccineSlots([item])[0].doses) headers.push(`Dose ${d} Date`, `Dose ${d} Batch`);
    return headers;
  }
  function buildVaccineRow(emp, idx, item) {
    const row = [idx, emp.name, requests.some((r) => r.employee_id === emp.id && r.item_type_id === item.id) ? "Yes" : ""];
    for (const d of vaccineSlots([item])[0].doses) {
      const rec = (recordsByPair.get(emp.id + "|" + item.id) ?? []).find((r) => r.dose_number === d);
      row.push(rec?.date_given || "", rec?.batch_no || "");
    }
    return row;
  }
  function pdfTablesForGroup(groupLabel, groupEmployees, vaccines, kitchenMode) {
    const tables = [{ title: groupLabel, headers: buildCoreHeaders(kitchenMode), rows: groupEmployees.map((e, i) => buildCoreRow(e, i + 1, kitchenMode)) }];
    for (const item of vaccines) {
      tables.push({ title: `${groupLabel} — ${item.name}`, headers: buildVaccineHeaders(item), rows: groupEmployees.map((e, i) => buildVaccineRow(e, i + 1, item)) });
    }
    return tables;
  }

  const REPORT_HEADERS = ["Date", "Employee", "Employee No", "Department", "Vaccine", "Dose #", "Batch No", "Next Due", "Recorded By"];
  function toReportRow(r) {
    const emp = employees.find((e) => e.id === r.employee_id);
    return [r.date_given, emp?.name || "", emp?.employee_no || "", emp?.department || "", r.item_name, r.dose_number, r.batch_no, r.next_due_date || "", r.recorded_by];
  }

  // Exports mirror whatever the on-screen grid is currently showing
  // (department + search filters), optionally narrowed further to only
  // employees with an open issue (PPD/investigation/stool-urine/vaccine
  // pending or overdue) when "Pending only" is checked.
  function exportSet(list) {
    return pendingOnlyExport ? list.filter((e) => employeeStatus(e).severity !== "green") : list;
  }

  function exportExcel() {
    const regExport = exportSet(visibleRegularEmployees);
    const kitExport = exportSet(visibleKitchenEmployees);
    const exportedIds = new Set([...regExport, ...kitExport].map((e) => e.id));
    downloadExcel(`infection-control-employee-clinic-${todayStr()}`, [
      { name: "Regular Staff", headers: buildGridHeaders(regularVaccines, false), rows: regExport.map((e, i) => buildGridRow(e, i + 1, regularVaccines, false)) },
      { name: "Kitchen Staff", headers: buildGridHeaders(kitchenVaccines, true), rows: kitExport.map((e, i) => buildGridRow(e, i + 1, kitchenVaccines, true)) },
      { name: "Vaccination Log", headers: REPORT_HEADERS, rows: records.filter((r) => exportedIds.has(r.employee_id)).map(toReportRow) },
    ]);
  }

  function exportPdf() {
    const regExport = exportSet(visibleRegularEmployees);
    const kitExport = exportSet(visibleKitchenEmployees);
    const exportedIds = new Set([...regExport, ...kitExport].map((e) => e.id));
    downloadPdf(`infection-control-employee-clinic-${todayStr()}`, "Infection Control — Employee Clinic", [
      ...pdfTablesForGroup("Regular Staff", regExport, regularVaccines, false),
      ...pdfTablesForGroup("Kitchen Staff", kitExport, kitchenVaccines, true),
      { title: "Vaccination Log", headers: REPORT_HEADERS, rows: records.filter((r) => exportedIds.has(r.employee_id)).map(toReportRow) },
    ]);
  }

  function renderClinicGrid(groupEmployees, vaccines, kitchenMode) {
    const slots = vaccineSlots(vaccines);
    const pagination = pageSlice(groupEmployees, clinicPage, clinicPageSize);
    return (
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-3 text-sm" aria-label={t("Employee Clinic")}>
          <span role="status" className="font-medium text-slate-600">{t("Showing")} {pagination.total ? pagination.offset+1 : 0}–{pagination.offset+pagination.rows.length} {t("of")} {pagination.total}</span>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-xs">{t("Rows per page")} <select aria-label={t("Rows per page")} value={clinicPageSize} onChange={e=>setClinicPageSize(Number(e.target.value))} className="rounded-lg border border-slate-300 bg-white px-2 py-1"><option value={25}>25</option><option value={50}>50</option></select></label>
            <button type="button" disabled={pagination.number===1} onClick={()=>setClinicPage(pagination.number-1)} className="rounded-lg border border-slate-300 px-3 py-1.5 disabled:opacity-40">{t("Previous")}</button>
            <span className="text-xs" aria-live="polite">{pagination.number} / {pagination.pages}</span>
            <button type="button" disabled={pagination.number===pagination.pages} onClick={()=>setClinicPage(pagination.number+1)} className="rounded-lg border border-slate-300 px-3 py-1.5 disabled:opacity-40">{t("Next")}</button>
          </div>
        </div>
        <div className="overflow-x-auto">
        <table className="w-full min-w-max text-xs">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="sticky left-0 z-20 w-10 border-b border-r border-slate-200 bg-slate-50 px-2 py-1.5 align-bottom font-medium whitespace-nowrap"></th>
              {CLINIC_BASE_HEADERS.map((h) => (
                <th
                  key={h}
                  className={`border-b border-r border-slate-200 px-2 py-1.5 align-bottom font-medium whitespace-nowrap ${
                    h === "#" ? "sticky left-10 z-20 w-10 bg-slate-50" : h === "Name" ? "sticky left-20 z-20 bg-slate-50" : ""
                  }`}
                >
                  {t(h)}
                </th>
              ))}
              <th className="border-b border-r border-slate-200 px-2 py-1.5 align-bottom font-medium whitespace-nowrap">{t("Investigation Status")}</th>
              <th className="border-b border-r border-slate-200 px-2 py-1.5 align-bottom font-medium whitespace-nowrap">{t("PPD")}</th>
              {kitchenMode &&
                CLINIC_STOOL_HEADERS.map((h) => (
                  <th key={h} className="border-b border-r border-amber-200 bg-amber-50/60 px-2 py-1.5 align-bottom font-medium whitespace-nowrap">
                    {t(h)}
                  </th>
                ))}
              <th className="border-b border-r border-slate-200 px-2 py-1.5 align-bottom font-medium whitespace-nowrap">{t("ICN Remarks")}</th>
              {slots.map(({ item }) => (
                <th key={item.id} className="border-b border-r border-slate-200 px-2 py-1.5 text-center font-semibold whitespace-nowrap">
                  {item.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pagination.rows.map((emp, idx) => {
              const s = statusFor(emp.id);
              const rowEditing = !!editingRows[emp.id];
              const severity = employeeStatus(emp).severity;
              return (
                <tr key={emp.id} className="border-t border-slate-100 align-top">
                  <td className="sticky left-0 z-10 w-10 border-r border-slate-100 bg-white px-1 py-1 text-center">
                    <div className="flex items-center justify-center gap-0.5">
                      {canEdit && (
                        <EditLockToggle
                          editing={rowEditing}
                          onToggle={() => setEditingRows((prev) => ({ ...prev, [emp.id]: !prev[emp.id] }))}
                        />
                      )}
                      {canEdit && (
                        <button onClick={() => removeEmployee(emp)} title={t("Remove employee")} className="rounded p-1 text-slate-300 hover:bg-red-50 hover:text-red-600">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="sticky left-10 z-10 w-10 border-r border-slate-100 bg-white px-2 py-1">{pagination.offset + idx + 1}</td>
                  <td className="sticky left-20 z-10 border-r border-slate-100 bg-white px-2 py-1">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        title={t("View status summary")}
                        onClick={() => setStatusPopupEmployee(emp)}
                        className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                          severity === "red" ? "bg-red-500" : severity === "yellow" ? "bg-amber-400" : "bg-emerald-500"
                        }`}
                      />
                      <input className="input-cell" value={emp.name} disabled={!rowEditing || !canEdit} onChange={(e) => updateEmployeeField(emp.id, { name: e.target.value })} onBlur={() => saveEmployee(emp)} />
                      <button
                        type="button"
                        title={t("Employee QR profile")}
                        onClick={() => openQr(emp)}
                        className="shrink-0 rounded p-0.5 text-slate-300 hover:bg-slate-100 hover:text-teal-600"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title={t("Print required tests requisition")}
                        onClick={() => setRequisitionEmployee(emp)}
                        className="shrink-0 rounded p-0.5 text-slate-300 hover:bg-slate-100 hover:text-teal-600"
                      >
                        <Printer className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title={t("Refusal Form")}
                        onClick={() => openRefusalFor(emp, null)}
                        className="shrink-0 rounded p-0.5 text-slate-300 hover:bg-slate-100 hover:text-teal-600"
                      >
                        <FileSignature className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title={t("Acceptance Form")}
                        onClick={() => openAcceptanceFor(emp)}
                        className="shrink-0 rounded p-0.5 text-slate-300 hover:bg-slate-100 hover:text-teal-600"
                      >
                        <FileText className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title={t("Pre-Employment Assessment / PPD form")}
                        onClick={() => setFormsEmployee(emp)}
                        className="shrink-0 rounded p-0.5 text-slate-300 hover:bg-slate-100 hover:text-teal-600"
                      >
                        <ClipboardList className="h-3.5 w-3.5" />
                      </button>
                      {canEdit && (
                        <button
                          type="button"
                          title={t("Edit employee")}
                          onClick={() => setEditingEmployee({ ...emp })}
                          className="shrink-0 rounded p-0.5 text-slate-300 hover:bg-slate-100 hover:text-slate-600"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="border-r border-slate-100 px-2 py-1">
                    <input className="input-cell w-16" value={emp.employee_no} disabled={!rowEditing || !canEdit} onChange={(e) => updateEmployeeField(emp.id, { employee_no: e.target.value })} onBlur={() => saveEmployee(emp)} />
                  </td>
                  <td className="border-r border-slate-100 px-2 py-1">
                    <input className="input-cell w-16" value={emp.file_no} disabled={!rowEditing || !canEdit} onChange={(e) => updateEmployeeField(emp.id, { file_no: e.target.value })} onBlur={() => saveEmployee(emp)} />
                  </td>
                  <td className="border-r border-slate-100 px-2 py-1">
                    <input className="input-cell w-20" value={emp.iqama_no} disabled={!rowEditing || !canEdit} onChange={(e) => updateEmployeeField(emp.id, { iqama_no: e.target.value })} onBlur={() => saveEmployee(emp)} />
                  </td>
                  <td className="border-r border-slate-100 px-2 py-1">
                    <DateInput className="input-cell w-28" value={emp.date_of_birth || ""} disabled={!rowEditing || !canEdit} onChange={(e) => updateEmployeeField(emp.id, { date_of_birth: e.target.value })} onBlur={() => saveEmployee(emp)} />
                  </td>
                  <td className="border-r border-slate-100 px-2 py-1">
                    <input className="input-cell w-20" value={emp.phone} disabled={!rowEditing || !canEdit} onChange={(e) => updateEmployeeField(emp.id, { phone: e.target.value })} onBlur={() => saveEmployee(emp)} />
                  </td>
                  <td className="border-r border-slate-100 px-2 py-1">
                    <input className="input-cell w-28" value={emp.department} disabled={!rowEditing || !canEdit} onChange={(e) => updateEmployeeField(emp.id, { department: e.target.value })} onBlur={() => saveEmployee(emp)} />
                  </td>
                  <td className="border-r border-slate-100 px-2 py-1">
                    <input className="input-cell w-28" value={emp.job_title || ""} disabled={!rowEditing || !canEdit} onChange={(e) => updateEmployeeField(emp.id, { job_title: e.target.value })} onBlur={() => saveEmployee(emp)} />
                  </td>

                  <td className="border-r border-slate-100 px-2 py-1">
                    <select
                      className="input-cell w-32"
                      value={s.investigation_status || "review_due"}
                      disabled={!rowEditing || !canEdit}
                      onChange={(e) => saveStatus(emp, { investigation_status: e.target.value })}
                    >
                      {INVESTIGATION_STATUSES.map((o) => (
                        <option key={o.value} value={o.value}>
                          {t(o.label)}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="border-r border-slate-100 px-2 py-1">
                    {(() => {
                      const badge = ppdBadgeInfo(s);
                      const isOpen = ppdPopupEmployee?.id === emp.id;
                      return (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              if (isOpen) {
                                setPpdPopupEmployee(null);
                                return;
                              }
                              const rect = e.currentTarget.getBoundingClientRect();
                              setPpdPopupEmployee({ id: emp.id, top: rect.bottom + 4, left: rect.left });
                            }}
                            className={`w-full rounded px-2 py-1 text-center text-xs font-medium whitespace-nowrap ${badge.cls} hover:opacity-80`}
                          >
                            {badge.text}
                          </button>
                          {isOpen && (
                            <CellDropdown top={ppdPopupEmployee.top} left={ppdPopupEmployee.left} width={340} onClose={() => setPpdPopupEmployee(null)}>
                              <div className="mb-1 flex items-center justify-between">
                                <p className="text-xs font-bold text-slate-600">{t("PPD")}</p>
                                <button onClick={() => setPpdPopupEmployee(null)} className="rounded px-1.5 py-0.5 text-xs text-slate-400 hover:bg-slate-50">
                                  ✕
                                </button>
                              </div>
                              <div className="flex flex-col gap-2">
                                <label className="flex flex-col gap-1 text-xs text-slate-500">
                                  {t("PPD Status")}
                                  <select className="input" value={s.ppd_status || ""} disabled={!rowEditing || !canEdit} onChange={(e) => saveStatus(emp, { ppd_status: e.target.value })}>
                                    <option value="">—</option>
                                    <option value="done">{t("Done")}</option>
                                    <option value="refused_1st">{t("Refused (1st)")}</option>
                                    <option value="refused_2nd">{t("Refused (2nd)")}</option>
                                  </select>
                                </label>
                                <label className="flex flex-col gap-1 text-xs text-slate-500">
                                  {t("PPD Result")}
                                  <select
                                    className="input"
                                    value={s.ppd_result || ""}
                                    disabled={!rowEditing || !canEdit}
                                    onChange={(e) => saveStatus(emp, { ppd_result: e.target.value })}
                                  >
                                    <option value="">—</option>
                                    <option value="negative">{t("Negative")}</option>
                                    <option value="positive">{t("Positive")}</option>
                                    <option value="unknown">{t("Unknown")}</option>
                                  </select>
                                </label>
                                {s.ppd_result === "positive" && (
                                  <div className="rounded-lg border border-red-200 bg-red-50 p-2">
                                    <p className="mb-1 text-xs font-semibold text-red-700">{t("Required: Chest X-ray, PCR, AFB")}</p>
                                    <div className="flex flex-col gap-1">
                                      {[
                                        ["xray", "Chest X-ray report"],
                                        ["pcr", "PCR report"],
                                        ["afb", "AFB report"],
                                      ].map(([kind, label]) => {
                                        const existing = (s.ppd_positive_attachments || []).find((a) => a.kind === kind);
                                        return (
                                          <div key={kind} className="flex items-center justify-between gap-2 text-xs">
                                            {existing ? (
                                              <a href={attachmentUrl(existing.path)} target="_blank" rel="noreferrer" className="flex items-center gap-1 font-medium text-teal-700 hover:underline">
                                                <Paperclip className="h-3 w-3" />
                                                {t(label)}
                                              </a>
                                            ) : (
                                              <span className="text-red-600">{t(label)} — {t("missing")}</span>
                                            )}
                                            {canEdit && (
                                              <label className="flex cursor-pointer items-center gap-1 text-slate-500 hover:text-teal-700">
                                                <Upload className="h-3.5 w-3.5" />
                                                <input
                                                  type="file"
                                                  className="hidden"
                                                  onChange={(e) => e.target.files?.[0] && setPpdPositiveAttachment(emp, e.target.files[0], kind)}
                                                />
                                              </label>
                                            )}
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}
                                <label className="flex flex-col gap-1 text-xs text-slate-500">
                                  {t("Batch/Lot No")}
                                  <input
                                    className="input"
                                    value={s.ppd_batch_no || ""}
                                    disabled={!rowEditing || !canEdit}
                                    onChange={(e) => setStatusField(emp.id, { ppd_batch_no: e.target.value })}
                                    onBlur={() => saveStatusRow(emp)}
                                  />
                                </label>
                                <div className="grid grid-cols-2 gap-2">
                                  <label className="flex flex-col gap-1 text-xs text-slate-500">
                                    {t("1st PPD")}
                                    <DateInput
                                      className="input"
                                      value={s.ppd_test_date || ""}
                                      disabled={!rowEditing || !canEdit}
                                      onChange={(e) =>
                                        setStatusField(emp.id, { ppd_test_date: e.target.value, ppd_next_due_date: e.target.value ? addMonths(e.target.value, 12) : "" })
                                      }
                                      onBlur={() => saveStatusRow(emp)}
                                    />
                                  </label>
                                  <label className="flex flex-col gap-1 text-xs text-slate-500">
                                    {t("2nd PPD")}
                                    <DateInput
                                      className="input"
                                      value={s.ppd_2nd_test_date || ""}
                                      disabled={!rowEditing || !canEdit}
                                      onChange={(e) =>
                                        setStatusField(emp.id, {
                                          ppd_2nd_test_date: e.target.value,
                                          ppd_next_due_date: e.target.value ? addMonths(e.target.value, 12) : s.ppd_next_due_date,
                                        })
                                      }
                                      onBlur={() => saveStatusRow(emp)}
                                    />
                                  </label>
                                </div>
                                <label className="flex flex-col gap-1 text-xs text-slate-500">
                                  {t("PPD Next Due")}
                                  <DateInput
                                    className="input"
                                    value={s.ppd_next_due_date || ""}
                                    disabled={!rowEditing || !canEdit}
                                    onChange={(e) => setStatusField(emp.id, { ppd_next_due_date: e.target.value })}
                                    onBlur={() => saveStatusRow(emp)}
                                  />
                                </label>
                                {canEdit && (
                                  <div className="mt-1 flex gap-2">
                                    <button
                                      type="button"
                                      onClick={() => openRefusalFor(emp, ["ppd_1"])}
                                      className="flex-1 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50"
                                    >
                                      {t("Refuse — 1st attempt")}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => openRefusalFor(emp, ["ppd_2"])}
                                      className="flex-1 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50"
                                    >
                                      {t("Refuse — 2nd attempt")}
                                    </button>
                                  </div>
                                )}

                                <div className="mt-2 border-t border-slate-200 pt-2">
                                  <div className="mb-1 flex items-center justify-between">
                                    <p className="text-xs font-bold text-slate-600">{t("NSI Follow Up")}</p>
                                    <button
                                      type="button"
                                      onClick={() => addNsiCase(emp)}
                                      className="flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-0.5 text-xs font-medium text-teal-700 hover:bg-teal-50"
                                    >
                                      <Plus className="h-3.5 w-3.5" />
                                      {t("Add Incident")}
                                    </button>
                                  </div>
                                  <div className="flex flex-col gap-2">
                                    {nsiCases
                                      .filter((c) => c.employee_id === emp.id)
                                      .map((c) => (
                                        <div key={c.id} className="rounded-lg border border-slate-200 bg-slate-50 p-2">
                                          <div className="flex items-center justify-between gap-2">
                                            <DateInput
                                              className="input-cell flex-1"
                                              value={c.incident_date || ""}
                                              onChange={(e) => updateNsiField(c.id, { incident_date: e.target.value })}
                                              onBlur={() => saveNsiCase(c, {})}
                                            />
                                            <button onClick={() => removeNsiCase(c)} className="shrink-0 rounded p-1 text-slate-300 hover:bg-red-50 hover:text-red-600">
                                              <Trash2 className="h-3.5 w-3.5" />
                                            </button>
                                          </div>
                                          <label className="mt-1 flex items-center gap-1.5 text-xs text-slate-600">
                                            <input type="checkbox" checked={c.doctor_reviewed} onChange={(e) => saveNsiCase(c, { doctor_reviewed: e.target.checked })} />
                                            {t("Doctor reviewed")}
                                          </label>
                                          <input
                                            className="input mt-1 w-full text-xs"
                                            value={c.notes || ""}
                                            onChange={(e) => updateNsiField(c.id, { notes: e.target.value })}
                                            onBlur={() => saveNsiCase(c, {})}
                                            placeholder={t("Notes")}
                                          />
                                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                            {(c.form_attachments ?? []).map((a, i) => (
                                              <span key={i} className="flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-xs text-slate-600">
                                                <button type="button" onClick={() => setPreviewAttachment(a)} className="flex items-center gap-1 font-medium text-teal-700 hover:underline">
                                                  <Paperclip className="h-3 w-3" />
                                                  {a.name || t("View")}
                                                </button>
                                                <button onClick={() => removeNsiAttachment(c, i)} className="text-slate-400 hover:text-red-500">
                                                  <Trash2 className="h-3 w-3" />
                                                </button>
                                              </span>
                                            ))}
                                            <label className="flex cursor-pointer items-center gap-1 text-xs font-medium text-red-600 hover:underline">
                                              <Upload className="h-3.5 w-3.5" />
                                              {t("Attach")}
                                              <input type="file" multiple className="hidden" onChange={(e) => e.target.files?.length && addNsiAttachments(c, e.target.files)} />
                                            </label>
                                          </div>
                                          <button
                                            type="button"
                                            onClick={() => setNsiFormTarget({ nsiCase: c, emp })}
                                            className="mt-1.5 w-full rounded-lg bg-teal-600 px-2 py-1 text-xs font-medium text-white hover:bg-teal-700"
                                          >
                                            {t("Fill NSI Form 293")}
                                          </button>
                                        </div>
                                      ))}
                                    {nsiCases.filter((c) => c.employee_id === emp.id).length === 0 && (
                                      <p className="text-xs text-slate-400">{t("No needle-stick injury cases on record.")}</p>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </CellDropdown>
                          )}
                        </>
                      );
                    })()}
                  </td>

                  {kitchenMode && (
                    <>
                      <td className="border-r border-amber-100 bg-amber-50/30 px-2 py-1">
                        <select
                          className="input-cell w-20"
                          value={s.stool_urine_status || ""}
                          disabled={!rowEditing || !canEdit}
                          onChange={(e) => saveStatus(emp, { stool_urine_status: e.target.value })}
                        >
                          <option value="">—</option>
                          <option value="done">{t("Done")}</option>
                          <option value="refused">{t("Refused")}</option>
                          <option value="not_applicable">{t("Not Applicable")}</option>
                        </select>
                      </td>
                      <td className="border-r border-amber-100 bg-amber-50/30 px-2 py-1">
                        <DateInput
                          className="input-cell w-28"
                          value={s.stool_urine_test_date || ""}
                          disabled={!rowEditing || !canEdit}
                          onChange={(e) => setStatusField(emp.id, { stool_urine_test_date: e.target.value, stool_urine_next_due_date: e.target.value ? addMonths(e.target.value, 6) : "" })}
                          onBlur={() => saveStatusRow(emp)}
                        />
                      </td>
                      <td className="border-r border-amber-100 bg-amber-50/30 px-2 py-1">
                        <DateInput className="input-cell w-28" value={s.stool_urine_next_due_date || ""} disabled={!rowEditing || !canEdit} onChange={(e) => setStatusField(emp.id, { stool_urine_next_due_date: e.target.value })} onBlur={() => saveStatusRow(emp)} />
                      </td>
                    </>
                  )}

                  <td className="border-r border-slate-100 px-2 py-1">
                    <input className="input-cell w-32" value={s.icn_remarks || ""} disabled={!rowEditing || !canEdit} onChange={(e) => setStatusField(emp.id, { icn_remarks: e.target.value })} onBlur={() => saveStatusRow(emp)} />
                  </td>

                  {slots.map(({ item }) => {
                    const badge = vaccineBadgeInfo(emp, item);
                    const isOpen = vaccinePopup?.empId === emp.id && vaccinePopup?.itemId === item.id;
                    const requested = requests.some((r) => r.employee_id === emp.id && r.item_type_id === item.id);
                    const reqRow = (requestsByEmployee.get(emp.id) ?? []).find((r) => r.item_type_id === item.id);
                    const doses = vaccineSlots([item])[0].doses;
                    const dropdownWidth = 288;
                    return (
                      <td key={item.id} className="border-r border-slate-100 px-2 py-1 text-center">
                        <button
                          type="button"
                          onClick={(e) => {
                            if (isOpen) {
                              setVaccinePopup(null);
                              return;
                            }
                            const rect = e.currentTarget.getBoundingClientRect();
                            setVaccinePopup({ empId: emp.id, itemId: item.id, top: rect.bottom + 4, left: rect.right - dropdownWidth });
                          }}
                          className={`w-full rounded px-2 py-1 text-xs font-medium whitespace-nowrap ${badge.cls} hover:opacity-80`}
                        >
                          {badge.text}
                        </button>
                        {isOpen && (
                          <CellDropdown top={vaccinePopup.top} left={vaccinePopup.left} width={dropdownWidth} onClose={() => setVaccinePopup(null)}>
                              <div className="mb-1 flex items-center justify-between">
                                <p className="text-xs font-bold text-slate-600">{item.name}</p>
                                <button onClick={() => setVaccinePopup(null)} className="rounded px-1.5 py-0.5 text-xs text-slate-400 hover:bg-slate-50">
                                  ✕
                                </button>
                              </div>
                              <label className="flex items-center gap-2 text-sm text-slate-700">
                                <input type="checkbox" checked={requested} disabled={!rowEditing || !canEdit} onChange={(e) => toggleVaccineRequest(emp, item, e.target.checked)} />
                                {t("Required")}
                              </label>
                              {reqRow?.refused && <p className="mt-1 text-xs font-medium text-amber-600">{t("Refused")}</p>}
                              {requested && (
                                <div className="mt-2 flex flex-col gap-2">
                                  {doses.map((d) => (
                                    <div key={d} className="grid grid-cols-2 gap-2">
                                      <label className="flex flex-col gap-1 text-xs text-slate-500">
                                        D{d} Date
                                        <DateInput
                                          className="input"
                                          value={getDoseField(emp.id, item.id, d, "date")}
                                          disabled={!rowEditing || !canEdit}
                                          onChange={(e) => setDoseField(emp.id, item.id, d, "date", e.target.value)}
                                          onBlur={() => saveDoseCell(emp, item, d)}
                                        />
                                      </label>
                                      <label className="flex flex-col gap-1 text-xs text-slate-500">
                                        D{d} Batch
                                        <span className="flex gap-1">
                                          <input
                                            className="input min-w-0 flex-1"
                                            value={getDoseField(emp.id, item.id, d, "batch")}
                                            disabled={!rowEditing || !canEdit}
                                            onChange={(e) => setDoseField(emp.id, item.id, d, "batch", e.target.value)}
                                            onBlur={(e) =>
                                              looksLikeLotCode(e.target.value) ? handleLotScan(emp, item, d, e.target.value) : saveDoseCell(emp, item, d)
                                            }
                                          />
                                          {rowEditing && canEdit && (
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.preventDefault();
                                                setScanTarget({ emp, item, doseNum: d });
                                              }}
                                              disabled={scanBusy}
                                              title={t("Scan vaccine label")}
                                              className="shrink-0 rounded-lg border border-teal-200 px-2 text-teal-700 hover:bg-teal-50 disabled:opacity-40"
                                            >
                                              <Camera className="h-4 w-4" />
                                            </button>
                                          )}
                                        </span>
                                      </label>
                                    </div>
                                  ))}
                                </div>
                              )}
                              {canEdit && (
                                <button
                                  type="button"
                                  onClick={() => openRefusalFor(emp, [`vaccine:${item.id}`])}
                                  className="mt-2 w-full rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50"
                                >
                                  {t("Refuse this vaccine")}
                                </button>
                              )}
                          </CellDropdown>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
        {!loading && groupEmployees.length === 0 && <p className="p-6 text-center text-sm text-slate-400">{t("No employees in this group yet.")}</p>}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-bold text-slate-800">{t("Employee Health")}</h1>
        <p className="text-sm text-slate-500">{t("Employee Clinic — a live grid matching the clinic's tracking sheet: investigations, PPD, and vaccinations by dose.")}</p>
      </div>

      <div className="tab-bar flex rounded-lg border border-slate-200 p-0.5 text-xs w-fit">
        {TABS.filter((tabDef) => canEdit || tabDef.key !== "employees").map((tabDef) => (
          <button key={tabDef.key} onClick={() => setTab(tabDef.key)} className={`rounded-md px-3 py-1 font-medium ${tab === tabDef.key ? "bg-teal-600 text-white" : "text-slate-500"}`}>
            {t(tabDef.label)}
          </button>
        ))}
      </div>

      {message && (
        <p className={`rounded-lg px-3 py-2 text-sm ${message.type === "error" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>{message.text}</p>
      )}

      {tab === "exposures" && <EmployeeExposures employees={employees} />}

      {tab === "compliance" && (
        <div className="flex flex-col gap-4">
          <select className="input w-full sm:w-64" value={filterDept} onChange={(e) => setFilterDept(e.target.value)}>
            <option value="">{t("All Departments")}</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-2 font-medium">{t("Employee")}</th>
                  <th className="px-4 py-2 font-medium">{t("Department")}</th>
                  <th className="px-4 py-2 font-medium">{t("Item")}</th>
                  <th className="px-4 py-2 font-medium">{t("Due Date")}</th>
                  <th className="px-4 py-2 font-medium">{t("Status")}</th>
                </tr>
              </thead>
              <tbody>
                {complianceRows.map((row, idx) => (
                  <tr key={idx} className="border-t border-slate-100">
                    <td className="px-4 py-2">{row.employee.name}</td>
                    <td className="px-4 py-2">{row.employee.department}</td>
                    <td className="px-4 py-2">{row.label}</td>
                    <td className="px-4 py-2">{row.dueDate || "—"}</td>
                    <td className="px-4 py-2">
                      <span className={`flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${row.status === "overdue" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-700"}`}>
                        <AlertTriangle className="h-3 w-3" />
                        {row.status === "overdue" ? t("Overdue") : t("Missing")}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!loading && complianceRows.length === 0 && <p className="p-6 text-center text-sm text-slate-400">{t("Everyone is up to date 🎉")}</p>}
            {loading && <p className="p-6 text-center text-sm text-slate-400">{t("Loading...")}</p>}
          </div>
        </div>
      )}

      {tab === "clinic" && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="tab-bar flex rounded-lg border border-slate-200 p-0.5 text-xs w-fit">
              {!kitchenOnly && (
                <button
                  onClick={() => {
                    setClinicGroup("regular");
                    setClinicDeptFilter("");
                  }}
                  className={`rounded-md px-3 py-1 font-medium ${clinicGroup === "regular" ? "bg-teal-600 text-white" : "text-slate-500"}`}
                >
                  {t("Regular Staff")} ({regularEmployees.length})
                </button>
              )}
              <button
                onClick={() => {
                  setClinicGroup("kitchen");
                  setClinicDeptFilter("");
                }}
                className={`rounded-md px-3 py-1 font-medium ${clinicGroup === "kitchen" ? "bg-teal-600 text-white" : "text-slate-500"}`}
              >
                {t("Kitchen Staff")} ({kitchenEmployees.length})
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <select className="input w-44" value={clinicDeptFilter} onChange={(e) => setClinicDeptFilter(e.target.value)}>
                <option value="">{t("All Departments")}</option>
                {clinicDepartments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              <input
                className="input w-48"
                value={clinicSearch}
                onChange={(e) => setClinicSearch(e.target.value)}
                placeholder={t("Search name / file no / emp # / department")}
              />
              <select className="input w-48" value={clinicPpdFilter} onChange={(e) => setClinicPpdFilter(e.target.value)}>
                <option value="">{t("All PPD")}</option>
                <optgroup label={t("PPD Taken")}>
                  <option value="done">{t("PPD Taken")}</option>
                  <option value="done_1st">{t("PPD Taken — 1st")}</option>
                  <option value="done_2nd">{t("PPD Taken — 2nd")}</option>
                </optgroup>
                <optgroup label={t("PPD Not Taken")}>
                  <option value="not_done">{t("PPD Not Taken")}</option>
                  <option value="not_2nd">{t("1st done, 2nd not taken")}</option>
                </optgroup>
                <optgroup label={t("PPD Refused")}>
                  <option value="refused">{t("PPD Refused")}</option>
                  <option value="refused_1st">{t("Refused (1st)")}</option>
                  <option value="refused_2nd">{t("Refused (2nd)")}</option>
                </optgroup>
              </select>
              <select aria-label={t("Blood Test PDF: all")} className="input w-52" value={clinicBloodFileFilter} onChange={(e) => setClinicBloodFileFilter(e.target.value)}>
                <option value="">{t("Blood Test PDF: all")}</option>
                <option value="uploaded">{t("Blood Test PDF uploaded")}</option>
                <option value="missing">{t("No Blood Test PDF")}</option>
              </select>
              <select className="input w-44" value={clinicVaccineFileFilter} onChange={(e) => setClinicVaccineFileFilter(e.target.value)}>
                <option value="">{t("Vaccination file: all")}</option>
                <option value="uploaded">{t("Vaccination file uploaded")}</option>
                <option value="missing">{t("No vaccination file")}</option>
              </select>
              <select
                className="input w-44"
                value={clinicVaccineFilter}
                onChange={(e) => {
                  setClinicVaccineFilter(e.target.value);
                  setClinicVaccineDoseFilter("");
                }}
              >
                <option value="">{t("All Vaccines")}</option>
                {activeItemTypes.map((item) => (
                  <option key={item.id} value={item.id}>
                    {t("Missing")}: {item.name}
                  </option>
                ))}
              </select>
              {clinicVaccineFilter &&
                (() => {
                  const selectedItem = activeItemTypes.find((i) => i.id === clinicVaccineFilter);
                  const doseCount = selectedItem?.dose_schedule?.length || 1;
                  if (doseCount <= 1) return null;
                  return (
                    <select className="input w-32" value={clinicVaccineDoseFilter} onChange={(e) => setClinicVaccineDoseFilter(e.target.value)}>
                      <option value="">{t("Any dose")}</option>
                      {Array.from({ length: doseCount }, (_, i) => i + 1).map((n) => (
                        <option key={n} value={n}>
                          {t("Dose")} {n}
                        </option>
                      ))}
                    </select>
                  );
                })()}
              {canEdit && (
                <button
                  onClick={() => {
                    setEmployeeForm({ ...emptyEmployeeForm, is_kitchen_staff: clinicGroup === "kitchen" });
                    setShowQuickAdd((v) => !v);
                  }}
                  className="flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-700"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  {t("Add Employee")}
                </button>
              )}
              <label className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600">
                <input type="checkbox" checked={pendingOnlyExport} onChange={(e) => setPendingOnlyExport(e.target.checked)} />
                {t("Pending only")}
              </label>
              <button onClick={exportExcel} className="flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50">
                <FileSpreadsheet className="h-3.5 w-3.5" />
                {t("Export Excel")}
              </button>
              <button onClick={exportPdf} className="flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50">
                <FileText className="h-3.5 w-3.5" />
                {t("Export PDF")}
              </button>
              <PrintPpdPeriod employees={activeEmployees} statuses={statuses} />
            </div>
          </div>
          {showQuickAdd && canEdit && (
            <form
              onSubmit={(e) => {
                handleAddEmployee(e);
                setShowQuickAdd(false);
              }}
              className="grid grid-cols-1 gap-2 rounded-xl border border-dashed border-slate-300 bg-white p-4 sm:grid-cols-5 sm:items-center"
            >
              <input className="input" value={employeeForm.name} onChange={(e) => setEmployeeForm({ ...employeeForm, name: e.target.value })} placeholder={t("Name")} required />
              <input
                className="input"
                value={employeeForm.employee_no}
                onChange={(e) => setEmployeeForm({ ...employeeForm, employee_no: e.target.value })}
                placeholder={t("Employee #")}
              />
              <input className="input" value={employeeForm.file_no} onChange={(e) => setEmployeeForm({ ...employeeForm, file_no: e.target.value })} placeholder={t("File #")} />
              <select className="input" value={employeeForm.department} onChange={(e) => setEmployeeForm({ ...employeeForm, department: e.target.value })} required>
                <option value="">{t("Department")}</option>
                {departments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              <button type="submit" className="flex items-center justify-center gap-1 rounded-lg bg-teal-600 px-4 py-2 text-sm font-medium text-white hover:bg-teal-700">
                <UserPlus className="h-4 w-4" />
                {t("Save")}
              </button>
            </form>
          )}
          <p className="text-xs text-slate-500">{t(INVESTIGATION_TESTS)}</p>
          {clinicGroup === "regular" ? renderClinicGrid(visibleRegularEmployees, regularVaccines, false) : renderClinicGrid(visibleKitchenEmployees, kitchenVaccines, true)}
        </div>
      )}

      {tab === "doctor-review" && (
        <div className="flex flex-col gap-8">
          <div className="flex flex-wrap items-center gap-3">
            <input
              className="input w-full max-w-sm"
              value={doctorReviewSearch}
              onChange={(e) => setDoctorReviewSearch(e.target.value)}
              placeholder={t("Search name / employee # / hospital file #")}
            />
            <label className="flex items-center gap-1.5 text-sm text-slate-600">
              <input type="checkbox" checked={onlyMissingAttachments} onChange={(e) => setOnlyMissingAttachments(e.target.checked)} />
              {t("Only employees with no files uploaded yet")}
            </label>
          </div>
          <div>
            <h2 className="mb-3 text-sm font-bold text-slate-800">
              {t("Emp Clinic Pending Review")} ({visiblePendingReviewEmployees.length})
            </h2>
            <div className="flex flex-col gap-3">
              {visiblePendingReviewEmployees.map((emp) => {
                const s = statusFor(emp.id);
                const needed = neededVaccines(emp);
                return (
                  <div key={emp.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold text-slate-800">{emp.name}</p>
                        <p className="text-xs text-slate-500">
                          {emp.department} · {emp.employee_no} · {t("File #")}: {emp.file_no || "—"}
                        </p>
                      </div>
                      {renderVaccinationRequiredTable(emp)}
                      <select className="input-cell w-44" value={s.investigation_status || "review_due"} onChange={(e) => saveStatus(emp, { investigation_status: e.target.value })}>
                        {INVESTIGATION_STATUSES.map((o) => (
                          <option key={o.value} value={o.value}>
                            {t(o.label)}
                          </option>
                        ))}
                      </select>
                    </div>
                    {needed.length > 0 && (
                      <p className="mt-2 text-xs text-amber-700">
                        {t("Needed vaccinations")}: {needed.join(" · ")}
                      </p>
                    )}
                    {renderEmployeeDocuments(emp)}
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {(s.investigation_attachments ?? []).map((a, i) =>
                        isImageAttachment(a) ? (
                          <div key={i} className="group relative">
                            <button
                              type="button"
                              onClick={() => setMarkupTarget({ kind: "investigation", emp, attachment: a, index: i })}
                              className="block h-16 w-16 overflow-hidden rounded-lg border border-slate-200 hover:ring-2 hover:ring-teal-500"
                              title={t("Click to view & mark up")}
                            >
                              <img src={attachmentUrl(a.path)} alt={a.name || ""} className="h-full w-full object-cover" />
                            </button>
                            <button
                              onClick={() => removeInvestigationAttachment(emp, i)}
                              className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-white text-slate-400 shadow hover:text-red-500"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        ) : (
                          <span key={i} className="flex items-center gap-1 rounded-full bg-slate-50 px-2 py-0.5 text-xs text-slate-600">
                            <button type="button" onClick={() => setPreviewAttachment(a)} className="flex items-center gap-1 font-medium text-teal-700 hover:underline">
                              <Paperclip className="h-3 w-3" />
                              {a.name || t("View")}
                            </button>
                            <button onClick={() => removeInvestigationAttachment(emp, i)} className="text-slate-400 hover:text-red-500">
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </span>
                        )
                      )}
                      <label className="flex cursor-pointer items-center gap-1 text-xs font-medium text-red-600 hover:underline">
                        <Upload className="h-3.5 w-3.5" />
                        {t("Attach blood test results")}
                        <input type="file" multiple className="hidden" onChange={(e) => e.target.files?.length && addInvestigationAttachments(emp, e.target.files)} />
                      </label>
                      <button
                        onClick={() => saveStatus(emp, { investigation_status: "review_done" })}
                        className="flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {t("Mark reviewed")}
                      </button>
                    </div>
                  </div>
                );
              })}
              {visiblePendingReviewEmployees.length === 0 && <p className="text-sm text-slate-400">{t("Nothing pending doctor review 🎉")}</p>}
            </div>
          </div>

          <div>
            <h2 className="mb-3 text-sm font-bold text-slate-800">
              {t("PPD Pending Review")} ({visiblePendingPpdEmployees.length})
            </h2>
            <div className="flex flex-col gap-2">
              {visiblePendingPpdEmployees.map((emp) => {
                const s = statusFor(emp.id);
                return (
                  <div key={emp.id} className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="font-semibold text-slate-800">{emp.name}</p>
                        <p className="text-xs text-slate-500">
                          {emp.department} · {emp.employee_no} · {t("File #")}: {emp.file_no || "—"}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <DateInput
                          className="input-cell w-32"
                          value={s.ppd_test_date || ""}
                          onChange={(e) => setStatusField(emp.id, { ppd_test_date: e.target.value, ppd_next_due_date: e.target.value ? addMonths(e.target.value, 12) : "" })}
                        />
                        <input className="input-cell w-28" placeholder={t("e.g. Negative")} value={s.ppd_result || ""} onChange={(e) => setStatusField(emp.id, { ppd_result: e.target.value })} />
                        <button
                          onClick={() => saveStatus(emp, { ppd_status: "done" })}
                          className="flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {t("Mark done")}
                        </button>
                      </div>
                    </div>
                    {renderEmployeeDocuments(emp)}
                  </div>
                );
              })}
              {visiblePendingPpdEmployees.length === 0 && <p className="text-sm text-slate-400">{t("Everyone is up to date 🎉")}</p>}
            </div>
          </div>
        </div>
      )}

      {tab === "records" && (
        <div className="flex flex-col gap-4">
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-2 font-medium">{t("Date")}</th>
                  <th className="px-4 py-2 font-medium">{t("Employee")}</th>
                  <th className="px-4 py-2 font-medium">{t("Vaccine")}</th>
                  <th className="px-4 py-2 font-medium">{t("Dose #")}</th>
                  <th className="px-4 py-2 font-medium">{t("Batch No")}</th>
                  <th className="px-4 py-2 font-medium">{t("Next Due")}</th>
                  <th className="px-4 py-2 font-medium">{t("Recorded By")}</th>
                </tr>
              </thead>
              <tbody>
                {records.map((r) => {
                  const emp = employees.find((e) => e.id === r.employee_id);
                  return (
                    <tr key={r.id} className="border-t border-slate-100">
                      <td className="px-4 py-2">{fmtDate(r.date_given)}</td>
                      <td className="px-4 py-2">{emp?.name || "—"}</td>
                      <td className="px-4 py-2">{r.item_name}</td>
                      <td className="px-4 py-2">{r.dose_number}</td>
                      <td className="px-4 py-2">{r.batch_no || "—"}</td>
                      <td className="px-4 py-2">{fmtDate(r.next_due_date) || "—"}</td>
                      <td className="px-4 py-2">{r.recorded_by}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!loading && records.length === 0 && <p className="p-6 text-center text-sm text-slate-400">{t("No records yet")}</p>}
          </div>
        </div>
      )}

      {tab === "employees" && canEdit && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-3">
            {employees.map((emp) => (
              <div key={emp.id} className="grid grid-cols-1 gap-2 rounded-xl border border-slate-100 bg-white p-4 sm:grid-cols-9 sm:items-center">
                <input className="input sm:col-span-1" value={emp.employee_no} onChange={(e) => updateEmployeeField(emp.id, { employee_no: e.target.value })} placeholder={t("Employee #")} />
                <input className="input sm:col-span-2" value={emp.name} onChange={(e) => updateEmployeeField(emp.id, { name: e.target.value })} placeholder={t("Name")} />
                <input className="input sm:col-span-1" value={emp.file_no} onChange={(e) => updateEmployeeField(emp.id, { file_no: e.target.value })} placeholder={t("File #")} />
                <input className="input sm:col-span-1" value={emp.iqama_no} onChange={(e) => updateEmployeeField(emp.id, { iqama_no: e.target.value })} placeholder={t("Iqama #")} />
                <DateInput className="input sm:col-span-1" value={emp.date_of_birth || ""} onChange={(e) => updateEmployeeField(emp.id, { date_of_birth: e.target.value })} />
                <input className="input sm:col-span-1" value={emp.phone} onChange={(e) => updateEmployeeField(emp.id, { phone: e.target.value })} placeholder={t("Phone")} />
                <select className="input sm:col-span-1" value={emp.department} onChange={(e) => updateEmployeeField(emp.id, { department: e.target.value })}>
                  {departments.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                <div className="flex items-center justify-end gap-2 sm:col-span-9">
                  <label className="flex items-center gap-1 text-xs text-slate-500">
                    <input type="checkbox" checked={emp.is_kitchen_staff} onChange={(e) => updateEmployeeField(emp.id, { is_kitchen_staff: e.target.checked })} />
                    {t("Kitchen Staff")}
                  </label>
                  <label className="flex items-center gap-1 text-xs text-slate-500">
                    <input type="checkbox" checked={emp.active} onChange={(e) => updateEmployeeField(emp.id, { active: e.target.checked })} />
                    {t("Active")}
                  </label>
                  <button onClick={() => saveEmployee(emp)} className="rounded-lg p-1.5 text-teal-600 hover:bg-teal-50">
                    <Save className="h-4 w-4" />
                  </button>
                  <button onClick={() => removeEmployee(emp)} className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddEmployee} className="grid grid-cols-1 gap-2 rounded-xl border border-dashed border-slate-300 bg-white p-4 sm:grid-cols-4">
            <input className="input" value={employeeForm.employee_no} onChange={(e) => setEmployeeForm({ ...employeeForm, employee_no: e.target.value })} placeholder={t("Employee #")} />
            <input className="input" value={employeeForm.name} onChange={(e) => setEmployeeForm({ ...employeeForm, name: e.target.value })} placeholder={t("Name")} required />
            <input className="input" value={employeeForm.file_no} onChange={(e) => setEmployeeForm({ ...employeeForm, file_no: e.target.value })} placeholder={t("File #")} />
            <input className="input" value={employeeForm.iqama_no} onChange={(e) => setEmployeeForm({ ...employeeForm, iqama_no: e.target.value })} placeholder={t("Iqama #")} />
            <DateInput className="input" value={employeeForm.date_of_birth} onChange={(e) => setEmployeeForm({ ...employeeForm, date_of_birth: e.target.value })} placeholder={t("Date of birth")} />
            <input className="input" value={employeeForm.phone} onChange={(e) => setEmployeeForm({ ...employeeForm, phone: e.target.value })} placeholder={t("Phone")} />
            <select className="input" value={employeeForm.department} onChange={(e) => setEmployeeForm({ ...employeeForm, department: e.target.value })} required>
              <option value="">{t("Department")}</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <input className="input" value={employeeForm.job_title} onChange={(e) => setEmployeeForm({ ...employeeForm, job_title: e.target.value })} placeholder={t("Job title")} />
            <label className="flex items-center gap-1 text-xs text-slate-500 sm:col-span-4">
              <input type="checkbox" checked={employeeForm.is_kitchen_staff} onChange={(e) => setEmployeeForm({ ...employeeForm, is_kitchen_staff: e.target.checked })} />
              {t("Kitchen Staff (extra investigations & vaccines)")}
            </label>
            <button type="submit" className="flex items-center justify-center gap-1 rounded-lg bg-teal-600 px-4 py-2 text-sm font-medium text-white hover:bg-teal-700 sm:col-span-4">
              <UserPlus className="h-4 w-4" />
              {t("Add Employee")}
            </button>
          </form>
        </div>
      )}

      {statusPopupEmployee && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={() => setStatusPopupEmployee(null)}>
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            {(() => {
              const { severity, issues } = employeeStatus(statusPopupEmployee);
              const badge =
                severity === "red" ? { dot: "bg-red-500", text: "text-red-700", bg: "bg-red-50", label: t("Overdue / Missing") }
                : severity === "yellow" ? { dot: "bg-amber-400", text: "text-amber-700", bg: "bg-amber-50", label: t("Pending") }
                : { dot: "bg-emerald-500", text: "text-emerald-700", bg: "bg-emerald-50", label: t("Up to date") };
              return (
                <>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-semibold text-slate-800">{statusPopupEmployee.name}</h3>
                      <p className="text-xs text-slate-500">{statusPopupEmployee.department}</p>
                    </div>
                    <button onClick={() => setStatusPopupEmployee(null)} className="rounded-lg px-2 py-1 text-sm text-slate-400 hover:bg-slate-50">
                      ✕
                    </button>
                  </div>
                  <span className={`mt-3 flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${badge.bg} ${badge.text}`}>
                    <span className={`h-2 w-2 rounded-full ${badge.dot}`} />
                    {badge.label}
                  </span>
                  <div className="mt-3 flex flex-col gap-2">
                    {issues.length === 0 ? (
                      <p className="text-sm text-emerald-700">{t("All good — no pending or missing items ✓")}</p>
                    ) : (
                      issues.map((issue, i) => (
                        <div key={i} className={`flex items-start gap-2 rounded-lg px-3 py-2 text-sm ${issue.severity === "red" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-700"}`}>
                          <span className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${issue.severity === "red" ? "bg-red-500" : "bg-amber-400"}`} />
                          <span>
                            <span className="font-medium">{t(issue.label)}:</span> {t(issue.detail)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {qrEmployee && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 print:hidden" onClick={closeQr}>
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 text-center shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-800">{t("Employee QR Profile")}</h3>
              <button onClick={closeQr} className="rounded-lg px-2 py-1 text-sm text-slate-400 hover:bg-slate-50">
                ✕
              </button>
            </div>
            <div className="mt-3 flex flex-col items-center gap-2">
              {qrDataUrl && <img src={qrDataUrl} alt="QR code" className="h-56 w-56" />}
              <p className="text-sm font-semibold text-slate-700">{qrEmployee.name}</p>
              <p className="text-xs text-slate-500">
                {qrEmployee.department} · {qrEmployee.employee_no}
              </p>
            </div>
            <button
              onClick={() => window.print()}
              className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-sm font-medium text-white hover:bg-teal-700 print:hidden"
            >
              <Printer className="h-4 w-4" />
              {t("Print Badge")}
            </button>
            <PrintPortal>
              <div className="flex flex-col items-center gap-2 p-10 text-center">
                {qrDataUrl && <img src={qrDataUrl} alt="QR code" className="h-56 w-56" />}
                <p className="text-sm font-semibold text-slate-700">{qrEmployee.name}</p>
                <p className="text-xs text-slate-500">
                  {qrEmployee.department} · {qrEmployee.employee_no}
                </p>
              </div>
            </PrintPortal>

            <div className="mt-4 border-t border-slate-100 pt-3 text-left print:hidden">
              <p className="mb-2 text-xs font-bold text-slate-600">{t("Employee Documents")}</p>

              {["vaccination", "blood_test", "other"].map((docType) => {
                const docs = (qrEmployee.employee_documents ?? []).map((d, i) => ({ ...d, _i: i })).filter((d) => d.doc_type === docType);
                if (docs.length === 0) return null;
                return (
                  <div key={docType} className="mb-2">
                    <p className="text-[11px] font-semibold text-slate-400">{t(DOC_TYPE_LABELS[docType])}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      {docs.map((a) =>
                        isImageAttachment(a) ? (
                          <div key={a._i} className="group relative">
                            <button
                              type="button"
                              onClick={() => setMarkupTarget({ kind: "document", emp: qrEmployee, attachment: a, index: a._i })}
                              className="block h-16 w-16 overflow-hidden rounded-lg border border-slate-200 hover:ring-2 hover:ring-teal-500"
                              title={t("Click to view & mark up")}
                            >
                              <img src={attachmentUrl(a.path)} alt={a.name || ""} className="h-full w-full object-cover" />
                            </button>
                            <button
                              onClick={() => removeEmployeeDocument(qrEmployee, a._i)}
                              className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-white text-slate-400 shadow hover:text-red-500"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        ) : (
                          <span key={a._i} className="flex items-center gap-1 rounded-full bg-slate-50 px-2 py-0.5 text-xs text-slate-600">
                            <button type="button" onClick={() => setPreviewAttachment(a)} className="flex items-center gap-1 font-medium text-teal-700 hover:underline">
                              <Paperclip className="h-3 w-3" />
                              {t(a.label) || a.name || t("View")}
                            </button>
                            <button onClick={() => removeEmployeeDocument(qrEmployee, a._i)} className="text-slate-400 hover:text-red-500">
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </span>
                        )
                      )}
                    </div>
                  </div>
                );
              })}

              <div className="mt-2 flex flex-wrap items-center gap-2">
                <select
                  className="input-cell w-28"
                  value={qrDocForm.docType}
                  onChange={(e) => setQrDocForm({ docType: e.target.value, vaccineId: "", customName: "" })}
                >
                  <option value="vaccination">{t("Vaccination")}</option>
                  <option value="blood_test">{t("Blood Test")}</option>
                  <option value="other">{t("Other")}</option>
                </select>
                {qrDocForm.docType === "vaccination" && (
                  <select className="input-cell w-36" value={qrDocForm.vaccineId} onChange={(e) => setQrDocForm({ ...qrDocForm, vaccineId: e.target.value })}>
                    <option value="">{t("Select vaccine")}</option>
                    {activeItemTypes.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                )}
                {qrDocForm.docType === "other" && (
                  <input
                    className="input-cell w-32"
                    value={qrDocForm.customName}
                    onChange={(e) => setQrDocForm({ ...qrDocForm, customName: e.target.value })}
                    placeholder={t("Document name")}
                  />
                )}
                <label className="flex cursor-pointer items-center gap-1 text-xs font-medium text-red-600 hover:underline">
                  <Upload className="h-3.5 w-3.5" />
                  {t("Attach document")}
                  <input
                    type="file"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      if (qrDocForm.docType === "vaccination") {
                        const item = activeItemTypes.find((i) => i.id === qrDocForm.vaccineId);
                        if (!item) {
                          flash({ type: "error", text: "Select a vaccine first" });
                          return;
                        }
                        addEmployeeDocument(qrEmployee, file, { docType: "vaccination", label: item.name });
                      } else if (qrDocForm.docType === "blood_test") {
                        addEmployeeDocument(qrEmployee, file, { docType: "blood_test", label: "Blood Test" });
                      } else {
                        if (!qrDocForm.customName.trim()) {
                          flash({ type: "error", text: "Type a document name first" });
                          return;
                        }
                        addEmployeeDocument(qrEmployee, file, { docType: "other", label: qrDocForm.customName.trim() });
                      }
                    }}
                  />
                </label>
              </div>
              <p className="mt-1 text-[11px] text-slate-400">{t("Visible to anyone who scans this employee's QR badge.")}</p>
            </div>
          </div>
        </div>
      )}

      {editingEmployee && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={() => setEditingEmployee(null)}>
          <form onSubmit={handleEditSave} onClick={(e) => e.stopPropagation()} className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-800">{t("Edit Employee")}</h3>
              <button type="button" onClick={() => setEditingEmployee(null)} className="rounded-lg px-2 py-1 text-sm text-slate-400 hover:bg-slate-50">
                ✕
              </button>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                className="input"
                value={editingEmployee.name}
                onChange={(e) => setEditingEmployee({ ...editingEmployee, name: e.target.value })}
                placeholder={t("Name")}
                required
              />
              <input
                className="input"
                value={editingEmployee.employee_no || ""}
                onChange={(e) => setEditingEmployee({ ...editingEmployee, employee_no: e.target.value })}
                placeholder={t("Employee #")}
              />
              <input
                className="input"
                value={editingEmployee.file_no || ""}
                onChange={(e) => setEditingEmployee({ ...editingEmployee, file_no: e.target.value })}
                placeholder={t("File #")}
              />
              <input
                className="input"
                value={editingEmployee.iqama_no || ""}
                onChange={(e) => setEditingEmployee({ ...editingEmployee, iqama_no: e.target.value })}
                placeholder={t("Iqama #")}
              />
              <DateInput
                className="input"
                value={editingEmployee.date_of_birth || ""}
                onChange={(e) => setEditingEmployee({ ...editingEmployee, date_of_birth: e.target.value })}
              />
              <input
                className="input"
                value={editingEmployee.phone || ""}
                onChange={(e) => setEditingEmployee({ ...editingEmployee, phone: e.target.value })}
                placeholder={t("Phone")}
              />
              <select
                className="input"
                value={editingEmployee.department || ""}
                onChange={(e) => setEditingEmployee({ ...editingEmployee, department: e.target.value })}
                required
              >
                <option value="">{t("Department")}</option>
                {departments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              <input
                className="input"
                value={editingEmployee.job_title || ""}
                onChange={(e) => setEditingEmployee({ ...editingEmployee, job_title: e.target.value })}
                placeholder={t("Job title")}
              />
            </div>
            <label className="mt-2 flex items-center gap-1 text-xs text-slate-500">
              <input
                type="checkbox"
                checked={editingEmployee.is_kitchen_staff}
                onChange={(e) => setEditingEmployee({ ...editingEmployee, is_kitchen_staff: e.target.checked })}
              />
              {t("Kitchen Staff (extra investigations & vaccines)")}
            </label>
            <button type="submit" className="mt-4 flex w-full items-center justify-center gap-1 rounded-lg bg-teal-600 px-4 py-2 text-sm font-medium text-white hover:bg-teal-700">
              <Save className="h-4 w-4" />
              {t("Save Changes")}
            </button>
          </form>
        </div>
      )}

      {requisitionEmployee &&
        (() => {
          const requiredTests = itemTypes.filter((ty) => ty.active && ty.required_for_new_hire && (!ty.kitchen_only || requisitionEmployee.is_kitchen_staff));
          const requisitionBody = (
            <>
              <div className="flex flex-col items-center gap-1 border-b border-slate-200 pb-3 text-center">
                <img src={rabiaLogo} alt="Rabia Hospital" className="h-14 w-auto object-contain" />
                <p className="text-sm font-bold text-slate-800">{t("Rabia Hospital — Infection Control Department")}</p>
                <p className="text-xs text-slate-500">{t("New Employee Health Screening Requisition")}</p>
              </div>
              <dl className="grid grid-cols-2 gap-2 text-sm">
                <div>
                  <dt className="text-xs text-slate-400">{t("Name")}</dt>
                  <dd className="font-medium text-slate-800">{requisitionEmployee.name}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-400">{t("Employee #")}</dt>
                  <dd className="font-medium text-slate-800">{requisitionEmployee.employee_no || "—"}</dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-xs text-slate-400">{t("Department")}</dt>
                  <dd className="font-medium text-slate-800">{requisitionEmployee.department}</dd>
                </div>
              </dl>
              <div>
                <p className="mb-1 text-xs font-bold text-slate-600">{t("Investigation Panel")}</p>
                <ul className="flex flex-col gap-1 rounded-lg border border-slate-200 p-2">
                  {INVESTIGATION_TEST_NAMES.map((name) => (
                    <li key={name} className="text-sm text-slate-700">
                      • {name}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="mb-1 text-xs font-bold text-slate-600">{t("Required Tests")}</p>
                <ul className="flex flex-col gap-1 rounded-lg border border-slate-200 p-2">
                  {requiredTests.map((ty) => (
                    <li key={ty.id} className="text-sm text-slate-700">
                      • {ty.name}
                    </li>
                  ))}
                  {requiredTests.length === 0 && <li className="text-sm text-slate-400">{t("No tests configured — add them in Settings.")}</li>}
                </ul>
              </div>
              <div className="mt-2 flex items-center justify-between border-t border-slate-200 pt-3 text-xs text-slate-500">
                <span>
                  {t("Date")}: {todayStr()}
                </span>
                <span>{t("Signed: Infection Control Department")}</span>
              </div>
            </>
          );
          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 print:hidden" onClick={() => setRequisitionEmployee(null)}>
              <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-base font-semibold text-slate-800">{t("Required Tests Requisition")}</h3>
                  <button onClick={() => setRequisitionEmployee(null)} className="rounded-lg px-2 py-1 text-sm text-slate-400 hover:bg-slate-50">
                    ✕
                  </button>
                </div>
                <div className="mt-3 flex flex-col gap-3">{requisitionBody}</div>
                <button
                  onClick={() => window.print()}
                  className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-sm font-medium text-white hover:bg-teal-700 print:hidden"
                >
                  <Printer className="h-4 w-4" />
                  {t("Print")}
                </button>
                <PrintPortal>
                  <div className="flex flex-col gap-3 p-10">{requisitionBody}</div>
                </PrintPortal>
              </div>
            </div>
          );
        })()}

      {refusalEmployee && (
        <RefusalFormModal
          emp={refusalEmployee}
          vaccineItems={activeItemTypes.filter((ty) => ty.category === "vaccine" && (!ty.kitchen_only || refusalEmployee.is_kitchen_staff))}
          preselect={refusalPreselect}
          onClose={() => {
            setRefusalEmployee(null);
            setRefusalPreselect(null);
          }}
          flash={flash}
          onSaved={{
            ppdRefused: (emp, chosenKeys) =>
              saveStatus(emp, { ppd_status: chosenKeys?.includes("ppd_2") ? "refused_2nd" : chosenKeys?.includes("ppd_1") ? "refused_1st" : "refused" }),
            vaccineRefused: () => loadAll(),
          }}
        />
      )}

      {scanTarget && (
        <Suspense fallback={<div role="status" className="fixed inset-0 z-50 grid place-items-center bg-black/30"><span className="rounded-lg bg-white p-4">{t("Loading...")}</span></div>}>
        <BarcodeScannerModal
          title={`${scanTarget.item.name} — D${scanTarget.doseNum} · ${scanTarget.emp.name}`}
          onClose={() => setScanTarget(null)}
          onResult={(code) => {
            const target = scanTarget;
            setScanTarget(null);
            handleLotScan(target.emp, target.item, target.doseNum, code);
          }}
        />
        </Suspense>
      )}
      {formsEmployee && (
        <PreEmploymentModal
          emp={formsEmployee}
          records={records.filter((r) => r.employee_id === formsEmployee.id)}
          itemTypes={itemTypes}
          status={statusFor(formsEmployee.id)}
          onClose={() => setFormsEmployee(null)}
          flash={flash}
        />
      )}
      {acceptanceModal && (
        <AcceptanceFormModal
          emp={acceptanceModal.emp}
          item={acceptanceModal.item}
          batchNo={acceptanceModal.batchNo}
          dateGiven={acceptanceModal.dateGiven}
          onClose={() => setAcceptanceModal(null)}
          flash={flash}
          onSaved={() => loadAll()}
        />
      )}

      {nsiFormTarget && (
        <NsiFormModal
          nsiCase={nsiFormTarget.nsiCase}
          emp={nsiFormTarget.emp}
          onClose={() => setNsiFormTarget(null)}
          flash={flash}
          onSaved={() => loadAll()}
        />
      )}

      {markupTarget && (
        <AttachmentMarkupModal
          imageUrl={attachmentUrl(markupTarget.attachment.path)}
          fileName={markupTarget.attachment.name}
          onCancel={() => setMarkupTarget(null)}
          onSave={saveMarkupAnnotation}
        />
      )}

      {previewAttachment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={() => setPreviewAttachment(null)}>
          <div className="flex h-[85vh] w-full max-w-3xl flex-col rounded-2xl bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
              <p className="truncate text-sm font-semibold text-slate-800">{previewAttachment.name}</p>
              <div className="flex shrink-0 items-center gap-3">
                <a href={attachmentUrl(previewAttachment.path)} target="_blank" rel="noreferrer" className="text-xs font-medium text-teal-700 hover:underline">
                  {t("Open in new tab")}
                </a>
                <button onClick={() => setPreviewAttachment(null)} className="rounded-lg px-2 py-1 text-sm text-slate-400 hover:bg-slate-50">
                  ✕
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-hidden rounded-b-2xl bg-slate-100">
              {isPdfAttachment(previewAttachment) ? (
                <iframe src={attachmentUrl(previewAttachment.path)} title={previewAttachment.name} className="h-full w-full" />
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-sm text-slate-500">
                  <p>{t("Preview not available for this file type.")}</p>
                  <a href={attachmentUrl(previewAttachment.path)} target="_blank" rel="noreferrer" className="font-medium text-teal-700 hover:underline">
                    {t("Open in new tab")}
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// One pencil per clinic row — locked by default even for an admin, so a
// tap/scroll on the grid (especially on mobile) can't accidentally change a
// value. Tapping it unlocks every field in that row, tapping again (now a
// checkmark) locks it back.
function EditLockToggle({ editing, onToggle }) {
  const { t } = useLanguage();
  return (
    <button
      type="button"
      onClick={onToggle}
      title={editing ? t("Done editing") : t("Edit this row")}
      className={`rounded p-1 ${editing ? "bg-teal-50 text-teal-600" : "text-slate-300 hover:bg-slate-100 hover:text-slate-600"}`}
    >
      {editing ? <Check className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
    </button>
  );
}
