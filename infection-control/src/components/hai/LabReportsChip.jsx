import { useState } from "react";
import { FlaskConical } from "lucide-react";
import { supabase } from "../../lib/supabaseClient";
import { fmtDate } from "../../lib/dates";

// Lab (culture) reports linked to an SSI case from the antibiogram import:
// a red flask with the count; click to list and open the PDFs.
export default function LabReportsChip({ reports }) {
  const [open, setOpen] = useState(false);
  const list = Array.isArray(reports) ? reports : [];
  if (!list.length) return null;
  const url = (p) => supabase.storage.from("case-attachments").getPublicUrl(p).data.publicUrl;
  return (
    <div className="relative">
      <button type="button" onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }} title="Lab reports" className="flex items-center gap-0.5 rounded-lg px-1.5 py-1 text-xs font-bold text-red-600 hover:bg-red-50">
        <FlaskConical className="h-4 w-4" />
        {list.length}
      </button>
      {open && (
        <div className="absolute end-0 z-30 mt-1 w-72 rounded-xl border border-slate-200 bg-white p-2 text-xs shadow-lg">
          {list.map((r) => (
            <a key={r.path} href={url(r.path)} target="_blank" rel="noreferrer" className="block rounded-lg px-2 py-1.5 hover:bg-slate-50">
              <span className="block font-medium text-teal-700 underline">{r.name}</span>
              <span className="block text-slate-500">
                {r.collected ? fmtDate(r.collected) + " · " : ""}
                {(r.organisms || []).join(", ") || "No growth"}
              </span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
