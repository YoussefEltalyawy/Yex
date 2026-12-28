import { ArchiveIcon, ArrowLineLeftIcon, ArrowLineRightIcon, FileTextIcon, GearSixIcon, PlusIcon, SubtractSquareIcon, XIcon, XSquareIcon } from "@phosphor-icons/react";
import { type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { useRow } from "@/lib/query";
import { type Tab, useApp, useTabsInBar } from "@/lib/store";
import { cn, pageZoom } from "@/lib/utils";
import { navItems } from "@/modules/registry";
import { Icon, type IconType } from "@/ui/core";
import { SubjectBadge } from "@/ui/icons";
import { Menu, type MenuItem, useContextMenu } from "@/ui/overlay";

/** Title + icon for a tab, resolving subject/lesson names. */
function useTabMeta(tab: Tab): { title: string; icon?: IconType; badge?: { icon: string; color: string } } {
  const { name, params } = tab.route;
  const { data: subject } = useRow("subject", name === "subject" ? params.id : undefined);
  const { data: lesson } = useRow("lesson", name === "lesson" ? params.id : undefined);
  const { data: lessonSubject } = useRow("subject", lesson?.subject_id ?? undefined);
  if (name === "subject" && subject) return { title: subject.name, badge: { icon: subject.icon, color: subject.color } };
  if (name === "lesson" && lesson) return { title: lesson.name, badge: lessonSubject ? { icon: lessonSubject.icon, color: lessonSubject.color } : undefined };
  if (name === "settings") return { title: "Settings", icon: GearSixIcon };
  if (name === "archive") return { title: "Archive", icon: ArchiveIcon };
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

const RESIZE_MS = 220;
const GLIDE_MS = 260;
const EASE = "cubic-bezier(0.4, 0, 0.2, 1)";
const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const GONE = { width: "0px", minWidth: "0px", paddingLeft: "0px", paddingRight: "0px", marginRight: `${-GAP}px`, opacity: 0 };

/** Opening a page drops frames in the very moment a tab grows or shrinks: step by at most one frame's worth, so it never jumps. */
function stepped(motion: Animation, duration: number) {
  motion.pause();
  let last = performance.now();
  const step = () => {
    if (motion.playState !== "paused") return;
    const now = performance.now();
    const at = Number(motion.currentTime ?? 0) + Math.min(now - last, 20);
    last = now;
    if (at >= duration) return motion.finish();
    motion.currentTime = at;
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  return motion;
}

interface TabItemProps {
  tab: Tab;
  active: boolean;
  only: boolean;
  /** Grow in on mount; false for the tabs already there when the strip appears. */
  enter: boolean;
  closing: boolean;
  onGone: (id: string) => void;
  drag: Drag | null;
  shift: number;
  /** Many tabs open: keep little more than the icons. */
  dense: boolean;
  /** Its right-click menu is open. */
  marked: boolean;
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onContextMenu: (e: ReactMouseEvent) => void;
}

function TabItem({ tab, active, only, enter, closing, onGone, drag, shift, dense, marked, onPointerDown, onContextMenu }: TabItemProps) {
  const meta = useTabMeta(tab);
  const { closeTab } = useApp.getState();
  const mine = drag?.id === tab.id;
  const el = useRef<HTMLDivElement>(null);
  const width = useRef<number | null>(null);
  const motion = useRef<Animation | null>(null);

  // Grows in, shrinks away, and eases to its new width when the name changes.
  useLayoutEffect(() => {
    const node = el.current!;
    const from = ["running", "paused"].includes(motion.current?.playState ?? "") ? node.offsetWidth : width.current;
    motion.current?.cancel();
    const to = node.offsetWidth;
    width.current = to;
    // While the tab changes width its whole name is there and gets uncovered; it only gets dots if it can't fit at the end.
    const label = node.querySelector<HTMLElement>(".tab-name")!;
    node.toggleAttribute("data-resizing", label.scrollWidth <= label.clientWidth);
    const timing = { duration: calm() ? 1 : RESIZE_MS, easing: EASE };
    if (closing) {
      motion.current = stepped(node.animate([{ width: `${from ?? to}px` }, GONE], { ...timing, fill: "forwards" }), timing.duration);
      motion.current.onfinish = () => onGone(tab.id);
    } else if (from == null) {
      if (enter) motion.current = stepped(node.animate([GONE, { width: `${to}px` }], timing), timing.duration);
    } else if (Math.abs(from - to) > 0.5) {
      motion.current = stepped(node.animate([{ width: `${from}px` }, { width: `${to}px` }], timing), timing.duration);
    }
    const moving = motion.current;
    if (moving?.playState === "running" || moving?.playState === "paused") moving.finished.then(() => motion.current === moving && node.removeAttribute("data-resizing")).catch(() => {});
    else node.removeAttribute("data-resizing");
  }, [meta.title, closing]);

  return (
    <div
      ref={el}
      role="tab"
      data-tab={closing ? undefined : tab.id}
      data-closable={only || closing ? undefined : ""}
      aria-selected={active}
      inert={closing}
      onPointerDown={onPointerDown}
      onContextMenu={onContextMenu}
      onAuxClick={(e) => e.button === 1 && !only && closeTab(tab.id)}
      title={meta.title}
      style={{
        transform: mine ? `translateX(${drag.dx}px)` : shift ? `translateX(${shift}px)` : undefined,
        // Only animate while a drag is live, so committing the new order doesn't slide twice.
        transition: drag && (!mine || drag.settling) ? `transform ${SETTLE_MS}ms var(--ease-out)` : undefined,
      }}
      className={cn(
        "tab group/tab relative flex max-w-[200px] cursor-default touch-none select-none items-center gap-2 overflow-hidden whitespace-nowrap text-sm font-medium",
        dense ? "min-w-[31px] px-2" : "min-w-[42px] px-3",
        active ? "text-fg" : marked ? "bg-hover text-fg" : "text-fg-3 hover:bg-hover hover:text-fg",
        mine ? "z-20" : drag ? "z-0" : "z-10",
      )}
    >
      {meta.badge ? (
        <SubjectBadge icon={meta.badge.icon} color={meta.badge.color} size={17} />
      ) : (
        meta.icon && <Icon icon={meta.icon} size={15} weight={active ? "fill" : "regular"} />
      )}
      <span key={meta.title} className="tab-name anim-fade min-w-0 truncate" dir="auto">
        {meta.title}
      </span>
      {!only && (
        <button
          type="button"
          aria-label={`Close ${meta.title}`}
          title="Close tab (Ctrl+W)"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => closeTab(tab.id)}
          className="absolute right-1.5 top-1/2 grid size-[18px] -translate-y-1/2 place-items-center rounded-md text-fg-3 opacity-0 transition-[opacity,background-color,color] duration-150 hover:bg-press hover:text-fg focus-visible:opacity-100 group-hover/tab:opacity-100"
        >
          <Icon icon={XIcon} size={11} weight="bold" />
        </button>
      )}
    </div>
  );
}

/** Browser-style tabs above the content panel (Settings → Appearance → Tabs), in one of three looks drawn by `.tabs` in index.css. */
export function TabStrip() {
  const tabs = useApp((s) => s.tabs);
  const activeTab = useApp((s) => s.activeTab);
  const look = useApp((s) => s.tabLook);
  const inBar = useTabsInBar();
  // Empty space in the bar moves the window (and double-click maximizes), as in any title bar.
  const dragWindow = inBar ? { "data-tauri-drag-region": true } : {};
  const [drag, setDrag] = useState<Drag | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const ctx = useContextMenu();
  const [menuTab, setMenuTab] = useState("");
  const menuItems = (): MenuItem[] => {
    const { closeTab, closeTabsAround, closeAllTabs } = useApp.getState();
    const at = tabs.findIndex((t) => t.id === menuTab);
    const only = tabs.length === 1;
    return [
      { label: "Close", icon: XIcon, hint: menuTab === activeTab && !only ? "Ctrl+W" : undefined, disabled: only, onSelect: () => closeTab(menuTab) },
      { label: "Close others", icon: SubtractSquareIcon, disabled: only, onSelect: () => closeTabsAround(menuTab, "both") },
      { label: "Close to the left", icon: ArrowLineLeftIcon, disabled: at <= 0, onSelect: () => closeTabsAround(menuTab, "left") },
      { label: "Close to the right", icon: ArrowLineRightIcon, disabled: at === tabs.length - 1, onSelect: () => closeTabsAround(menuTab, "right") },
      { separator: true, label: "" },
      { label: "Close all", icon: XSquareIcon, disabled: only && tabs[0].route.name === "home", onSelect: closeAllTabs },
    ];
  };

  // Closed tabs stay on screen, after the tab they followed, until they have shrunk away.
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const rows = useRef<{ tab: Tab; open: boolean }[] | null>(null);
  const prev = rows.current;
  const merged = tabs.map((tab) => ({ tab, open: true }));
  for (const [i, r] of (prev ?? []).entries()) {
    if (tabs.some((t) => t.id === r.tab.id)) continue;
    const after = i ? merged.findIndex((m) => m.tab.id === prev![i - 1].tab.id) : -1;
    merged.splice(after + 1, 0, { tab: r.tab, open: false });
  }
  const gone = useCallback((id: string) => {
    rows.current = rows.current!.filter((r) => r.open || r.tab.id !== id);
    redraw();
  }, []);

  // The highlight is pinned to the open tab wherever it is (growing, shrinking, dragged), and glides when another opens.
  const highlight = useRef<HTMLDivElement>(null);
  const pin = useRef<{ id: string; x: number; w: number; from: { x: number; w: number }; start: number; until: number; frame: number } | null>(null);
  const follow = useCallback((id: string) => {
    const place = () => {
      const p = pin.current!;
      const box = strip.current;
      const tab = box?.querySelector<HTMLElement>(`[data-tab="${p.id}"]`);
      if (!box || !tab || !highlight.current) return;
      const zoom = pageZoom();
      const r = tab.getBoundingClientRect();
      const t = Math.min(1, (performance.now() - p.start) / GLIDE_MS);
      const k = 1 - (1 - t) ** 3;
      p.x = p.from.x + ((r.left - box.getBoundingClientRect().left) / zoom - p.from.x) * k;
      p.w = p.from.w + (r.width / zoom - p.from.w) * k;
      highlight.current.style.left = `${p.x}px`;
      highlight.current.style.width = `${p.w}px`;
    };
    const loop = () => {
      place();
      const p = pin.current!;
      p.frame = performance.now() < p.until ? requestAnimationFrame(loop) : 0;
    };
    const now = performance.now();
    const p = pin.current;
    if (!p) pin.current = { id, x: 0, w: 0, from: { x: 0, w: 0 }, start: -GLIDE_MS, until: 0, frame: 0 };
    else if (p.id !== id) Object.assign(p, { id, from: { x: p.x, w: p.w }, start: calm() ? -GLIDE_MS : now });
    pin.current!.until = now + GLIDE_MS + 60;
    cancelAnimationFrame(pin.current!.frame);
    loop();
  }, []);
  useLayoutEffect(() => {
    rows.current = merged;
    follow(activeTab);
  });
  useEffect(() => {
    // Names load late and the window resizes: neither redraws the strip.
    const watch = new ResizeObserver(() => follow(useApp.getState().activeTab));
    watch.observe(strip.current!);
    for (const el of strip.current!.querySelectorAll("[data-tab]")) watch.observe(el);
    return () => watch.disconnect();
  }, [tabs.length, follow]);
  useEffect(() => () => cancelAnimationFrame(pin.current?.frame ?? 0), []);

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
      // Tabs differ in width: one is passed once our leading edge crosses its middle.
      const middle = (r: DOMRect) => (r.left + r.right) / 2;
      let to = from;
      while (to < rects.length - 1 && me.right + dx > middle(rects[to + 1])) to++;
      while (to > 0 && to <= from && me.left + dx < middle(rects[to - 1])) to--;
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
      const dx = to > from ? rects[to].right - me.right : rects[to].left - me.left;
      setDrag({ ...cur, to, dx: dx / zoom, settling: true });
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
    <div {...dragWindow} className={cn("shrink-0 px-3 pb-1 transition-[padding] duration-[240ms] ease-out [overflow-x:clip]", inBar ? "pt-[5.75px]" : "pt-0.5")}>
      <div
        ref={strip}
        {...dragWindow}
        role="tablist"
        data-look={look}
        className="tabs relative flex items-center"
        style={{ gap: GAP }}
        onDoubleClick={(e) => !inBar && e.target === e.currentTarget && useApp.getState().openTab()}
      >
        <div ref={highlight} className={cn("tab-highlight", drag && "z-10")} />
        {merged.map(({ tab, open }) => {
          const i = tabs.indexOf(tab);
          return (
            <TabItem
              key={tab.id}
              tab={tab}
              active={tab.id === activeTab}
              only={tabs.length === 1}
              enter={!!prev}
              closing={!open}
              onGone={gone}
              drag={drag}
              shift={open ? shiftFor(i) : 0}
              dense={tabs.length > 12}
              marked={ctx.open && menuTab === tab.id}
              onPointerDown={(e) => begin(e, tab.id, i)}
              onContextMenu={(e) => {
                setMenuTab(tab.id);
                ctx.onContextMenu(e);
              }}
            />
          );
        })}
        <button
          type="button"
          aria-label="New tab (Ctrl+T)"
          title="New tab (Ctrl+T)"
          onClick={() => useApp.getState().openTab()}
          className="grid size-7 shrink-0 self-center place-items-center rounded-lg text-fg-3 transition-colors hover:bg-hover hover:text-fg"
        >
          <Icon icon={PlusIcon} size={14} />
        </button>
      </div>
      <Menu open={ctx.open} onClose={ctx.close} anchor={ctx.anchor} point={ctx.point} items={menuItems()} />
    </div>
  );
}
