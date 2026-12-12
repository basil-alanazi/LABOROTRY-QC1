// "Seen" marks for alerts, kept per account in the database (table
// user_seen) so an alert read on one device stays read on every device.
// A copy is kept in this browser so the badge shows at once.
import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabaseClient";
import { fetchAllRows } from "./fetchAll";

const localKey = (user, kind) => `ic_seen_${kind}_${user || ""}`;
const readLocal = (user, kind) => {
  try {
    return new Set(JSON.parse(localStorage.getItem(localKey(user, kind)) || "[]"));
  } catch {
    return new Set();
  }
};
const writeLocal = (user, kind, set) => {
  try {
    localStorage.setItem(localKey(user, kind), JSON.stringify([...set].slice(-5000)));
  } catch {
    /* storage unavailable */
  }
};

export function seenNow(user, kind) {
  return readLocal(user, kind);
}

// Pull this account's marks from the server into the browser copy.
export async function syncSeen(user, kind) {
  if (!user) return readLocal(user, kind);
  const cur = readLocal(user, kind);
  try {
    const { data, error } = await fetchAllRows((from, to) => supabase.from("user_seen").select("item_key").eq("username", user).eq("kind", kind).range(from, to));
    if (!error) {
      const server = new Set((data ?? []).map((r) => r.item_key));
      // marks made in this browser before the server kept them: send them up once
      const missing = [...cur].filter((k) => !server.has(k));
      if (missing.length) await saveSeen(user, kind, missing);
      missing.forEach((k) => server.add(k));
      writeLocal(user, kind, server);
      window.dispatchEvent(new Event("ic-alerts-seen"));
      return server;
    }
  } catch {
    /* offline: keep the browser copy */
  }
  return cur;
}

async function saveSeen(user, kind, keys) {
  for (let i = 0; i < keys.length; i += 50) {
    const rows = keys.slice(i, i + 50).map((item_key) => ({ username: user, kind, item_key }));
    await supabase.from("user_seen").upsert(rows, { onConflict: "username,kind,item_key" });
  }
}

export function markSeen(user, kind, keys) {
  if (!keys.length) return;
  const cur = readLocal(user, kind);
  keys.forEach((k) => cur.add(k));
  writeLocal(user, kind, cur);
  window.dispatchEvent(new Event("ic-alerts-seen"));
  if (user) saveSeen(user, kind, keys).catch(() => {});
}

// React helper: the set of seen keys for this account and kind, kept fresh.
export function useSeen(user, kind) {
  const [seen, setSeen] = useState(() => readLocal(user, kind));
  useEffect(() => {
    let alive = true;
    syncSeen(user, kind).then((s) => alive && setSeen(new Set(s)));
    const on = () => setSeen(readLocal(user, kind));
    window.addEventListener("ic-alerts-seen", on);
    return () => {
      alive = false;
      window.removeEventListener("ic-alerts-seen", on);
    };
  }, [user, kind]);
  const mark = useCallback((keys) => markSeen(user, kind, keys), [user, kind]);
  return [seen, mark];
}
