import { CaretLeftIcon, CaretRightIcon, MagnifyingGlassIcon, SidebarSimpleIcon } from "@phosphor-icons/react";
import { isTauri } from "@/lib/backend";
import { useApp } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Icon, IconButton, Kbd } from "@/ui/core";
import { WindowControls } from "./WindowControls";

/** Craft-style global bar: navigation left, search pill centered, window controls right. */
export function TopBar() {
  const back = useApp((s) => s.back.length > 0);
  const fwd = useApp((s) => s.forward.length > 0);
  return (
    <header data-tauri-drag-region className="drag relative flex h-11 shrink-0 items-center gap-0.5 pl-3">
      <div className="no-drag flex items-center gap-0.5">
        <IconButton icon={SidebarSimpleIcon} label="Toggle sidebar (Ctrl+\)" size="sm" onClick={() => useApp.getState().toggleSidebar()} />
        <IconButton icon={CaretLeftIcon} label="Back (Alt+←)" size="sm" disabled={!back} onClick={() => useApp.getState().goBack()} />
        <IconButton icon={CaretRightIcon} label="Forward (Alt+→)" size="sm" disabled={!fwd} onClick={() => useApp.getState().goForward()} />
      </div>
      <div data-tauri-drag-region className="pointer-events-none absolute inset-x-0 flex justify-center">
        <button
          onClick={() => useApp.getState().setPalette(true)}
          className="no-drag pointer-events-auto flex h-[30px] w-[min(440px,40vw)] items-center gap-2 rounded-xl px-3 text-base text-fg-3 shadow-[inset_0_0_0_1px_var(--color-stroke)] transition-[background,box-shadow,color] duration-150 hover:bg-surface hover:text-fg-2 hover:shadow-raised"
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
