import { FileTextIcon, GearSixIcon, PlusIcon, XIcon } from "@phosphor-icons/react";
import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";
import { useRow } from "@/lib/query";
import { type Tab, useApp } from "@/lib/store";
import { cn, pageZoom } from "@/lib/utils";
import { navItems } from "@/modules/registry";
import { Icon, type IconType } from "@/ui/core";
import { SubjectBadge } from "@/ui/icons";

/** Title + icon for a tab, resolving subject/lesson names. */
function useTabMeta(tab: Tab): { title: string; icon?: IconType; badge?: { icon: string; color: string } } {
  const { name, params } = tab.route;
  const { data: subject } = useRow("subject", name === "subject" ? params.id : undefined);
  const { data: lesson } = useRow("lesson", name === "lesson" ? params.id : undefined);
  const { data: lessonSubject } = useRow("subject", lesson?.subject_id ?? undefined);
  if (name === "subject" && subject) return { title: subject.name, badge: { icon: subject.icon, color: subject.color } };
  if (name === "lesson" && lesson) return { title: lesson.name, badge: lessonSubject ? { icon: lessonSubject.icon, color: lessonSubject.color } : undefined };
  if (name === "settings") return { title: "Settings", icon: GearSixIcon };
  const nav = navItems.find((n) => n.route === name);
  if (nav) return { title: name === "review" && params.label ? params.label : nav.label, icon: nav.icon };
  return { title: name ? name[0].toUpperCase() + name.slice(1) : "Home", icon: FileTextIcon };
}

const GAP = 2;
const SETTLE_MS = 140;
/** Pointer drag, not HTML5 drag-and-drop: the desktop webview can swallow native drops, and native drag ghosts look washed out. */
interface Drag {
  id: string;
  from: number;
  to: number;
  dx: number;
  width: number;
  settling?: boolean;
}

function TabItem({ tab, active, only, divider, drag, shift, onPointerDown }: { tab: Tab; active: boolean; only: boolean; divider: boolean; drag: Drag | null; shift: number; onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void }) {
  const meta = useTabMeta(tab);
  const { closeTab } = useApp.getState();
  const mine = drag?.id === tab.id;
  return (
    <div
      role="tab"
      data-tab={tab.id}
      aria-selected={active}
      onPointerDown={onPointerDown}
      onAuxClick={(e) => e.button === 1 && !only && closeTab(tab.id)}
      title={meta.title}
      style={{
        transform: mine ? `translateX(${drag.dx}px)` : shift ? `translateX(${shift}px)` : undefined,
        // Only animate while a drag is live, so committing the new order doesn't slide twice.
        transition: drag && (!mine || drag.settling) ? `transform ${SETTLE_MS}ms var(--ease-out)` : undefined,
      }}
      className={cn(
        "group/tab no-drag relative flex h-[30px] min-w-[44px] max-w-[200px] flex-1 cursor-default touch-none select-none items-center gap-2 rounded-[9px] pl-2.5 pr-1 text-sm",
        active ? "bg-[rgb(var(--surface-rgb))] font-medium text-fg shadow-raised" : "text-fg-2 hover:bg-hover hover:text-fg",
        mine && "z-10",
      )}
    >
      {divider && <span className="pointer-events-none absolute -left-[1.5px] top-2 h-3.5 w-px bg-stroke-strong" />}
      {meta.badge ? (
        <SubjectBadge icon={meta.badge.icon} color={meta.badge.color} size={17} />
      ) : (
        meta.icon && <Icon icon={meta.icon} size={15} weight={active ? "fill" : "regular"} />
      )}
      <span className="min-w-0 flex-1 truncate" dir="auto">
        {meta.title}
      </span>
      {!only && (
        <button
          type="button"
          aria-label={`Close ${meta.title}`}
          title="Close tab (Ctrl+W)"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => closeTab(tab.id)}
          className={cn("grid size-5 shrink-0 place-items-center rounded-md text-fg-3 transition-opacity hover:bg-press hover:text-fg focus-visible:opacity-100", active ? "opacity-80" : "opacity-0 group-hover/tab:opacity-80")}
        >
          <Icon icon={XIcon} size={11} weight="bold" />
        </button>
      )}
    </div>
  );
}

