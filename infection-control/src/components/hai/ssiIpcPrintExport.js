import { PDFDocument, rgb } from "pdf-lib";
import { checkPoints, validPlacement } from "./ssiIpcPrintLayout.js";

export async function composeIpcPdf(bytes, pageNo, viewport, answers, marks, bounds) {
  if (!validPlacement(answers, marks, bounds, viewport.width, viewport.height)) throw Error("Invalid IPC placement");
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  const page = document.getPage(pageNo - 1);
  const scale = Math.hypot(viewport.transform[0], viewport.transform[1]);
  for (const { key } of answers) {
    const segments = checkPoints(marks[key], viewport.width, viewport.height).map(([x, y]) => {
      const [pdfX, pdfY] = viewport.convertToPdfPoint(x, y);
      return { x: pdfX, y: pdfY };
    });
    for (let i = 0; i < 2; i++) {
      page.drawLine({ start: segments[i], end: segments[i + 1], thickness: 1.15 / scale, color: rgb(0.02, 0.25, 0.68) });
    }
  }
  return document.save({ updateFieldAppearances: false });
}
