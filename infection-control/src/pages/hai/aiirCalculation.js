// MOH Prediction Guide for the Required Number of AIIR (2025), pp. 5–6.
// Use the arithmetic mean of the three annual case counts and annual mean stays.
// Round up only at the final step; never sum rounded annual estimates.
export const DAYS_PER_YEAR = 365;

export function calculateAiir(rows, mode = "average") {
  if (!Array.isArray(rows) || rows.length !== 3 || !["average", "total"].includes(mode)) return null;
  const validNumber = (value) => value !== "" && value != null && Number.isFinite(Number(value)) && Number(value) >= 0;
  const parsed = rows.map(({ year, cases, duration, losCases }) => {
    if (!validNumber(year) || !validNumber(cases) || !validNumber(duration)) return null;
    const y = Number(year), n = Number(cases), d = Number(duration);
    if (!Number.isSafeInteger(y) || y < 1900 || y > 9999 || !Number.isSafeInteger(n)) return null;
    if ((n === 0 && d !== 0) || (n > 0 && d === 0)) return null;
    let denominator = null;
    if (mode === "total") {
      if (!validNumber(losCases)) return null;
      denominator = Number(losCases);
      if (!Number.isSafeInteger(denominator) || denominator > n || (n > 0 && denominator === 0) || (n === 0 && denominator !== 0)) return null;
    }
    const los = mode === "total" ? (denominator ? d / denominator : 0) : d;
    return { year: y, cases: n, los, duration: d, losCases: denominator };
  });
  if (parsed.some(r => !r)) return null;
  const ordered = [...parsed].sort((a, b) => a.year - b.year);
  if (ordered[1].year !== ordered[0].year + 1 || ordered[2].year !== ordered[1].year + 1) return null;
  const caseAverage = parsed.reduce((s, r) => s + r.cases, 0) / 3;
  const losAverage = parsed.reduce((s, r) => s + r.los, 0) / 3;
  const unrounded = caseAverage * losAverage / DAYS_PER_YEAR;
  if (!Number.isFinite(unrounded) || !Number.isSafeInteger(Math.ceil(unrounded))) return null;
  return { rows: ordered, caseAverage, losAverage, unrounded, required: Math.ceil(unrounded), zeroCaseYear: parsed.some(r => r.cases === 0) };
}
