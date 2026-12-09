import { useEffect, useRef, useState } from "react";
import { Document, Page } from "./ssiPdfRenderer.jsx";
import { canPlace, checkPoints, rectangle, validPlacement } from "./ssiIpcPrintLayout.js";
import { useLanguage } from "../../lib/i18n.jsx";

const VALUE_LABELS = { yes: "Yes", no: "No", na: "N/A", not_documented: "Not documented" };
const MAX_BYTES = 25 * 1024 * 1024;
const MAX_PAGES = 50;

export default function SsiIpcPrint({ scanUrl, answers, onClose }) {
  const { t } = useLanguage();
  const [input, setInput] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [pageNo, setPageNo] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [viewport, setViewport] = useState(null);
  const [corner, setCorner] = useState(null);
  const [bounds, setBounds] = useState(null);
  const [marks, setMarks] = useState({});
  const [selected, setSelected] = useState(0);
  const [zoom, setZoom] = useState(100);
  const [warning, setWarning] = useState("");
  const [exporting, setExporting] = useState(false);
  const [output, setOutput] = useState(null);
  const mounted = useRef(false);
  const dialog = useRef(null);

  useEffect(() => {
    mounted.current = true;
    dialog.current?.showModal();
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const response = await fetch(scanUrl, { cache: "no-store", credentials: "same-origin", signal: controller.signal });
        if (!response.ok || Number(response.headers.get("content-length")) > MAX_BYTES) throw Error();
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (bytes.length > MAX_BYTES || !new TextDecoder().decode(bytes.subarray(0, 1024)).includes("%PDF-")) throw Error();
        if (!controller.signal.aborted) setInput(bytes);
      } catch {
        if (!controller.signal.aborted) setLoadError(true);
      }
    })();
    return () => controller.abort();
  }, [scanUrl]);

  useEffect(() => () => { if (output) URL.revokeObjectURL(output); }, [output]);

  function resetPlacement() {
    setCorner(null);
    setBounds(null);
    setMarks({});
    setSelected(0);
    setWarning("");
    setOutput(null);
  }

  function choosePage(event) {
    resetPlacement();
    setViewport(null);
    setPageNo(Number(event.target.value));
  }

  function tap(event) {
    if (!viewport || exporting) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const p = { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height };
    if (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) return;
    setOutput(null);
    setWarning("");
    if (!bounds) {
      if (!corner) return setCorner(p);
      const area = rectangle(corner, p);
      if (area.right - area.left < 0.05 || area.bottom - area.top < 0.03) {
        setCorner(null);
        return setWarning("Select opposite corners around the IPC section.");
      }
      setBounds(area);
      return;
    }
    if (!canPlace(p, bounds, viewport.width, viewport.height)) return setWarning("Place the mark inside the selected IPC section.");
    const key = answers[selected].key;
    const next = { ...marks, [key]: p };
    setMarks(next);
    const remaining = answers.findIndex((item) => !next[item.key]);
    if (remaining !== -1) setSelected(remaining);
  }

  async function makePdf() {
    if (!ready || exporting) return;
    setExporting(true);
    setWarning("");
    try {
      const { composeIpcPdf } = await import("./ssiIpcPrintExport.js");
      const result = await composeIpcPdf(input, pageNo, viewport, answers, marks, bounds);
      if (mounted.current) setOutput(URL.createObjectURL(new Blob([result], { type: "application/pdf" })));
    } catch {
      if (mounted.current) setWarning("Could not prepare a PDF copy. The original was not changed.");
    } finally {
      if (mounted.current) setExporting(false);
    }
  }

  const ready = viewport && validPlacement(answers, marks, bounds, viewport.width, viewport.height);
  const title = "Print scan with IPC answers";
  return (
    <dialog ref={dialog} aria-label={t(title)} onCancel={(e) => { e.preventDefault(); onClose(); }}
      className="fixed inset-0 m-auto max-h-[94dvh] w-[96%] max-w-6xl overflow-hidden rounded-xl p-0 text-slate-800 shadow-xl backdrop:bg-black/50">
      <div className="flex max-h-[94dvh] flex-col">
        <header className="flex items-center justify-between border-b px-4 py-3">
          <h3 className="font-semibold">{t(title)}</h3>
          <button type="button" autoFocus onClick={onClose} className="rounded border px-3 py-1 text-sm">{t("Close")}</button>
        </header>
        {loadError ? <p role="alert" className="p-4 text-sm text-red-700">{t("Could not open the scan. Use a PDF up to 25 MB and 50 pages.")}</p> : !input ?
          <p role="status" className="p-4 text-sm">{t("Loading scan…")}</p> : (
          <>
            <div className="grid shrink-0 gap-2 border-b px-3 py-2 text-xs">
              <p>{t(!bounds
                ? (corner ? "Tap the opposite corner of the IPC section." : "Tap two opposite corners around the IPC section only.")
                : "Choose a saved answer and tap the matching box on the scan. Check the preview before printing.")}</p>
              <div className="flex flex-wrap items-center gap-2">
                <label>{t("Page")}{" "}
                  <select disabled={exporting} value={pageNo} onChange={choosePage} className="rounded border p-1">
                    {Array.from({ length: Math.max(pageCount, 1) }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
                  </select>
                </label>
                <label>{t("Zoom")}{" "}
                  <select className="rounded border p-1" value={zoom} onChange={(e) => setZoom(Number(e.target.value))}>
                    {[75, 100, 125, 150, 200].map((v) => <option key={v} value={v}>{v}%</option>)}
                  </select>
                </label>
                <button type="button" disabled={exporting} onClick={resetPlacement} className="rounded border px-2 py-1">{t("Reset placement")}</button>
              </div>
              {bounds && <label className="grid gap-1 font-medium">{t("Answer to place")}
                <select className="min-w-0 rounded border p-1" disabled={exporting} value={selected} onChange={(e) => setSelected(Number(e.target.value))}>
                  {answers.map((item, i) => <option key={item.key} value={i}>
                    {marks[item.key] ? "✓ " : ""}{t(item.label)}: {t(VALUE_LABELS[item.value])}
                  </option>)}
                </select>
              </label>}
              <p>{t("If a box is already marked on the original, check it before exporting. Original scan stays unchanged.")}</p>
              {warning && <p role="alert" className="text-red-700">{t(warning)}</p>}
            </div>
            <div className="min-h-0 flex-1 overflow-auto bg-slate-100 p-2" dir="ltr">
              <Document bytes={input} maxPages={MAX_PAGES} onError={setLoadError} onPageCount={setPageCount}>
                {(pdf) => <Page key={pageNo} pdf={pdf} pageNo={pageNo} zoom={zoom} onViewport={setViewport} onError={setLoadError}>
                  {viewport && <svg data-testid="ssi-ipc-marking-surface" aria-label={t("IPC scan preview")} onClick={tap}
                    viewBox={"0 0 " + viewport.width + " " + viewport.height}
                    className="absolute inset-0 h-full w-full cursor-crosshair">
                    {bounds && <rect x={bounds.left * viewport.width} y={bounds.top * viewport.height}
                      width={(bounds.right - bounds.left) * viewport.width} height={(bounds.bottom - bounds.top) * viewport.height}
                      fill="none" stroke="#0f766e" strokeDasharray="4 3" />}
                    {!bounds && corner && <circle cx={corner.x * viewport.width} cy={corner.y * viewport.height}
                      r="3" fill="#0f766e" />}
                    {Object.entries(marks).map(([key, p]) => <polyline key={key}
                      points={checkPoints(p, viewport.width, viewport.height).map((q) => q.join(",")).join(" ")}
                      fill="none" stroke="#0540ad" strokeWidth="1.15" />)}
                  </svg>}
                </Page>}
              </Document>
            </div>
            <footer className="flex flex-wrap items-center gap-2 border-t px-3 py-2 text-xs">
              <span aria-live="polite">{Object.keys(marks).length}/{answers.length} {t("answers placed")}</span>
              <button type="button" disabled={!ready || exporting} onClick={makePdf} className="rounded bg-teal-700 px-3 py-1.5 font-semibold text-white disabled:opacity-40">
                {t(exporting ? "Preparing PDF…" : "Prepare PDF copy")}
              </button>
              {output && <>
                <a target="_blank" rel="noopener noreferrer" href={output} className="rounded border px-3 py-1.5">{t("Open PDF to print")}</a>
                <a download="SSI-IPC-print-copy.pdf" href={output} className="rounded border px-3 py-1.5">{t("Download PDF copy")}</a>
              </>}
            </footer>
          </>
        )}
      </div>
    </dialog>
  );
}
