import { CaretLeftIcon, CaretRightIcon, CheckIcon } from "@phosphor-icons/react";
import * as SwitchPrimitive from "@radix-ui/react-switch";
import { type ReactNode, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { addDays, formatDate, parseDate, toDateStr, today as todayStr, weekStart } from "@/lib/dates";
import { cn, pageZoom } from "@/lib/utils";
import { play } from "@/lib/sound";
import { Icon, type IconType } from "./core";
import { usePresence } from "./Motion";

/** Matches .anim-pop-out and .anim-fade-out. */
export const POP_OUT_MS = 140;

/* ---------------- Popover ---------------- */

export function usePopover<T extends HTMLElement = HTMLButtonElement>() {
  const [open, setOpenState] = useState(false);
  const [point, setPoint] = useState<{ x: number; y: number } | null>(null);
  const ref = useRef<T>(null);
  const setOpen = (v: boolean | ((o: boolean) => boolean)) => {
    setPoint(null);
    setOpenState(v);
  };
  return {
    open,
    setOpen,
    ref,
    point,
    toggle: () => setOpen((o) => !o),
    close: () => setOpenState(false),
    /** Open at the cursor (right-click). */
    openAt: (e: React.MouseEvent) => {
      e.preventDefault();
      setPoint({ x: e.clientX, y: e.clientY });
      setOpenState(true);
    },
  };
}

interface PopoverProps {
  open: boolean;
  onClose: () => void;
  anchor: RefObject<HTMLElement | null>;
  children: ReactNode;
  align?: "start" | "end" | "center";
  side?: "bottom" | "top" | "right";
  className?: string;
  offset?: number;
  /** Anchor to a point instead of an element (context menus). */
  point?: { x: number; y: number } | null;
}

export function Popover({ open, onClose, anchor, children, align = "start", side = "bottom", className, offset = 6, point }: PopoverProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  const place = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const a = point ? new DOMRect(point.x, point.y, 0, 0) : anchor.current?.getBoundingClientRect();
    if (!a) return;
    // Work in on-screen px (rects, clientX, innerWidth), then convert to zoomed CSS px for top/left.
    const z = pageZoom();
    const w = el.offsetWidth * z;
    const h = el.offsetHeight * z;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let top: number;
    let left: number;
    if (side === "right") {
      left = a.right + offset;
      top = a.top;
      if (left + w > vw - 8) left = a.left - w - offset;
    } else {
      top = side === "top" ? a.top - h - offset : a.bottom + offset;
      if (side === "bottom" && top + h > vh - 8 && a.top - h - offset > 8) top = a.top - h - offset;
      if (side === "top" && top < 8) top = a.bottom + offset;
      left = align === "start" ? a.left : align === "end" ? a.right - w : a.left + a.width / 2 - w / 2;
    }
    setPos({ top: Math.max(8, Math.min(top, vh - h - 8)) / z, left: Math.max(8, Math.min(left, vw - w - 8)) / z });
  }, [anchor, align, side, offset, point]);

  useLayoutEffect(() => {
    if (!open) return;
    place();
    const ro = new ResizeObserver(place);
    if (ref.current) ro.observe(ref.current);
    window.addEventListener("resize", place);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || (!point && anchor.current?.contains(t))) return;
      onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("keydown", key, true);
    };
  }, [open, onClose, anchor, point]);

  const p = usePresence(open, children, POP_OUT_MS);
  useEffect(() => {
    if (!p) setPos(null);
  }, [p]);
  if (!p) return null;
  return createPortal(
    <div
      ref={ref}
      inert={p.closing}
      // React passes clicks on to the row that owns the popover: choosing "Delete" there would also open the row.
      onClick={(e) => e.stopPropagation()}
      className={cn(p.closing ? "anim-pop-out" : "anim-pop", "fixed z-50 max-h-[calc(100%-16px)] max-w-[calc(100%-16px)] overflow-auto glass rounded-xl p-1 shadow-pop", !pos && "invisible", className)}
      style={pos ?? { top: 0, left: 0 }}
    >
      {p.content}
    </div>,
    document.body,
  );
}

/* ---------------- Menu ---------------- */

export interface MenuItem {
  label: string;
  icon?: IconType;
  lead?: ReactNode;
  hint?: string;
  danger?: boolean;
  checked?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
  separator?: boolean;
}

