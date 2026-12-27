import { dmyCell } from "./exportExcel";

// tables: [{ title, headers, rows }] where rows is an array of arrays
// matching headers, in order.
export async function downloadPdf(filename, docTitle, tables) {
  try {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF({ orientation: "landscape" });
  doc.setFontSize(14);
  doc.text(docTitle, 14, 15);

  let y = 22;
  tables.forEach(({ title, headers, rows }, idx) => {
    if (idx > 0) doc.addPage();
    if (title) {
      doc.setFontSize(11);
      doc.text(title, 14, y);
    }
    autoTable(doc, {
      startY: title ? y + 4 : y,
      head: [headers],
      body: rows.map((r) => r.map(dmyCell)),
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [173, 99, 64] },
      margin: { left: 14, right: 14 },
    });
  });

  doc.save(filename.endsWith(".pdf") ? filename : `${filename}.pdf`);
  } catch (error) { console.error("PDF export failed", error); window.alert("Could not export PDF. Please try again."); }
}