/** Browser-style tabs above the content panel (Settings → Appearance → Tabs): raised pills in a recessed track. */
export function TabStrip() {
  const tabs = useApp((s) => s.tabs);
  const activeTab = useApp((s) => s.activeTab);
  const [drag, setDrag] = useState<Drag | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const begin = (e: ReactPointerEvent<HTMLDivElement>, id: string, from: number) => {
    if (e.button !== 0) return;
    stop.current?.();
    useApp.getState().switchTab(id);
    const startX = e.clientX;
    const pointer = e.pointerId;
    const zoom = pageZoom();
    const rects = [...strip.current!.querySelectorAll<HTMLElement>("[data-tab]")].map((el) => el.getBoundingClientRect());
    const me = rects[from];
    const step = me.width + GAP * zoom;
    let cur: Drag | null = null;
    let timer = 0;

    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return;
      const raw = ev.clientX - startX;
      if (!cur && Math.abs(raw) < 5) return;
      const dx = Math.max(rects[0].left - me.left, Math.min(rects[rects.length - 1].right - me.right, raw));
      // Tabs share one width, so the slot is simply how many steps we've moved.
      const to = Math.max(0, Math.min(rects.length - 1, from + Math.round(dx / step)));
      cur = { id, from, to, dx: dx / zoom, width: step / zoom };
      setDrag(cur);
    };
    const detach = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", key, true);
    };
    const settle = (to: number) => {
      detach();
      if (!cur) return;
      setDrag({ ...cur, to, dx: (to - from) * cur.width, settling: true });
      const commit = () => {
        clearTimeout(timer);
        stop.current = null;
        if (to !== from) useApp.getState().moveTab(id, to);
        setDrag(null);
      };
      timer = window.setTimeout(commit, SETTLE_MS);
      stop.current = commit;
    };
    const up = (ev: PointerEvent) => ev.pointerId === pointer && settle(cur?.to ?? from);
    const cancel = () => settle(from);
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape" || !cur) return;
      ev.stopPropagation();
      cancel();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", key, true);
    stop.current = () => {
      detach();
      setDrag(null);
    };
  };

  const shiftFor = (i: number) => {
    if (!drag || i === drag.from) return 0;
    if (i > drag.from && i <= drag.to) return -drag.width;
    if (i < drag.from && i >= drag.to) return drag.width;
    return 0;
  };

  return (
    <div className="shrink-0 px-3 pb-1.5 pt-0.5">
      <div
        ref={strip}
        role="tablist"
        className="track flex h-[36px] items-center rounded-xl p-[3px]"
        style={{ gap: GAP }}
        onDoubleClick={(e) => e.target === e.currentTarget && useApp.getState().openTab()}
      >
        {tabs.map((t, i) => (
          <TabItem
            key={t.id}
            tab={t}
            active={t.id === activeTab}
            only={tabs.length === 1}
            divider={!drag && i > 0 && t.id !== activeTab && tabs[i - 1].id !== activeTab}
            drag={drag}
            shift={shiftFor(i)}
            onPointerDown={(e) => begin(e, t.id, i)}
          />
        ))}
        <button
          type="button"
          aria-label="New tab (Ctrl+T)"
          title="New tab (Ctrl+T)"
          onClick={() => useApp.getState().openTab()}
          className="grid size-[30px] shrink-0 place-items-center rounded-[9px] text-fg-3 transition-colors hover:bg-hover hover:text-fg"
        >
          <Icon icon={PlusIcon} size={14} />
        </button>
      </div>
    </div>
  );
}
