import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import PrintRecordButton from "../../components/PrintRecord.jsx";
import LabReportsChip from "../../components/hai/LabReportsChip.jsx";
import FollowUpEvidence from "../../components/hai/FollowUpEvidence.jsx";
import { DEPTHS, isPurulentYes, isWoundDepth, depthNeedsReview, woundDepthText, purulentPatch, invalidDepthSlot } from "../../lib/ssiWoundDepth.js";
import PrintNoShows from "../../components/hai/PrintNoShows.jsx";
import { useSeen } from "../../lib/seen.js";
import { AlertTriangle, Check, FileSpreadsheet, MessageCircle, FileText, Pencil, Plus, Trash2, UserPlus } from "lucide-react";
import { supabase } from "../../lib/supabaseClient";
import { useAuth } from "../../lib/auth.jsx";
import { useLanguage } from "../../lib/i18n.jsx";
import { downloadExcel } from "../../lib/exportExcel";
import { downloadPdf } from "../../lib/exportPdf";
import { fetchAllRows } from "../../lib/fetchAll";
import { fmtDate } from "../../lib/dates";
import { FOLLOW_UP_LABELS, followUpStatus, overdueFollowUps, addDays, todayIso, possibleSsi, whatsappLink, followUpMessage, WHATSAPP_FROM, unseenOverdue, markOverdueSeen } from "./ssiFollowUp";
import DateInput from "../../components/DateInput.jsx";

const todayStr = () => new Date().toISOString().slice(0, 10);
// VAE (IVAC) temperature: typed in °C; <36 or >38 counts as abnormal.
const tempValue = (v) => (v === "" || v == null || isNaN(Number(v)) ? null : Number(v));
const tempIsAbnormal = (v) => {
  const n = tempValue(v);
  return n != null && (n < 36 || n > 38);
};
// Rows already marked "Updated in Seha" sink to the bottom, so whoever's
// still waiting on an update stays on top. Stable sort keeps everything
// else in its existing order.
const byUpdatedInSehaLast = (a, b) => (a.updated_in_seha ? 1 : 0) - (b.updated_in_seha ? 1 : 0);

// The "Month" column used to be free text staff typed by hand ("NOV
// 2026", "NOV2026", "OCT", ...) — inconsistent (one case "November",
// another "Nov") and, when the year was left off (the common case),
// ambiguous enough that sorting by it scattered old and current cases
// together. It's now always derived from the record's own real date
// column (Date of Procedure for SSI, Unit Admission Date for ICU/NICU)
// and rendered in one fixed "Mon-YY" format — never hand-typed, so it
// can't drift into a different style or lose its year.
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function formatMonthLabel(dateStr) {
  if (!dateStr) return "";
  const [y, m] = dateStr.split("-");
  const idx = parseInt(m, 10) - 1;
  if (!y || idx < 0 || idx > 11) return "";
  return `${MONTH_SHORT[idx]}-${y.slice(-2)}`;
}
// Most recent date first; blank dates sink to the bottom rather than
// being scattered in with dated ones.
// Lists show the record entered last at the top.
const newestFirst = (a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")) || String(a.id).localeCompare(String(b.id));


// The Status filter only ever offers Admitted/Discharged/All — "Discharged"
// is really "no longer admitted", so it also catches transferred, referred,
// expired and other, not just the literal "discharged" status.
function matchesStatusFilter(currentStatus, filter) {
  if (filter === "all") return true;
  if (filter === "discharged") return currentStatus !== "admitted";
  return currentStatus === filter;
}

// Patient identity fields for Infection Control's own records — admin-only
// (Owner/IC), hidden entirely for department-scoped accounts.
const IC_ONLY_HEADERS = ["Date of Birth", "National ID", "Mobile", "Nationality"];

// Doctors no longer with the hospital — hidden from the By Doctor picker
// below, but their existing patients/follow-ups stay fully intact and
// editable from the All Patients grid.
const RETIRED_SSI_DOCTORS = ["Dr.Rezk"];

// Treating Doctor is a fixed list, not free text, so the By Doctor tracker
// can group cases reliably — a case recorded under an older/retired doctor
// (see RETIRED_SSI_DOCTORS) keeps its own value even though it's not one of
// these options.
const SSI_DOCTOR_OPTIONS = ["DR.JAMILA", "DR RASHA", "DR.JAKLIN"];

const TRANSFER_WARDS = [
  ["MW", "Male Ward"],
  ["FW", "Female Ward"],
  ["OTHER", "Other"],
];
const STATUS_OPTIONS = ["admitted", "discharged", "transferred", "referred", "expired", "other"];
const statusLabel = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "—");

const EVENT_TYPES = ["CLABSI", "CAUTI", "VAE", "Secondary BSI"];


const emptySpecimen = { type: "", date_collected: "", date_result: "", organism: "", mdro: false };
const ICU_SPECIMEN_SLOTS = 3;

// Pads/truncates to a fixed length so array indices are always safe to
// read/write — the official sheet has a fixed number of specimen/follow-up
// slots per row rather than an open-ended list.
function padArray(arr, length, emptyItem) {
  const next = (arr ?? []).slice(0, length);
  while (next.length < length) next.push({ ...emptyItem });
  return next;
}

// "Add Patient"/"Add Case" inserts a blank row and relies on a blur handler
// to drop it again if it's left without a name — but that handler only
// fires if the user stays on the page long enough to click away from it.
// Closing the tab, navigating off, or a lost connection right after adding
// one skips that blur entirely, and the in-memory tracking of "this row is
// still fresh" (a plain useRef Set) doesn't survive a reload either, so the
// row is orphaned for good. This is a second, self-healing net: on every
// load, any row still blank well past the time someone could plausibly
// still be typing a name into it (1 hour) gets soft-deleted here instead of
// piling up silently.
const STALE_BLANK_ROW_MS = 60 * 60 * 1000;
async function discardStaleBlankRows(table, rows) {
  const stale = rows.filter((r) => !r.patient_name?.trim() && Date.now() - new Date(r.created_at).getTime() > STALE_BLANK_ROW_MS);
  if (stale.length === 0) return rows;
  await Promise.all(
    stale.map((r) => supabase.from(table).update({ deleted: true, deleted_by: "system-cleanup", deleted_at: new Date().toISOString() }).eq("id", r.id))
  );
  const staleIds = new Set(stale.map((r) => r.id));
  return rows.filter((r) => !staleIds.has(r.id));
}

const TABS = [
  { key: "icu", label: "ICU/NICU Surveillance" },
  { key: "vae", label: "VAE Monitoring" },
  { key: "ssi", label: "SSI Surveillance" },
];

const emptyObSpecimen = { type: "", date_collected: "", organism: "", mdro: false };
const OB_SPECIMEN_SLOTS = 1;

const emptyFollowUp = {
  type: "", date: "", fever: "", pain_tenderness: "", redness: "", swelling: "", purulent_discharge: "", purulent_wound_depth: "", wound_dehiscence: "", surgical_site_swab_sent: "", wound_status: "",
};
const SIGN_FIELDS = ["fever", "pain_tenderness", "redness", "swelling", "purulent_discharge", "wound_dehiscence"];
const SIGN_LABELS = { fever: "Fever", pain_tenderness: "Pain / tenderness", redness: "Redness", swelling: "Swelling", purulent_discharge: "Purulent discharge", wound_dehiscence: "Wound dehiscence" };
const ASA_SCORE_OPTIONS = ["1", "2", "3", "4", "5"];
const ASA_SCORE_GOOD = ["1", "2"];
const WOUND_CLASS_OPTIONS = ["Clean", "Clean Contaminated", "Contaminated", "Dirty/Infected"];
const WOUND_CLASS_GOOD = ["Clean", "Clean Contaminated"];
const DURATION_OF_SURGERY_OPTIONS = ["Operation lasted > cut point (1)", "Operation lasted < cut point (0)"];

function riskClass(value, goodValues) {
  if (!value) return "";
  return goodValues.includes(value) ? "bg-emerald-50 text-emerald-800 border-emerald-300" : "bg-red-50 text-red-800 border-red-300";
}

// "Updated in Seha" is ticked against whatever current_status the case was
// in at the time — stored alongside it in updated_in_seha_status. If the
// status has since moved on (most often: ticked while still admitted, then
// the patient got discharged) that tick no longer means Seha is caught up,
// so it reads as "stale" rather than fully synced.
function sehaSyncState(currentStatus, updatedInSeha, updatedInSehaStatus) {
  if (!updatedInSeha) return "none";
  return updatedInSehaStatus === currentStatus ? "synced" : "stale";
}

// "Updated in Seha" highlight: no longer admitted (discharged, transferred,
// referred, expired, other) + synced -> whole row green; same + stale (was
// ticked at a since-changed status) -> whole row blue, so IC can tell it was
// updated once and now needs a fresh one, not confuse it with "never
// touched"; same + never synced -> amber; still admitted + synced -> just
// the Patient Name/MRN cells green.
function sehaRowClass(currentStatus, updatedInSeha, updatedInSehaStatus) {
  if (currentStatus === "admitted") return "";
  const state = sehaSyncState(currentStatus, updatedInSeha, updatedInSehaStatus);
  if (state === "synced") return "bg-emerald-200";
  if (state === "stale") return "bg-sky-200";
  return "bg-amber-200";
}

function hasActiveDevice(p) {
  return !!(
    (p.central_line_insertion && !p.central_line_removed) ||
    (p.urinary_catheter_insertion && !p.urinary_catheter_removed) ||
    (p.ventilator_insertion && !p.ventilator_removed)
  );
}

// The Patient Name/MRN cells' actual fill color (applied to both the <td>
// and the input itself, so the white input box is genuinely colored, not
// just ringed) — discharge-based green/blue/amber takes priority, then an
// in-progress Seha update, then an active device (ICU only; deviceActive
// is always false for SSI/OB, which have no device fields).
function identityCellClass(currentStatus, updatedInSeha, updatedInSehaStatus, deviceActive) {
  const state = sehaSyncState(currentStatus, updatedInSeha, updatedInSehaStatus);
  if (currentStatus !== "admitted") {
    if (state === "synced") return "bg-emerald-200 border-emerald-400";
    if (state === "stale") return "bg-sky-200 border-sky-400";
    return "bg-amber-200 border-amber-400";
  }
  if (state === "synced") return "bg-emerald-200 border-emerald-400";
  if (state === "stale") return "bg-sky-200 border-sky-400";
  if (deviceActive) return "bg-purple-200 border-purple-400";
  return "";
}

// A device (central line/urinary catheter/ventilator) currently in place
// on an admitted patient gets its own purple flag — but only while nothing
// else is already coloring the row (Updated-in-Seha's discharge-based
// green/amber always wins, since that's the more actionable state).
function deviceActiveRowClass(p) {
  return p.current_status === "admitted" && hasActiveDevice(p) ? "bg-purple-200" : "";
}

function SignSelect({ value, onChange, onBlur, disabled, ariaLabel }) {
  const { t } = useLanguage();
  return (
    <select aria-label={ariaLabel} className={`input-cell w-full ${riskClass(value, ["NO"])}`} disabled={disabled} value={value ?? ""} onChange={onChange} onBlur={onBlur}>
      <option value="">—</option>
      <option value="NO">{t("NO")}</option>
      <option value="YES">{t("YES")}</option>
    </select>
  );
}

function SwabSelect({ value, onChange, onBlur, disabled }) {
  const { t } = useLanguage();
  return (
    <select className={`input-cell w-full ${riskClass(value, ["N/A", "No"])}`} disabled={disabled} value={value ?? ""} onChange={onChange} onBlur={onBlur}>
      <option value="">—</option>
      <option value="N/A">{t("N/A")}</option>
      <option value="Yes">{t("Yes")}</option>
      <option value="No">{t("No")}</option>
    </select>
  );
}
const emptySsiSpecimen = { type: "", date_collected: "", organism: "", mdro: false };
const SSI_FOLLOWUP_SLOTS = 3;
const SSI_SPECIMEN_SLOTS = 1;

