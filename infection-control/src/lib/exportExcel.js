import * as XLSX from "xlsx";
import { fmtDate } from "./dates";

// Dates in exports read DD/MM/YYYY like on screen.
export const dmyCell = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/.test(v) ? fmtDate(v) : v);

// sheets: [{ name, headers, rows }] where rows is an array of arrays
// matching headers, in order.
export function downloadExcel(filename, sheets) {
  const wb = XLSX.utils.book_new();
  for (const { name, headers, rows } of sheets) {
    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows.map((r) => r.map(dmyCell))]);
    XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 31));
  }
  XLSX.writeFile(wb, filename.endsWith(".xlsx") ? filename : `${filename}.xlsx`);
}