export function MenuList({ items, onClose, className }: { items: MenuItem[]; onClose: () => void; className?: string }) {
  const [active, setActive] = useState(-1);
  const list = useRef<HTMLDivElement>(null);
  const selectable = items.map((it, i) => (!it.separator && !it.disabled ? i : -1)).filter((i) => i >= 0);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // Still on screen while closing: a second Enter must not run the item again.
      if (list.current?.closest("[inert]")) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const idx = selectable.indexOf(active);
        const next = e.key === "ArrowDown" ? selectable[(idx + 1) % selectable.length] : selectable[(idx - 1 + selectable.length) % selectable.length];
        setActive(next ?? -1);
      } else if (e.key === "Enter" && active >= 0) {
        e.preventDefault();
        items[active].onSelect?.();
        onClose();
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  });
  return (
    <div ref={list} className={cn("min-w-[180px]", className)} role="menu">
      {items.map((it, i) =>
        it.separator ? (
          <div key={i} className="mx-2 my-1 h-px bg-stroke" />
        ) : (
          <button
            key={i}
            role="menuitem"
            disabled={it.disabled}
            onMouseEnter={() => setActive(i)}
            onClick={() => {
              it.onSelect?.();
              onClose();
            }}
            className={cn(
              "flex h-8 w-full items-center gap-2.5 rounded-lg px-2 text-left text-base transition-colors disabled:opacity-40",
              active === i && "bg-hover",
              it.danger ? "text-danger" : "text-fg",
            )}
          >
            {it.lead ? <span className="grid w-4 place-items-center">{it.lead}</span> : it.icon ? <Icon icon={it.icon} size={15} className={it.danger ? "" : "text-fg-2"} /> : null}
            <span className="flex-1 truncate">{it.label}</span>
            {it.hint && <span className="text-xs text-fg-4">{it.hint}</span>}
            {it.checked && <Icon icon={CheckIcon} size={14} className="text-accent" />}
          </button>
        ),
      )}
    </div>
  );
}

export function Menu({ items, anchor, open, onClose, align = "start", point }: { items: MenuItem[]; anchor: RefObject<HTMLElement | null>; open: boolean; onClose: () => void; align?: "start" | "end"; point?: { x: number; y: number } | null }) {
  return (
    <Popover open={open} onClose={onClose} anchor={anchor} align={align} point={point}>
      <MenuList items={items} onClose={onClose} />
    </Popover>
  );
}

/** Right-click context menu helper. */
export function useContextMenu() {
  const [point, setPoint] = useState<{ x: number; y: number } | null>(null);
  const anchor = useRef<HTMLElement>(null);
  return {
    point,
    open: !!point,
    anchor,
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      setPoint({ x: e.clientX, y: e.clientY });
    },
    close: () => setPoint(null),
  };
}

/* ---------------- Select ---------------- */

export interface Option<T extends string> {
  value: T;
  label: string;
  icon?: IconType;
  lead?: ReactNode;
  tint?: string;
}

export function Select<T extends string>({
  value,
  options,
  onChange,
  placeholder = "Select…",
  className,
  render,
  align = "start",
}: {
  value: T | null | undefined;
  options: Option<T>[];
  onChange: (v: T) => void;
  placeholder?: string;
  className?: string;
  render?: (o: Option<T> | undefined) => ReactNode;
  align?: "start" | "end";
}) {
  const p = usePopover();
  const cur = options.find((o) => o.value === value);
  return (
    <>
      <button
        ref={p.ref}
        onClick={p.toggle}
        className={cn("inline-flex h-7 max-w-full items-center gap-1.5 rounded-md px-2 text-sm text-fg transition-colors hover:bg-hover", p.open && "bg-hover", className)}
      >
        {render ? (
          render(cur)
        ) : cur ? (
          <>
            {cur.lead}
            {cur.icon && <Icon icon={cur.icon} size={14} className="text-fg-2" />}
            {cur.tint && <span className={cn("size-2 rounded-full tint-solid", `tint-${cur.tint}`)} />}
            <span className="truncate">{cur.label}</span>
          </>
        ) : (
          <span className="text-fg-3">{placeholder}</span>
        )}
      </button>
      <Menu
        open={p.open}
        onClose={p.close}
        anchor={p.ref}
        align={align}
        items={options.map((o) => ({ label: o.label, icon: o.icon, lead: o.lead, checked: o.value === value, onSelect: () => onChange(o.value) }))}
      />
    </>
  );
}

/* ---------------- Dialog ---------------- */

