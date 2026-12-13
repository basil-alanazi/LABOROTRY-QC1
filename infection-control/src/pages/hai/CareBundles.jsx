import { useEffect, useMemo, useState } from "react";
import { Check, Plus, Trash2 } from "lucide-react";
import { supabase } from "../../lib/supabaseClient";
import { useAuth } from "../../lib/auth.jsx";
import { useLanguage } from "../../lib/i18n.jsx";
import { fetchAllRows } from "../../lib/fetchAll";
import { fmtDate } from "../../lib/dates";
import { BUNDLE_TYPES, getBundleConfig } from "../../components/hai/careBundleConfigs";
import { SECTIONED_FORMS, getSectionedFormConfig } from "../../components/hai/sectionedFormConfigs";
import CareBundleFormModal from "../../components/hai/CareBundleFormModal";
import SectionedFormModal from "../../components/hai/SectionedFormModal";
import BundleCompliance from "./BundleCompliance.jsx";
import PrintRecordButton, { BundleExtra } from "../../components/PrintRecord.jsx";
import { useSeen } from "../../lib/seen.js";
import { planBundleSync } from "./bundleSync.js";
import { ssiIpcStatus } from "./bundleStats.js";
import { AUDIT_LABELS, bundleAudit } from "./bundleAudit.js";

// Device bundle forms are made from the ICU surveillance from this date on
// (November 2026 was back-filled once).
const SYNC_FROM = "2026-12-01";

const ALL_TYPES = [...BUNDLE_TYPES, ...SECTIONED_FORMS];

// Where a form stands, so finished ones look different in the list.
function formStatus(row, bundleType, config) {
  if (bundleType === "ssi_bundle" || bundleType === "ward_surgery") {
    const st = ssiIpcStatus(row);
    if (st === "yes") return "done";
    return st === "no" ? "no" : "partial";
  }
  if (!config?.dailyItems) return null;
  const rows = row.daily_rows ?? [];
  if (!rows.length) return "empty";
  let answered = 0;
  let anyNo = false;
  for (const d of rows) {
    const vals = config.dailyItems.map((it) => d.values?.[it.key]);
    if (vals.some((v) => v === "no")) anyNo = true;
    if (vals.every((v) => v === "yes" || v === "no" || v === "na")) answered++;
  }
  if (anyNo) return "no";
  if (answered === rows.length) return "done";
  return answered ? "partial" : "empty";
}
const STATUS_STYLE = {
  done: ["bg-emerald-50/70", "bg-emerald-100 text-emerald-800", "Done"],
  no: ["bg-red-50/60", "bg-red-100 text-red-700", "Has a No"],
  partial: ["", "bg-amber-100 text-amber-800", "In progress"],
  empty: ["", "bg-slate-100 text-slate-500", "Not started"],
};

