import { Suspense, useEffect, useState } from "react";
import { ahead, loadAhead, whenIdle } from "@/lib/ahead";
import { backend, isTauri } from "@/lib/backend";
import { invalidateAll, useSetting } from "@/lib/query";
import type { ClockStyle } from "@/lib/time";
import { navigate, useApp, useTabsInBar } from "@/lib/store";
import { TimerEngine } from "@/modules/focus/hooks";
import { initFocusStateSync, useFocusRemote } from "@/modules/focus/remote";
import { timer } from "@/modules/focus/timer";
import { navItems, pages } from "@/modules/registry";
import { prepareSounds } from "@/lib/sound";
import { cn } from "@/lib/utils";
import { Empty } from "@/ui/core";
import { Toaster } from "@/ui/Toaster";
import { PageHeader } from "./PageHeader";
import { Sidebar } from "./Sidebar";
import { Collapse } from "@/ui/Motion";
import { TabStrip } from "./TabStrip";
import { TopBar } from "./TopBar";

// Both bring the note editor or the math engine with them, so they stay out of the first screen's code.
const CommandPalette = ahead(async () => ({ default: (await import("./CommandPalette")).CommandPalette }));
const MistakeEditor = ahead(async () => ({ default: (await import("@/modules/study/mistakes")).MistakeEditor }));

/** False until first needed, then true for good, so closing can still animate. */
function useOnceNeeded(needed: boolean) {
  const [on, setOn] = useState(needed);
  if (needed && !on) setOn(true);
  return on || needed;
}

function useThemeSync() {
  const dark = useApp((s) => s.dark);
  const material = useApp((s) => s.material);
  const acrylicTint = useApp((s) => s.acrylicTint);
  const colorPalette = useApp((s) => s.colorPalette);
  const zoom = useApp((s) => s.zoom);

  useEffect(() => {
    document.documentElement.style.zoom = zoom === 1 ? "" : String(zoom);
  }, [zoom]);

  useEffect(() => {
    document.documentElement.style.setProperty("--acrylic-alpha", String(acrylicTint));
  }, [acrylicTint]);

  useEffect(() => {
    document.documentElement.dataset.palette = colorPalette;
  }, [colorPalette]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    document.documentElement.dataset.material = material;
    if (!isTauri) return;
    import("@tauri-apps/api/window").then(async ({ getCurrentWindow, Effect }) => {
      const w = getCurrentWindow();
      await w.setTheme(dark ? "dark" : "light").catch(() => {});
      if (material === "acrylic") await w.setEffects({ effects: [Effect.Acrylic] }).catch(() => {});
      else if (material === "mica") await w.setEffects({ effects: [Effect.Mica] }).catch(() => {});
      else await w.clearEffects().catch(() => {});
    });
  }, [dark, material]);
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const app = useApp.getState();
      const mod = e.ctrlKey || e.metaKey;
      const typing = (e.target as HTMLElement)?.closest("input, textarea, [contenteditable='true']");
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        app.setPalette(!app.paletteOpen);
      } else if (app.tabsEnabled && mod && !e.shiftKey && e.code === "KeyT") {
        e.preventDefault();
        app.openTab();
      } else if (app.tabsEnabled && mod && e.code === "KeyW") {
        e.preventDefault();
        app.closeTab(app.activeTab);
      } else if (app.tabsEnabled && e.ctrlKey && e.key === "Tab") {
        e.preventDefault();
        app.cycleTab(e.shiftKey ? -1 : 1);
      } else if (mod && e.key === "\\") {
        e.preventDefault();
        app.toggleSidebar();
      } else if (mod && e.shiftKey && e.code === "Space") {
        e.preventDefault();
        timer.toggle();
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "m") {
        e.preventDefault();
        useApp.setState({ mistakeDialog: { lessonId: app.route.name === "lesson" ? app.route.params.id : undefined } });
      } else if (mod && !e.shiftKey && e.key.toLowerCase() === "j") {
        e.preventDefault();
        navigate("journal");
      } else if (mod && !e.shiftKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        navigate("tasks", { new: String(Date.now()) });
      } else if (mod && (e.code === "Equal" || e.code === "NumpadAdd")) {
        e.preventDefault();
        app.setZoom(app.zoom + 0.05);
      } else if (mod && (e.code === "Minus" || e.code === "NumpadSubtract")) {
        e.preventDefault();
        app.setZoom(app.zoom - 0.05);
      } else if (mod && (e.code === "Digit0" || e.code === "Numpad0")) {
        e.preventDefault();
        app.setZoom(1);
      } else if (mod && /^[1-9]$/.test(e.key) && navItems[Number(e.key) - 1]) {
        e.preventDefault();
        navigate(navItems[Number(e.key) - 1].route);
      } else if (e.altKey && e.key === "ArrowLeft" && !typing) app.goBack();
      else if (e.altKey && e.key === "ArrowRight" && !typing) app.goForward();
    };
    const onMouse = (e: MouseEvent) => {
      if (e.button === 3) useApp.getState().goBack();
      if (e.button === 4) useApp.getState().goForward();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mouseup", onMouse);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mouseup", onMouse);
    };
  }, []);
}

