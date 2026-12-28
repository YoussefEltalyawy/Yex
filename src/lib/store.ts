import { create } from "zustand";
import { play } from "./sound";
import { type ClockStyle, clockStyle, setClockStyle } from "./time";

export interface Route {
  name: string;
  params: Record<string, string>;
}

export type ThemePref = "system" | "light" | "dark";
export type WindowMaterial = "solid" | "mica" | "acrylic";
/** Pebble: floating capsule. Ink: raised tab with a line under its name. Folio: tab resting on a line across the page. */
export type TabLook = "pebble" | "ink" | "folio";
export type ColorPalette = "classic" | "yex" | "navy-accent";

function parseHash(): Route {
  const raw = location.hash.replace(/^#\/?/, "");
  const [name, qs] = raw.split("?");
  return { name: name || "home", params: Object.fromEntries(new URLSearchParams(qs ?? "")) };
}

const toHash = (r: Route) => {
  const qs = new URLSearchParams(r.params).toString();
  return `#/${r.name}${qs ? `?${qs}` : ""}`;
};

export interface Tab {
  id: string;
  route: Route;
  back: Route[];
  forward: Route[];
}

const newTabId = () => Math.random().toString(36).slice(2, 10);
const TABS_KEY = "yex-tabs-state";
function loadTabs(initial: Route): { tabs: Tab[]; activeTab: string } {
  try {
    const raw = JSON.parse(localStorage.getItem(TABS_KEY) ?? "null") as { tabs: { id: string; route: Route }[]; active: string } | null;
    if (raw?.tabs?.length) {
      const tabs = raw.tabs.map((t) => ({ id: t.id, route: t.route, back: [], forward: [] }));
      const active = tabs.find((t) => t.id === raw.active) ?? tabs[0];
      active.route = initial; // the hash wins for the active tab
      return { tabs, activeTab: active.id };
    }
  } catch {
    /* fall through */
  }
  const id = newTabId();
  return { tabs: [{ id, route: initial, back: [], forward: [] }], activeTab: id };
}

interface AppState {
  route: Route;
  back: Route[];
  forward: Route[];
  navigate: (name: string, params?: Record<string, string>, opts?: { replace?: boolean }) => void;
  goBack: () => void;
  goForward: () => void;
  theme: ThemePref;
  dark: boolean;
  setTheme: (t: ThemePref) => void;
  material: WindowMaterial;
  setMaterial: (m: WindowMaterial) => void;
  acrylicTint: number;
  setAcrylicTint: (v: number) => void;
  colorPalette: ColorPalette;
  setColorPalette: (p: ColorPalette) => void;
  zoom: number;
  setZoom: (z: number) => void;
  /** Force dark caption buttons (e.g. dark focus scenes). */
  chromeDark: boolean;
  /** Global "log a mistake" dialog; lessonId preselects the lesson. */
  mistakeDialog: { lessonId?: string } | null;
  paletteOpen: boolean;
  setPalette: (open: boolean) => void;
  /** The search pill in the top bar; Ctrl+K works either way. */
  searchBar: boolean;
  /** AM/PM or 24-hour times. */
  clock: ClockStyle;
  setClock: (clock: ClockStyle) => void;
  setSearchBar: (on: boolean) => void;
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
  expanded: Record<string, boolean>;
  toggleExpanded: (id: string, value?: boolean) => void;
  /** Optional browser-style tabs. route/back/forward always mirror the active tab. */
  tabsEnabled: boolean;
  setTabsEnabled: (on: boolean) => void;
  tabLook: TabLook;
  setTabLook: (look: TabLook) => void;
  tabs: Tab[];
  activeTab: string;
  openTab: (route?: Route, opts?: { background?: boolean }) => void;
  closeTab: (id: string) => void;
  /** Closes the tabs around this one, which opens if the open tab was among them. */
  closeTabsAround: (id: string, side: "left" | "right" | "both") => void;
  /** Leaves one fresh Home tab. */
  closeAllTabs: () => void;
  switchTab: (id: string) => void;
  cycleTab: (dir: 1 | -1) => void;
  moveTab: (id: string, toIndex: number) => void;
}

const media = window.matchMedia("(prefers-color-scheme: dark)");
const storedTheme = (localStorage.getItem("yex-theme") as ThemePref) || "system";
const resolve = (t: ThemePref) => (t === "system" ? media.matches : t === "dark");

const initialRoute = parseHash();
const initialTabs = loadTabs(initialRoute);

export const useApp = create<AppState>((set, get) => ({
  route: initialRoute,
  back: [],
  forward: [],
  navigate(name, params = {}, opts) {
    const cur = get().route;
    const next = { name, params };
    if (toHash(cur) === toHash(next)) return;
    history.replaceState(null, "", toHash(next));
    if (!opts?.replace && cur.name !== next.name) play("nav");
    set(opts?.replace ? { route: next } : { route: next, back: [...get().back.slice(-50), cur], forward: [] });
  },
  goBack() {
    const { back, route, forward } = get();
    const prev = back.at(-1);
    if (!prev) return;
    play("nav");
    history.replaceState(null, "", toHash(prev));
    set({ route: prev, back: back.slice(0, -1), forward: [route, ...forward] });
  },
  goForward() {
    const { back, route, forward } = get();
    const [next, ...rest] = forward;
    if (!next) return;
    history.replaceState(null, "", toHash(next));
    set({ route: next, back: [...back, route], forward: rest });
  },
  theme: storedTheme,
  dark: resolve(storedTheme),
  setTheme(theme) {
    localStorage.setItem("yex-theme", theme);
    set({ theme, dark: resolve(theme) });
  },
  material: ((localStorage.getItem("yex-material") as WindowMaterial) || "mica"),
  setMaterial(material) {
    localStorage.setItem("yex-material", material);
    set({ material });
  },
  acrylicTint: Number(localStorage.getItem("yex-acrylic-tint") || "0.38"),
  setAcrylicTint(acrylicTint) {
    const v = Math.max(0.12, Math.min(0.82, Math.round(acrylicTint * 100) / 100));
    localStorage.setItem("yex-acrylic-tint", String(v));
    set({ acrylicTint: v });
  },
  colorPalette: ((localStorage.getItem("yex-palette") as ColorPalette) || "classic"),
  setColorPalette(colorPalette) {
    localStorage.setItem("yex-palette", colorPalette);
    set({ colorPalette });
  },
  zoom: Number(localStorage.getItem("yex-zoom") || "1"),
  setZoom(z) {
    const v = Math.max(0.7, Math.min(1.75, Math.round(z * 20) / 20));
    localStorage.setItem("yex-zoom", String(v));
    set({ zoom: v });
  },
  chromeDark: false,
  mistakeDialog: null,
  paletteOpen: false,
  setPalette: (paletteOpen) => set({ paletteOpen }),
  clock: clockStyle(),
  setClock(clock) {
    setClockStyle(clock);
    set({ clock });
  },
  searchBar: localStorage.getItem("yex-search-bar") !== "off",
  setSearchBar(searchBar) {
    localStorage.setItem("yex-search-bar", searchBar ? "on" : "off");
    set({ searchBar });
  },
  sidebarCollapsed: localStorage.getItem("yex-sidebar") === "collapsed",
  toggleSidebar() {
    const v = !get().sidebarCollapsed;
    localStorage.setItem("yex-sidebar", v ? "collapsed" : "open");
    set({ sidebarCollapsed: v });
  },
  tabsEnabled: localStorage.getItem("yex-tabs") === "on",
  setTabsEnabled(on) {
    localStorage.setItem("yex-tabs", on ? "on" : "off");
    set({ tabsEnabled: on });
  },
  tabLook: (["pebble", "ink", "folio"] as const).find((l) => l === localStorage.getItem("yex-tab-look")) ?? "folio",
  setTabLook(tabLook) {
    localStorage.setItem("yex-tab-look", tabLook);
    set({ tabLook });
  },
  ...initialTabs,
  openTab(route, opts) {
    const s = get();
    const tab: Tab = { id: newTabId(), route: route ?? { name: "home", params: {} }, back: [], forward: [] };
    const tabs = [...withActiveSaved(s), tab];
    if (opts?.background) return set({ tabs });
    play("nav");
    history.replaceState(null, "", toHash(tab.route));
    set({ tabs, activeTab: tab.id, route: tab.route, back: [], forward: [] });
  },
  closeTab(id) {
    const s = get();
    if (s.tabs.length <= 1) return;
    const tabs = withActiveSaved(s);
    const i = tabs.findIndex((t) => t.id === id);
    tabs.splice(i, 1);
    if (id !== s.activeTab) return set({ tabs });
    const next = tabs[Math.min(i, tabs.length - 1)];
    history.replaceState(null, "", toHash(next.route));
    set({ tabs, activeTab: next.id, route: next.route, back: next.back, forward: next.forward });
  },
  closeTabsAround(id, side) {
    const s = get();
    const at = s.tabs.findIndex((t) => t.id === id);
    if (at < 0) return;
    const tabs = withActiveSaved(s).filter((_, i) => i === at || (side === "left" ? i > at : side === "right" && i < at));
    if (tabs.length === s.tabs.length) return;
    if (tabs.some((t) => t.id === s.activeTab)) return set({ tabs });
    const next = tabs.find((t) => t.id === id)!;
    history.replaceState(null, "", toHash(next.route));
    set({ tabs, activeTab: id, route: next.route, back: next.back, forward: next.forward });
  },
  closeAllTabs() {
    const tab: Tab = { id: newTabId(), route: { name: "home", params: {} }, back: [], forward: [] };
    history.replaceState(null, "", toHash(tab.route));
    set({ tabs: [tab], activeTab: tab.id, route: tab.route, back: [], forward: [] });
  },
  switchTab(id) {
    const s = get();
    if (id === s.activeTab) return;
    const tabs = withActiveSaved(s);
    const next = tabs.find((t) => t.id === id);
    if (!next) return;
    play("click");
    history.replaceState(null, "", toHash(next.route));
    set({ tabs, activeTab: id, route: next.route, back: next.back, forward: next.forward });
  },
  cycleTab(dir) {
    const { tabs, activeTab } = get();
    const i = tabs.findIndex((t) => t.id === activeTab);
    get().switchTab(tabs[(i + dir + tabs.length) % tabs.length].id);
  },
  moveTab(id, toIndex) {
    const tabs = withActiveSaved(get());
    const from = tabs.findIndex((t) => t.id === id);
    if (from < 0) return;
    const [t] = tabs.splice(from, 1);
    tabs.splice(Math.max(0, Math.min(toIndex, tabs.length)), 0, t);
    set({ tabs });
  },
  expanded: JSON.parse(localStorage.getItem("yex-expanded") ?? "{}"),
  toggleExpanded(id, value) {
    const expanded = { ...get().expanded, [id]: value ?? !get().expanded[id] };
    localStorage.setItem("yex-expanded", JSON.stringify(expanded));
    set({ expanded });
  },
}));

/** Copy of tabs with the live route/history written back into the active tab. */
function withActiveSaved(s: AppState): Tab[] {
  return s.tabs.map((t) => (t.id === s.activeTab ? { ...t, route: s.route, back: s.back, forward: s.forward } : t));
}

// Keep the active tab in sync with navigation and persist tab routes.
useApp.subscribe((s, prev) => {
  if (s.route !== prev.route && s.activeTab === prev.activeTab) {
    useApp.setState({ tabs: s.tabs.map((t) => (t.id === s.activeTab ? { ...t, route: s.route, back: s.back, forward: s.forward } : t)) });
    return;
  }
  if (s.tabs !== prev.tabs || s.activeTab !== prev.activeTab) {
    localStorage.setItem(TABS_KEY, JSON.stringify({ tabs: s.tabs.map((t) => ({ id: t.id, route: t.route })), active: s.activeTab }));
  }
});

media.addEventListener("change", () => useApp.setState((s) => ({ dark: resolve(s.theme) })));
window.addEventListener("hashchange", () => {
  const r = parseHash();
  if (toHash(r) !== toHash(useApp.getState().route)) useApp.getState().navigate(r.name, r.params);
});

export const navigate = (name: string, params?: Record<string, string>) => useApp.getState().navigate(name, params);

/** Without the search box the tabs move up into the top bar, like a browser's. */
export const useTabsInBar = () => useApp((s) => s.tabsEnabled && !s.searchBar);
