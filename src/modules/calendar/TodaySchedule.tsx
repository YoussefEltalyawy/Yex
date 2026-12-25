import { MapPinIcon } from "@phosphor-icons/react";
import { useMemo } from "react";
import { DAY_MIN, fmtRange, type Occurrence, occurrences, toMin } from "@/lib/calendar";
import { fmtMinutes, today } from "@/lib/dates";
import { useList } from "@/lib/query";
import { navigate } from "@/lib/store";
import type { Subject } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useNow } from "@/modules/focus/hooks";
import { Icon } from "@/ui/core";
import { MotionList } from "@/ui/Motion";

/** Today's sessions and events, in order. */
export function useToday(): Occurrence[] {
  const { data: events } = useList("event");
  const day = today();
  return useMemo(() => (events ?? []).flatMap((e) => occurrences(e, day, day)).sort((a, b) => ((a.time ?? "") < (b.time ?? "") ? -1 : 1)), [events, day]);
}

/** The fixed parts of today, above the tasks that fit around them. */
export function TodaySchedule({ list, subjects }: { list: Occurrence[]; subjects: Record<string, Subject> }) {
  const at = new Date(useNow(30_000, list.length > 0));
  const now = at.getHours() * 60 + at.getMinutes();
  const next = list.find((o) => o.time && toMin(o.time) > now);
  return (
    <MotionList>
      {list.map((o) => {
        const s = o.event.subject_id ? subjects[o.event.subject_id] : undefined;
        const start = o.time ? toMin(o.time) : null;
        const end = start == null ? DAY_MIN : start + o.minutes;
        const on = start != null && start <= now && now < end;
        return (
          <button
            key={`${o.event.id}@${o.on}`}
            onClick={() => navigate("calendar", { event: o.event.id, on: o.on })}
            className={cn("group flex w-full items-center gap-3 rounded-lg px-2.5 py-1.5 text-left transition-[background-color,opacity] duration-200 hover:bg-hover", `tint-${s?.color ?? "sand"}`, now >= end && "opacity-50")}
          >
            <span className="h-8 w-[3px] shrink-0 rounded-full tint-solid" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-base font-medium leading-[19px]" dir="auto">
                {o.title}
              </span>
              <span className="flex items-center gap-2 text-xs text-fg-3 tabular">
                {start == null ? "All day" : fmtRange(start, o.minutes)}
                {o.event.location && (
                  <span className="flex min-w-0 items-center gap-1">
                    <Icon icon={MapPinIcon} size={12} />
                    <span className="truncate" dir="auto">
                      {o.event.location}
                    </span>
                  </span>
                )}
              </span>
            </span>
            {on ? (
              <span className="anim-fade flex shrink-0 items-center gap-1.5 text-xs font-medium tint-text">
                <span className="size-1.5 rounded-full tint-solid" style={{ animation: "breathe 1.6s ease-in-out infinite" }} />
                Now, {fmtMinutes(end - now)} left
              </span>
            ) : (
              o === next && <span className="anim-fade shrink-0 text-xs text-fg-3 tabular">in {fmtMinutes(start! - now)}</span>
            )}
          </button>
        );
      })}
    </MotionList>
  );
}
