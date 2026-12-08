// Care bundle daily checks: the server notes who ticked each row and when
// (row._by / row._at). The browser can't set or change these, and only the
// Owner account gets them back — the IC Owner uses them to spot checks
// filled in bulk, late, or always "Yes".

const STAMP_KEYS = ["_by", "_at"];
const keyOf = (r) => `${r?.date || ""}|${r?.shift || ""}`;
const answered = (r) => Object.values(r?.values || {}).some((v) => v !== "" && v != null);

function stampRows(rows, oldRows, who, now) {
  const old = new Map((oldRows || []).map((r) => [keyOf(r), r]));
  return (rows || []).map((r) => {
    if (!r || typeof r !== "object") return r;
    const clean = { ...r };
    for (const k of STAMP_KEYS) delete clean[k];
    const prev = old.get(keyOf(r));
    const changed = JSON.stringify(prev?.values || {}) !== JSON.stringify(clean.values || {});
    if (changed && answered(clean)) return { ...clean, _by: who, _at: now };
    if (prev?._by) return { ...clean, _by: prev._by, _at: prev._at };
    return clean;
  });
}

export async function stampBundleWrite(env, q, session) {
  if (q.table !== "hai_care_bundle_forms" || !session) return;
  const op = q.op || "select";
  const who = session.u || "?";
  const now = new Date().toISOString();
  if (op === "insert") {
    const list = Array.isArray(q.payload) ? q.payload : [q.payload];
    for (const p of list) if (p && Array.isArray(p.daily_rows)) p.daily_rows = stampRows(p.daily_rows, [], who, now);
    return;
  }
  if (op === "update" && q.payload && Array.isArray(q.payload.daily_rows)) {
    const f = (q.filters || []).find((f) => f[0] === "eq" && f[1] === "id");
    let oldRows = [];
    if (f) {
      const row = await env.DB.prepare(`SELECT daily_rows FROM hai_care_bundle_forms WHERE id = ?`).bind(f[2]).first();
      try {
        oldRows = JSON.parse(row?.daily_rows || "[]");
      } catch {
        oldRows = [];
      }
    }
    q.payload.daily_rows = stampRows(q.payload.daily_rows, oldRows, who, now);
  }
}

// Everyone but the Owner gets the rows without the stamps.
export function hideBundleStamps(table, rows, session) {
  if (table !== "hai_care_bundle_forms" || session?.role === "owner") return rows;
  return rows.map((r) =>
    Array.isArray(r?.daily_rows)
      ? { ...r, daily_rows: r.daily_rows.map((d) => (d && (d._by || d._at) ? Object.fromEntries(Object.entries(d).filter(([k]) => !STAMP_KEYS.includes(k))) : d)) }
      : r
  );
}
