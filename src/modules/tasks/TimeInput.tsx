import { fmtTime, parseTime } from "@/lib/time";
import { DraftInput } from "@/modules/exams/parts";
import { cn } from "@/lib/utils";

/** A time of day typed any way ("5", "17.30", "930", "5:30 pm"), saved as HH:MM. Emptied means no time.
 *  An end time takes `after`, its start: anything not later springs back (00:00 is midnight that night). */
export function TimeInput({ value, onChange, label, after, placeholder = "Any time", align = "right", className }: { value: string | null; onChange: (v: string | null) => void; label: string; after?: string; placeholder?: string; align?: "left" | "right"; className?: string }) {
  return (
    <DraftInput
      value={value ? fmtTime(value) : ""}
      name={after ? "end" : "start"}
      autoComplete="off"
      aria-label={label}
      placeholder={placeholder}
      normalize={(v) => {
        if (!v.trim()) return after ? null : "";
        const t = parseTime(v, after);
        return !t || (after && t !== "00:00" && t <= after) ? null : fmtTime(t);
      }}
      onCommit={(v) => onChange(parseTime(v))}
      className={cn("h-7 rounded-md px-2 text-sm tabular transition-colors placeholder:text-fg-3 hover:bg-hover focus:bg-hover", align === "right" ? "text-right" : "text-left", className ?? "w-[82px]")}
    />
  );
}
