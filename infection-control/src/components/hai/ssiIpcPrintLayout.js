// Coordinates are fractions of the PDF.js viewport, not canvas device pixels.
const ALLOWED = new Set(["yes", "no", "not_documented", "na"]);

export function ipcPrintAnswers(config, sections) {
  if (config?.key !== "ssi_bundle") return [];
  const index = config.sections.findIndex((s) => s.title === "IPC Department Review");
  const review = sections?.[index];
  if (index < 0 || !review) return [];
  const items = config.sections[index].checklist.flatMap(({ key, label }) => {
    const value = review.checklist?.[key]?.value;
    return ALLOWED.has(value) ? [{ key, label, value }] : [];
  });
  const overall = review.fields?.overall_compliance;
  if (overall === "yes" || overall === "no") {
    items.push({ key: "overall_compliance", label: config.sections[index].fields[0].label, value: overall });
  }
  return items;
}

export function rectangle(a, b) {
  return { left: Math.min(a.x, b.x), right: Math.max(a.x, b.x), top: Math.min(a.y, b.y), bottom: Math.max(a.y, b.y) };
}

export function checkPoints(point, width, height) {
  const x = point.x * width;
  const y = point.y * height;
  return [[x - 3.1, y], [x - 0.9, y + 2.3], [x + 3.3, y - 3]];
}

export function canPlace(point, bounds, width, height) {
  if (!bounds || ![point.x, point.y].every(Number.isFinite)) return false;
  return checkPoints(point, width, height).every(([x, y]) =>
    x - 0.7 >= bounds.left * width && x + 0.7 <= bounds.right * width &&
    y - 0.7 >= bounds.top * height && y + 0.7 <= bounds.bottom * height
  );
}

export function validPlacement(answers, marks, bounds, width, height) {
  return answers.length > 0 && answers.every(({ key }) => marks[key] && canPlace(marks[key], bounds, width, height));
}