export function Dialog({ open, onClose, children, className, title }: { open: boolean; onClose: () => void; children: ReactNode; className?: string; title?: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [open, onClose]);
  const p = usePresence(open, { children, title }, POP_OUT_MS);
  if (!p) return null;
  return createPortal(
    <div inert={p.closing} className={cn(p.closing ? "anim-fade-out" : "anim-fade", "fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/25 px-4 pb-8 pt-[min(12vh,96px)] dark:bg-black/50")} onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={cn(p.closing ? "anim-pop-out" : "anim-pop", "w-[520px] max-w-[calc(100vw-32px)] glass rounded-2xl shadow-pop", className)} role="dialog">
        {p.content.title && <div className="px-5 pt-4 font-display font-semibold text-lg">{p.content.title}</div>}
        {p.content.children}
      </div>
    </div>,
    document.body,
  );
}

/* ---------------- Segmented ---------------- */

export function Segmented<T extends string>({ value, options, onChange, className, size = "md" }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; className?: string; size?: "sm" | "md" }) {
  return (
    <div className={cn("inline-flex gap-0.5 rounded-[11px] bg-surface p-[3px] shadow-raised", className)} role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={o.value === value}
          onClick={() => {
            if (o.value !== value) play("click");
            onChange(o.value);
          }}
          className={cn(
            "rounded-lg px-2.5 font-medium transition-colors duration-150",
            size === "sm" ? "h-6 text-xs" : "h-[26px] text-sm",
            o.value === value ? "bg-selected text-fg" : "text-fg-3 hover:bg-hover hover:text-fg",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ---------------- Check (round, Craft-like) ---------------- */

/** The app's only checkbox drawing. A single SVG keeps the outline even at the corners at every zoom level. */
export function CheckBox({ state, high, size = 18, animate }: { state: "on" | "off" | "mixed"; high?: boolean; size?: number; animate?: boolean }) {
  const tone = high ? "rgb(var(--rose-rgb))" : "rgb(var(--fg-rgb))";
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} fill="none" className="block" aria-hidden>
      {state === "off" ? (
        <>
          <rect x="1.8" y="1.8" width="16.4" height="16.4" rx="5.6" fill={tone} fillOpacity={high ? 0.07 : 0.02} stroke={tone} strokeOpacity={high ? 0.75 : 0.3} strokeWidth="1.5" className="transition-[fill-opacity,stroke-opacity] duration-150 group-hover/check:[fill-opacity:0.1] group-hover/check:[stroke-opacity:0.6]" />
          <path d="M6 10.4 8.8 13.1 14 7.3" stroke={tone} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="opacity-0 transition-opacity duration-150 group-hover/check:opacity-35" />
        </>
      ) : (
        <>
          <rect x="1" y="1" width="18" height="18" rx="6.2" fill="var(--accent)" style={animate ? { transformOrigin: "center", animation: "check-fill 220ms var(--ease-spring)" } : undefined} />
          <path
            d={state === "on" ? "M6 10.4 8.8 13.1 14 7.3" : "M6.2 10h7.6"}
            pathLength={1}
            stroke="var(--accent-fg)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={animate ? { strokeDasharray: 1, animation: "check-draw 240ms 70ms var(--ease-out) both" } : undefined}
          />
        </>
      )}
    </svg>
  );
}

export function Check({ checked, onChange, priority = "none", size = 18, className }: { checked: boolean; onChange: (v: boolean) => void; priority?: string; size?: number; className?: string }) {
  const [burst, setBurst] = useState(0);
  return (
    <button
      role="checkbox"
      aria-checked={checked}
      onClick={(e) => {
        e.stopPropagation();
        if (!checked) setBurst((n) => n + 1);
        play(checked ? "untick" : "tick");
        onChange(!checked);
      }}
      className={cn(
        "group/check relative grid shrink-0 place-items-center rounded-[6px] transition-transform duration-150 active:scale-90",
        className,
      )}
      style={{ width: size, height: size }}
    >
      <CheckBox key={burst} state={checked ? "on" : "off"} high={priority === "high"} size={size} animate={burst > 0} />
      {burst > 0 && checked && (
        <span key={`b${burst}`} className="pointer-events-none absolute inset-0">
          <span className="check-ring absolute inset-0 rounded-[6px]" />
          {Array.from({ length: 8 }, (_, i) => (
            <span key={i} className="check-spark absolute left-1/2 top-1/2 size-[3px] rounded-full bg-accent" style={{ "--a": `${i * 45}deg` } as React.CSSProperties} />
          ))}
        </span>
      )}
    </button>
  );
}

/* ---------------- Switch ---------------- */

interface SwitchProps {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}

/**
 * The app's only on/off toggle: Radix behaviour, shadcn/ui proportions, YEX colours.
 * Drawn as one SVG like CheckBox: as two HTML boxes the browser rounds track and knob to whole pixels
 * separately, which leaves the knob 1px off centre at some zoom levels and after entry animations.
 */
export function Switch({ checked, onChange, label, disabled }: SwitchProps) {
  return (
    <SwitchPrimitive.Root
      checked={checked}
      disabled={disabled}
      aria-label={label}
      onCheckedChange={(v) => {
        onChange(v);
        play("toggle");
      }}
      className="group/switch block shrink-0 rounded-full disabled:opacity-40"
    >
      <svg viewBox="0 0 36 20" width={36} height={20} className="block" aria-hidden>
        <rect width="36" height="20" rx="10" className="fill-[rgb(var(--fg-rgb)/0.16)] transition-[fill] duration-200 group-data-[state=checked]/switch:fill-accent" />
        <circle cy="10.7" r="8" className="fill-black/15 transition-[cx] duration-200 ease-out [cx:10px] group-data-[state=checked]/switch:[cx:26px]" />
        <circle cy="10" r="8" className="fill-white transition-[cx,fill] duration-200 ease-out [cx:10px] group-data-[state=checked]/switch:fill-accent-fg group-data-[state=checked]/switch:[cx:26px]" />
      </svg>
    </SwitchPrimitive.Root>
  );
}

/** A full-width line with the label on the left and the toggle on the right; clicking anywhere flips it. */
export function SwitchRow({ children, className, ...rest }: SwitchProps & { children?: ReactNode; className?: string }) {
  return (
    <label className={cn("flex w-full items-center justify-between gap-3 text-start transition-colors hover:bg-hover", className)}>
      <span className="min-w-0 flex-1">{children ?? rest.label}</span>
      <Switch {...rest} />
    </label>
  );
}

/* ---------------- Date picker ---------------- */

export function DatePanel({ value, onChange, allowClear = true }: { value: string | null; onChange: (v: string | null) => void; allowClear?: boolean }) {
  const t = todayStr();
  const [month, setMonth] = useState(() => {
    const d = parseDate(value ?? t);
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const start = weekStart(month);
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const quick: [string, string | null][] = [
    ["Today", t],
    ["Tomorrow", toDateStr(addDays(new Date(), 1))],
    ["Next week", toDateStr(addDays(weekStart(new Date()), 7))],
  ];
  if (allowClear) quick.push(["No date", null]);
  return (
    <div className="w-[248px] p-1.5">
      <div className="mb-1.5 flex flex-wrap gap-1">
        {quick.map(([label, v]) => (
          <button key={label} onClick={() => onChange(v)} className={cn("h-6 rounded-md px-2 text-xs font-medium transition-colors hover:bg-press", value === v ? "bg-accent-soft text-accent" : "bg-hover text-fg-2")}>
            {label}
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between px-1 py-1">
        <span className="text-sm font-semibold">{formatDate(month, { month: "long", year: "numeric" })}</span>
        <div className="flex">
          <button className="grid size-6 place-items-center rounded-md text-fg-3 hover:bg-hover" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>
            <Icon icon={CaretLeftIcon} size={14} />
          </button>
          <button className="grid size-6 place-items-center rounded-md text-fg-3 hover:bg-hover" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>
            <Icon icon={CaretRightIcon} size={14} />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-7 text-center text-2xs font-medium text-fg-4">
        {["Sa", "Su", "Mo", "Tu", "We", "Th", "Fr"].map((d) => (
          <div key={d} className="py-1">
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-0.5">
        {days.map((d) => {
          const s = toDateStr(d);
          const inMonth = d.getMonth() === month.getMonth();
          return (
            <button
              key={s}
              onClick={() => onChange(s)}
              className={cn(
                "mx-auto grid size-8 place-items-center rounded-lg text-sm tabular transition-colors",
                s === value ? "bg-accent font-semibold text-accent-fg" : s === t ? "font-semibold text-accent hover:bg-hover" : inMonth ? "text-fg hover:bg-hover" : "text-fg-4 hover:bg-hover",
              )}
            >
              {d.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function DatePicker({ value, onChange, children, className, allowClear }: { value: string | null; onChange: (v: string | null) => void; children: ReactNode; className?: string; allowClear?: boolean }) {
  const p = usePopover();
  return (
    <>
      <button ref={p.ref} onClick={p.toggle} className={cn("inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-sm transition-colors hover:bg-hover", p.open && "bg-hover", className)}>
        {children}
      </button>
      <Popover open={p.open} onClose={p.close} anchor={p.ref}>
        <DatePanel
          value={value}
          allowClear={allowClear}
          onChange={(v) => {
            onChange(v);
            p.close();
          }}
        />
      </Popover>
    </>
  );
}