function PageHost() {
  const route = useApp((s) => s.route);
  const Page = pages[route.name];
  if (!Page)
    return (
      <>
        <PageHeader crumbs={[{ label: "Not found" }]} />
        <Empty title="Nothing here" hint={`There's no page called “${route.name}”.`} />
      </>
    );
  return (
    <Suspense fallback={<PageHeader crumbs={[{ label: "" }]} />}>
      <div key={`${route.name}:${route.params.id ?? ""}`} className="anim-page flex min-h-0 flex-1 flex-col">
        <Page params={route.params} />
      </div>
    </Suspense>
  );
}

export function Shell() {
  const mistakeDialog = useApp((s) => s.mistakeDialog);
  const tabsEnabled = useApp((s) => s.tabsEnabled);
  const tabsInBar = useTabsInBar();
  const collapsed = useApp((s) => s.sidebarCollapsed);
  useThemeSync();
  useShortcuts();
  useFocusRemote();
  // Changed on the iPhone or by an agent.
  const [clock] = useSetting<ClockStyle | null>("app.clock", null);
  useEffect(() => {
    if ((clock === "12" || clock === "24") && clock !== useApp.getState().clock) useApp.getState().setClock(clock);
  }, [clock]);
  useEffect(() => backend().onExternalChange(invalidateAll), []);
  useEffect(() => initFocusStateSync(), []);
  // The first screen comes first; the other pages and the sounds are made ready behind it.
  useEffect(() => {
    const t = setTimeout(() => {
      loadAhead();
      whenIdle(prepareSounds());
    }, 600);
    return () => clearTimeout(t);
  }, []);
  const paletteNeeded = useOnceNeeded(useApp((s) => s.paletteOpen));
  const editorNeeded = useOnceNeeded(!!mistakeDialog);
  // Block the browser context menu except in editable fields (native-app feel).
  useEffect(() => {
    const h = (e: MouseEvent) => !(e.target as HTMLElement).closest("input, textarea, [contenteditable='true'], .selectable") && e.preventDefault();
    window.addEventListener("contextmenu", h);
    return () => window.removeEventListener("contextmenu", h);
  }, []);

  return (
    <div className="flex h-full flex-col bg-canvas">
      <TopBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <div className={cn("flex min-w-0 flex-1 flex-col transition-[margin] duration-[240ms] ease-out", tabsInBar && "-mt-[43px]")}>
          {/* In the bar, the strip clears the window buttons (plus a strip to drag the window by) and, over a narrow sidebar, the back buttons. */}
          <div className={cn("shrink-0 transition-[margin] duration-200 ease-out", tabsInBar && "relative z-10 mr-[178px]", tabsInBar && collapsed && "ml-[34px]")}>
            <Collapse open={tabsEnabled}>
              <TabStrip />
            </Collapse>
          </div>
          <main className="relative isolate flex min-w-0 flex-1 flex-col overflow-hidden rounded-tl-[14px]">
            <PageHost />
          </main>
        </div>
      </div>
      <Suspense fallback={null}>
        {paletteNeeded && <CommandPalette />}
        {editorNeeded && <MistakeEditor open={!!mistakeDialog} onClose={() => useApp.setState({ mistakeDialog: null })} lessonId={mistakeDialog?.lessonId} />}
      </Suspense>
      <Toaster />
      <TimerEngine />
    </div>
  );
}
