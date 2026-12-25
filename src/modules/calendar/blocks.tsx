import { BrainIcon, CheckIcon, ExamIcon, FlagBannerIcon, MapPinIcon, MedalIcon, RepeatIcon, TargetIcon } from "@phosphor-icons/react";
import type { HTMLAttributes } from "react";
import { fmtRange } from "@/lib/calendar";
import { fmtTime, timeParts } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Icon, type IconType } from "@/ui/core";
import { Check } from "@/ui/overlay";
import type { CalItem } from "./data";

export const KIND_ICON: Partial<Record<CalItem["kind"], IconType>> = { exam: ExamIcon, reviews: BrainIcon, goal: TargetIcon, win: MedalIcon, milestone: FlagBannerIcon };

const surface = (i: CalItem) => (i.later ? "cal-later text-fg-3" : i.kind === "exam" && (i.done || i.off) ? "cal-past tint-text" : i.kind === "exam" || i.kind === "milestone" ? "cal-exam" : i.kind === "task" ? "cal-task text-fg" : "tint-text");

interface Look extends HTMLAttributes<HTMLDivElement> {
  item: CalItem;
  selected?: boolean;
  onDone?: (done: boolean) => void;
}

const stripe = <span className="absolute inset-y-[3px] left-[3px] w-[3px] rounded-full tint-solid" />;

function Tick({ item, size, onDone }: { item: CalItem; size: number; onDone?: (done: boolean) => void }) {
  if (item.later || !onDone) return <Icon icon={RepeatIcon} size={size - 1} className="mt-px text-fg-4" />;
  return (
    <span onPointerDown={(e) => e.stopPropagation()} className="grid shrink-0">
      <Check checked={!!item.done} priority={item.task?.priority} size={size} onChange={onDone} />
    </span>
  );
}

const nameOf = (i: CalItem) => i.title || "New";
/** In a very narrow column whole words don't fit, so the name goes on one line and ends in dots. */
const slim = "@max-[52px]:!block @max-[52px]:truncate";
const crossed = (i: CalItem) => (i.kind === "task" && i.done) || i.off;

/** A thing with a time, as tall as it is long. */
export function Block({ item: i, height, minutes, start, selected, onDone, className, ...rest }: Look & { height: number; start: number; minutes: number }) {
  const task = i.kind === "task";
  const tiny = height < 34;
  const [time, half] = timeParts(start);
  const lines = Math.max(1, Math.floor((height - 22) / 15));
  return (
    <div
      role="button"
      tabIndex={0}
      data-on={selected || undefined}
      title={`${nameOf(i)}, ${fmtRange(start, minutes)}`}
      className={cn(
        "cal-block group/block absolute inset-0 select-none overflow-hidden rounded-lg @container text-xs leading-[15px] outline-none focus-visible:shadow-[0_0_0_2px_var(--color-accent)]",
        `tint-${i.color}`,
        surface(i),
        crossed(i) && "opacity-60",
        className,
      )}
      {...rest}
    >
      {!task && i.kind !== "exam" && stripe}
      <div className={cn("flex h-full min-w-0 gap-1.5 pr-1.5", i.kind === "event" || i.kind === "draft" ? "pl-[11px]" : "pl-1.5", tiny ? "items-center" : "pt-[5px]")}>
        {task && <Tick item={i} size={14} onDone={onDone} />}
        {i.kind === "exam" && <Icon icon={ExamIcon} size={14} className="mt-px opacity-80" />}
        <div className={cn("min-w-0 flex-1", tiny && "flex items-baseline gap-1.5")}>
          <div
            dir="auto"
            className={cn("overflow-hidden font-semibold", tiny ? "truncate" : slim, crossed(i) && "line-through decoration-1")}
            style={tiny ? undefined : { display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: lines }}
          >
            {nameOf(i)}
          </div>
          <div className={cn("truncate text-2xs tabular", task || i.later ? "text-fg-3" : "opacity-75", tiny ? "hidden shrink-0 @[128px]:block" : "@max-[44px]:hidden")}>{tiny ? (
              fmtTime(start)
            ) : (
              <>
                <span className="@[112px]:hidden">
                  {time}
                  {half && <span className="@max-[84px]:hidden"> {half}</span>}
                </span>
                <span className="hidden @[112px]:inline">{fmtRange(start, minutes)}</span>
              </>
            )}</div>
          {!tiny && height > 84 && i.occurrence?.event.location && (
            <div className="mt-0.5 flex min-w-0 items-center gap-1 text-2xs opacity-75">
              <Icon icon={MapPinIcon} size={11} />
              <span className="truncate" dir="auto">
                {i.occurrence.event.location}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** One line: things without a time, and everything in the month. */
export function Chip({ item: i, selected, onDone, className, time, ...rest }: Look & { time?: boolean }) {
  const icon = KIND_ICON[i.kind];
  const plain = i.kind === "reviews" || i.kind === "goal" || i.kind === "win";
  return (
    <div
      role="button"
      tabIndex={0}
      data-on={selected || undefined}
      title={i.title}
      className={cn(
        "cal-block group/block relative flex @container h-[22px] min-w-0 select-none items-center gap-1.5 overflow-hidden rounded-md px-1.5 text-xs font-medium outline-none focus-visible:shadow-[0_0_0_2px_var(--color-accent)]",
        `tint-${i.color}`,
        plain ? "cal-plain text-fg-3" : surface(i),
        (i.kind === "event" || i.kind === "draft") && "pl-[11px]",
        crossed(i) && "opacity-60",
        className,
      )}
      {...rest}
    >
      {(i.kind === "event" || i.kind === "draft") && stripe}
      {i.kind === "task" && <Tick item={i} size={13} onDone={onDone} />}
      {icon && <Icon icon={i.kind === "exam" && i.done ? CheckIcon : icon} size={13} className={cn(i.kind === "goal" || i.kind === "win" ? "tint-text" : "opacity-80")} />}
      <span className={cn("min-w-0 flex-1 truncate", crossed(i) && "line-through decoration-1")} dir="auto">
        {nameOf(i)}
      </span>
      {time && i.start != null && <span className="hidden shrink-0 text-2xs font-normal tabular opacity-65 @[104px]:inline">{fmtTime(i.start)}</span>}
    </div>
  );
}
