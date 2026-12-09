import { useEffect, useRef, useState } from "react";
import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export function Document({ bytes, maxPages, onError, onPageCount, children }) {
  const [pdf, setPdf] = useState(null);
  useEffect(() => {
    let active = true;
    const task = pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false });
    task.promise.then((doc) => {
      if (!active) return;
      if (doc.numPages < 1 || doc.numPages > maxPages) return onError(true);
      onPageCount(doc.numPages);
      setPdf(doc);
    }).catch(() => { if (active) onError(true); });
    return () => {
      active = false;
      void task.destroy().catch(() => {});
    };
  }, [bytes, maxPages, onError, onPageCount]);
  return pdf ? children(pdf) : null;
}

export function Page({ pdf, pageNo, zoom, onViewport, onError, children }) {
  const canvas = useRef(null);
  const [width, setWidth] = useState(595);

  useEffect(() => {
    let active = true;
    let render;
    (async () => {
      try {
        const page = await pdf.getPage(pageNo);
        if (!active) return;
        const viewport = page.getViewport({ scale: 1 });
        const scale = Math.min(2.4, 1800 / Math.max(viewport.width, viewport.height));
        const target = canvas.current;
        target.width = Math.ceil(viewport.width * scale);
        target.height = Math.ceil(viewport.height * scale);
        render = page.render({ canvasContext: target.getContext("2d", { alpha: false }), viewport, transform: [scale, 0, 0, scale, 0, 0] });
        await render.promise;
        if (active) {
          setWidth(viewport.width);
          onViewport(viewport);
        }
      } catch {
        if (active) onError(true);
      }
    })();
    return () => { active = false; render?.cancel(); };
  }, [pdf, pageNo, onViewport, onError]);

  return <div className="relative mx-auto bg-white shadow" style={{ width: width * zoom / 100 }}>
    <canvas ref={canvas} className="block w-full" />
    {children}
  </div>;
}
