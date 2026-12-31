// Observed wound depth is documentation only, never an SSI diagnosis.
export const DEPTHS = {
  superficial: "Superficial (skin/subcutaneous)",
  deep: "Deep (fascia/muscle)",
  organ_space: "Organ/space (if clinically documented)",
  unknown: "Unknown / not documented",
};
export const isPurulentYes = value => String(value || "").trim().toUpperCase() === "YES";
export const isWoundDepth = depth => typeof depth === "string" && Object.hasOwn(DEPTHS, depth);
export const depthNeedsReview = f => isPurulentYes(f?.purulent_discharge) && (!isWoundDepth(f?.purulent_wound_depth) || f.purulent_wound_depth === "unknown");
export function woundDepthText(f) {
  if (!isPurulentYes(f?.purulent_discharge)) return "";
  const depth = f.purulent_wound_depth;
  return isWoundDepth(depth) ? DEPTHS[depth] + (depth === "unknown" ? " — clinical review required" : "") : "Not previously documented — clinical review required";
}
export function purulentPatch(previous, value) {
  return { purulent_discharge: value, purulent_wound_depth: isPurulentYes(value) && isPurulentYes(previous?.purulent_discharge) ? (previous.purulent_wound_depth || "") : "" };
}
// Return the first invalid slot. Grandfather ONLY an unchanged historical
// positive with absent depth; new YES requires an explicit selection.
// Choosing Unknown is valid documentation, not a confirmed SSI diagnosis.
export function invalidDepthSlot(next, previous = []) {
  if (!Array.isArray(next)) return 0;
  return next.findIndex((f, i) => {
    if (!f || !isPurulentYes(f.purulent_discharge)) return false;
    if (isWoundDepth(f.purulent_wound_depth)) return false;
    const was = previous?.[i];
    const old = was?.purulent_wound_depth ?? "";
    const now = f.purulent_wound_depth ?? "";
    return !(isPurulentYes(was?.purulent_discharge) && old === "" && now === "");
  });
}
