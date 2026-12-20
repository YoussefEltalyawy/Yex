import { FileTextIcon, GearSixIcon, PlusIcon, XIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useRow } from "@/lib/query";
import { type Tab, useApp } from "@/lib/store";
import { cn } from "@/lib/utils";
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

function TabItem({ tab, index, active, only, dragging, onDragStart, onDropAt }: { tab: Tab; index: number; active: boolean; only: boolean; dragging: boolean; onDragStart: () => void; onDropAt: (i: number) => void }) {
  const meta = useTabMeta(tab);
  const { switchTab, closeTab } = useApp.getState();
  return (
    <div
      role="tab"
      aria-selected={active}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={() => onDropAt(index)}
      onMouseDown={(e) => e.button === 0 && switchTab(tab.id)}
      onAuxClick={(e) => e.button === 1 && !only && closeTab(tab.id)}
      title={meta.title}
      className={cn(
        "group/tab no-drag relative flex h-[30px] min-w-[64px] max-w-[200px] flex-1 cursor-default select-none items-center gap-2 rounded-[10px] pl-2.5 pr-1 text-sm transition-[background,box-shadow,color] duration-150",
        active ? "bg-surface text-fg shadow-raised" : "text-fg-3 hover:bg-hover hover:text-fg-2",
        dragging && "opacity-50",
      )}
    >
      {meta.badge ? (
        <SubjectBadge icon={meta.badge.icon} color={meta.badge.color} size={15} />
      ) : (
        meta.icon && <Icon icon={meta.icon} size={15} weight={active ? "fill" : "regular"} className="shrink-0" />
      )}
      <span className="min-w-0 flex-1 truncate" dir="auto">
        {meta.title}
      </span>
      {!only && (
        <button
          type="button"
          aria-label={`Close ${meta.title}`}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => closeTab(tab.id)}
          className={cn("grid size-5 shrink-0 place-items-center rounded-md text-fg-3 hover:bg-press hover:text-fg", active ? "opacity-70" : "opacity-0 group-hover/tab:opacity-70")}
        >
          <Icon icon={XIcon} size={11} weight="bold" />
        </button>
      )}
    </div>
  );
}

/** Browser-style tabs above the content panel (Settings → Appearance → Tabs). */
export function TabStrip() {
  const tabs = useApp((s) => s.tabs);
  const activeTab = useApp((s) => s.activeTab);
  const [drag, setDrag] = useState<string | null>(null);
  return (
    <div
      role="tablist"
      className="flex h-10 shrink-0 items-center gap-1 px-3 pt-1.5"
      onDoubleClick={(e) => e.target === e.currentTarget && useApp.getState().openTab()}
    >
      {tabs.map((t, i) => (
        <TabItem
          key={t.id}
          tab={t}
          index={i}
          active={t.id === activeTab}
          only={tabs.length === 1}
          dragging={drag === t.id}
          onDragStart={() => setDrag(t.id)}
          onDropAt={(to) => {
            if (drag) useApp.getState().moveTab(drag, to);
            setDrag(null);
          }}
        />
      ))}
      <button
        type="button"
        aria-label="New tab (Ctrl+T)"
        title="New tab (Ctrl+T)"
        onClick={() => useApp.getState().openTab()}
        className="grid size-[30px] shrink-0 place-items-center rounded-[10px] text-fg-3 transition-colors hover:bg-hover hover:text-fg"
      >
        <Icon icon={PlusIcon} size={15} />
      </button>
    </div>
  );
}
