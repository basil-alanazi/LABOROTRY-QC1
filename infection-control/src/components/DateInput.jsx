import { useState } from "react";
import { fmtDate } from "../lib/dates";

// Date box that always shows DD/MM/YYYY. A plain <input type="date"> shows
// the computer's own format (MM/DD/YYYY on a US-English Windows), so the
// built-in text is hidden (see index.css, .date-dmy) and the formatted date is
// drawn in its place. The value stays ISO (YYYY-MM-DD) and the native
// calendar picker still opens on click.
export default function DateInput({ value, defaultValue, onChange, onClick, className = "", ...rest }) {
  const [own, setOwn] = useState(defaultValue ?? "");
  const current = value !== undefined ? value : own;
  return (
    <input
      type="date"
      {...rest}
      {...(value !== undefined ? { value: value ?? "" } : { defaultValue })}
      onChange={(e) => {
        if (value === undefined) setOwn(e.target.value);
        onChange?.(e);
      }}
      onClick={(e) => {
        try {
          if (!e.currentTarget.disabled && !e.currentTarget.readOnly) e.currentTarget.showPicker?.();
        } catch {
          /* showPicker not allowed here — the calendar icon still works */
        }
        onClick?.(e);
      }}
      data-date={current ? fmtDate(current) : "dd/mm/yyyy"}
      data-empty={current ? undefined : ""}
      className={`date-dmy ${className}`}
    />
  );
}