export default function HaiSurveillance() {
  const { session, config, isAdmin } = useAuth();
  const { t } = useLanguage();
  // A staff account can be scoped (Settings) to just one or a few tabs/units
  // of this module — stored as a comma-separated list of tokens among
  // 'adult_icu' | 'pediatric_icu' | 'adult_icu_vae' | 'pediatric_icu_vae' |
  // 'ssi'. The '..._vae' variants are for a unit's RT/respiratory therapist
  // account: it only ever needs VAE Monitoring for its own ventilated
  // patients, never the full ICU/NICU Surveillance tab. Owner/IC always see
  // everything; a scoped account only sees the switchers it needs (none at
  // all when exactly one tab/unit is allowed).
  const scopeTokens = isAdmin || !session?.haiScope ? null : session.haiScope.split(",").map((s) => s.trim()).filter(Boolean);
  const SCOPE_TO_TABS = { adult_icu: ["icu", "vae"], pediatric_icu: ["icu", "vae"], adult_icu_vae: ["vae"], pediatric_icu_vae: ["vae"], ssi: ["ssi"] };
  const SCOPE_TO_UNIT = { adult_icu: "adult_icu", adult_icu_vae: "adult_icu", pediatric_icu: "pediatric_icu", pediatric_icu_vae: "pediatric_icu" };
  const allowedTabs = scopeTokens ? [...new Set(scopeTokens.flatMap((t) => SCOPE_TO_TABS[t] ?? []))] : null;
  const icuUnitsAllowed = scopeTokens ? scopeTokens.map((t) => SCOPE_TO_UNIT[t]).filter(Boolean) : null;
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState(() => { const requested = searchParams.get("tab"); return (allowedTabs ?? TABS.map(t=>t.key)).includes(requested) ? requested : (allowedTabs?.[0] ?? "icu"); });
  // "Add Patient"/"Add Case" inserts a blank row right away so it's editable
  // immediately. Tracks which rows are still that blank, unconfirmed state
  // (not yet named) so leaving the Name cell without typing anything deletes
  // the row instead of leaving an empty one behind — rather than every
  // accidental click permanently cluttering the sheet. Cleared once a name
  // is actually typed. A ref (not state) since it never needs to re-render.
  const freshRowIds = useRef(new Set());
  // Every onFieldChange here patches the FULL local row, and save-on-blur
  // sends that whole row back to Supabase — so if this tab has been open
  // a while (or in two tabs at once) and some OTHER field changed on the
  // server in the meantime (another device, another session), blurring an
  // unrelated field would silently overwrite that change with this tab's
  // stale copy. Tracks, per row id, only the field names this tab has
  // actually edited since its own last load, so a save can re-fetch the
  // row fresh and apply just those — never anything this tab never touched.
  //
  // It keeps each edited field's latest VALUE (not just its name), and a
  // save overlays those values rather than reading them off the row object
  // handed to it — that object comes from the handler's render-time
  // closure, which can be one render behind (e.g. a save fired from the
  // same onChange that made the edit).
  const dirtyFieldsRef = useRef({});
  function markFieldsDirty(id, patch) {
    dirtyFieldsRef.current[id] = { ...(dirtyFieldsRef.current[id] || {}), ...patch };
  }
  async function fetchFreshMerged(table, id, local, capturePrevious) {
    const dirty = dirtyFieldsRef.current[id];
    if (!dirty || Object.keys(dirty).length === 0) { capturePrevious?.(local); return local; }
    const { data: fresh } = await supabase.from(table).select("*").eq("id", id).single();
    capturePrevious?.(fresh);
    return { ...(fresh || local), ...dirty };
  }
  // After a save, forget only the edits that were saved — an edit made
  // while the save was in flight stays pending for the next save.
  // Rows only save when their ✓ is pressed, so warn before the page is
  // closed or reloaded with edits still waiting for it.
  useEffect(() => {
    function warnUnsaved(e) {
      const pending = Object.values(dirtyFieldsRef.current).some((d) => d && Object.keys(d).length);
      if (!pending) return;
      e.preventDefault();
      e.returnValue = t("You have unsaved changes — press ✓ on the row to save them");
    }
    window.addEventListener("beforeunload", warnUnsaved);
    return () => window.removeEventListener("beforeunload", warnUnsaved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  function clearSavedDirty(id, saved) {
    const dirty = dirtyFieldsRef.current[id];
    if (!dirty) return;
    for (const k of Object.keys(dirty)) if (dirty[k] === saved[k]) delete dirty[k];
    if (Object.keys(dirty).length === 0) delete dirtyFieldsRef.current[id];
  }
  // Current Status is saved the moment it's picked (see the status <select>
  // in each row): the list is filtered to Admitted by default, so a row
  // switched to Transferred/Discharged dropped out of view immediately —
  // its blur never fired, the change was never saved, and the patient came
  // back as Admitted on the next reload.
  //
  // Rows now save only when their ✓ is pressed, and a row whose status was
  // changed is "held": kept on screen with the chosen status (even though
  // it no longer matches the filter) until that save goes through — e.g.
  // SSI puts Current Status BEFORE the date, so staff pick it first and
  // type the Date of Discharge after.
  const [heldRowIds, setHeldRowIds] = useState(() => new Set());
  function holdRow(id) {
    setHeldRowIds((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
  }
  function releaseRow(id) {
    setHeldRowIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }
  const [patients, setPatients] = useState([]);
  const [vaeRows, setVaeRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState(null);
  const [statusFilter, setStatusFilter] = useState(() => ["admitted","discharged","all"].includes(searchParams.get("status")) ? searchParams.get("status") : "admitted");
  const [mrnSearch, setMrnSearch] = useState("");
  const [ssiCases, setSsiCases] = useState([]);
  const [ssiView, setSsiView] = useState("all"); // "all" | "doctor"
  const [selectedDoctor, setSelectedDoctor] = useState("");
  const [doctorFileNoFilter, setDoctorFileNoFilter] = useState("");
  const [followUpPeriod, setFollowUpPeriod] = useState("all"); // "all" | "30" | "60" (days since surgery)
  const [followUpStatusFilter, setFollowUpStatusFilter] = useState("all"); // "all" | "overdue" | "pending"
  // An account assigned to a single doctor (Settings -> SSI "Assigned
  // Doctor") only ever sees that doctor's own By Doctor tracker — never the
  // unfiltered All Patients list, and never another doctor's queue.
  // One shared OB/GYN account can hold several doctors, comma-separated
  // ("DR.JAKLIN, DR RASHA, DR.JAMILA"): it picks OBG 1 / OBG 2 / OBG 3 at
  // the top and still sees only those doctors' trackers.
  const lockedDoctors = useMemo(
    () => (!isAdmin && session?.ssiDoctor ? session.ssiDoctor.split(",").map((d) => d.trim()).filter(Boolean) : []),
    [isAdmin, session?.ssiDoctor]
  );
  const lockedDoctor = lockedDoctors.length ? (lockedDoctors.includes(selectedDoctor) ? selectedDoctor : lockedDoctors[0]) : null;
  useEffect(() => {
    if (lockedDoctors.length) {
      setSsiView("doctor");
      setSelectedDoctor((cur) => (lockedDoctors.includes(cur) ? cur : lockedDoctors[0]));
    }
  }, [lockedDoctors]);
  const [obCases, setObCases] = useState([]);
  const [icuUnit, setIcuUnit] = useState(() => (icuUnitsAllowed?.length === 1 && icuUnitsAllowed[0] === "pediatric_icu" ? "pediatric" : "adult")); // "adult" | "pediatric" — separate patient lists, not a shared type dropdown

  const adultIcuTypes = config?.hai_icu_types_adult ?? [];
  const pediatricIcuTypes = config?.hai_icu_types_pediatric ?? [];
  const activeIcuTypes = icuUnit === "adult" ? adultIcuTypes : pediatricIcuTypes;
  const units = config?.employee_departments ?? [];

  async function loadAll() {
    setLoading(true);
    setHeldRowIds(new Set());
    const [{ data: pts }, { data: vae }, { data: ssi }, { data: ob }] = await Promise.all([
      fetchAllRows((from, to) => supabase.from("hai_icu_surveillance").select("*").eq("deleted", false).order("unit_admission_date", { ascending: false }).range(from, to)),
      fetchAllRows((from, to) => supabase.from("hai_vae_monitoring").select("*").order("date", { ascending: false }).range(from, to)),
      fetchAllRows((from, to) => supabase.from("hai_ssi_surveillance").select("*").eq("deleted", false).order("date_of_procedure", { ascending: false }).range(from, to)),
      fetchAllRows((from, to) => supabase.from("hai_ob_surveillance").select("*").eq("deleted", false).order("created_at", { ascending: false }).range(from, to)),
    ]);
    const [icuRows, ssiRows, obRows] = await Promise.all([
      discardStaleBlankRows("hai_icu_surveillance", pts ?? []),
      discardStaleBlankRows("hai_ssi_surveillance", ssi ?? []),
      discardStaleBlankRows("hai_ob_surveillance", ob ?? []),
    ]);
    setPatients(icuRows.map((p) => ({ ...p, specimens: padArray(p.specimens, ICU_SPECIMEN_SLOTS, emptySpecimen) })));
    setVaeRows(vae ?? []);
    setSsiCases(
      ssiRows.map((c) => ({
        ...c,
        follow_ups: padArray(c.follow_ups, SSI_FOLLOWUP_SLOTS, emptyFollowUp),
        specimens: padArray(c.specimens, SSI_SPECIMEN_SLOTS, emptySsiSpecimen),
      }))
    );
    setObCases(obRows.map((c) => ({ ...c, specimens: padArray(c.specimens, OB_SPECIMEN_SLOTS, emptyObSpecimen) })));
    setLoading(false);
  }

  useEffect(() => {
    loadAll();
  }, []);

  // Each new message gets its full 3 seconds — an older message's timer
  // no longer clears a newer one early.
  const flashTimerRef = useRef(null);
  function flash(msg) {
    setMessage(msg);
    clearTimeout(flashTimerRef.current);
    flashTimerRef.current = setTimeout(() => setMessage(null), 3000);
  }

  const visiblePatients = useMemo(
    () => patients.filter((p) => heldRowIds.has(p.id) || matchesStatusFilter(p.current_status, statusFilter)),
    [patients, statusFilter, heldRowIds]
  );
  const visibleIcuUnitPatients = useMemo(() => {
    const term = mrnSearch.trim().toLowerCase();
    return visiblePatients
      .filter((p) => activeIcuTypes.includes(p.icu_type))
      .filter((p) => !term || (p.mrn || "").toLowerCase().includes(term))
      .slice()
      .sort(newestFirst)
      .sort(byUpdatedInSehaLast);
  }, [visiblePatients, activeIcuTypes, mrnSearch]);
  // VAE Monitoring isn't split by Adult/Pediatric sub-tab, but a scoped
  // account should still only see ventilated patients in the ICU unit(s)
  // it's allowed into — never the other unit's patients.
  const vaeAllowedIcuTypes = !icuUnitsAllowed ? [...adultIcuTypes, ...pediatricIcuTypes] : icuUnitsAllowed.flatMap((t) => (t === "adult_icu" ? adultIcuTypes : pediatricIcuTypes));
  const visibleVaePatients = useMemo(
    () => visiblePatients.filter((p) => p.ventilator_insertion && vaeAllowedIcuTypes.includes(p.icu_type)),
    [visiblePatients, vaeAllowedIcuTypes]
  );
  const visibleSsiCases = useMemo(() => {
    const term = mrnSearch.trim().toLowerCase();
    return ssiCases
      .filter((c) => heldRowIds.has(c.id) || matchesStatusFilter(c.current_status, statusFilter))
      .filter((c) => !term || (c.mrn || "").toLowerCase().includes(term))
      .slice()
      .sort(newestFirst)
      .sort(byUpdatedInSehaLast);
  }, [ssiCases, statusFilter, mrnSearch, heldRowIds]);

  // Each doctor's own tracker — live-derived from the same SSI records (never
  // a separate copy): one row per follow-up visit that has a date, for every
  // case whose Treating Doctor matches.
  const ssiDoctors = useMemo(
    () => [...new Set(ssiCases.map((c) => (c.treating_doctor || "").trim()).filter(Boolean))].filter((d) => !RETIRED_SSI_DOCTORS.includes(d)).sort(),
    [ssiCases]
  );
  const doctorTrackerRows = useMemo(() => {
    const fileNo = doctorFileNoFilter.trim().toLowerCase();
    // Case/punctuation-insensitive — a doctor-locked account's configured
    // name (users.ssi_doctor) and the treating_doctor values actually
    // typed into cases have drifted out of exact sync before (e.g.
    // "Dr.Jamila" vs "DR.JAMILA"), silently hiding every one of that
    // doctor's cases from their own tracker.
    const normalizeDoctorName = (name) => (name || "").trim().toUpperCase().replace(/[.\s]+/g, "");
    const selectedNormalized = normalizeDoctorName(selectedDoctor);
    const today = todayIso();
    const since = followUpPeriod === "all" ? "" : addDays(today, -Number(followUpPeriod));
    const rows = [];
    // OB/GYN follow-up: every case gets its three post-op visits (due 10 /
    // 20 / 30 days after surgery), filled in or not, so a missed visit is
    // visible here instead of only the ones someone remembered to date.
    ssiCases
      .filter((c) => !selectedDoctor || normalizeDoctorName(c.treating_doctor) === selectedNormalized)
      .filter((c) => !fileNo || (c.mrn || "").toLowerCase().includes(fileNo))
      .filter((c) => !since || (c.date_of_procedure && c.date_of_procedure >= since))
      .forEach((c) => {
        const visits = (c.follow_ups ?? []).slice(0, 3).map((f, i) => ({ case: c, followUp: f, index: i, status: followUpStatus(c, i, today) }));
        // The filter picks patients; all three of their visits stay listed.
        if (followUpStatusFilter === "overdue" && !visits.some((v) => v.status.key === "overdue")) return;
        if (followUpStatusFilter === "pending" && visits.every((v) => v.status.key === "done")) return;
        rows.push(...visits);
      });
    // Newest surgery first, then 1st/2nd/3rd visit; missing dates last.
    rows.sort((a, b) => (b.case.date_of_procedure || "").localeCompare(a.case.date_of_procedure || "") || (a.case.id < b.case.id ? -1 : a.case.id > b.case.id ? 1 : 0) || a.index - b.index);
    return rows;
  }, [ssiCases, selectedDoctor, doctorFileNoFilter, followUpPeriod, followUpStatusFilter]);
  // Missed post-op visits — shown to the owner and IC accounts only.
  const overdueVisits = useMemo(() => (isAdmin ? overdueFollowUps(ssiCases) : []), [ssiCases, isAdmin]);
  const [seenTick, setSeenTick] = useState(0);
  // alerts marked seen on another device (or another tab) count here too
  useEffect(() => {
    const on = () => setSeenTick((n) => n + 1);
    window.addEventListener("ic-alerts-seen", on);
    return () => window.removeEventListener("ic-alerts-seen", on);
  }, []);
  const [possibleSeen, markPossibleSeen] = useSeen(session?.username, "possible_ssi");
  const [showSeenPossible, setShowSeenPossible] = useState(false);
  const possibleKey = ({ c, hits }) => `${c.id}:${hits.map((h) => h.visit + (h.purulent && h.woundDepth ? ":" + h.woundDepth : "")).join(",")}`;
  const unseenVisits = useMemo(() => unseenOverdue(overdueVisits, session?.username), [overdueVisits, session?.username, seenTick]); // eslint-disable-line react-hooks/exhaustive-deps
  // Possible SSI from the follow-up visits (purulent discharge, or 3+ other
  // signs) — shown to the IC team in its own box; the records stay as they are.
  const possibleSsiCases = useMemo(
    () =>
      isAdmin
        ? ssiCases
            .map((c) => ({ c, hits: possibleSsi(c) }))
            .filter((x) => x.hits.length)
            .sort((a, b) => String(b.c.date_of_procedure || "").localeCompare(String(a.c.date_of_procedure || "")))
        : [],
    [ssiCases, isAdmin]
  );
  const visibleObCases = useMemo(
    () => obCases.filter((c) => heldRowIds.has(c.id) || matchesStatusFilter(c.current_status, statusFilter)).slice().sort(byUpdatedInSehaLast),
    [obCases, statusFilter, heldRowIds]
  );

  const haiCount = useMemo(
    () => patients.filter((p) => activeIcuTypes.includes(p.icu_type) && p.current_status === "admitted" && p.hai_detected).length,
    [patients, activeIcuTypes]
  );
  const ssiCount = useMemo(() => ssiCases.filter((c) => c.current_status === "admitted" && c.ssi_detected).length, [ssiCases]);

  function updatePatientField(id, patch) {
    markFieldsDirty(id, patch);
    // Keep the row on screen from the moment its status changes until that
    // change is saved (see holdRow) — otherwise it unmounts mid-edit.
    if ("current_status" in patch) holdRow(id);
    setPatients((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  }

  async function addPatient() {
    const { data, error } = await supabase
      .from("hai_icu_surveillance")
      .insert({
        patient_name: "",
        icu_type: activeIcuTypes[0] ?? "",
        specimens: padArray([], ICU_SPECIMEN_SLOTS, emptySpecimen),
        hai_event_types: [],
        done_by: session?.username,
      })
      .select()
      .single();
    if (error) return flash({ type: "error", text: "Could not add: " + error.message });
    const insertedRow = Array.isArray(data) ? data[0] : data;
    if (insertedRow) freshRowIds.current.add(insertedRow.id);
    loadAll();
  }

  async function savePatient(rawP) {
    // A row added via "Add Patient" and left without a name: drop it
    // instead of saving, so clicking the button and then clicking away
    // doesn't leave a permanent blank row in the sheet.
    if (freshRowIds.current.has(rawP.id)) {
      if (!rawP.patient_name?.trim()) {
        freshRowIds.current.delete(rawP.id);
        await supabase.from("hai_icu_surveillance").delete().eq("id", rawP.id);
        setPatients((prev) => prev.filter((x) => x.id !== rawP.id));
        return true;
      }
      freshRowIds.current.delete(rawP.id);
    }
    // Re-fetch and overlay only the fields this tab actually edited, so a
    // stale local copy (this tab left open while another session updated
    // the same patient) can never silently wipe that other change out —
    // see dirtyFieldsRef's definition above for why this is needed.
    const p = await fetchFreshMerged("hai_icu_surveillance", rawP.id, rawP);
    // Filling in Date of Discharge does NOT by itself move the patient out
    // of Admitted — Current Status has to be changed explicitly too, so a
    // patient is never discharged/transferred by typing a date alone.
    const current_status = p.current_status;
    // Current Status can't move away from Admitted on its own — the Date of
    // Discharge has to be filled in too, so a patient never gets marked
    // discharged/transferred/etc with no date to back it up. Just skip the
    // write and leave the row's local state alone (no loadAll()) — a nurse
    // very often picks Current Status before typing the Date of Discharge
    // (that's the column order), which used to blur-save mid-sequence, hit
    // this guard, and reload the whole table — wiping every other unsaved
    // edit in progress AND silently snapping this row's own selection back
    // to Admitted once the date was then typed and saved on its own.
    if (current_status !== "admitted" && !p.date_of_discharge) {
      holdRow(p.id);
      flash({ type: "error", text: t("Set the Date of Discharge before changing Current Status away from Admitted") });
      return false;
    }
    const { error: saveError } = await supabase
      .from("hai_icu_surveillance")
      .update({
        month: formatMonthLabel(p.unit_admission_date),
        patient_name: p.patient_name,
        mrn: p.mrn,
        age: p.age,
        gender: p.gender,
        date_of_birth: p.date_of_birth || null,
        national_id: p.national_id,
        mobile: p.mobile,
        nationality: p.nationality,
        bed_no: p.bed_no,
        icu_type: p.icu_type,
        hospital_admission_date: p.hospital_admission_date || null,
        unit_admission_date: p.unit_admission_date || null,
        admission_diagnosis: p.admission_diagnosis,
        central_line_insertion: p.central_line_insertion || null,
        central_line_removed: p.central_line_removed || null,
        urinary_catheter_insertion: p.urinary_catheter_insertion || null,
        urinary_catheter_removed: p.urinary_catheter_removed || null,
        ventilator_insertion: p.ventilator_insertion || null,
        ventilator_removed: p.ventilator_removed || null,
        device_reinsertion_note: p.device_reinsertion_note,
        signs_symptoms: p.signs_symptoms,
        date_onset_symptoms: p.date_onset_symptoms || null,
        specimens: p.specimens ?? [],
        other_specimens: p.other_specimens,
        hai_detected: !!p.hai_detected,
        hai_event_types: p.hai_event_types ?? [],
        current_status,
        transferred_to: current_status === "transferred" ? p.transferred_to || null : null,
        date_of_discharge: p.date_of_discharge || null,
        status_after_discharge: !!p.status_after_discharge,
        comments: p.comments,
        updated_in_seha: !!p.updated_in_seha,
        updated_in_seha_status: p.updated_in_seha ? p.updated_in_seha_status || null : null,
      })
      .eq("id", p.id);
    if (saveError) {
      flash({ type: "error", text: t("Could not save") + ": " + saveError.message });
      return false;
    }
    clearSavedDirty(p.id, p);
    releaseRow(p.id);
    flash({ type: "success", text: t("Saved") });
    return true;
  }

  async function removePatient(p) {
    if (!confirm(`Remove "${p.patient_name}" from HAI Surveillance?`)) return;
    await supabase.from("hai_icu_surveillance").update({ deleted: true, deleted_by: session?.username, deleted_at: new Date().toISOString() }).eq("id", p.id);
    loadAll();
  }

  function updateSpecimen(p, index, patch) {
    const next = p.specimens.map((s, i) => (i === index ? { ...s, ...patch } : s));
    updatePatientField(p.id, { specimens: next });
    return { ...p, specimens: next };
  }
  function toggleEventType(p, type) {
    const current = p.hai_event_types ?? [];
    const next = current.includes(type) ? current.filter((t) => t !== type) : [...current, type];
    updatePatientField(p.id, { hai_event_types: next });
    return { ...p, hai_event_types: next };
  }

  function updateVaeField(id, patch) {
    setVaeRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }
  async function addVaeDay(icuSurveillanceId, nextMvDay, date) {
    const { error } = await supabase.from("hai_vae_monitoring").insert({
      icu_surveillance_id: icuSurveillanceId,
      date: date || todayStr(),
      mv_day: nextMvDay,
      recorded_by: session?.username,
    });
    if (error) return flash({ type: "error", text: error.message.includes("duplicate") ? "A row for this date already exists" : "Could not add: " + error.message });
    loadAll();
  }
  async function saveVaeDay(r) {
    const { error } = await supabase
      .from("hai_vae_monitoring")
      .update({
        date: r.date,
        mv_day: Number(r.mv_day) || 1,
        daily_min_peep: r.daily_min_peep === "" ? null : Number(r.daily_min_peep),
        daily_min_fio2: r.daily_min_fio2 === "" ? null : Number(r.daily_min_fio2),
        daily_min_map: r.daily_min_map === "" ? null : Number(r.daily_min_map),
        ped_vae: !!r.ped_vae,
        vac_date_of_event: r.vac_date_of_event || null,
        temperature: tempValue(r.temperature),
        temp_abnormal: tempValue(r.temperature) != null ? tempIsAbnormal(r.temperature) : !!r.temp_abnormal,
        wbc_abnormal: !!r.wbc_abnormal,
        new_antimicrobial: !!r.new_antimicrobial,
        qad: r.qad === "" ? null : Number(r.qad),
        ivac_date_of_event: r.ivac_date_of_event || null,
        positive_culture: !!r.positive_culture,
        purulent_resp_secretions: !!r.purulent_resp_secretions,
        pvap_date_of_event: r.pvap_date_of_event || null,
        updated_in_seha: !!r.updated_in_seha,
      })
      .eq("id", r.id);
    if (error) {
      flash({ type: "error", text: /duplicate|unique/i.test(error.message) ? "A row for this date already exists" : "Could not save: " + error.message });
      loadAll();
    }
  }
  async function removeVaeDay(r) {
    if (!confirm(`Remove the ${fmtDate(r.date)} entry?`)) return;
    await supabase.from("hai_vae_monitoring").delete().eq("id", r.id);
    loadAll();
  }

  function updateSsiField(id, patch) {
    markFieldsDirty(id, patch);
    // Keep the row on screen from the moment its status changes until that
    // change is saved (see holdRow) — otherwise it unmounts mid-edit.
    if ("current_status" in patch) holdRow(id);
    setSsiCases((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }

  async function addSsiCase() {
    const { data, error } = await supabase
      .from("hai_ssi_surveillance")
      .insert({
        patient_name: "",
        elective_emergency: "elective",
        follow_up_duration: 30,
        follow_ups: padArray([], SSI_FOLLOWUP_SLOTS, emptyFollowUp),
        specimens: padArray([], SSI_SPECIMEN_SLOTS, emptySsiSpecimen),
        done_by: session?.username,
      })
      .select()
      .single();
    if (error) return flash({ type: "error", text: "Could not add: " + error.message });
    const insertedRow = Array.isArray(data) ? data[0] : data;
    if (insertedRow) freshRowIds.current.add(insertedRow.id);
    loadAll();
  }

  async function saveSsiCase(rawC) {
    // A row added via "Add Case" and left without a name: drop it instead
    // of saving (see savePatient's identical guard for ICU/NICU).
    if (freshRowIds.current.has(rawC.id)) {
      if (!rawC.patient_name?.trim()) {
        freshRowIds.current.delete(rawC.id);
        await supabase.from("hai_ssi_surveillance").delete().eq("id", rawC.id);
        setSsiCases((prev) => prev.filter((x) => x.id !== rawC.id));
        return true;
      }
      freshRowIds.current.delete(rawC.id);
    }
    // Re-fetch and overlay only the fields this tab actually edited — see
    // dirtyFieldsRef's definition above for why this is needed.
    let previousFollowUps = [];
    const c = await fetchFreshMerged("hai_ssi_surveillance", rawC.id, rawC, previous => { previousFollowUps = previous?.follow_ups ?? []; });
    const invalidDepth = invalidDepthSlot(c.follow_ups ?? [], previousFollowUps);
    if (invalidDepth >= 0) {
      flash({ type: "error", text: t("Purulent discharge YES requires wound depth. Select Unknown / not documented if unclear.") });
      return false;
    }
    let current_status = c.current_status;
    // SSI-specific (unlike ICU/NICU, which still requires both fields typed
    // explicitly): a Date of Discharge on its own now promotes the case out
    // of Admitted straight to Discharged. Staff kept entering just the date
    // and expecting that alone to count as discharging the patient — the
    // previous two-step requirement (change Current Status separately)
    // left cases stuck showing Admitted with a discharge date sitting
    // right next to it. Any other explicit status (Transferred, Referred,
    // Expired, Other) still needs its own date before it can save — this
    // only auto-fills the single most common case.
    if (current_status === "admitted" && c.date_of_discharge) {
      current_status = "discharged";
      updateSsiField(c.id, { current_status });
    }
    // Follow-up due dates are computed from the date of surgery (see
    // ssiFollowUp.js), so nothing is pre-filled into the visit dates here.
    const follow_ups = c.follow_ups ?? [];
    // Current Status can't move away from Admitted on its own — the Date of
    // Discharge has to be filled in too (see savePatient's identical guard
    // for ICU/NICU, including why this no longer calls loadAll()).
    if (current_status !== "admitted" && !c.date_of_discharge) {
      holdRow(c.id);
      flash({ type: "error", text: t("Set the Date of Discharge before changing Current Status away from Admitted") });
      return false;
    }
    const { error: saveError } = await supabase
      .from("hai_ssi_surveillance")
      .update({
        month: formatMonthLabel(c.date_of_procedure),
        patient_name: c.patient_name,
        mrn: c.mrn,
        unit: c.unit,
        age: c.age,
        gender: c.gender,
        date_of_birth: c.date_of_birth || null,
        national_id: c.national_id,
        mobile: c.mobile,
        nationality: c.nationality,
        admission_diagnosis: c.admission_diagnosis,
        treating_doctor: c.treating_doctor,
        surgical_procedure_type: c.surgical_procedure_type,
        date_of_procedure: c.date_of_procedure || null,
        elective_emergency: c.elective_emergency,
        asa_score: c.asa_score,
        wound_class: c.wound_class,
        duration_of_surgery: c.duration_of_surgery,
        patos: !!c.patos,
        follow_up_duration: c.follow_up_duration,
        follow_ups,
        specimens: c.specimens ?? [],
        other_specimens: c.other_specimens,
        ssi_detected: !!c.ssi_detected,
        type_of_ssi: c.type_of_ssi,
        current_status,
        date_of_discharge: c.date_of_discharge || null,
        comments: c.comments,
        updated_in_seha: !!c.updated_in_seha,
        updated_in_seha_status: c.updated_in_seha ? c.updated_in_seha_status || null : null,
      })
      .eq("id", c.id);
    if (saveError) {
      flash({ type: "error", text: t("Could not save") + ": " + saveError.message });
      return false;
    }
    clearSavedDirty(c.id, c);
    releaseRow(c.id);
    flash({ type: "success", text: t("Saved") });
    return true;
  }

  async function removeSsiCase(c) {
    if (!confirm(`Remove "${c.patient_name}" from SSI Surveillance?`)) return;
    await supabase.from("hai_ssi_surveillance").update({ deleted: true, deleted_by: session?.username, deleted_at: new Date().toISOString() }).eq("id", c.id);
    loadAll();
  }

  async function markSsiStageComplete(c, prefix) {
    const patch = { [`${prefix}_completed_by`]: session?.username, [`${prefix}_completed_at`]: new Date().toISOString() };
    // Completing DR & FW *is* discharging the patient — if Current Status
    // was left on "admitted" (easy to miss since it's a separate dropdown
    // from Date of Discharge), bring it in line so the patient actually
    // moves to the Discharged filter instead of staying stuck as admitted.
    if (prefix === "dr_fw" && c.current_status === "admitted" && c.date_of_discharge) {
      patch.current_status = "discharged";
    }
    updateSsiField(c.id, patch);
    await supabase.from("hai_ssi_surveillance").update(patch).eq("id", c.id);
    flash({ type: "success", text: "Stage marked complete" });
  }

  async function reopenSsiStage(c, prefix) {
    if (!confirm("Reopen this stage for editing?")) return;
    const patch = { [`${prefix}_completed_by`]: null, [`${prefix}_completed_at`]: null };
    updateSsiField(c.id, patch);
    await supabase.from("hai_ssi_surveillance").update(patch).eq("id", c.id);
  }

  function updateFollowUp(c, index, patch) {
    const latest = dirtyFieldsRef.current[c.id]?.follow_ups ?? c.follow_ups;
    const next = latest.map((f, i) => (i === index ? { ...f, ...patch } : f));
    updateSsiField(c.id, { follow_ups: next });
    return { ...c, follow_ups: next };
  }

  function updateSsiSpecimen(c, index, patch) {
    const next = c.specimens.map((s, i) => (i === index ? { ...s, ...patch } : s));
    updateSsiField(c.id, { specimens: next });
    return { ...c, specimens: next };
  }

  function exportSsiExcel() {
    downloadExcel(`infection-control-hai-ssi-${todayStr()}`, [
      {
        name: "SSI Surveillance",
        headers: [
          "Month", "Patient Name", "MRN", ...(isAdmin ? IC_ONLY_HEADERS : []), "Unit", "Age", "Gender", "Admission Diagnosis", "Treating Doctor", "Surgical Procedure", "Date of Procedure", "Elective/Emergency",
          "ASA Score", "Wound Class", "Duration of Surgery", "PATOS", "Follow-up Duration", "SSI Detected", "Type of SSI", "Current Status", "Date of Discharge", "Updated in Seha", "Comments", "Recorded By",
        ],
        rows: visibleSsiCases.map((c) => [
          formatMonthLabel(c.date_of_procedure), c.patient_name, c.mrn, ...(isAdmin ? [c.date_of_birth || "", c.national_id, c.mobile, c.nationality] : []), c.unit, c.age, c.gender, c.admission_diagnosis, c.treating_doctor, c.surgical_procedure_type, c.date_of_procedure || "", c.elective_emergency,
          c.asa_score, c.wound_class, c.duration_of_surgery, c.patos ? "Yes" : "No", `${c.follow_up_duration} days`,
          c.ssi_detected ? "Yes" : "No", c.type_of_ssi, statusLabel(c.current_status), c.date_of_discharge || "", c.updated_in_seha ? "Yes" : "No", c.comments, c.done_by,
        ]),
      },
    ]);
  }

  function exportSsiPdf() {
    downloadPdf(`infection-control-hai-ssi-${todayStr()}`, "HAI Surveillance — SSI", [
      {
        headers: ["Patient", "MRN", "Procedure", "Date of Procedure", "Status", "SSI Detected", "Type of SSI"],
        rows: visibleSsiCases.map((c) => [c.patient_name, c.mrn, c.surgical_procedure_type, c.date_of_procedure || "", statusLabel(c.current_status), c.ssi_detected ? "Yes" : "No", c.type_of_ssi]),
      },
    ]);
  }

  const DOCTOR_TRACKER_HEADERS = [
    "Month", "Name", "File No", "Date of Surgery", "Name of Surgeon", "Follow Up", "Due By", "Status", "Date of Follow Up",
    "Fever", "Pain/Tenderness", "Redness", "Swelling", "Purulent Discharge", "Purulent wound depth", "Wound Dehiscence", "Surgical Site Swab Sent", "Comment",
  ];
  function doctorTrackerRow({ case: c, followUp: f, index, status }) {
    return [
      formatMonthLabel(c.date_of_procedure), c.patient_name, c.mrn, c.date_of_procedure || "", c.treating_doctor,
      FOLLOW_UP_LABELS[index], status.due, followUpStatusText(status), f.date || "",
      f.fever || "", f.pain_tenderness || "", f.redness || "", f.swelling || "", f.purulent_discharge || "", woundDepthText(f), f.wound_dehiscence || "", f.surgical_site_swab_sent || "", c.comments,
    ];
  }

  function exportDoctorTrackerExcel() {
    downloadExcel(`infection-control-obgyn-follow-up-${selectedDoctor || "all"}-${todayStr()}`, [
      { name: `Follow-up (${selectedDoctor || "All doctors"})`.slice(0, 31), headers: DOCTOR_TRACKER_HEADERS, rows: doctorTrackerRows.map(doctorTrackerRow) },
    ]);
  }

  function exportDoctorTrackerPdf() {
    downloadPdf(`infection-control-obgyn-follow-up-${selectedDoctor || "all"}-${todayStr()}`, `OB/GYN Follow-up — ${selectedDoctor || "All doctors"}`, [
      { headers: DOCTOR_TRACKER_HEADERS, rows: doctorTrackerRows.map(doctorTrackerRow) },
    ]);
  }

  function updateObField(id, patch) {
    markFieldsDirty(id, patch);
    if ("current_status" in patch) holdRow(id);
    setObCases((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }

  async function addObCase() {
    const { data, error } = await supabase
      .from("hai_ob_surveillance")
      .insert({
        patient_name: "",
        specimens: padArray([], OB_SPECIMEN_SLOTS, emptyObSpecimen),
        done_by: session?.username,
      })
      .select()
      .single();
    if (error) return flash({ type: "error", text: "Could not add: " + error.message });
    const insertedRow = Array.isArray(data) ? data[0] : data;
    if (insertedRow) freshRowIds.current.add(insertedRow.id);
    loadAll();
  }

  async function saveObCase(rawC) {
    // A row added via "Add Case" and left without a name: drop it instead
    // of saving (see savePatient's identical guard for ICU/NICU).
    if (freshRowIds.current.has(rawC.id)) {
      if (!rawC.patient_name?.trim()) {
        freshRowIds.current.delete(rawC.id);
        await supabase.from("hai_ob_surveillance").delete().eq("id", rawC.id);
        setObCases((prev) => prev.filter((x) => x.id !== rawC.id));
        return true;
      }
      freshRowIds.current.delete(rawC.id);
    }
    // Re-fetch and overlay only the fields this tab actually edited — see
    // dirtyFieldsRef's definition above for why this is needed.
    const c = await fetchFreshMerged("hai_ob_surveillance", rawC.id, rawC);
    const { error: saveError } = await supabase
      .from("hai_ob_surveillance")
      .update({
        patient_name: c.patient_name,
        mrn: c.mrn,
        age: c.age,
        date_of_birth: c.date_of_birth || null,
        national_id: c.national_id,
        mobile: c.mobile,
        nationality: c.nationality,
        admission_diagnosis: c.admission_diagnosis,
        date_of_procedure: c.date_of_procedure || null,
        surgical_procedure_type: c.surgical_procedure_type,
        asa_score: c.asa_score,
        wound_class: c.wound_class,
        duration_of_surgery: c.duration_of_surgery,
        or_notes: c.or_notes,
        delivery_date: c.delivery_date || null,
        delivery_notes: c.delivery_notes,
        delivery_signs_symptoms: c.delivery_signs_symptoms,
        fw_date: c.fw_date || null,
        fw_notes: c.fw_notes,
        fw_wound_status: c.fw_wound_status,
        fw_signs_symptoms: c.fw_signs_symptoms,
        specimens: c.specimens ?? [],
        ssi_detected: !!c.ssi_detected,
        type_of_ssi: c.type_of_ssi,
        current_status: c.current_status,
        comments: c.comments,
        updated_in_seha: !!c.updated_in_seha,
        updated_in_seha_status: c.updated_in_seha ? c.updated_in_seha_status || null : null,
      })
      .eq("id", c.id);
    if (saveError) {
      flash({ type: "error", text: t("Could not save") + ": " + saveError.message });
      return false;
    }
    clearSavedDirty(c.id, c);
    releaseRow(c.id);
    flash({ type: "success", text: t("Saved") });
    return true;
  }

  async function removeObCase(c) {
    if (!confirm(`Remove "${c.patient_name}" from OB/Delivery Surveillance?`)) return;
    await supabase.from("hai_ob_surveillance").update({ deleted: true, deleted_by: session?.username, deleted_at: new Date().toISOString() }).eq("id", c.id);
    loadAll();
  }

  async function markStageComplete(c, prefix) {
    const patch = { [`${prefix}_completed_by`]: session?.username, [`${prefix}_completed_at`]: new Date().toISOString() };
    updateObField(c.id, patch);
    await supabase.from("hai_ob_surveillance").update(patch).eq("id", c.id);
    flash({ type: "success", text: "Stage marked complete" });
  }

  async function reopenStage(c, prefix) {
    if (!confirm("Reopen this stage for editing?")) return;
    const patch = { [`${prefix}_completed_by`]: null, [`${prefix}_completed_at`]: null };
    updateObField(c.id, patch);
    await supabase.from("hai_ob_surveillance").update(patch).eq("id", c.id);
  }

  function updateObSpecimen(c, index, patch) {
    const next = (c.specimens ?? []).map((s, i) => (i === index ? { ...s, ...patch } : s));
    updateObField(c.id, { specimens: next });
    return { ...c, specimens: next };
  }

  function exportObExcel() {
    downloadExcel(`infection-control-hai-ob-${todayStr()}`, [
      {
        name: "OB-Delivery Surveillance",
        headers: [
          "Patient Name", "MRN", ...(isAdmin ? IC_ONLY_HEADERS : []), "Age", "Admission Diagnosis", "Date of Procedure", "Surgical Procedure", "OR Notes", "OR Completed By",
          "Delivery Date", "Delivery Notes", "Delivery Completed By", "Female Ward Notes", "Wound Status", "SSI Detected", "Type of SSI", "Female Ward Completed By",
          "Current Status", "Updated in Seha", "Comments", "Recorded By",
        ],
        rows: visibleObCases.map((c) => [
          c.patient_name, c.mrn, ...(isAdmin ? [c.date_of_birth || "", c.national_id, c.mobile, c.nationality] : []), c.age, c.admission_diagnosis, c.date_of_procedure || "", c.surgical_procedure_type, c.or_notes, c.or_completed_by || "",
          c.delivery_date || "", c.delivery_notes, c.delivery_completed_by || "", c.fw_notes, c.fw_wound_status, c.ssi_detected ? "Yes" : "No", c.type_of_ssi, c.fw_completed_by || "",
          statusLabel(c.current_status), c.updated_in_seha ? "Yes" : "No", c.comments, c.done_by,
        ]),
      },
    ]);
  }

  function exportObPdf() {
    downloadPdf(`infection-control-hai-ob-${todayStr()}`, "HAI Surveillance — OB/Delivery", [
      {
        headers: ["Patient", "MRN", "Procedure", "Status", "OR", "Delivery", "Female Ward", "SSI Detected"],
        rows: visibleObCases.map((c) => [
          c.patient_name, c.mrn, c.surgical_procedure_type, statusLabel(c.current_status),
          c.or_completed_at ? "Done" : "Open", c.delivery_completed_at ? "Done" : c.or_completed_at ? "Open" : "—", c.fw_completed_at ? "Done" : c.delivery_completed_at ? "Open" : "—",
          c.ssi_detected ? "Yes" : "No",
        ]),
      },
    ]);
  }

  function exportIcuExcel() {
    const unitLabel = icuUnit === "adult" ? "ICU" : "NICU";
    downloadExcel(`infection-control-hai-icu-${icuUnit}-${todayStr()}`, [
      {
        name: `${unitLabel} Surveillance`,
        headers: [
          "Month", "Patient Name", "MRN", ...(isAdmin ? IC_ONLY_HEADERS : []), "Age", "Gender", "Bed", "ICU Type", "Hospital Admission", "Unit Admission", "Admission Diagnosis",
          "Central Line Insertion", "Central Line Removed", "Urinary Catheter Insertion", "Urinary Catheter Removed",
          "Ventilator Insertion", "Ventilator Removed", "Signs & Symptoms", "Onset Date", "HAI Detected", "Event Types", "Date of Discharge", "Current Status", "Status After Discharge", "Comments", "Recorded By",
        ],
        rows: visibleIcuUnitPatients.map((p) => [
          formatMonthLabel(p.unit_admission_date), p.patient_name, p.mrn, ...(isAdmin ? [p.date_of_birth || "", p.national_id, p.mobile, p.nationality] : []), p.age, p.gender, p.bed_no, p.icu_type, p.hospital_admission_date || "", p.unit_admission_date || "", p.admission_diagnosis,
          p.central_line_insertion || "", p.central_line_removed || "", p.urinary_catheter_insertion || "", p.urinary_catheter_removed || "",
          p.ventilator_insertion || "", p.ventilator_removed || "", p.signs_symptoms, p.date_onset_symptoms || "",
          p.hai_detected ? "Yes" : "No", (p.hai_event_types ?? []).join(", "), p.date_of_discharge || "", statusLabel(p.current_status), p.status_after_discharge ? "Yes" : "No", p.comments, p.done_by,
        ]),
      },
    ]);
  }

  function exportIcuPdf() {
    const unitLabel = icuUnit === "adult" ? "ICU" : "NICU";
    downloadPdf(`infection-control-hai-icu-${icuUnit}-${todayStr()}`, `HAI Surveillance — ${unitLabel}`, [
      {
        headers: ["Patient", "MRN", "ICU Type", "Unit Admission", "Status", "HAI Detected", "Event Types"],
        rows: visibleIcuUnitPatients.map((p) => [p.patient_name, p.mrn, p.icu_type, p.unit_admission_date || "", statusLabel(p.current_status), p.hai_detected ? "Yes" : "No", (p.hai_event_types ?? []).join(", ")]),
      },
    ]);
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-800">{t("HAI Surveillance")}</h1>
          <p className="text-sm text-slate-500">{t("Device-associated events (CLABSI/CAUTI/VAE) across ICU/NICU, with daily VAE monitoring.")}</p>
        </div>
        {tab === "icu" && (
          <div className="flex gap-2">
            <button onClick={exportIcuExcel} className="flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50">
              <FileSpreadsheet className="h-3.5 w-3.5" />
              {t("Export Excel")}
            </button>
            <button onClick={exportIcuPdf} className="flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50">
              <FileText className="h-3.5 w-3.5" />
              {t("Export PDF")}
            </button>
          </div>
        )}
        {tab === "ssi" && (
          <div className="flex gap-2">
            <button onClick={exportSsiExcel} className="flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50">
              <FileSpreadsheet className="h-3.5 w-3.5" />
              {t("Export Excel")}
            </button>
            <button onClick={exportSsiPdf} className="flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50">
              <FileText className="h-3.5 w-3.5" />
              {t("Export PDF")}
            </button>
          </div>
        )}
      </div>

      {tab === "icu" && haiCount > 0 && (
        <div className="flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">
          <AlertTriangle className="h-4 w-4" />
          {haiCount} {t("of the admitted patients have a detected HAI event")}
        </div>
      )}
      {tab === "ssi" && ssiCount > 0 && (
        <div className="flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">
          <AlertTriangle className="h-4 w-4" />
          {ssiCount} {t("of the admitted patients have a detected SSI")}
        </div>
      )}

      {message && <p className={`rounded-lg px-3 py-2 text-sm ${message.type === "error" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>{message.text}</p>}

      {(!scopeTokens || allowedTabs.length > 1) && (
        <div className="tab-bar flex rounded-lg border border-slate-200 p-0.5 text-xs w-fit">
          {TABS.filter((tabDef) => !scopeTokens || allowedTabs.includes(tabDef.key)).map((tabDef) => (
            <button key={tabDef.key} onClick={() => setTab(tabDef.key)} className={`rounded-md px-3 py-1 font-medium ${tab === tabDef.key ? "bg-teal-600 text-white" : "text-slate-500"}`}>
              {t(tabDef.label)}
            </button>
          ))}
        </div>
      )}

      {tab === "icu" && (!scopeTokens || !icuUnitsAllowed || icuUnitsAllowed.length > 1) && (
        <div className="tab-bar flex rounded-lg border border-slate-200 p-0.5 text-xs w-fit">
          {[
            { key: "adult", label: "ICU" },
            { key: "pediatric", label: "NICU" },
          ].map((u) => (
            <button
              key={u.key}
              onClick={() => setIcuUnit(u.key)}
              className={`rounded-md px-3 py-1 font-medium ${icuUnit === u.key ? "bg-teal-600 text-white" : "text-slate-500"}`}
            >
              {u.label}
            </button>
          ))}
        </div>
      )}

      {!(tab === "ssi" && ssiView === "doctor") && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500">{t("Status:")}</span>
          {["admitted", "discharged", "all"].map((s) => (
            <button
              key={s}
              onClick={() => setStatusFilter(s)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                statusFilter === s ? "border-teal-500 bg-teal-50 text-teal-700" : "border-slate-200 text-slate-600 hover:bg-slate-50"
              }`}
            >
              {s === "all" ? t("All") : t(statusLabel(s))}
            </button>
          ))}
          {(tab === "icu" || tab === "ssi") && (
            <input
              type="text"
              className="input ml-auto w-48"
              placeholder={t("Search by MRN/ID...")}
              value={mrnSearch}
              onChange={(e) => setMrnSearch(e.target.value)}
            />
          )}
        </div>
      )}

      {tab === "icu" && (
        <IcuSurveillanceTab
          patients={visibleIcuUnitPatients}
          loading={loading}
          icuTypes={activeIcuTypes}
          isAdmin={isAdmin}
          onAddPatient={addPatient}
          onUpdateField={updatePatientField}
          onSave={savePatient}
          onRemove={removePatient}
          onUpdateSpecimen={updateSpecimen}
          onToggleEventType={toggleEventType}
        />
      )}

      {tab === "vae" && (
        <VaeMonitoringTab
          patients={visibleVaePatients}
          vaeRows={vaeRows}
          pediatricIcuTypes={pediatricIcuTypes}
          session={session}
          isAdmin={isAdmin}
          flash={flash}
          onUpdateField={updateVaeField}
          onAddDay={addVaeDay}
          onSave={saveVaeDay}
          onRemove={removeVaeDay}
        />
      )}

      {tab === "ssi" && isAdmin && unseenVisits.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            <b>{unseenVisits.length}</b> {t("post-op follow-up visits are overdue (1st by day 10, 2nd by day 20, 3rd by day 30 after surgery).")}
          </span>
          <button
            onClick={() => {
              markOverdueSeen(overdueVisits, session?.username);
              setSeenTick((n) => n + 1);
              setSsiView("doctor");
              setSelectedDoctor("");
              setFollowUpStatusFilter("overdue");
              setFollowUpPeriod("60");
            }}
            className="rounded-lg border border-red-300 bg-white px-3 py-1 text-xs font-medium text-red-700 hover:bg-red-100"
          >
            {t("Show them")}
          </button>
        </div>
      )}
      {tab === "ssi" && isAdmin && unseenVisits.length === 0 && overdueVisits.length > 0 && (
        <button
          onClick={() => { setSsiView("doctor"); setSelectedDoctor(""); setFollowUpStatusFilter("overdue"); setFollowUpPeriod("60"); }}
          className="w-fit text-xs text-slate-500 underline decoration-dotted hover:text-slate-700"
        >
          {overdueVisits.length} {t("overdue follow-up visits (already seen) — show")}
        </button>
      )}

      {tab === "ssi" && isAdmin && possibleSsiCases.length > 0 && possibleSsiCases.every((x) => possibleSeen.has(possibleKey(x))) && !showSeenPossible && (
        <button type="button" onClick={() => setShowSeenPossible(true)} className="w-fit text-xs font-medium text-slate-500 underline decoration-dotted hover:text-slate-700">
          {possibleSsiCases.length} {t("possible SSI cases (already seen) — show")}
        </button>
      )}
      {tab === "ssi" && isAdmin && possibleSsiCases.some((x) => showSeenPossible || !possibleSeen.has(possibleKey(x))) && (
        <div className="rounded-xl border-2 border-red-300 bg-white">
          <div className="flex items-center gap-2 border-b border-red-100 bg-red-50 px-4 py-2 text-sm font-semibold text-red-800">
            <AlertTriangle className="h-4 w-4" />
            {t("Possible SSI — review")} ({possibleSsiCases.filter((x) => !possibleSeen.has(possibleKey(x))).length} {t("new")})
            <button type="button" onClick={() => setShowSeenPossible((v) => !v)} className="ms-auto text-xs font-normal text-red-700 underline decoration-dotted">
              {showSeenPossible ? t("Hide seen") : t("Show seen too")}
            </button>
            <span className="text-xs font-normal text-red-700">{t("A follow-up visit with purulent discharge, or 3 or more other signs. The records are not changed.")}</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-slate-500">
                <tr>
                  {["Patient Name", "MRN", "Date of surgery", "Doctor", "Visit", "Findings", "SSI marked", "WhatsApp", ""].map((h) => (
                    <th key={h} className="px-3 py-1.5 text-start font-medium">{t(h)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {possibleSsiCases.filter((x) => showSeenPossible || !possibleSeen.has(possibleKey(x))).map(({ c, hits }) => {
                  const wa = whatsappLink(c.mobile, followUpMessage(c, session?.displayName || session?.username));
                  const seenIt = possibleSeen.has(possibleKey({ c, hits }));
                  return (
                    <tr key={c.id} className={`border-t border-slate-100 align-top ${seenIt ? "opacity-60" : ""}`}>
                      <td className="px-3 py-1.5 font-medium text-slate-800">{c.patient_name}</td>
                      <td className="px-3 py-1.5">{c.mrn}</td>
                      <td className="px-3 py-1.5">{fmtDate(c.date_of_procedure)}</td>
                      <td className="px-3 py-1.5">{c.treating_doctor}</td>
                      <td className="px-3 py-1.5">{hits.map((h) => `${t(FOLLOW_UP_LABELS[h.visit])}${h.date ? ` (${fmtDate(h.date)})` : ""}`).join(" · ")}</td>
                      <td className="px-3 py-1.5 text-red-700">
                        {hits
                          .map((h) => [h.purulent ? t("Purulent discharge") + " — " + (h.woundDepth ? t(DEPTHS[h.woundDepth]) : t("Not previously documented")) + (h.depthReview ? " · " + t("Clinical review required") : "") : null, ...h.signs.map((k) => t(SIGN_LABELS[k] || k))].filter(Boolean).join(", "))
                          .join(" | ")}
                      </td>
                      <td className="px-3 py-1.5">{c.ssi_detected ? <span className="font-semibold text-red-700">{t("Yes")}</span> : <span className="text-slate-400">{t("Not yet")}</span>}</td>
                      <td className="px-3 py-1.5">
                        {wa ? (
                          <a href={wa} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700">
                            <MessageCircle className="h-3.5 w-3.5" />
                            WhatsApp
                          </a>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      <td className="px-3 py-1.5">
                        {seenIt ? (
                          <span className="text-[11px] text-slate-400">{t("Seen")}</span>
                        ) : (
                          <button type="button" onClick={() => markPossibleSeen([possibleKey({ c, hits })])} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50">
                            <Check className="h-3.5 w-3.5" />
                            {t("Seen")}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "ssi" && (
        <div className="flex flex-wrap items-center gap-2">
          {(isAdmin || lockedDoctor) && (
            <div className="tab-bar flex rounded-lg border border-slate-200 p-0.5 text-xs w-fit">
              {[
                { key: "all", label: "All Patients" },
                { key: "doctor", label: "OB/GYN Follow-up" },
              ].map((v) => (
                <button
                  key={v.key}
                  onClick={() => setSsiView(v.key)}
                  className={`rounded-md px-3 py-1 font-medium ${ssiView === v.key ? "bg-teal-600 text-white" : "text-slate-500"}`}
                >
                  {t(v.label)}
                </button>
              ))}
            </div>
          )}
          {lockedDoctors.length > 1 && (
            <div className="tab-bar flex rounded-lg border border-slate-200 p-0.5 text-sm w-fit">
              {lockedDoctors.map((d, i) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setSelectedDoctor(d)}
                  className={`rounded-md px-4 py-1.5 font-semibold ${lockedDoctor === d ? "bg-teal-600 text-white" : "text-slate-600"}`}
                >
                  OBG {i + 1}
                </button>
              ))}
            </div>
          )}
          {lockedDoctor && <p className="text-sm font-medium text-slate-700">{lockedDoctor} — {t("follow-up tracker")}</p>}
          {ssiView === "doctor" && !lockedDoctor && (
            <select
              className="input w-52"
              value={selectedDoctor}
              onChange={(e) => setSelectedDoctor(e.target.value)}
            >
              <option value="">{t("All doctors")}</option>
              {ssiDoctors.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          )}
          {ssiView === "doctor" && (
            <input
              className="input w-40"
              value={doctorFileNoFilter}
              onChange={(e) => setDoctorFileNoFilter(e.target.value)}
              placeholder={t("Filter by File No...")}
            />
          )}
          {ssiView === "doctor" && (
            <div className="tab-bar flex rounded-lg border border-slate-200 p-0.5 text-xs w-fit">
              {[
                { key: "all", label: "All dates" },
                { key: "30", label: "Last 30 days" },
                { key: "60", label: "Last 60 days" },
              ].map((v) => (
                <button
                  key={v.key}
                  onClick={() => setFollowUpPeriod(v.key)}
                  className={`rounded-md px-3 py-1 font-medium ${followUpPeriod === v.key ? "bg-teal-600 text-white" : "text-slate-500"}`}
                >
                  {t(v.label)}
                </button>
              ))}
            </div>
          )}
          {ssiView === "doctor" && (
            <select className="input w-40" value={followUpStatusFilter} onChange={(e) => setFollowUpStatusFilter(e.target.value)}>
              <option value="all">{t("All visits")}</option>
              <option value="pending">{t("Not done yet")}</option>
              <option value="overdue">{t("Overdue only")}</option>
            </select>
          )}
          {ssiView === "doctor" && (
            <div className="flex gap-2">
              <button onClick={exportDoctorTrackerExcel} className="flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50">
                <FileSpreadsheet className="h-3.5 w-3.5" />
                {t("Export Excel")}
              </button>
              <button onClick={exportDoctorTrackerPdf} className="flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50">
                <FileText className="h-3.5 w-3.5" />
                {t("Export PDF")}
              </button>
              <PrintNoShows
                cases={ssiCases}
                doctor={selectedDoctor}
                showMobile={isAdmin}
                sameDoctor={(c) => !selectedDoctor || String(c.treating_doctor || "").trim().toUpperCase().replace(/[.\s]+/g, "") === selectedDoctor.trim().toUpperCase().replace(/[.\s]+/g, "")}
              />
            </div>
          )}
        </div>
      )}

      {tab === "ssi" && (ssiView === "all" || !(isAdmin || lockedDoctor)) && (
        <SsiSurveillanceTab
          cases={visibleSsiCases}
          loading={loading}
          units={units}
          session={session}
          isAdmin={isAdmin}
          onAddCase={addSsiCase}
          onUpdateField={updateSsiField}
          onSave={saveSsiCase}
          onRemove={removeSsiCase}
          onUpdateFollowUp={updateFollowUp}
          onUpdateSpecimen={updateSsiSpecimen}
          onMarkComplete={markSsiStageComplete}
          onReopen={reopenSsiStage}
        />
      )}

      {tab === "ssi" && ssiView === "doctor" && (isAdmin || lockedDoctor) && (
        <DoctorTrackerTable
          rows={doctorTrackerRows}
          evidenceAllowed={isAdmin && supabase.isCloudflare}
          onFollowUpFieldChange={(c, i, patch) => updateFollowUp(c, i, patch)}
          onFieldBlurSave={(c) => saveSsiCase(c)}
          onCommentChange={(c, comments) => updateSsiField(c.id, { comments })}
        />
      )}

    </div>
  );
}

// A live, editable filtered view of the same SSI records for one Treating
// Doctor — never a separate copy, matching the hospital's own per-surgeon
// SSI tracker sheets. One row per follow-up visit that has a date; the
// follow-up columns (signs, swab, comment) are filled in from here, same
// as from the All Patients grid.
function followUpStatusText(status) {
  if (status.key === "done") return "Done";
  if (status.key === "overdue") return `Overdue ${status.days} day${status.days === 1 ? "" : "s"}`;
  if (status.key === "soon") return status.days === 0 ? "Due today" : `Due in ${status.days} day${status.days === 1 ? "" : "s"}`;
  if (status.key === "upcoming") return "Upcoming";
  return "No surgery date";
}
const FOLLOW_UP_STATUS_CLS = {
  done: "bg-emerald-50 text-emerald-700",
  overdue: "bg-red-50 text-red-700",
  soon: "bg-amber-50 text-amber-700",
  upcoming: "bg-slate-100 text-slate-500",
  nodate: "bg-slate-100 text-slate-400",
};

// One row per patient with the three visits side by side. Clicking a
// visit's header collapses its columns to a single status cell (and opens
// them again), so each visit can be closed on its own.
const VISIT_FIELD_HEADERS = ["Due By", "Status", "Date of Follow Up", "Fever", "Pain/Tenderness", "Redness", "Swelling", "Purulent Discharge", "Purulent wound depth", "Wound Dehiscence", "Surgical Site Swab Sent"];
function FollowUpStatusChip({ status }) {
  const { t } = useLanguage();
  const text = status.key === "overdue" ? `${t("Overdue")} ${status.days} ${t("days")}` : status.key === "soon" && status.days > 0 ? `${t("Due in")} ${status.days} ${t("days")}` : t(followUpStatusText(status));
  return <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${FOLLOW_UP_STATUS_CLS[status.key]}`}>{text}</span>;
}
function DoctorTrackerTable({ rows, evidenceAllowed, onFollowUpFieldChange, onFieldBlurSave, onCommentChange }) {
  const visitHeaders = evidenceAllowed ? [...VISIT_FIELD_HEADERS, "Follow-up attachments"] : VISIT_FIELD_HEADERS;
  const { t } = useLanguage();
  const [open, setOpen] = useState([true, true, true]);
  const toggle = (i) => setOpen((o) => o.map((v, k) => (k === i ? !v : v)));
  // rows come one per visit (also used for the exports); group them per case.
  const patients = [];
  const byId = new Map();
  for (const r of rows) {
    let p = byId.get(r.case.id);
    if (!p) {
      p = { case: r.case, visits: [] };
      byId.set(r.case.id, p);
      patients.push(p);
    }
    p.visits[r.index] = r;
  }
  const base = ["File No", "Name", "Month", "Date of Surgery", "Name of Surgeon"];
  const pinned = { "File No": "sticky left-0 z-10 w-24 min-w-[6rem]", Name: "sticky left-24 z-10 w-44 min-w-[11rem] border-r border-slate-200" };
  return (
    <div className="max-h-[calc(100vh-14rem)] min-h-[300px] overflow-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
      <table className="w-full text-sm hai-grid">
        <thead className="sticky top-0 z-20 bg-slate-50 text-left text-xs text-slate-500 shadow-[0_1px_0_#e2e8f0]">
          <tr>
            {base.map((h) => (
              <th key={h} rowSpan={2} className={`whitespace-nowrap border-b border-slate-200 bg-slate-50 px-1.5 py-1 font-medium align-bottom ${pinned[h] || ""}`}>{t(h)}</th>
            ))}
            {[0, 1, 2].map((i) => (
              <th key={i} colSpan={open[i] ? visitHeaders.length : 1} className="border-b border-l-2 border-slate-300 p-0 text-center">
                <button type="button" onClick={() => toggle(i)} className="flex w-full items-center justify-center gap-1 px-2 py-1 font-semibold text-slate-700 hover:bg-slate-100">
                  {t(FOLLOW_UP_LABELS[i])}
                  <span className="text-[10px] text-slate-400">{open[i] ? "▾" : "▸"}</span>
                </button>
              </th>
            ))}
            <th rowSpan={2} className="whitespace-nowrap border-b border-l-2 border-slate-300 px-1.5 py-1 font-medium align-bottom">{t("Comment")}</th>
          </tr>
          <tr>
            {[0, 1, 2].flatMap((i) =>
              open[i]
                ? visitHeaders.map((h, k) => (
                    <th key={`${i}-${h}`} className={`whitespace-nowrap border-b border-slate-200 px-1.5 py-0.5 font-medium ${k === 0 ? "border-l-2 border-l-slate-300" : ""}`}>{t(h)}</th>
                  ))
                : [<th key={`${i}-closed`} className="border-b border-l-2 border-slate-200 border-l-slate-300 px-1.5 py-0.5 font-medium">{t("Status")}</th>]
            )}
          </tr>
        </thead>
        <tbody>
          {patients.map(({ case: c, visits }) => (
            <tr key={c.id} className="border-t border-slate-100">
              <td className={`whitespace-nowrap bg-white px-2 py-1.5 font-medium ${pinned["File No"]}`}>{c.mrn}</td>
              <td className={`truncate bg-white px-2 py-1.5 ${pinned.Name}`} title={c.patient_name}>{c.patient_name}</td>
              <td className="whitespace-nowrap px-2 py-1.5">{formatMonthLabel(c.date_of_procedure) || "—"}</td>
              <td className="whitespace-nowrap px-2 py-1.5">{fmtDate(c.date_of_procedure) || "—"}</td>
              <td className="whitespace-nowrap px-2 py-1.5">{c.treating_doctor}</td>
              {[0, 1, 2].flatMap((i) => {
                const v = visits[i];
                if (!v) return [<td key={`${i}-none`} colSpan={open[i] ? visitHeaders.length : 1} className="border-l-2 border-slate-300 px-2 text-slate-300">—</td>];
                const { followUp: f, status } = v;
                if (!open[i]) {
                  return [
                    <td key={`${i}-closed`} className="border-l-2 border-slate-300 px-2 py-1.5">
                      <FollowUpStatusChip status={status} />
                    </td>,
                  ];
                }
                return [
                  <td key={`${i}-due`} className="whitespace-nowrap border-l-2 border-slate-300 px-2 py-1.5">{fmtDate(status.due) || "—"}</td>,
                  <td key={`${i}-status`} className="px-2 py-1.5"><FollowUpStatusChip status={status} /></td>,
                  <td key={`${i}-date`} className="px-1.5 py-0.5">
                    <GridDate value={f.date} onChange={(e) => onFollowUpFieldChange(c, i, { date: e.target.value })} onBlur={() => onFieldBlurSave(c)} />
                  </td>,
                  ...SIGN_FIELDS.flatMap((field) => field === "purulent_discharge"
                    ? [<PurulentSignCell key={`${i}-${field}`} followUp={f} onChange={(patch) => onFollowUpFieldChange(c, i, patch)} onBlur={() => onFieldBlurSave(c)} />,
                       <PurulentDepthCell key={`${i}-depth`} followUp={f} onChange={(patch) => onFollowUpFieldChange(c, i, patch)} onBlur={() => onFieldBlurSave(c)} />]
                    : [<td key={`${i}-${field}`} className="px-1.5 py-0.5">
                      <SignSelect value={f[field]} onChange={(e) => onFollowUpFieldChange(c, i, { [field]: e.target.value })} onBlur={() => onFieldBlurSave(c)} />
                    </td>]),
                  <td key={`${i}-swab`} className="px-1.5 py-0.5">
                    <SwabSelect value={f.surgical_site_swab_sent} onChange={(e) => onFollowUpFieldChange(c, i, { surgical_site_swab_sent: e.target.value })} onBlur={() => onFieldBlurSave(c)} />
                  </td>,
                  ...(evidenceAllowed ? [<td key={`${i}-evidence`} className="px-1.5 py-0.5"><FollowUpEvidence caseId={c.id} visit={i} mrn={c.mrn} /></td>] : []),
                ];
              })}
              <td className="border-l-2 border-slate-300 px-1.5 py-0.5">
                <GridText value={c.comments} onChange={(e) => onCommentChange(c, e.target.value)} onBlur={() => onFieldBlurSave(c)} className="min-w-[7rem]" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {patients.length === 0 && <p className="p-6 text-center text-sm text-slate-400">{t("No follow-up visits match these filters.")}</p>}
    </div>
  );
}

// Shared cell inputs for the wide, always-editable grids below (matching
// the official sheet: every column visible at once, horizontally
// scrollable, instead of an expand/collapse card per row).
function GridText({ value, onChange, onBlur, placeholder, disabled, className = "" }) {
  return (
    <input
      className={`input-cell w-full min-w-[5.5rem] ${className}`}
      placeholder={placeholder}
      value={value ?? ""}
      onChange={onChange}
      onBlur={onBlur}
      disabled={disabled}
    />
  );
}
function GridDate({ value, onChange, onBlur, disabled, className = "" }) {
  return <DateInput className={`input-cell w-full min-w-[7rem] ${className}`} value={value ?? ""} onChange={onChange} onBlur={onBlur} disabled={disabled} />;
}

// Native <DateInput> renders its text in whatever format the
// viewer's own browser/OS locale uses (often month-first), which HTML
// attributes can't reliably override. For Date of Birth we want a fixed
// day/month/year reading regardless of that, so this is a plain text
// field that auto-inserts slashes as you type and converts to/from the
// "YYYY-MM-DD" the database stores on blur.
function formatDobDisplay(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return y && m && d ? `${d}/${m}/${y}` : "";
}
function parseDobInput(text) {
  const match = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return null;
  const [, d, m, y] = match;
  const day = Number(d);
  const month = Number(m);
  if (day < 1 || day > 31 || month < 1 || month > 12) return null;
  return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
}
function DobInput({ value, onFieldChange, onCommit, dischargeBg = "", disabled }) {
  const [text, setText] = useState(() => formatDobDisplay(value));
  useEffect(() => setText(formatDobDisplay(value)), [value]);

  function handleChange(e) {
    const digits = e.target.value.replace(/\D/g, "").slice(0, 8);
    let formatted = digits;
    if (digits.length > 4) formatted = `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
    else if (digits.length > 2) formatted = `${digits.slice(0, 2)}/${digits.slice(2)}`;
    setText(formatted);
  }

  // onFieldChange only updates local grid state (async) — unlike every other
  // field here, this one both patches AND saves in the same blur handler, so
  // it can't wait for that state update to land first (it hasn't, yet) the
  // way other fields' save-on-blur does. onCommit saves the patch directly,
  // merged onto the record as it stood before this edit, so the save always
  // includes the date actually just typed instead of racing the UI update.
  function handleBlur() {
    if (text === "") {
      const patch = { date_of_birth: null };
      onFieldChange(patch);
      onCommit(patch);
      return;
    }
    const iso = parseDobInput(text);
    if (!iso) {
      setText(formatDobDisplay(value)); // invalid/incomplete — revert, don't save
      return;
    }
    const patch = { date_of_birth: iso };
    onFieldChange(patch);
    onCommit(patch);
  }

  return (
    <input
      className={`input-cell w-full min-w-[6rem] ${dischargeBg}`}
      placeholder="DD/MM/YYYY"
      value={text}
      onChange={handleChange}
      onBlur={handleBlur}
      disabled={disabled}
    />
  );
}

// Date of Birth/National ID/Mobile/Nationality — Infection Control's own
// patient-identity fields, rendered only for admin (Owner/IC); department
// accounts never see these cells at all, matching IC_ONLY_HEADERS above.
function IcOnlyCells({ isAdmin, record, onFieldChange, onFieldBlurSave, onDobCommit, dischargeBg = "", editing = true }) {
  if (!isAdmin) return null;
  const cellClass = dischargeBg || "bg-slate-50";
  return (
    <>
      <td className={`${cellClass} px-1.5 py-0.5`}><DobInput value={record.date_of_birth} onFieldChange={onFieldChange} onCommit={onDobCommit} dischargeBg={dischargeBg} disabled={!editing} /></td>
      <td className={`${cellClass} px-1.5 py-0.5`}><GridText value={record.national_id} onChange={(e) => onFieldChange({ national_id: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className={`min-w-[6rem] ${dischargeBg}`} /></td>
      <td className={`${cellClass} px-1.5 py-0.5`}>
        <div className="flex items-center gap-1">
          <GridText value={record.mobile} onChange={(e) => onFieldChange({ mobile: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className={`min-w-[6rem] ${dischargeBg}`} />
          {record.date_of_procedure >= WHATSAPP_FROM && whatsappLink(record.mobile) && <PatientWhatsApp record={record} />}
        </div>
      </td>
      <td className={`${cellClass} px-1.5 py-0.5`}><GridText value={record.nationality} onChange={(e) => onFieldChange({ nationality: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className={`min-w-[5.5rem] ${dischargeBg}`} /></td>
    </>
  );
}

function IcuSurveillanceTab({ patients, loading, icuTypes, isAdmin, onAddPatient, onUpdateField, onSave, onRemove, onUpdateSpecimen, onToggleEventType }) {
  const { t } = useLanguage();
  return (
    <div className="flex flex-col gap-4">
      <div>
        <button onClick={onAddPatient} className="flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-700">
          <UserPlus className="h-3.5 w-3.5" />
          {t("Add Patient")}
        </button>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-sm hai-grid">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr>
              <th rowSpan={2} className="sticky-pencil-col border-b border-slate-200 px-1.5 py-1"></th>
              <th rowSpan={2} className="whitespace-nowrap border-b border-slate-200 px-1.5 py-1 font-medium align-bottom">{t("Updated in Seha")}</th>
              {["Month", "Patient Name", "MRN/ID"].map((h) => (
                <th key={h} rowSpan={2} className={`whitespace-nowrap border-b border-slate-200 px-1.5 py-1 font-medium align-bottom ${h === "Patient Name" ? "sticky-name-col-after-pencil" : ""}`}>{t(h)}</th>
              ))}
              {isAdmin && IC_ONLY_HEADERS.map((h) => (
                <th key={h} rowSpan={2} className="whitespace-nowrap border-b border-slate-200 bg-slate-100 px-1.5 py-1 font-medium align-bottom">{t(h)}</th>
              ))}
              {["Age", "Gender", "Bed #", "Hospital Admission", "ICU Type", "Unit Admission", "Admission Diagnosis"].map((h) => (
                <th key={h} rowSpan={2} className="whitespace-nowrap border-b border-slate-200 px-1.5 py-1 font-medium align-bottom">{t(h)}</th>
              ))}
              <th colSpan={2} className="border-b border-l-2 border-slate-800 px-1.5 py-0.5 text-center font-medium">{t("Central Line")}</th>
              <th colSpan={2} className="border-b border-slate-200 px-1.5 py-0.5 text-center font-medium">{t("Urinary Catheter")}</th>
              <th colSpan={2} className="border-b border-slate-200 px-1.5 py-0.5 text-center font-medium">{t("Ventilator")}</th>
              {["Device Reinsertion (If any)", "Signs & Symptoms", "Date of Onset"].map((h) => (
                <th key={h} rowSpan={2} className="whitespace-nowrap border-b border-slate-200 px-1.5 py-1 font-medium align-bottom">{t(h)}</th>
              ))}
              <th colSpan={5} className="border-b border-l-2 border-slate-800 px-1.5 py-0.5 text-center font-medium">{t("Specimen 1")}</th>
              <th colSpan={5} className="border-b border-slate-200 px-1.5 py-0.5 text-center font-medium">{t("Specimen 2")}</th>
              <th colSpan={5} className="border-b border-slate-200 px-1.5 py-0.5 text-center font-medium">{t("Specimen 3")}</th>
              <th rowSpan={2} className="whitespace-nowrap border-b border-l-2 border-slate-800 px-1.5 py-1 font-medium align-bottom">{t("Other Specimens")}</th>
              <th rowSpan={2} className="whitespace-nowrap border-b border-slate-200 px-1.5 py-1 font-medium align-bottom">{t("HAI Detected")}</th>
              <th colSpan={4} className="border-b border-l-2 border-slate-800 px-1.5 py-0.5 text-center font-medium">{t("Type of HAI Event")}</th>
              {["Date of Discharge", "Current Status", "Status After Discharge", "Comments"].map((h, i) => (
                <th key={h} rowSpan={2} className={`whitespace-nowrap border-b border-slate-200 px-1.5 py-1 font-medium align-bottom ${i === 0 ? "border-l-2 border-slate-800" : ""}`}>{t(h)}</th>
              ))}
              <th rowSpan={2}></th>
            </tr>
            <tr>
              <th className="whitespace-nowrap border-l-2 border-slate-800 px-1.5 py-0.5 font-medium">{t("Inserted")}</th>
              <th className="whitespace-nowrap px-1.5 py-0.5 font-medium">{t("Removed")}</th>
              <th className="whitespace-nowrap px-1.5 py-0.5 font-medium">{t("Inserted")}</th>
              <th className="whitespace-nowrap px-1.5 py-0.5 font-medium">{t("Removed")}</th>
              <th className="whitespace-nowrap px-1.5 py-0.5 font-medium">{t("Inserted")}</th>
              <th className="whitespace-nowrap px-1.5 py-0.5 font-medium">{t("Removed")}</th>
              {[1, 2, 3].flatMap((slot) =>
                ["Type", "Date Collected", "Date of Result", "Organism", "MDRO"].map((h, i) => (
                  <th key={`${slot}-${h}`} className={`whitespace-nowrap px-1.5 py-0.5 font-medium ${i === 0 && slot === 1 ? "border-l-2 border-slate-800" : ""}`}>{t(h)}</th>
                ))
              )}
              {EVENT_TYPES.map((evt, i) => (
                <th key={evt} className={`whitespace-nowrap px-1.5 py-0.5 font-medium ${i === 0 ? "border-l-2 border-slate-800" : ""}`}>{evt}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {patients.map((p) => (
              <IcuRow
                key={p.id}
                p={p}
                icuTypes={icuTypes}
                isAdmin={isAdmin}
                onFieldChange={(patch) => onUpdateField(p.id, patch)}
                onFieldBlurSave={() => {}}
                onSaveRow={() => onSave(p)}
                onSpecimenFieldChange={(i, patch) => onUpdateSpecimen(p, i, patch)}
                onSpecimenMdroToggle={(i, checked) => onUpdateSpecimen(p, i, { mdro: checked })}
                onHaiDetectedToggle={(checked) => {
                  onUpdateField(p.id, { hai_detected: checked });
                }}
                onEventTypeToggle={(type) => onToggleEventType(p, type)}
                onUpdatedInSehaToggle={(checked) => {
                  const patch = { updated_in_seha: checked, updated_in_seha_status: checked ? p.current_status : null };
                  onUpdateField(p.id, patch);
                }}
                onStatusAfterDischargeToggle={(checked) => {
                  onUpdateField(p.id, { status_after_discharge: checked });
                }}
                onDobCommit={(patch) => onUpdateField(p.id, patch)}
                onRemove={() => onRemove(p)}
              />
            ))}
          </tbody>
        </table>
        {!loading && patients.length === 0 && <p className="p-6 text-center text-sm text-slate-400">{t("No patients in this list.")}</p>}
      </div>
    </div>
  );
}

function IcuRow({ p, icuTypes, isAdmin, onFieldChange, onFieldBlurSave, onSaveRow, onSpecimenFieldChange, onSpecimenMdroToggle, onHaiDetectedToggle, onEventTypeToggle, onUpdatedInSehaToggle, onStatusAfterDischargeToggle, onDobCommit, onRemove }) {
  const { t } = useLanguage();
  // A blank row (just added) opens ready to type. Nothing in the row is
  // saved until the ✓ is pressed — then the whole row is saved at once,
  // and it only locks again if that save went through.
  const [editing, setEditing] = useState(() => !p.patient_name);
  const [saving, setSaving] = useState(false);
  async function toggleEditing() {
    if (!editing) return setEditing(true);
    if (saving) return;
    setSaving(true);
    const ok = await onSaveRow();
    setSaving(false);
    if (ok !== false) setEditing(false);
  }
  const unitBeforeHospital = !!(p.hospital_admission_date && p.unit_admission_date && p.unit_admission_date < p.hospital_admission_date);
  // Date of Discharge filled in but Current Status never flipped off
  // Admitted (the two no longer change together automatically — see
  // savePatient in this same file) — flag it brown so it doesn't sit
  // unnoticed in the list, same as SsiRow's identical check.
  const dischargeStuck = p.current_status === "admitted" && !!p.date_of_discharge;
  const nameCellClass = dischargeStuck ? "bg-[#e3c9a3] border-[#b08d57]" : identityCellClass(p.current_status, p.updated_in_seha, p.updated_in_seha_status, hasActiveDevice(p));
  // Once "Status After Discharge" is ticked, the whole row goes green — it's
  // the terminal state for the row, so it wins over any other highlight.
  // Kept light (not a dark shade) so a locked/disabled field's gray text
  // still reads against it — a disabled .input-cell's background goes
  // transparent, letting this color show straight through.
  const dischargeBg = dischargeStuck ? "bg-[#e3c9a3]" : p.status_after_discharge ? "bg-green-300" : "";
  const rowBg = dischargeBg || sehaRowClass(p.current_status, p.updated_in_seha, p.updated_in_seha_status) || deviceActiveRowClass(p);
  return (
    <tr className={`border-t border-slate-100 hover:bg-slate-50 ${rowBg}`}>
      <td className={`sticky-pencil-col px-1.5 py-0.5 text-center ${rowBg || "bg-white"}`}>
        <EditLockToggle editing={editing} saving={saving} onToggle={toggleEditing} />
      </td>
      <td className={`px-1.5 py-0.5 text-center ${rowBg || "bg-white"}`}>
        <input
          type="checkbox"
          disabled={!editing || !isAdmin}
          checked={!!p.updated_in_seha}
          onChange={(e) => onUpdatedInSehaToggle(e.target.checked)}
          title={sehaSyncState(p.current_status, p.updated_in_seha, p.updated_in_seha_status) === "stale" ? t("Updated in Seha before — status has changed since, needs a fresh update") : undefined}
        />
      </td>
      <td className={`whitespace-nowrap px-1.5 py-0.5 text-center text-slate-500 ${dischargeBg || rowBg}`}>{formatMonthLabel(p.unit_admission_date) || "—"}</td>
      <td className={`sticky-name-col-after-pencil px-1.5 py-0.5 ${dischargeBg || nameCellClass || rowBg || "bg-white"}`}><GridText value={p.patient_name} onChange={(e) => onFieldChange({ patient_name: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className={`min-w-[8rem] ${dischargeBg || nameCellClass}`} /></td>
      <td className={`px-1.5 py-0.5 ${dischargeBg || nameCellClass || rowBg}`}><GridText value={p.mrn} onChange={(e) => onFieldChange({ mrn: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className={`min-w-[5rem] ${dischargeBg || nameCellClass}`} /></td>
      <IcOnlyCells isAdmin={isAdmin} record={p} onFieldChange={onFieldChange} onFieldBlurSave={onFieldBlurSave} onDobCommit={onDobCommit} dischargeBg={dischargeBg} editing={editing} />
      <td className={`px-1.5 py-0.5 ${rowBg}`}><GridText value={p.age} onChange={(e) => onFieldChange({ age: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className={`min-w-[3.5rem] ${dischargeBg}`} /></td>
      <td className={`px-1.5 py-0.5 ${rowBg}`}>
        <select className={`input-cell w-full ${dischargeBg}`} disabled={!editing} value={p.gender} onChange={(e) => onFieldChange({ gender: e.target.value })} onBlur={onFieldBlurSave}>
          <option value="">—</option>
          <option value="M">M</option>
          <option value="F">F</option>
        </select>
      </td>
      <td className={`px-1.5 py-0.5 ${rowBg}`}><GridText value={p.bed_no} onChange={(e) => onFieldChange({ bed_no: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className={`min-w-[3.5rem] ${dischargeBg}`} /></td>
      <td className={`px-1.5 py-0.5 ${rowBg}`}><GridDate value={p.hospital_admission_date} onChange={(e) => onFieldChange({ hospital_admission_date: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className={dischargeBg} /></td>
      <td className={`px-1.5 py-0.5 ${rowBg}`}>
        <select className={`input-cell w-full min-w-[5.5rem] ${dischargeBg}`} disabled={!editing} value={p.icu_type} onChange={(e) => onFieldChange({ icu_type: e.target.value })} onBlur={onFieldBlurSave}>
          <option value="">—</option>
          {icuTypes.map((type) => (
            <option key={type} value={type}>{type}</option>
          ))}
        </select>
      </td>
      <td className={`px-1.5 py-0.5 ${rowBg}`}>
        <GridDate
          value={p.unit_admission_date}
          onChange={(e) => onFieldChange({ unit_admission_date: e.target.value })}
          onBlur={onFieldBlurSave}
          disabled={!editing}
          className={unitBeforeHospital ? "border-red-400 bg-red-50" : dischargeBg}
        />
        {unitBeforeHospital && <p className="mt-0.5 whitespace-nowrap text-[10px] font-medium text-red-600">{t("Before hospital admission")}</p>}
      </td>
      <td className={`px-1.5 py-0.5 ${rowBg}`}><GridText value={p.admission_diagnosis} onChange={(e) => onFieldChange({ admission_diagnosis: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className={`min-w-[8rem] ${dischargeBg}`} /></td>

      <td className={`px-1.5 py-0.5 border-l-2 border-slate-800 ${rowBg}`}><GridDate value={p.central_line_insertion} onChange={(e) => onFieldChange({ central_line_insertion: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className={dischargeBg} /></td>
      <td className={`px-1.5 py-0.5 ${rowBg}`}><GridDate value={p.central_line_removed} onChange={(e) => onFieldChange({ central_line_removed: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className={dischargeBg} /></td>
      <td className={`px-1.5 py-0.5 ${rowBg}`}><GridDate value={p.urinary_catheter_insertion} onChange={(e) => onFieldChange({ urinary_catheter_insertion: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className={dischargeBg} /></td>
      <td className={`px-1.5 py-0.5 ${rowBg}`}><GridDate value={p.urinary_catheter_removed} onChange={(e) => onFieldChange({ urinary_catheter_removed: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className={dischargeBg} /></td>
      <td className={`px-1.5 py-0.5 ${rowBg}`}><GridDate value={p.ventilator_insertion} onChange={(e) => onFieldChange({ ventilator_insertion: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className={dischargeBg} /></td>
      <td className={`px-1.5 py-0.5 ${rowBg}`}><GridDate value={p.ventilator_removed} onChange={(e) => onFieldChange({ ventilator_removed: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className={dischargeBg} /></td>

      <td className={`px-1.5 py-0.5 ${rowBg}`}><GridText value={p.device_reinsertion_note} onChange={(e) => onFieldChange({ device_reinsertion_note: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className={dischargeBg} /></td>
      <td className={`px-1.5 py-0.5 ${rowBg}`}><GridText value={p.signs_symptoms} onChange={(e) => onFieldChange({ signs_symptoms: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className={`min-w-[7rem] ${dischargeBg}`} /></td>
      <td className={`px-1.5 py-0.5 ${rowBg}`}><GridDate value={p.date_onset_symptoms} onChange={(e) => onFieldChange({ date_onset_symptoms: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className={dischargeBg} /></td>

      {p.specimens.map((s, i) => (
        <SpecimenCells
          key={i}
          specimen={s}
          hasDateResult
          divider={i === 0}
          onChange={(patch) => onSpecimenFieldChange(i, patch)}
          onBlur={onFieldBlurSave}
          onMdroToggle={(checked) => onSpecimenMdroToggle(i, checked)}
          rowBg={rowBg}
          editing={editing}
        />
      ))}

      <td className={`px-1.5 py-0.5 border-l-2 border-slate-800 ${rowBg}`}><GridText value={p.other_specimens} onChange={(e) => onFieldChange({ other_specimens: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className={dischargeBg} /></td>
      <td className={`px-1.5 py-0.5 text-center ${rowBg}`}>
        <input type="checkbox" disabled={!editing} checked={!!p.hai_detected} onChange={(e) => onHaiDetectedToggle(e.target.checked)} />
      </td>
      {EVENT_TYPES.map((type, i) => (
        <td key={type} className={`px-1.5 py-0.5 text-center ${i === 0 ? "border-l-2 border-slate-800" : ""} ${rowBg}`}>
          <input type="checkbox" disabled={!editing || !p.hai_detected} checked={(p.hai_event_types ?? []).includes(type)} onChange={() => onEventTypeToggle(type)} />
        </td>
      ))}

      <td className={`px-1.5 py-0.5 border-l-2 border-slate-800 ${rowBg}`}><GridDate value={p.date_of_discharge} onChange={(e) => onFieldChange({ date_of_discharge: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className={dischargeBg} /></td>
      <td className={`px-1.5 py-0.5 ${rowBg}`}>
        <select className={`input-cell w-full ${dischargeBg}`} disabled={!editing} value={p.current_status} onChange={(e) => onFieldChange({ current_status: e.target.value })}>
          {STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>{t(statusLabel(s))}</option>
          ))}
        </select>
        {p.current_status === "transferred" && (
          <select
            className={`input-cell mt-0.5 w-full ${!p.transferred_to ? "bg-amber-50" : ""}`}
            disabled={!editing}
            value={p.transferred_to || ""}
            title={t("Ward the patient went to — that ward then enters the device removal dates")}
            onChange={(e) => onFieldChange({ transferred_to: e.target.value })}
            onBlur={onFieldBlurSave}
          >
            <option value="">{t("To which ward?")}</option>
            {TRANSFER_WARDS.map(([k, l]) => (
              <option key={k} value={k}>{t(l)}</option>
            ))}
          </select>
        )}
      </td>
      <td className={`px-1.5 py-0.5 text-center ${rowBg}`}>
        <input type="checkbox" disabled={!editing || !isAdmin} checked={!!p.status_after_discharge} onChange={(e) => onStatusAfterDischargeToggle(e.target.checked)} />
      </td>
      <td className={`px-1.5 py-0.5 ${rowBg}`}><GridText value={p.comments} onChange={(e) => onFieldChange({ comments: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className={`min-w-[7rem] ${dischargeBg}`} /></td>
      <td className={`px-1.5 py-0.5 ${rowBg}`}>
        <div className="flex items-center">
          <PrintRecordButton title="ICU Surveillance — patient record" record={p} />
          {isAdmin && (
            <button onClick={onRemove} className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600">
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}

// One pencil per row — locked by default so a tap/scroll on the grid can't
// accidentally change a value; tapping it unlocks every field in that row
// for editing, tapping again (now a checkmark) locks it back.
function EditLockToggle({ editing, onToggle, saving = false }) {
  const { t } = useLanguage();
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={saving}
      title={editing ? t("Save") : t("Edit this row")}
      className={`rounded-lg p-1.5 ${editing ? "bg-teal-600 text-white shadow hover:bg-teal-700" : "text-slate-400 hover:bg-slate-100"} ${saving ? "opacity-50" : ""}`}
    >
      {editing ? <Check className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
    </button>
  );
}

// Renders one specimen's slot — 5 cells (Type/Date Collected/Date of
// Result/Organism/MDRO) when hasDateResult, or 4 (no Date of Result) for
// the SSI sheet's single specimen slot.
function SpecimenCells({ specimen, hasDateResult, onChange, onBlur, onMdroToggle, divider, rowBg = "", editing = true }) {
  return (
    <>
      <td className={`px-1.5 py-0.5 ${divider ? "border-l-2 border-slate-800" : ""} ${rowBg}`}><GridText value={specimen.type} onChange={(e) => onChange({ type: e.target.value })} onBlur={onBlur} disabled={!editing} className={`min-w-[5.5rem] ${rowBg}`} /></td>
      <td className={`px-1.5 py-0.5 ${rowBg}`}><GridDate value={specimen.date_collected} onChange={(e) => onChange({ date_collected: e.target.value })} onBlur={onBlur} disabled={!editing} className={rowBg} /></td>
      {hasDateResult && <td className={`px-1.5 py-0.5 ${rowBg}`}><GridDate value={specimen.date_result} onChange={(e) => onChange({ date_result: e.target.value })} onBlur={onBlur} disabled={!editing} className={rowBg} /></td>}
      <td className={`px-1.5 py-0.5 ${rowBg}`}><GridText value={specimen.organism} onChange={(e) => onChange({ organism: e.target.value })} onBlur={onBlur} disabled={!editing} className={`min-w-[5.5rem] ${rowBg}`} /></td>
      <td className={`px-1.5 py-0.5 text-center ${rowBg}`}>
        <input type="checkbox" disabled={!editing} checked={!!specimen.mdro} onChange={(e) => onMdroToggle(e.target.checked)} />
      </td>
    </>
  );
}

// Matches the CDC VAE Surveillance Algorithm's own form layout: one row per
// ventilator-day, grouped into VAC -> IVAC -> PVAP (each stage's own Date of
// Event), so the sheet reads the same way the official form does.
function VaeMonitoringTab({ patients, vaeRows, pediatricIcuTypes, session, isAdmin, flash, onUpdateField, onAddDay, onSave, onRemove }) {
  const { t } = useLanguage();
  const [selectedId, setSelectedId] = useState("");

  useEffect(() => {
    if (selectedId && !patients.some((p) => p.id === selectedId)) setSelectedId("");
  }, [patients, selectedId]);

  const selected = patients.find((p) => p.id === selectedId);
  const isPediatric = !!selected && (pediatricIcuTypes ?? []).includes(selected.icu_type);
  const days = useMemo(
    () => vaeRows.filter((r) => r.icu_surveillance_id === selectedId).sort((a, b) => String(a.date).localeCompare(String(b.date)) || (a.mv_day > b.mv_day ? 1 : -1)),
    [vaeRows, selectedId]
  );

  // A day the RT forgot can be added later: pick its date. The first date
  // without a row (from the ventilation start up to today) is suggested.
  const taken = useMemo(() => new Set(days.map((d) => d.date)), [days]);
  const firstMissing = useMemo(() => {
    const today = todayStr();
    const start = selected?.ventilator_insertion || days[0]?.date || today;
    const d = new Date(start + "T00:00:00Z");
    for (let i = 0; i < 400; i++) {
      const s = d.toISOString().slice(0, 10);
      if (s > today) break;
      if (!taken.has(s)) return s;
      d.setUTCDate(d.getUTCDate() + 1);
    }
    return today;
  }, [selected, days, taken]);
  const [addDate, setAddDate] = useState("");
  useEffect(() => setAddDate(""), [selectedId]);
  const dateToAdd = addDate || firstMissing;

  function handleAddDay() {
    if (taken.has(dateToAdd)) return flash({ type: "error", text: "A row for this date already exists" });
    if (dateToAdd > todayStr()) return flash({ type: "error", text: "Date cannot be in the future" });
    // MV day = days since ventilation started (day 1 = start date), else next number.
    const start = selected?.ventilator_insertion;
    const fromStart = start ? Math.round((Date.parse(dateToAdd) - Date.parse(start)) / 86400000) + 1 : 0;
    const nextDay = fromStart >= 1 ? fromStart : days.length ? Math.max(...days.map((d) => Number(d.mv_day) || 0)) + 1 : 1;
    onAddDay(selectedId, nextDay, dateToAdd);
    setAddDate("");
  }

  function handleToggle(d, field, checked) {
    onUpdateField(d.id, { [field]: checked });
    onSave({ ...d, [field]: checked });
  }

  return (
    <div className="flex flex-col gap-4">
      <Field label={t("Patient (ventilated, matching the status filter above)")}>
        <select className="input" value={selectedId} onChange={(e) => setSelectedId(e.target.value)}>
          <option value="">{t("Select a patient")}</option>
          {patients.map((p) => (
            <option key={p.id} value={p.id}>
              {p.patient_name} — {p.mrn} ({p.icu_type}, {t(statusLabel(p.current_status))})
            </option>
          ))}
        </select>
      </Field>

      {selected && (
        <>
          <div className="flex flex-wrap gap-x-6 gap-y-1 rounded-xl bg-teal-700 p-3 text-xs text-white">
            <span><strong>{t("Patient Name")}:</strong> {selected.patient_name}</span>
            <span><strong>{t("MRN/ID")}:</strong> {selected.mrn}</span>
            <span><strong>{t("Date of Mechanical Ventilation")}:</strong> {selected.ventilator_insertion || "—"}</span>
            <span><strong>{t("Age")}:</strong> {selected.age}</span>
            <span><strong>{t("Gender")}:</strong> {selected.gender}</span>
            <span><strong>{t("Bed #")}:</strong> {selected.bed_no}</span>
          </div>

          {isPediatric && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              PedVAE: an increase in daily minimum FiO2 of ≥0.25 (25 points) or MAP of ≥4 cmH2O over the first day of a ≥2-day stable/improving
              baseline, sustained for ≥2 calendar days, is a Ped VAE event. For infants &lt;30 days old, a daily minimum MAP of 0–8 cmH2O counts
              as 8; for ≥30 days old, 0–10 cmH2O counts as 10.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs text-slate-600">
              {t("Date")}
              <DateInput className="input w-40" value={dateToAdd} max={todayStr()} onChange={(e) => setAddDate(e.target.value)} />
            </label>
            <button onClick={handleAddDay} className="flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-700">
              <Plus className="h-3.5 w-3.5" />
              {t("Add Day")}
            </button>
            {dateToAdd !== todayStr() && <span className="text-[11px] text-amber-700">{t("Adding a missed day")}</span>}
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full text-sm hai-grid">
              {isPediatric ? (
                <thead className="bg-slate-50 text-left text-xs text-slate-500">
                  <tr>
                    <th className="sticky-name-col whitespace-nowrap border-b border-slate-200 px-1.5 py-1 font-medium">#</th>
                    {["Date", "MV Day", "Daily Min MAP", "Daily Min FiO2"].map((h) => (
                      <th key={h} className="whitespace-nowrap border-b border-slate-200 px-1.5 py-1 font-medium">{t(h)}</th>
                    ))}
                    <th className="whitespace-nowrap border-b border-l-2 border-slate-800 border-slate-200 px-1.5 py-1 font-medium">Ped VAE</th>
                    <th className="whitespace-nowrap border-b border-slate-200 px-1.5 py-1 font-medium">{t("Updated in Seha")}</th>
                    <th className="border-b border-slate-200"></th>
                  </tr>
                </thead>
              ) : (
                <thead className="bg-slate-50 text-left text-xs text-slate-500">
                  <tr>
                    <th rowSpan={2} className="sticky-name-col whitespace-nowrap border-b border-slate-200 px-1.5 py-1 font-medium align-bottom">#</th>
                    {["Date", "MV Day"].map((h) => (
                      <th key={h} rowSpan={2} className="whitespace-nowrap border-b border-slate-200 px-1.5 py-1 font-medium align-bottom">{t(h)}</th>
                    ))}
                    <th colSpan={3} className="border-b border-l-2 border-slate-800 bg-teal-100 px-1.5 py-0.5 text-center font-semibold text-teal-900">VAE - VAC</th>
                    <th colSpan={5} className="border-b border-l-2 border-slate-800 bg-amber-100 px-1.5 py-0.5 text-center font-semibold text-amber-900">VAE - IVAC</th>
                    <th colSpan={3} className="border-b border-l-2 border-slate-800 bg-purple-100 px-1.5 py-0.5 text-center font-semibold text-purple-900">VAE - PVAP</th>
                    <th rowSpan={2} className="whitespace-nowrap border-b border-slate-200 px-1.5 py-1 font-medium align-bottom">{t("Updated in Seha")}</th>
                    <th rowSpan={2}></th>
                  </tr>
                  <tr>
                    <th className="whitespace-nowrap border-l-2 border-slate-800 px-1.5 py-0.5 font-medium">Daily Min PEEP</th>
                    <th className="whitespace-nowrap px-1.5 py-0.5 font-medium">Daily Min FiO2</th>
                    <th className="whitespace-nowrap px-1.5 py-0.5 font-medium">Date of Event</th>
                    <th className="whitespace-nowrap border-l-2 border-slate-800 px-1.5 py-0.5 font-medium">{t("Temperature (°C)")}</th>
                    <th className="whitespace-nowrap px-1.5 py-0.5 font-medium">WBC ≤4,000 or ≥12,000</th>
                    <th className="whitespace-nowrap px-1.5 py-0.5 font-medium">New Antimicrobial Agent</th>
                    <th className="whitespace-nowrap px-1.5 py-0.5 font-medium">QAD</th>
                    <th className="whitespace-nowrap px-1.5 py-0.5 font-medium">Date of Event</th>
                    <th className="whitespace-nowrap border-l-2 border-slate-800 px-1.5 py-0.5 font-medium">Positive Culture</th>
                    <th className="whitespace-nowrap px-1.5 py-0.5 font-medium">Purulent Resp. Secretions</th>
                    <th className="whitespace-nowrap px-1.5 py-0.5 font-medium">Date of Event</th>
                  </tr>
                </thead>
              )}
              <tbody>
                {days.map((d, i) =>
                  isPediatric ? (
                    <PedVaeRow
                      key={d.id}
                      d={d}
                      index={i + 1}
                      isAdmin={isAdmin}
                      onFieldChange={(patch) => onUpdateField(d.id, patch)}
                      onFieldBlurSave={() => onSave(d)}
                      onToggle={(field, checked) => handleToggle(d, field, checked)}
                      onRemove={() => onRemove(d)}
                    />
                  ) : (
                    <VaeRow
                      key={d.id}
                      d={d}
                      index={i + 1}
                      isAdmin={isAdmin}
                      onFieldChange={(patch) => onUpdateField(d.id, patch)}
                      onFieldBlurSave={() => onSave(d)}
                      onToggle={(field, checked) => handleToggle(d, field, checked)}
                      onRemove={() => onRemove(d)}
                    />
                  )
                )}
              </tbody>
            </table>
            {days.length === 0 && <p className="p-6 text-center text-sm text-slate-400">{t("No daily entries yet for this patient.")}</p>}
          </div>
        </>
      )}
    </div>
  );
}

function PedVaeRow({ d, index, isAdmin, onFieldChange, onFieldBlurSave, onToggle, onRemove }) {
  const { t } = useLanguage();
  const [editing, setEditing] = useState(false);
  const rowBg = d.updated_in_seha ? "bg-emerald-200" : "";
  return (
    <tr className={`border-t border-slate-100 hover:bg-slate-50 ${rowBg}`}>
      <td className={`sticky-name-col px-1.5 py-0.5 ${rowBg || "bg-white"}`}>
        <div className="flex items-center justify-center gap-1">
          <EditLockToggle editing={editing} onToggle={() => setEditing((v) => !v)} />
          <span>{index}</span>
        </div>
      </td>
      <td className="px-1.5 py-0.5"><GridDate value={d.date} onChange={(e) => onFieldChange({ date: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} /></td>
      <td className="px-1.5 py-0.5"><GridText value={d.mv_day} onChange={(e) => onFieldChange({ mv_day: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className="min-w-[3.5rem]" /></td>
      <td className="px-1.5 py-0.5"><GridText value={d.daily_min_map ?? ""} onChange={(e) => onFieldChange({ daily_min_map: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className="min-w-[5rem]" /></td>
      <td className="px-1.5 py-0.5"><GridText value={d.daily_min_fio2 ?? ""} onChange={(e) => onFieldChange({ daily_min_fio2: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className="min-w-[5rem]" /></td>
      <td className="px-1.5 py-0.5 border-l-2 border-slate-800">
        <select className="input-cell w-full" disabled={!editing} value={d.ped_vae ? "Yes" : "No"} onChange={(e) => onToggle("ped_vae", e.target.value === "Yes")}>
          <option value="No">{t("No")}</option>
          <option value="Yes">{t("Yes")}</option>
        </select>
      </td>
      <td className="px-1.5 py-0.5 text-center">
        <input type="checkbox" disabled={!editing || !isAdmin} checked={!!d.updated_in_seha} onChange={(e) => onToggle("updated_in_seha", e.target.checked)} />
      </td>
      <td className="px-1.5 py-0.5">
        {isAdmin && (
          <button onClick={onRemove} className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600">
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </td>
    </tr>
  );
}

function VaeRow({ d, index, isAdmin, onFieldChange, onFieldBlurSave, onToggle, onRemove }) {
  const [editing, setEditing] = useState(false);
  const rowBg = d.updated_in_seha ? "bg-emerald-200" : "";
  return (
    <tr className={`border-t border-slate-100 hover:bg-slate-50 ${rowBg}`}>
      <td className={`sticky-name-col px-1.5 py-0.5 ${rowBg || "bg-white"}`}>
        <div className="flex items-center justify-center gap-1">
          <EditLockToggle editing={editing} onToggle={() => setEditing((v) => !v)} />
          <span>{index}</span>
        </div>
      </td>
      <td className="px-1.5 py-0.5"><GridDate value={d.date} onChange={(e) => onFieldChange({ date: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} /></td>
      <td className="px-1.5 py-0.5"><GridText value={d.mv_day} onChange={(e) => onFieldChange({ mv_day: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className="min-w-[3.5rem]" /></td>

      <td className="px-1.5 py-0.5 border-l-2 border-slate-800"><GridText value={d.daily_min_peep ?? ""} onChange={(e) => onFieldChange({ daily_min_peep: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className="min-w-[5rem]" /></td>
      <td className="px-1.5 py-0.5"><GridText value={d.daily_min_fio2 ?? ""} onChange={(e) => onFieldChange({ daily_min_fio2: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className="min-w-[5rem]" /></td>
      <td className="px-1.5 py-0.5"><GridDate value={d.vac_date_of_event} onChange={(e) => onFieldChange({ vac_date_of_event: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} /></td>

      <td className="px-1.5 py-0.5 border-l-2 border-slate-800">
        <GridText
          value={d.temperature ?? ""}
          onChange={(e) => onFieldChange({ temperature: e.target.value })}
          onBlur={onFieldBlurSave}
          disabled={!editing}
          placeholder={d.temp_abnormal && tempValue(d.temperature) == null ? "<36 / >38" : "°C"}
          className={`min-w-[4.5rem] ${(tempValue(d.temperature) != null ? tempIsAbnormal(d.temperature) : d.temp_abnormal) ? "bg-red-100 font-semibold text-red-700" : ""}`}
        />
      </td>
      <td className="px-1.5 py-0.5 text-center"><input type="checkbox" disabled={!editing} checked={!!d.wbc_abnormal} onChange={(e) => onToggle("wbc_abnormal", e.target.checked)} /></td>
      <td className="px-1.5 py-0.5 text-center"><input type="checkbox" disabled={!editing} checked={!!d.new_antimicrobial} onChange={(e) => onToggle("new_antimicrobial", e.target.checked)} /></td>
      <td className="px-1.5 py-0.5"><GridText value={d.qad ?? ""} onChange={(e) => onFieldChange({ qad: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className="min-w-[3.5rem]" /></td>
      <td className="px-1.5 py-0.5"><GridDate value={d.ivac_date_of_event} onChange={(e) => onFieldChange({ ivac_date_of_event: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} /></td>

      <td className="px-1.5 py-0.5 text-center border-l-2 border-slate-800"><input type="checkbox" disabled={!editing} checked={!!d.positive_culture} onChange={(e) => onToggle("positive_culture", e.target.checked)} /></td>
      <td className="px-1.5 py-0.5 text-center"><input type="checkbox" disabled={!editing} checked={!!d.purulent_resp_secretions} onChange={(e) => onToggle("purulent_resp_secretions", e.target.checked)} /></td>
      <td className="px-1.5 py-0.5"><GridDate value={d.pvap_date_of_event} onChange={(e) => onFieldChange({ pvap_date_of_event: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} /></td>

      <td className="px-1.5 py-0.5 text-center">
        <input type="checkbox" disabled={!editing || !isAdmin} checked={!!d.updated_in_seha} onChange={(e) => onToggle("updated_in_seha", e.target.checked)} />
      </td>
      <td className="px-1.5 py-0.5">
        {isAdmin && (
          <button onClick={onRemove} className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600">
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </td>
    </tr>
  );
}

function SsiSurveillanceTab({ cases, loading, units, session, isAdmin, onAddCase, onUpdateField, onSave, onRemove, onUpdateFollowUp, onUpdateSpecimen, onMarkComplete, onReopen }) {
  const { t } = useLanguage();
  // The 3-visit follow-up tracker is the OB/GYN doctors' own clinical
  // record — DR/OR/FW ward-stage accounts (no session.ssiDoctor) shouldn't
  // even see these columns, not just have them disabled.
  // Follow-up visits are recorded on the OB/GYN Follow-up view only.
  const followUpVisible = false;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-xs text-slate-500">
        {t('DR (patient/procedure info) and OR (risk category index) are always editable to any SSI-scoped account. Only DR & FW (current status + date of discharge) keeps a "Mark complete" step.')}
      </p>
      <div>
        <button onClick={onAddCase} className="flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-700">
          <UserPlus className="h-3.5 w-3.5" />
          {t("Add Patient")}
        </button>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-sm hai-grid">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr>
              <th rowSpan={2} className="sticky-pencil-col border-b border-slate-200 px-1.5 py-1"></th>
              <th rowSpan={2} className="whitespace-nowrap border-b border-slate-200 px-1.5 py-1 font-medium align-bottom">{t("Updated in Seha")}</th>
              <th colSpan={isAdmin ? 14 : 10} className="border-b border-slate-200 bg-cyan-100 px-1.5 py-0.5 text-center font-semibold text-cyan-900">DR</th>
              <th colSpan={4} className="border-b border-l-2 border-slate-800 bg-green-100 px-1.5 py-0.5 text-center font-semibold text-green-900">OR</th>
              {["PATOS", "Follow-up Duration"].map((h) => (
                <th key={h} rowSpan={2} className="whitespace-nowrap border-b border-slate-200 px-1.5 py-1 font-medium align-bottom">{t(h)}</th>
              ))}
              {followUpVisible && (
                <>
                  <th colSpan={11} className="border-b border-l-2 border-slate-800 px-1.5 py-0.5 text-center font-medium">{t("1st Follow Up")}</th>
                  <th colSpan={11} className="border-b border-slate-200 px-1.5 py-0.5 text-center font-medium">{t("2nd Follow Up")}</th>
                  <th colSpan={11} className="border-b border-slate-200 px-1.5 py-0.5 text-center font-medium">{t("3rd Follow Up")}</th>
                </>
              )}
              <th colSpan={4} className="border-b border-l-2 border-slate-800 px-1.5 py-0.5 text-center font-medium">{t("Specimen Information")}</th>
              {["Other Specimens", "SSI Detected", "Type of SSI"].map((h) => (
                <th key={h} rowSpan={2} className="whitespace-nowrap border-b border-slate-200 px-1.5 py-1 font-medium align-bottom">{t(h)}</th>
              ))}
              <th colSpan={3} className="border-b border-l-2 border-slate-800 bg-purple-100 px-1.5 py-0.5 text-center font-semibold text-purple-900">DR & FW</th>
              <th rowSpan={2} className="whitespace-nowrap border-b border-slate-200 px-1.5 py-1 font-medium align-bottom">{t("Comments")}</th>
              <th rowSpan={2}></th>
            </tr>
            <tr>
              {["Month", "Patient Name", "MRN/ID"].map((h) => (
                <th key={`dr-${h}`} className={`whitespace-nowrap px-1.5 py-0.5 font-medium ${h === "Patient Name" ? "sticky-name-col-after-pencil" : ""}`}>{t(h)}</th>
              ))}
              {isAdmin && IC_ONLY_HEADERS.map((h) => (
                <th key={`dr-${h}`} className="whitespace-nowrap bg-slate-100 px-1.5 py-0.5 font-medium">{t(h)}</th>
              ))}
              {["Unit", "Age", "Gender", "Admission Diagnosis", "Treating Doctor", "Type of Surgical Procedure", "Date of Procedure"].map((h) => (
                <th key={`dr-${h}`} className="whitespace-nowrap px-1.5 py-0.5 font-medium">{t(h)}</th>
              ))}
              {["Elective/Emergency", "ASA Score", "Wound Class", "Duration of Surgery"].map((h, i) => (
                <th key={`or-${h}`} className={`whitespace-nowrap px-1.5 py-0.5 font-medium ${i === 0 ? "border-l-2 border-slate-800" : ""}`}>{t(h)}</th>
              ))}
              {followUpVisible && [1, 2, 3].flatMap((slot) =>
                ["Type", "Date", "Fever", "Pain/Tenderness", "Redness", "Swelling", "Purulent Discharge", "Purulent wound depth", "Wound Dehiscence", "Surgical Site Swab Sent", "Wound Status"].map((h, i) => (
                  <th key={`${slot}-${h}`} className={`whitespace-nowrap px-1.5 py-0.5 font-medium ${i === 0 && slot === 1 ? "border-l-2 border-slate-800" : ""}`}>{t(h)}</th>
                ))
              )}
              {["Type", "Date Collected", "Organism", "MDRO"].map((h, i) => (
                <th key={h} className={`whitespace-nowrap px-1.5 py-0.5 font-medium ${i === 0 ? "border-l-2 border-slate-800" : ""}`}>{t(h)}</th>
              ))}
              {["Current Status", "Date of Discharge"].map((h, i) => (
                <th key={`drfw-${h}`} className={`whitespace-nowrap px-1.5 py-0.5 font-medium ${i === 0 ? "border-l-2 border-slate-800" : ""}`}>{t(h)}</th>
              ))}
              <th className="whitespace-nowrap px-1.5 py-0.5 font-medium">{t("Status")}</th>
            </tr>
          </thead>
          <tbody>
            {cases.map((c) => (
              <SsiRow
                key={c.id}
                c={c}
                units={units}
                session={session}
                isAdmin={isAdmin}
                followUpVisible={followUpVisible}
                onFieldChange={(patch) => onUpdateField(c.id, patch)}
                onFieldBlurSave={() => {}}
                onSaveRow={() => onSave(c)}
                onFollowUpFieldChange={(i, patch) => onUpdateFollowUp(c, i, patch)}
                onSpecimenFieldChange={(i, patch) => onUpdateSpecimen(c, i, patch)}
                onSpecimenMdroToggle={(i, checked) => onUpdateSpecimen(c, i, { mdro: checked })}
                onPatosToggle={(value) => {
                  onUpdateField(c.id, { patos: value });
                }}
                onSsiDetectedToggle={(checked) => {
                  onUpdateField(c.id, { ssi_detected: checked });
                }}
                onUpdatedInSehaToggle={(checked) => {
                  const patch = { updated_in_seha: checked, updated_in_seha_status: checked ? c.current_status : null };
                  onUpdateField(c.id, patch);
                }}
                onMarkComplete={(prefix) => onMarkComplete(c, prefix)}
                onReopen={(prefix) => onReopen(c, prefix)}
                onDobCommit={(patch) => onUpdateField(c.id, patch)}
                onRemove={() => onRemove(c)}
              />
            ))}
          </tbody>
        </table>
        {!loading && cases.length === 0 && <p className="p-6 text-center text-sm text-slate-400">{t("No patients in this list.")}</p>}
      </div>
    </div>
  );
}

function SsiRow({
  c, units, session, isAdmin, followUpVisible, onFieldChange, onFieldBlurSave, onSaveRow, onFollowUpFieldChange, onSpecimenFieldChange, onSpecimenMdroToggle,
  onPatosToggle, onSsiDetectedToggle, onUpdatedInSehaToggle, onMarkComplete, onReopen, onDobCommit, onRemove,
}) {
  const { t } = useLanguage();
  // A blank row (just added) opens ready to type. Nothing in the row is
  // saved until the ✓ is pressed — then the whole row is saved at once,
  // and it only locks again if that save went through.
  const [editing, setEditing] = useState(() => !c.patient_name);
  const [saving, setSaving] = useState(false);
  async function toggleEditing() {
    if (!editing) return setEditing(true);
    if (saving) return;
    setSaving(true);
    const ok = await onSaveRow();
    setSaving(false);
    if (ok !== false) setEditing(false);
  }
  function canEditSsi(group) {
    return isAdmin || session?.department === group || (session?.ssiStages ?? []).includes(group);
  }
  const drFwDone = !!c.dr_fw_completed_at;

  // DR and OR are plain, always-editable fields now — only DR & FW keeps the
  // "Mark complete" step, and it's no longer gated behind DR/OR completion.
  // Every field also needs the row unlocked with the pencil first.
  const drDisabled = !editing || !canEditSsi("DR");
  const orDisabled = !editing || !canEditSsi("OR");
  // Current Status/Date of Discharge stay editable even after "Mark complete" —
  // a patient's discharge status can change after the DR&FW notes are finalized,
  // so it shouldn't need an admin "Reopen" every time it's updated.
  const drFwFieldsDisabled = !editing || !canEditSsi("DR_FW");
  // The 3-visit follow-up tracker is the OB/GYN doctors' own clinical
  // record — restricted to admin and the doctor-locked accounts (OBG@1/2/3,
  // via session.ssiDoctor), not every DR/OR/FW ward-stage account that can
  // otherwise edit this row. DR/OR/FW accounts don't even see the columns
  // (followUpVisible, computed once in SsiSurveillanceTab).
  const followUpEditable = followUpVisible;
  // Date of Discharge filled in but Current Status never flipped off
  // Admitted (the two no longer change together automatically — see
  // saveSsiCase in this same file) — flag it brown so it doesn't sit
  // unnoticed in the list.
  const dischargeStuck = c.current_status === "admitted" && !!c.date_of_discharge;
  const nameCellClass = dischargeStuck ? "bg-[#e3c9a3] border-[#b08d57]" : identityCellClass(c.current_status, c.updated_in_seha, c.updated_in_seha_status, false);
  const rowBg = dischargeStuck ? "bg-[#e3c9a3]" : sehaRowClass(c.current_status, c.updated_in_seha, c.updated_in_seha_status);
  // A case recorded under a doctor outside the fixed list (e.g. a retired
  // one — see RETIRED_SSI_DOCTORS) keeps its own value as a selectable
  // option instead of silently losing/blanking it.
  const doctorOptions = c.treating_doctor && !SSI_DOCTOR_OPTIONS.includes(c.treating_doctor) ? [...SSI_DOCTOR_OPTIONS, c.treating_doctor] : SSI_DOCTOR_OPTIONS;

  return (
    <tr className={`border-t border-slate-100 hover:bg-slate-50 ${rowBg}`}>
      <td className={`sticky-pencil-col px-1.5 py-0.5 text-center ${rowBg || "bg-white"}`}>
        <EditLockToggle editing={editing} saving={saving} onToggle={toggleEditing} />
      </td>
      <td className={`px-1.5 py-0.5 text-center ${rowBg || "bg-white"}`}>
        <input
          type="checkbox"
          disabled={!editing || !isAdmin}
          checked={!!c.updated_in_seha}
          onChange={(e) => onUpdatedInSehaToggle(e.target.checked)}
          title={sehaSyncState(c.current_status, c.updated_in_seha, c.updated_in_seha_status) === "stale" ? t("Updated in Seha before — status has changed since, needs a fresh update") : undefined}
        />
      </td>

      <td className="whitespace-nowrap px-1.5 py-0.5 text-center text-slate-500">{formatMonthLabel(c.date_of_procedure) || "—"}</td>
      <td className={`sticky-name-col-after-pencil px-1.5 py-0.5 ${nameCellClass || rowBg || "bg-white"}`}><GridText value={c.patient_name} onChange={(e) => onFieldChange({ patient_name: e.target.value })} onBlur={onFieldBlurSave} disabled={drDisabled} className={`min-w-[8rem] ${nameCellClass}`} /></td>
      <td className={`px-1.5 py-0.5 ${nameCellClass}`}><GridText value={c.mrn} onChange={(e) => onFieldChange({ mrn: e.target.value })} onBlur={onFieldBlurSave} disabled={drDisabled} className={`min-w-[5rem] ${nameCellClass}`} /></td>
      <IcOnlyCells isAdmin={isAdmin} record={c} onFieldChange={onFieldChange} onFieldBlurSave={onFieldBlurSave} onDobCommit={onDobCommit} editing={editing} />
      <td className="px-1.5 py-0.5">
        <select className="input-cell w-full min-w-[5.5rem]" disabled={drDisabled} value={c.unit} onChange={(e) => onFieldChange({ unit: e.target.value })} onBlur={onFieldBlurSave}>
          <option value="">—</option>
          {units.map((u) => (
            <option key={u} value={u}>{u}</option>
          ))}
        </select>
      </td>
      <td className="px-1.5 py-0.5"><GridText value={c.age} onChange={(e) => onFieldChange({ age: e.target.value })} onBlur={onFieldBlurSave} disabled={drDisabled} className="min-w-[3.5rem]" /></td>
      <td className="px-1.5 py-0.5">
        <select className="input-cell w-full" disabled={drDisabled} value={c.gender} onChange={(e) => onFieldChange({ gender: e.target.value })} onBlur={onFieldBlurSave}>
          <option value="">—</option>
          <option value="M">M</option>
          <option value="F">F</option>
        </select>
      </td>
      <td className="px-1.5 py-0.5"><GridText value={c.admission_diagnosis} onChange={(e) => onFieldChange({ admission_diagnosis: e.target.value })} onBlur={onFieldBlurSave} disabled={drDisabled} className="min-w-[8rem]" /></td>
      <td className="px-1.5 py-0.5">
        <select className="input-cell w-full min-w-[6.5rem]" disabled={drDisabled} value={c.treating_doctor || ""} onChange={(e) => onFieldChange({ treating_doctor: e.target.value })} onBlur={onFieldBlurSave}>
          <option value="">—</option>
          {doctorOptions.map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>
      </td>
      <td className="px-1.5 py-0.5"><GridText value={c.surgical_procedure_type} onChange={(e) => onFieldChange({ surgical_procedure_type: e.target.value })} onBlur={onFieldBlurSave} disabled={drDisabled} className="min-w-[7rem]" /></td>
      <td className="px-1.5 py-0.5"><GridDate value={c.date_of_procedure} onChange={(e) => onFieldChange({ date_of_procedure: e.target.value })} onBlur={onFieldBlurSave} disabled={drDisabled} /></td>

      <td className="px-1.5 py-0.5 border-l-2 border-slate-800">
        <select className="input-cell w-full min-w-[5.5rem]" disabled={orDisabled} value={c.elective_emergency} onChange={(e) => onFieldChange({ elective_emergency: e.target.value })} onBlur={onFieldBlurSave}>
          <option value="elective">{t("Elective")}</option>
          <option value="emergency">{t("Emergency")}</option>
        </select>
      </td>
      <td className="px-1.5 py-0.5">
        <select className={`input-cell w-full ${riskClass(c.asa_score, ASA_SCORE_GOOD)}`} disabled={orDisabled} value={c.asa_score} onChange={(e) => onFieldChange({ asa_score: e.target.value })} onBlur={onFieldBlurSave}>
          <option value="">—</option>
          {ASA_SCORE_OPTIONS.map((o) => (
            <option key={o} value={o}>{o}</option>
          ))}
        </select>
      </td>
      <td className="px-1.5 py-0.5">
        <select className={`input-cell w-full min-w-[6.5rem] ${riskClass(c.wound_class, WOUND_CLASS_GOOD)}`} disabled={orDisabled} value={c.wound_class} onChange={(e) => onFieldChange({ wound_class: e.target.value })} onBlur={onFieldBlurSave}>
          <option value="">—</option>
          {WOUND_CLASS_OPTIONS.map((o) => (
            <option key={o} value={o}>{o}</option>
          ))}
        </select>
      </td>
      <td className="px-1.5 py-0.5">
        <select className="input-cell w-full min-w-[8rem]" disabled={orDisabled} value={c.duration_of_surgery} onChange={(e) => onFieldChange({ duration_of_surgery: e.target.value })} onBlur={onFieldBlurSave}>
          <option value="">—</option>
          {DURATION_OF_SURGERY_OPTIONS.map((o) => (
            <option key={o} value={o}>{o}</option>
          ))}
        </select>
      </td>

      <td className="px-1.5 py-0.5">
        <select className="input-cell w-full" disabled={!editing} value={c.patos ? "Yes" : "No"} onChange={(e) => onPatosToggle(e.target.value === "Yes")}>
          <option value="No">{t("No")}</option>
          <option value="Yes">{t("Yes")}</option>
        </select>
      </td>
      <td className="px-1.5 py-0.5">
        <select className="input-cell w-full" disabled={!editing} value={c.follow_up_duration} onChange={(e) => onFieldChange({ follow_up_duration: Number(e.target.value) })} onBlur={onFieldBlurSave}>
          <option value={30}>{t("30 days")}</option>
          <option value={90}>{t("90 days")}</option>
        </select>
      </td>

      {followUpVisible && c.follow_ups.map((f, i) => (
        <FollowUpCells key={i} followUp={f} divider={i === 0} onChange={(patch) => onFollowUpFieldChange(i, patch)} onBlur={onFieldBlurSave} editing={editing && followUpEditable} />
      ))}

      {c.specimens.map((s, i) => (
        <SpecimenCells
          key={i}
          specimen={s}
          hasDateResult={false}
          divider={i === 0}
          onChange={(patch) => onSpecimenFieldChange(i, patch)}
          onBlur={onFieldBlurSave}
          onMdroToggle={(checked) => onSpecimenMdroToggle(i, checked)}
          editing={editing}
        />
      ))}

      <td className="px-1.5 py-0.5"><GridText value={c.other_specimens} onChange={(e) => onFieldChange({ other_specimens: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} /></td>
      <td className="px-1.5 py-0.5 text-center">
        <input type="checkbox" disabled={!editing} checked={!!c.ssi_detected} onChange={(e) => onSsiDetectedToggle(e.target.checked)} />
      </td>
      <td className="px-1.5 py-0.5"><GridText value={c.type_of_ssi} onChange={(e) => onFieldChange({ type_of_ssi: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing || !c.ssi_detected} className="min-w-[6.5rem]" /></td>

      <td className="px-1.5 py-0.5 border-l-2 border-slate-800">
        <select className="input-cell w-full" disabled={drFwFieldsDisabled} value={c.current_status} onChange={(e) => onFieldChange({ current_status: e.target.value })}>
          {STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>{t(statusLabel(s))}</option>
          ))}
        </select>
      </td>
      <td className="px-1.5 py-0.5"><GridDate value={c.date_of_discharge} onChange={(e) => onFieldChange({ date_of_discharge: e.target.value })} onBlur={onFieldBlurSave} disabled={drFwFieldsDisabled} /></td>
      <td className="px-1.5 py-0.5">
        <StageActionCell open={true} done={drFwDone} canEdit={canEditSsi("DR_FW")} canReopen={isAdmin} completedBy={c.dr_fw_completed_by} onMarkComplete={() => onMarkComplete("dr_fw")} onReopen={() => onReopen("dr_fw")} />
      </td>

      <td className="px-1.5 py-0.5"><GridText value={c.comments} onChange={(e) => onFieldChange({ comments: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className="min-w-[7rem]" /></td>
      <td className="px-1.5 py-0.5">
        <div className="flex items-center">
          <LabReportsChip reports={c.lab_reports} />
          <PrintRecordButton title="SSI Surveillance — patient record" record={c} />
          <button onClick={onRemove} className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600">
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </td>
    </tr>
  );
}

function PurulentSignCell({ followUp, onChange, onBlur, editing = true }) {
  // A new positive remains an unsaved draft until the adjacent depth is selected.
  const { t } = useLanguage();
  return <td className="px-1.5 py-0.5"><SignSelect ariaLabel={t("Purulent discharge")} value={followUp.purulent_discharge} onChange={(e) => onChange(purulentPatch(followUp, e.target.value))}
    onBlur={() => { if (!isPurulentYes(followUp.purulent_discharge) || isWoundDepth(followUp.purulent_wound_depth)) onBlur?.(); }} disabled={!editing} /></td>;
}
function PurulentDepthCell({ followUp, onChange, onBlur, editing = true }) {
  const { t } = useLanguage();
  const positive = isPurulentYes(followUp.purulent_discharge);
  const depth = isWoundDepth(followUp.purulent_wound_depth) ? followUp.purulent_wound_depth : "";
  return <td className="min-w-[13rem] px-1.5 py-0.5">
    {positive ? <>
      <select aria-label={t("Purulent wound depth")} required value={depth}
        className={`input-cell w-full ${!depth ? "border-red-400 bg-red-50" : depth === "unknown" ? "border-amber-400 bg-amber-50" : ""}`}
        disabled={!editing} onChange={(e) => {
          if (!isWoundDepth(e.target.value)) return;
          onChange({ purulent_wound_depth: e.target.value });
          // Dirty fields are updated synchronously; save even if focus does not leave.
          onBlur?.();
        }}>
        <option value="" disabled>{t("Select wound depth (required)")}</option>
        {Object.entries(DEPTHS).map(([value,label]) => <option key={value} value={value}>{t(label)}</option>)}
      </select>
      {depthNeedsReview(followUp) && <span className="block text-[10px] font-semibold text-amber-800">{t("Clinical review required")}{!depth ? " · " + t("Select wound depth (required)") : ""}</span>}
    </> : <span className="text-xs text-slate-400">—</span>}
  </td>;
}

function FollowUpCells({ followUp, onChange, onBlur, divider, editing = true }) {
  const { t } = useLanguage();
  return (
    <>
      <td className={`px-1.5 py-0.5 ${divider ? "border-l-2 border-slate-800" : ""}`}><GridText value={followUp.type} onChange={(e) => onChange({ type: e.target.value })} onBlur={onBlur} disabled={!editing} placeholder={t("OPD/ER/Phone/Virtual")} className="min-w-[6.5rem]" /></td>
      <td className="px-1.5 py-0.5"><GridDate value={followUp.date} onChange={(e) => onChange({ date: e.target.value })} onBlur={onBlur} disabled={!editing} /></td>
      {SIGN_FIELDS.flatMap((f) => f === "purulent_discharge"
        ? [<PurulentSignCell key={f} followUp={followUp} onChange={onChange} onBlur={onBlur} editing={editing} />,
           <PurulentDepthCell key="depth" followUp={followUp} onChange={onChange} onBlur={onBlur} editing={editing} />]
        : [<td key={f} className="px-1.5 py-0.5">
          <SignSelect value={followUp[f]} onChange={(e) => onChange({ [f]: e.target.value })} onBlur={onBlur} disabled={!editing} />
        </td>])}
      <td className="px-1.5 py-0.5">
        <SwabSelect value={followUp.surgical_site_swab_sent} onChange={(e) => onChange({ surgical_site_swab_sent: e.target.value })} onBlur={onBlur} disabled={!editing} />
      </td>
      <td className="px-1.5 py-0.5"><GridText value={followUp.wound_status} onChange={(e) => onChange({ wound_status: e.target.value })} onBlur={onBlur} disabled={!editing} className="min-w-[5.5rem]" /></td>
    </>
  );
}

function ObSurveillanceTab({ cases, loading, session, isAdmin, onAddCase, onUpdateField, onSave, onRemove, onMarkComplete, onReopen, onUpdateSpecimen }) {
  const { t } = useLanguage();
  return (
    <div className="flex flex-col gap-4">
      <p className="text-xs text-slate-500">
        {t('A fixed 3-stage pipeline — OR → Delivery → Female Ward. Each stage\'s dedicated account (Settings → User Accounts, department = "OR" / "Delivery" / "Female Ward", or an OB/Delivery scope with specific stages granted) fills in only its own section, which opens once the previous stage is marked complete.')}
      </p>
      <div>
        <button onClick={onAddCase} className="flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-700">
          <UserPlus className="h-3.5 w-3.5" />
          {t("Add Patient")}
        </button>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-sm hai-grid">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr>
              <th rowSpan={2} className="sticky-pencil-col border-b border-slate-200 px-1.5 py-1"></th>
              <th rowSpan={2} className="whitespace-nowrap border-b border-slate-200 px-1.5 py-1 font-medium align-bottom">{t("Updated in Seha")}</th>
              {["Patient Name", "MRN/ID"].map((h) => (
                <th key={h} rowSpan={2} className={`whitespace-nowrap border-b border-slate-200 px-1.5 py-1 font-medium align-bottom ${h === "Patient Name" ? "sticky-name-col-after-pencil" : ""}`}>{t(h)}</th>
              ))}
              {isAdmin && IC_ONLY_HEADERS.map((h) => (
                <th key={h} rowSpan={2} className="whitespace-nowrap border-b border-slate-200 bg-slate-100 px-1.5 py-1 font-medium align-bottom">{t(h)}</th>
              ))}
              {["Age", "Admission Diagnosis"].map((h) => (
                <th key={h} rowSpan={2} className="whitespace-nowrap border-b border-slate-200 px-1.5 py-1 font-medium align-bottom">{t(h)}</th>
              ))}
              <th colSpan={7} className="border-b border-slate-200 px-1.5 py-0.5 text-center font-medium">OR</th>
              <th colSpan={4} className="border-b border-l-2 border-slate-800 px-1.5 py-0.5 text-center font-medium">{t("Delivery")}</th>
              <th colSpan={11} className="border-b border-l-2 border-slate-800 px-1.5 py-0.5 text-center font-medium">{t("Female Ward")}</th>
              {["Current Status", "Comments"].map((h) => (
                <th key={h} rowSpan={2} className="whitespace-nowrap border-b border-slate-200 px-1.5 py-1 font-medium align-bottom">{t(h)}</th>
              ))}
              <th rowSpan={2}></th>
            </tr>
            <tr>
              {["Date of Procedure", "Surgical Procedure Type", "ASA Score", "Wound Class", "Duration of Surgery", "OR Notes", "Status"].map((h) => (
                <th key={`or-${h}`} className="whitespace-nowrap px-1.5 py-0.5 font-medium">{t(h)}</th>
              ))}
              {["Date", "Signs & Symptoms", "Notes", "Status"].map((h, i) => (
                <th key={`dl-${h}`} className={`whitespace-nowrap px-1.5 py-0.5 font-medium ${i === 0 ? "border-l-2 border-slate-800" : ""}`}>{t(h)}</th>
              ))}
              {["Date", "Signs & Symptoms", "Wound Status", "Notes", "Specimen Type", "Specimen Date Collected", "Organism", "MDRO", "SSI Detected", "Type of SSI", "Status"].map((h, i) => (
                <th key={`fw-${h}`} className={`whitespace-nowrap px-1.5 py-0.5 font-medium ${i === 0 ? "border-l-2 border-slate-800" : ""}`}>{t(h)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cases.map((c) => (
              <ObRow
                key={c.id}
                c={c}
                session={session}
                isAdmin={isAdmin}
                onFieldChange={(patch) => onUpdateField(c.id, patch)}
                onFieldBlurSave={() => {}}
                onSaveRow={() => onSave(c)}
                onMarkComplete={(prefix) => onMarkComplete(c, prefix)}
                onReopen={(prefix) => onReopen(c, prefix)}
                onSpecimenFieldChange={(patch) => onUpdateSpecimen(c, 0, patch)}
                onSpecimenMdroToggle={(checked) => onUpdateSpecimen(c, 0, { mdro: checked })}
                onSsiDetectedToggle={(checked) => {
                  onUpdateField(c.id, { ssi_detected: checked });
                }}
                onUpdatedInSehaToggle={(checked) => {
                  const patch = { updated_in_seha: checked, updated_in_seha_status: checked ? c.current_status : null };
                  onUpdateField(c.id, patch);
                }}
                onDobCommit={(patch) => onUpdateField(c.id, patch)}
                onRemove={() => onRemove(c)}
              />
            ))}
          </tbody>
        </table>
        {!loading && cases.length === 0 && <p className="p-6 text-center text-sm text-slate-400">{t("No patients in this list.")}</p>}
      </div>
    </div>
  );
}

function StageActionCell({ open, done, canEdit, canReopen, completedBy, onMarkComplete, onReopen }) {
  const { t } = useLanguage();
  if (!open) return <span className="whitespace-nowrap text-xs text-slate-400">{t("Locked")}</span>;
  if (done) {
    return (
      <div className="flex flex-col gap-0.5 whitespace-nowrap text-xs text-slate-500">
        <span className="font-medium text-emerald-700">{t("Done")} — {completedBy || "—"}</span>
        {canReopen && (
          <button onClick={onReopen} className="w-fit text-teal-600 hover:underline">
            {t("Reopen")}
          </button>
        )}
      </div>
    );
  }
  if (canEdit) {
    return (
      <button onClick={onMarkComplete} className="whitespace-nowrap rounded-lg bg-teal-600 px-1.5 py-0.5 text-xs font-medium text-white hover:bg-teal-700">
        {t("Mark complete")}
      </button>
    );
  }
  return <span className="whitespace-nowrap text-xs font-medium text-amber-600">{t("Open")}</span>;
}

function ObRow({ c, session, isAdmin, onFieldChange, onFieldBlurSave, onSaveRow, onMarkComplete, onReopen, onSpecimenFieldChange, onSpecimenMdroToggle, onSsiDetectedToggle, onUpdatedInSehaToggle, onDobCommit, onRemove }) {
  const { t } = useLanguage();
  // A blank row (just added) opens ready to type. Nothing in the row is
  // saved until the ✓ is pressed — then the whole row is saved at once,
  // and it only locks again if that save went through.
  const [editing, setEditing] = useState(() => !c.patient_name);
  const [saving, setSaving] = useState(false);
  async function toggleEditing() {
    if (!editing) return setEditing(true);
    if (saving) return;
    setSaving(true);
    const ok = await onSaveRow();
    setSaving(false);
    if (ok !== false) setEditing(false);
  }
  const orDone = !!c.or_completed_at;
  const deliveryDone = !!c.delivery_completed_at;
  const fwDone = !!c.fw_completed_at;
  const deliveryOpen = orDone;
  const fwOpen = deliveryDone;

  function canEdit(dept) {
    return isAdmin || session?.department === dept || (session?.obStages ?? []).includes(dept);
  }

  const orDisabled = !editing || orDone || !canEdit("OR");
  const deliveryDisabled = !editing || !deliveryOpen || deliveryDone || !canEdit("Delivery");
  const fwDisabled = !editing || !fwOpen || fwDone || !canEdit("Female Ward");
  const specimen = c.specimens?.[0] ?? emptyObSpecimen;
  const nameCellClass = identityCellClass(c.current_status, c.updated_in_seha, c.updated_in_seha_status, false);
  const rowBg = sehaRowClass(c.current_status, c.updated_in_seha, c.updated_in_seha_status);

  return (
    <tr className={`border-t border-slate-100 hover:bg-slate-50 ${rowBg}`}>
      <td className={`sticky-pencil-col px-1.5 py-0.5 text-center ${rowBg || "bg-white"}`}>
        <EditLockToggle editing={editing} saving={saving} onToggle={toggleEditing} />
      </td>
      <td className={`px-1.5 py-0.5 text-center ${rowBg || "bg-white"}`}>
        <input
          type="checkbox"
          disabled={!editing || !isAdmin}
          checked={!!c.updated_in_seha}
          onChange={(e) => onUpdatedInSehaToggle(e.target.checked)}
          title={sehaSyncState(c.current_status, c.updated_in_seha, c.updated_in_seha_status) === "stale" ? t("Updated in Seha before — status has changed since, needs a fresh update") : undefined}
        />
      </td>
      <td className={`sticky-name-col-after-pencil px-1.5 py-0.5 ${nameCellClass || rowBg || "bg-white"}`}><GridText value={c.patient_name} onChange={(e) => onFieldChange({ patient_name: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className={`min-w-[8rem] ${nameCellClass}`} /></td>
      <td className={`px-1.5 py-0.5 ${nameCellClass}`}><GridText value={c.mrn} onChange={(e) => onFieldChange({ mrn: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className={`min-w-[5rem] ${nameCellClass}`} /></td>
      <IcOnlyCells isAdmin={isAdmin} record={c} onFieldChange={onFieldChange} onFieldBlurSave={onFieldBlurSave} onDobCommit={onDobCommit} editing={editing} />
      <td className="px-1.5 py-0.5"><GridText value={c.age} onChange={(e) => onFieldChange({ age: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className="min-w-[3.5rem]" /></td>
      <td className="px-1.5 py-0.5"><GridText value={c.admission_diagnosis} onChange={(e) => onFieldChange({ admission_diagnosis: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className="min-w-[8rem]" /></td>

      <td className="px-1.5 py-0.5"><GridDate value={c.date_of_procedure} onChange={(e) => onFieldChange({ date_of_procedure: e.target.value })} onBlur={onFieldBlurSave} disabled={orDisabled} /></td>
      <td className="px-1.5 py-0.5"><GridText value={c.surgical_procedure_type} onChange={(e) => onFieldChange({ surgical_procedure_type: e.target.value })} onBlur={onFieldBlurSave} disabled={orDisabled} className="min-w-[7rem]" /></td>
      <td className="px-1.5 py-0.5"><GridText value={c.asa_score} onChange={(e) => onFieldChange({ asa_score: e.target.value })} onBlur={onFieldBlurSave} disabled={orDisabled} className="min-w-[4.5rem]" /></td>
      <td className="px-1.5 py-0.5"><GridText value={c.wound_class} onChange={(e) => onFieldChange({ wound_class: e.target.value })} onBlur={onFieldBlurSave} disabled={orDisabled} className="min-w-[6.5rem]" /></td>
      <td className="px-1.5 py-0.5"><GridText value={c.duration_of_surgery} onChange={(e) => onFieldChange({ duration_of_surgery: e.target.value })} onBlur={onFieldBlurSave} disabled={orDisabled} className="min-w-[5rem]" /></td>
      <td className="px-1.5 py-0.5"><GridText value={c.or_notes} onChange={(e) => onFieldChange({ or_notes: e.target.value })} onBlur={onFieldBlurSave} disabled={orDisabled} className="min-w-[8rem]" /></td>
      <td className="px-1.5 py-0.5">
        <StageActionCell open={true} done={orDone} canEdit={editing && canEdit("OR")} canReopen={isAdmin} completedBy={c.or_completed_by} onMarkComplete={() => onMarkComplete("or")} onReopen={() => onReopen("or")} />
      </td>

      <td className="px-1.5 py-0.5 border-l-2 border-slate-800"><GridDate value={c.delivery_date} onChange={(e) => onFieldChange({ delivery_date: e.target.value })} onBlur={onFieldBlurSave} disabled={deliveryDisabled} /></td>
      <td className="px-1.5 py-0.5"><GridText value={c.delivery_signs_symptoms} onChange={(e) => onFieldChange({ delivery_signs_symptoms: e.target.value })} onBlur={onFieldBlurSave} disabled={deliveryDisabled} className="min-w-[7rem]" /></td>
      <td className="px-1.5 py-0.5"><GridText value={c.delivery_notes} onChange={(e) => onFieldChange({ delivery_notes: e.target.value })} onBlur={onFieldBlurSave} disabled={deliveryDisabled} className="min-w-[8rem]" /></td>
      <td className="px-1.5 py-0.5">
        <StageActionCell open={deliveryOpen} done={deliveryDone} canEdit={editing && canEdit("Delivery")} canReopen={isAdmin} completedBy={c.delivery_completed_by} onMarkComplete={() => onMarkComplete("delivery")} onReopen={() => onReopen("delivery")} />
      </td>

      <td className="px-1.5 py-0.5 border-l-2 border-slate-800"><GridDate value={c.fw_date} onChange={(e) => onFieldChange({ fw_date: e.target.value })} onBlur={onFieldBlurSave} disabled={fwDisabled} /></td>
      <td className="px-1.5 py-0.5"><GridText value={c.fw_signs_symptoms} onChange={(e) => onFieldChange({ fw_signs_symptoms: e.target.value })} onBlur={onFieldBlurSave} disabled={fwDisabled} className="min-w-[7rem]" /></td>
      <td className="px-1.5 py-0.5"><GridText value={c.fw_wound_status} onChange={(e) => onFieldChange({ fw_wound_status: e.target.value })} onBlur={onFieldBlurSave} disabled={fwDisabled} className="min-w-[6.5rem]" /></td>
      <td className="px-1.5 py-0.5"><GridText value={c.fw_notes} onChange={(e) => onFieldChange({ fw_notes: e.target.value })} onBlur={onFieldBlurSave} disabled={fwDisabled} className="min-w-[8rem]" /></td>
      <td className="px-1.5 py-0.5"><GridText value={specimen.type} onChange={(e) => onSpecimenFieldChange({ type: e.target.value })} onBlur={onFieldBlurSave} disabled={fwDisabled} className="min-w-[5.5rem]" /></td>
      <td className="px-1.5 py-0.5"><GridDate value={specimen.date_collected} onChange={(e) => onSpecimenFieldChange({ date_collected: e.target.value })} onBlur={onFieldBlurSave} disabled={fwDisabled} /></td>
      <td className="px-1.5 py-0.5"><GridText value={specimen.organism} onChange={(e) => onSpecimenFieldChange({ organism: e.target.value })} onBlur={onFieldBlurSave} disabled={fwDisabled} className="min-w-[5.5rem]" /></td>
      <td className="px-1.5 py-0.5 text-center"><input type="checkbox" disabled={fwDisabled} checked={!!specimen.mdro} onChange={(e) => onSpecimenMdroToggle(e.target.checked)} /></td>
      <td className="px-1.5 py-0.5 text-center"><input type="checkbox" disabled={fwDisabled} checked={!!c.ssi_detected} onChange={(e) => onSsiDetectedToggle(e.target.checked)} /></td>
      <td className="px-1.5 py-0.5"><GridText value={c.type_of_ssi} onChange={(e) => onFieldChange({ type_of_ssi: e.target.value })} onBlur={onFieldBlurSave} disabled={fwDisabled || !c.ssi_detected} className="min-w-[6.5rem]" /></td>
      <td className="px-1.5 py-0.5">
        <StageActionCell open={fwOpen} done={fwDone} canEdit={editing && canEdit("Female Ward")} canReopen={isAdmin} completedBy={c.fw_completed_by} onMarkComplete={() => onMarkComplete("fw")} onReopen={() => onReopen("fw")} />
      </td>

      <td className="px-1.5 py-0.5">
        <select className="input-cell w-full" disabled={!editing} value={c.current_status} onChange={(e) => onFieldChange({ current_status: e.target.value })}>
          {STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>{t(statusLabel(s))}</option>
          ))}
        </select>
      </td>
      <td className="px-1.5 py-0.5"><GridText value={c.comments} onChange={(e) => onFieldChange({ comments: e.target.value })} onBlur={onFieldBlurSave} disabled={!editing} className="min-w-[8rem]" /></td>
      <td className="px-1.5 py-0.5">
        <div className="flex items-center">
          <PrintRecordButton title="OB/GYN Surveillance — patient record" record={c} />
          {isAdmin && (
            <button onClick={onRemove} className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600">
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}

function Field({ label, children }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium text-slate-600">{label}</span>
      {children}
    </label>
  );
}

// WhatsApp button with the follow-up message in the patient's language,
// signed with the name of the IC user who sends it.
function PatientWhatsApp({ record }) {
  const { session } = useAuth();
  const href = whatsappLink(record.mobile, followUpMessage(record, session?.displayName || session?.username));
  return (
    <a href={href} target="_blank" rel="noreferrer" title="WhatsApp" className="shrink-0 rounded-md bg-emerald-600 p-1 text-white hover:bg-emerald-700">
      <MessageCircle className="h-3.5 w-3.5" />
    </a>
  );
}
