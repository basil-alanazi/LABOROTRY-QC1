import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { getSectionedFormConfig } from "../src/components/hai/sectionedFormConfigs.js";
import { canPlace, ipcPrintAnswers, rectangle } from "../src/components/hai/ssiIpcPrintLayout.js";
import { composeIpcPdf } from "../src/components/hai/ssiIpcPrintExport.js";

const config = getSectionedFormConfig("ssi_bundle");
const saved = [
  {}, {}, {}, { fields: { antibiotic_over_24h: "yes", antibiotic_days: "1" } },
  { checklist: { antibiotic_1h_before: { value: "" }, discontinued_24h: { value: "no" }, glucose_control: { value: "not_documented" } }, fields: {} },
];

test("prints only explicit SSI IPC responses, never the opposite post-op answer or blanks", () => {
  assert.deepEqual(ipcPrintAnswers(config, saved).map(({ key, value }) => [key, value]), [
    ["discontinued_24h", "no"], ["glucose_control", "not_documented"],
  ]);
  assert.deepEqual(ipcPrintAnswers(getSectionedFormConfig("ward_surgery"), saved), []);
});

test("preserves the original source and page geometry including a rotated target page", async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage([400, 600]);
  pdf.addPage([500, 700]).setRotation({ type: "degrees", angle: 90 });
  const bytes = await pdf.save();
  const immutable = bytes.slice();
  const viewport = {
    width: 700, height: 500, transform: [0, 1, 1, 0, 0, 0],
    convertToPdfPoint: (x, y) => [y, x],
  };
  const bounds = rectangle({ x: .1, y: .6 }, { x: .92, y: .94 });
  const answers = ipcPrintAnswers(config, saved);
  assert.equal(canPlace({ x: .6, y: .2 }, bounds, 700, 500), false);
  await assert.rejects(composeIpcPdf(bytes, 2, viewport, answers, { discontinued_24h: { x: .6, y: .2 } }, bounds));
  const marks = { discontinued_24h: { x: .55, y: .7 }, glucose_control: { x: .72, y: .82 } };
  const result = await composeIpcPdf(bytes, 2, viewport, answers, marks, bounds);
  const updated = await PDFDocument.load(result);
  assert.deepEqual(immutable, bytes);
  assert.equal(updated.getPageCount(), 2);
  assert.deepEqual(updated.getPage(0).getSize(), { width: 400, height: 600 });
  assert.deepEqual(updated.getPage(1).getSize(), { width: 500, height: 700 });
  assert.equal(updated.getPage(1).getRotation().angle, 90);
  assert.ok(result.length > bytes.length);
});
