import { useEffect, useRef, useState } from "react";
import { Paperclip, Download, Eye, X } from "lucide-react";
import { supabase } from "../../lib/supabaseClient";
import { useLanguage } from "../../lib/i18n.jsx";

const MAX = 5 * 1024 * 1024;
const ALLOWED = ["image/png", "image/jpeg", "application/pdf"];

// No evidence metadata is requested until the Owner/IC opens this visit.
// Files are only opened via authenticated fetch; there is no public URL.
export default function FollowUpEvidence({ caseId, visit, mrn }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [list, setList] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const api = supabase.cf?.ssiFollowUpEvidence;
  const [previewUrl, setPreviewUrl] = useState(null);
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);
  function close() {
    setPreviewUrl(null);
    setOpen(false);
  }
  async function view(item) {
    if (busy || !/\.(?:jpg|png)$/i.test(item.id)) return;
    setBusy(true); setError(""); setPreviewUrl(null);
    try {
      // Fetch through the same visit-scoped authenticated API as downloads.
      // Only validated image formats render; PDFs remain download-only.
      const blob = await api.download(caseId, visit, item.id);
      if (!["image/jpeg", "image/png"].includes(blob.type)) throw new Error("Image format not supported");
      if (active.current) setPreviewUrl(URL.createObjectURL(blob));
    } catch (e) {
      if (active.current) setError(String(e.message || e));
    } finally {
      if (active.current) setBusy(false);
    }
  }
  async function refresh() {
    const r = await api.list(caseId, visit);
    if (r.error) throw new Error(r.error.message);
    setList(Array.isArray(r.data) ? r.data : []);
  }
  async function show() {
    setOpen(true); setList([]); setError(""); setBusy(true);
    try { await refresh(); } catch (e) { setError(String(e.message || e)); } finally { setBusy(false); }
  }
  async function upload(e) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f || busy) return;
    setError("");
    if (!ALLOWED.includes(f.type) || !f.size || f.size > MAX) {
      setError(t("Choose a PNG, JPEG or PDF up to 5 MB."));
      return;
    }
    setBusy(true);
    try {
      const r = await api.upload(caseId, visit, f);
      if (r.error || !r.data?.id) throw new Error(r.error?.message || "Upload failed");
      await refresh();
    } catch (e) { setError(String(e.message || e)); } finally { setBusy(false); }
  }
  async function download(item) {
    setBusy(true); setError("");
    try {
      const blob = await api.download(caseId, visit, item.id);
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = href; a.download = item.name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch (e) { setError(String(e.message || e)); } finally { setBusy(false); }
  }
  if (!api) return null;
  return (
    <>
      <button type="button" onClick={show} title={t("Follow-up attachments")} className="flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50">
        <Paperclip className="h-4 w-4" aria-hidden="true" /> {t("Attachments")}
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <section role="dialog" aria-modal="true" aria-label={t("Follow-up attachments")} className={`max-h-[90vh] w-full overflow-y-auto rounded-2xl bg-white p-4 shadow-xl ${previewUrl ? "max-w-3xl" : "max-w-lg"}`}>
            <div className="flex items-center gap-2">
              <h2 className="flex-1 font-semibold text-slate-800">{t("Follow-up attachments")} · {mrn} · {t("Follow Up")} {visit + 1}</h2>
              <button type="button" disabled={busy} onClick={close} aria-label={t("Close")} className="rounded-lg p-1 hover:bg-slate-100"><X className="h-5 w-5" /></button>
            </div>
            <p className="mt-2 text-xs text-slate-500">{t("Private evidence for this follow-up only. Do not include other patients' information.")}</p>
            <label className="mt-3 block text-sm font-medium text-slate-700">
              {t("Upload attachment")}
              <input type="file" accept="image/png,image/jpeg,application/pdf" disabled={busy} onChange={upload} className="mt-1 block w-full text-xs" />
            </label>
            <p className="mt-1 text-xs text-slate-500">PNG, JPEG, PDF · 5 MB</p>
            {error && <p role="alert" className="mt-2 rounded bg-red-50 p-2 text-xs text-red-700">{error}</p>}
            {busy && <p role="status" className="mt-2 text-xs text-slate-500">{t("Loading…")}</p>}
            {!busy && list.length === 0 && !error && <p className="mt-3 text-xs text-slate-500">{t("No attachments")}</p>}
            {previewUrl && (
              <div className="mt-3 rounded-lg border border-slate-200 p-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">{t("Image preview")}</span>
                  <button type="button" onClick={() => setPreviewUrl(null)} className="rounded border px-2 py-1 text-xs">{t("Close preview")}</button>
                </div>
                <img src={previewUrl} alt={t("Follow-up evidence image")} className="mx-auto mt-2 h-auto max-w-full object-contain" onError={() => { setPreviewUrl(null); setError(t("Could not display image")); }} />
              </div>
            )}
            <div className="mt-3 max-h-48 space-y-1 overflow-y-auto">
              {list.map(item => (
                <div key={item.id} className="flex items-center gap-2 rounded border border-slate-200 p-2 text-xs">
                  <div className="min-w-0 flex-1"><p className="break-words font-medium">{item.name}</p><p className="text-slate-500">{item.uploaded ? new Date(item.uploaded).toLocaleString() : ""} · {Math.ceil(item.size / 1024)} KB</p></div>
                  {/\.(?:jpg|png)$/i.test(item.id) && (
                    <button type="button" disabled={busy} onClick={() => view(item)} className="flex items-center gap-1 rounded border px-2 py-1 text-teal-700"><Eye className="h-4 w-4" aria-hidden="true" />{t("View")}</button>
                  )}
                  <button type="button" disabled={busy} onClick={() => download(item)} className="flex items-center gap-1 rounded border px-2 py-1 text-teal-700"><Download className="h-4 w-4" />{t("Download")}</button>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </>
  );
}
