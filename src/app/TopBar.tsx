import { CaretLeftIcon, CaretRightIcon, MagnifyingGlassIcon, SidebarSimpleIcon } from "@phosphor-icons/react";
import { isTauri } from "@/lib/backend";
import { useApp, useTabsInBar } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Icon, IconButton, Kbd } from "@/ui/core";
import { WindowControls } from "./WindowControls";

/** Craft-style global bar: navigation left, search pill centered, window controls right. */
export function TopBar() {
  const back = useApp((s) => s.back.length > 0);
  const fwd = useApp((s) => s.forward.length > 0);
  const search = useApp((s) => s.searchBar);
  const tabs = useTabsInBar();
  const folio = useApp((s) => s.tabLook === "folio");
  return (
    <header data-tauri-drag-region className={cn("relative flex shrink-0 items-center gap-0.5 pl-3 transition-[height] duration-[240ms] ease-out", tabs ? "h-[43px]" : search ? "h-11" : "h-9")}>
      {/* Level with the names in the tabs beside it (Folio tabs stand on the bar's lower edge). */}
      <div className={cn("flex items-center gap-0.5 transition-transform duration-[240ms] ease-out", tabs && (folio ? "translate-y-[2px]" : "translate-y-px"))}>
        <IconButton icon={SidebarSimpleIcon} label="Toggle sidebar (Ctrl+\)" size="sm" onClick={() => useApp.getState().toggleSidebar()} />
        <IconButton icon={CaretLeftIcon} label="Back (Alt+←)" size="sm" disabled={!back} onClick={() => useApp.getState().goBack()} />
        <IconButton icon={CaretRightIcon} label="Forward (Alt+→)" size="sm" disabled={!fwd} onClick={() => useApp.getState().goForward()} />
      </div>
      <div data-tauri-drag-region className="pointer-events-none absolute inset-x-0 flex justify-center">
        <button
          inert={!search}
          onClick={() => useApp.getState().setPalette(true)}
          className={cn(
            "flex h-[30px] w-[min(440px,40vw)] items-center gap-2 rounded-xl px-3 text-base text-fg-3 shadow-[inset_0_0_0_1px_var(--color-stroke)] transition-[background,box-shadow,color,opacity,scale] duration-200 hover:bg-surface hover:text-fg-2 hover:shadow-raised",
            search ? "pointer-events-auto" : "scale-95 opacity-0",
          )}
        >
          <Icon icon={MagnifyingGlassIcon} size={15} />
          <span className="flex-1 text-left">Search or jump to…</span>
          <Kbd>Ctrl K</Kbd>
        </button>
      </div>
      <div data-tauri-drag-region className="flex-1" />
      <WindowControls className={cn("relative self-start", !isTauri && "hidden")} />
    </header>
  );
}
