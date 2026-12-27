import { HourglassMediumIcon } from "@phosphor-icons/react";
import { fmtMinutes } from "@/lib/dates";
import type { Subject } from "@/lib/types";
import { fmtUsual, MIN_TIMES, type UsualPart, useUsual } from "@/lib/usual";
import { cn } from "@/lib/utils";
import { Empty, Icon } from "@/ui/core";
import { subjectIcon } from "@/ui/icons";
import { subjectColor, subjectFg } from "./data";

/** The range every time fell in, with a mark at the usual one. */
function RangeBar({ u, max, subject }: { u: UsualPart; max: number; subject?: Subject }) {
  const x = (min: number) => `${(min / max) * 100}%`;
  return (
    <div className="relative h-5 min-w-0 flex-1" title={`Between ${fmtMinutes(u.low)} and ${fmtMinutes(u.high)}`}>
      <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-hover" />
      <div className="part-bar absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full opacity-45" style={{ left: x(u.low), width: `max(6px, ${x(u.high - u.low)})`, background: subjectColor(subject) }} />
      <div className="absolute top-1/2 h-3.5 w-[5px] -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ left: x(u.min), background: subjectFg(subject) }} />
    </div>
  );
}

/** What each kind of work usually takes, by subject. */
export function UsualTimes({ byId }: { byId: Record<string, Subject> }) {
  const parts = useUsual().parts();
  if (!parts.length)
    return <Empty className="flex-1" icon={HourglassMediumIcon} title="Not enough to go on yet" hint={`Focus on a task with subtasks and tick them as you go. After ${MIN_TIMES} of a kind, YEX tells you what each part usually takes.`} />;

  const groups = [...new Set(parts.map((p) => p.subjectId ?? "none"))]
    .map((id) => ({ id, rows: parts.filter((p) => (p.subjectId ?? "none") === id) }))
    .map(({ id, rows }) => ({ subject: byId[id] as Subject | undefined, id, rows: rows.sort((a, b) => b.min - a.min).slice(0, 5), times: Math.max(...rows.map((r) => r.times)) }))
    .sort((a, b) => b.times - a.times);
  const max = Math.max(...groups.flatMap((g) => g.rows.map((r) => r.high)));
  return (
    <div className={cn("grid gap-x-10 gap-y-5 px-4 pb-4 pt-1", groups.length > 1 && "lg:grid-cols-2")}>
      {groups.map((g) => (
        <div key={g.id} className="min-w-0">
          <div className="flex h-8 items-center gap-2 text-sm font-medium">
            <Icon icon={subjectIcon(g.subject?.icon)} size={14} className={cn("tint-text", `tint-${g.subject?.color ?? "sand"}`)} />
            {g.subject?.name ?? "No subject"}
          </div>
          {g.rows.map((u) => (
            <div key={u.key} className="flex h-12 items-center gap-4">
              <div className={cn("min-w-0 shrink-0", groups.length > 1 ? "w-36" : "w-52")}>
                <div dir="auto" className="truncate text-sm">
                  {u.title}
                </div>
                <div className="truncate text-2xs text-fg-3">
                  {u.change != null && Math.abs(u.change) >= 10 ? `${Math.abs(u.change)}% ${u.change < 0 ? "faster" : "longer"} lately` : `last ${u.times} times`}
                </div>
              </div>
              <RangeBar u={u} max={max} subject={g.subject} />
              <div className="w-16 text-right text-base font-semibold tabular">{fmtUsual(u.min)}</div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
