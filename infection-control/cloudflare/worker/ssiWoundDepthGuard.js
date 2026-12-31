import { ApiError, runQuery } from "./query.js";
import { invalidDepthSlot } from "../../src/lib/ssiWoundDepth.js";
const hasFollowUps = r => r && Object.prototype.hasOwnProperty.call(r, "follow_ups");
function parse(v) {
  if (Array.isArray(v)) return v;
  try { const parsed = JSON.parse(v || "[]"); return Array.isArray(parsed) ? parsed : []; } catch { return []; }
}
function validate(row, previous) {
  const slot = invalidDepthSlot(row.follow_ups, previous);
  if (slot >= 0) throw new ApiError("Purulent discharge YES requires a wound depth selection for follow-up " + (slot + 1) + ". Choose Unknown / not documented if unclear; clinical review required.", "PGRST102");
}
// Existing JSON field: no migration or backfill. Only guard requests that
// explicitly write follow_ups; existing unrelated edits continue normally.
export async function guardSsiDepthWrite(db, q) {
  if (q.table !== "hai_ssi_surveillance") return;
  if (q.op === "update" && hasFollowUps(q.payload)) {
    if (!q.filters?.length) return; // generic query rejects a missing WHERE
    const previous = await runQuery(db,{table:q.table,op:"select",columns:"follow_ups",filters:q.filters});
    for (const row of previous) validate(q.payload, parse(row.follow_ups));
  } else if (["insert","upsert"].includes(q.op)) {
    for(const row of [].concat(q.payload || [])) {
      if (!hasFollowUps(row)) continue;
      let previous = [];
      if (q.op === "upsert" && (!q.onConflict || q.onConflict === "id") && row.id != null) {
        const old = await runQuery(db,{table:q.table,op:"select",columns:"follow_ups",filters:[["eq","id",row.id]]});
        previous = parse(old[0]?.follow_ups);
      }
      validate(row, previous);
    }
  }
}