export default function CareBundles() {
  const { session, isAdmin, isOwner, config: appConfig } = useAuth();
  const [audit, setAudit] = useState(null);
  const [synced, setSynced] = useState(false);
  const { t } = useLanguage();
  const [bundleType, setBundleType] = useState(ALL_TYPES[0].key);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [listMonth, setListMonth] = useState(new Date().toISOString().slice(0, 7)); // "" = all months
  const [editing, setEditing] = useState(null); // existing record, or {} for new
  const [message, setMessage] = useState(null);
  const [version, setVersion] = useState(0);

  const config = getBundleConfig(bundleType);
  const sectionedConfig = getSectionedFormConfig(bundleType);
  const isSectioned = !!sectionedConfig;
  const activeConfig = config ?? sectionedConfig;

  function flash(msg) {
    setMessage(msg);
    setTimeout(() => setMessage(null), 3000);
  }

  async function load() {
    setLoading(true);
    const { data } = await fetchAllRows((from, to) =>
      supabase.from("hai_care_bundle_forms").select("*").eq("bundle_type", bundleType).eq("deleted", false).order("created_at", { ascending: false }).range(from, to)
    );
    setRows(data ?? []);
    setLoading(false);
    setVersion((v) => v + 1);
  }

  // Bring the device bundle forms up to date with the ICU surveillance:
  // a form per patient device, one blank row per device day.
  useEffect(() => {
    if (!appConfig) return;
    let cancelled = false;
    (async () => {
      try {
        const all = (table) => fetchAllRows((from, to) => supabase.from(table).select("*").eq("deleted", false).range(from, to));
        const [icu, forms] = await Promise.all([all("hai_icu_surveillance"), all("hai_care_bundle_forms")]);
        if (cancelled || icu.error || forms.error) return;
        const types = { adult: appConfig.hai_icu_types_adult ?? [], ped: appConfig.hai_icu_types_pediatric ?? [] };
        const { inserts, updates } = planBundleSync(icu.data ?? [], forms.data ?? [], types, { from: SYNC_FROM });
        if (isOwner) setAudit(bundleAudit(forms.data ?? [], icu.data ?? []));
        for (const f of inserts) await supabase.from("hai_care_bundle_forms").insert(f);
        for (const u of updates) await supabase.from("hai_care_bundle_forms").update({ header: u.header, daily_rows: u.daily_rows }).eq("id", u.id);
      } catch {
        // the page still works with the forms it has
      }
      if (!cancelled) setSynced(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [appConfig]);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bundleType, synced]);

  // The month a form belongs to: SSI by date of surgery; device bundles by
  // the month of their daily rows (or when the form was made).
  const inMonth = (r, mk) => {
    if (!mk) return true;
    if (bundleType === "ssi_bundle" || bundleType === "ward_surgery") return String(r.header?.surgery_date || "").slice(0, 7) === mk;
    if (r.header?.month) return r.header.month === mk;
    const rows = r.daily_rows ?? [];
    if (rows.length) return rows.some((d) => String(d.date || "").slice(0, 7) === mk);
    return String(r.header?.surgery_date || r.created_at || "").slice(0, 7) === mk;
  };
  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = rows.filter((r) => inMonth(r, listMonth));
    if (q) list = list.filter((r) => (r.header?.patient_name || "").toLowerCase().includes(q) || (r.header?.file_no || "").toLowerCase().includes(q));
    // SSI bundle forms are listed by date of surgery, newest first.
    if (bundleType !== "ssi_bundle" && bundleType !== "ward_surgery") return list;
    return [...list].sort((a, b) => String(b.header?.surgery_date || "").localeCompare(String(a.header?.surgery_date || "")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, search, bundleType, listMonth]);

  async function handleSave(form) {
    try {
      if (editing?.id) {
        const { error } = await supabase
          .from("hai_care_bundle_forms")
          .update({ ...form, updated_by: session?.username, updated_at: new Date().toISOString() })
          .eq("id", editing.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("hai_care_bundle_forms").insert({ ...form, bundle_type: bundleType, created_by: session?.username, updated_by: session?.username });
        if (error) throw error;
      }
      setEditing(null);
      flash({ type: "success", text: "Saved" });
      load();
    } catch (err) {
      flash({ type: "error", text: "Could not save: " + err.message });
    }
  }

  async function handleDelete(row) {
    if (!confirm(`Delete this ${t(activeConfig.label)} for ${row.header?.patient_name || "—"}?`)) return;
    await supabase.from("hai_care_bundle_forms").update({ deleted: true, deleted_by: session?.username, deleted_at: new Date().toISOString() }).eq("id", row.id);
    load();
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-bold text-slate-800">{t("IPC Care Bundles")}</h1>
        <p className="text-sm text-slate-500">{t("Electronic versions of the hospital's device-insertion and daily-maintenance care bundle forms.")}</p>
      </div>

      {message && <p className={`rounded-lg px-3 py-2 text-sm ${message.type === "error" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>{message.text}</p>}

      {isOwner && audit && <OwnerAudit audit={audit} />}

      <BundleCompliance bundleType={bundleType} onPick={setBundleType} version={version} />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap rounded-lg border border-slate-200 p-0.5 text-xs">
          {ALL_TYPES.map((b) => (
            <button
              key={b.key}
              onClick={() => setBundleType(b.key)}
              className={`rounded-md px-3 py-1 font-medium ${bundleType === b.key ? "bg-teal-600 text-white" : "text-slate-500"}`}
            >
              {t(b.label)}
            </button>
          ))}
        </div>
        <button onClick={() => setEditing({})} className="flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-700">
          <Plus className="h-4 w-4" />
          {t("New Form")}
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input className="input w-full max-w-sm" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("Search patient name / file #")} />
        <label className="flex items-center gap-1.5 text-xs text-slate-600">
          {t("Month")}
          <input type="month" className="input w-40" value={listMonth} onChange={(e) => setListMonth(e.target.value)} />
        </label>
        {listMonth && (
          <button type="button" onClick={() => setListMonth("")} className="text-xs text-teal-700 underline">
            {t("Show all months")}
          </button>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-slate-50 text-xs text-slate-500">
              <th className="border-b border-slate-200 px-3 py-2 text-start font-medium">{t("Patient Name")}</th>
              <th className="border-b border-slate-200 px-3 py-2 text-start font-medium">{t("Patient File No")}</th>
              <th className="border-b border-slate-200 px-3 py-2 text-start font-medium">{t("Department")}</th>
              <th className="border-b border-slate-200 px-3 py-2 text-start font-medium">{bundleType === "ssi_bundle" || bundleType === "ward_surgery" ? t("Date of surgery") : t("Days recorded")}</th>
              <th className="border-b border-slate-200 px-3 py-2 text-start font-medium">{t("Status")}</th>
              <th className="border-b border-slate-200 px-3 py-2 w-20"></th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className="px-3 py-4 text-center text-slate-400">
                  {t("Loading...")}
                </td>
              </tr>
            ) : visibleRows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-4 text-center text-slate-400">
                  {t("No forms yet.")}
                </td>
              </tr>
            ) : (
              visibleRows.map((row) => {
                const st = STATUS_STYLE[formStatus(row, bundleType, config)];
                return (
                <tr key={row.id} className={`border-t border-slate-100 hover:bg-slate-50 ${st?.[0] ?? ""}`}>
                  <td className="cursor-pointer px-3 py-2" onClick={() => setEditing(row)}>
                    {row.header?.patient_name || "—"}
                  </td>
                  <td className="cursor-pointer px-3 py-2" onClick={() => setEditing(row)}>
                    {row.header?.file_no || "—"}
                  </td>
                  <td className="cursor-pointer px-3 py-2" onClick={() => setEditing(row)}>
                    {row.header?.department || "—"}
                  </td>
                  <td className="cursor-pointer px-3 py-2" onClick={() => setEditing(row)}>
                    {bundleType === "ssi_bundle" || bundleType === "ward_surgery" ? fmtDate(row.header?.surgery_date) || "—" : isSectioned ? "—" : (row.daily_rows ?? []).length}
                  </td>
                  <td className="cursor-pointer px-3 py-2" onClick={() => setEditing(row)}>
                    {st ? <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${st[1]}`}>{t(st[2])}</span> : "—"}
                  </td>
                  <td className="px-3 py-2 text-end">
                    <div className="flex items-center justify-end gap-1">
                      <PrintRecordButton title={`${t(activeConfig.label)} — ${row.header?.patient_name || ""}`} record={row} extra={<BundleExtra form={row} config={activeConfig} />} />
                      {isAdmin && (
                        <button onClick={() => handleDelete(row)} className="text-slate-300 hover:text-red-500">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {editing &&
        (isSectioned ? (
          <SectionedFormModal config={sectionedConfig} record={editing.id ? editing : null} onSave={handleSave} onCancel={() => setEditing(null)}
            canPrintSsi={isAdmin} />
        ) : (
          <CareBundleFormModal config={config} record={editing.id ? editing : null} onSave={handleSave} onCancel={() => setEditing(null)} />
        ))}
    </div>
  );
}

// Only the Owner sees this: checks that look filled without really checking.
const auditKey = (a) => `${a.form?.id || a.user}:${a.kind}:${a.detail}`;
function OwnerAudit({ audit }) {
  const { t } = useLanguage();
  const { session } = useAuth();
  const [open, setOpen] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [verified, markVerified] = useSeen(session?.username, "bundle_audit");
  const pending = audit.alerts.filter((a) => !verified.has(auditKey(a)));
  const shown = showDone ? audit.alerts : pending;
  const n = pending.length;
  return (
    <div className={`rounded-2xl border p-3 ${n ? "border-red-200 bg-red-50/60" : "border-slate-200 bg-white"}`}>
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-2 text-start">
        <span className="text-sm font-semibold text-slate-800">🔒 {t("Bundle checks to verify (Owner only)")}</span>
        <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${n ? "bg-red-600 text-white" : "bg-emerald-100 text-emerald-800"}`}>{n}</span>
        <span className="ms-auto text-xs text-slate-500">{open ? t("Hide") : t("Show")}</span>
      </button>
      {open && (
        <div className="mt-3 flex flex-col gap-3">
          <label className="flex w-fit items-center gap-1.5 text-[11px] text-slate-500">
            <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
            {t("Show verified too")} ({audit.alerts.length - n})
          </label>
          {shown.length === 0 ? (
            <p className="text-xs text-slate-500">{t("Nothing suspicious so far.")}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-white/70 text-slate-500">
                    {["Alert", "Account", "Patient", "Bundle", "Details", ""].map((h) => (
                      <th key={h} className="border border-slate-200 px-2 py-1 text-start font-semibold">{t(h)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((a, i) => (
                    <tr key={i} className={`bg-white ${verified.has(auditKey(a)) ? "opacity-60" : ""}`}>
                      <td className="border border-slate-200 px-2 py-1 font-semibold text-red-700">{t(AUDIT_LABELS[a.kind])}</td>
                      <td className="border border-slate-200 px-2 py-1">{a.user}</td>
                      <td className="border border-slate-200 px-2 py-1">{a.patient}{a.file ? ` (${a.file})` : ""}</td>
                      <td className="border border-slate-200 px-2 py-1">{t(a.type)}</td>
                      <td className="border border-slate-200 px-2 py-1 text-slate-600">{a.detail}</td>
                      <td className="border border-slate-200 px-2 py-1">
                        {verified.has(auditKey(a)) ? (
                          <span className="text-[11px] text-slate-400">{t("Verified")}</span>
                        ) : (
                          <button type="button" onClick={() => markVerified([auditKey(a)])} className="inline-flex items-center gap-1 rounded border border-slate-300 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50">
                            <Check className="h-3 w-3" />
                            {t("Verified")}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {audit.users.length > 0 && (
            <div>
              <h4 className="mb-1 text-xs font-semibold text-slate-600">{t("Checks per account")}</h4>
              <div className="flex flex-wrap gap-2">
                {audit.users.map((u) => (
                  <span key={u.user} className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]">
                    <b>{u.user}</b>: {u.checks} {t("checks")} · {u.pct}% {t("all-Yes")}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
