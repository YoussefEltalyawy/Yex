import {
  Add01Icon,
  ArrowReloadHorizontalIcon,
  Cancel01Icon,
  Clock01Icon,
  ImageAdd01Icon,
  Moon02Icon,
  NextIcon,
  PaintBoardIcon,
  PauseIcon,
  PlayIcon,
  Settings02Icon,
  StopIcon,
  Sun03Icon,
  VolumeHighIcon,
  VolumeOffIcon,
} from "@hugeicons/core-free-icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { PageHeader } from "@/app/PageHeader";
import { backend } from "@/lib/backend";
import { fmtClock, fmtMinutes, startOfDay } from "@/lib/dates";
import { useList, useSettings } from "@/lib/query";
import { play } from "@/lib/sound";
import { useApp } from "@/lib/store";
import { toast } from "@/lib/toast";
import type { TimerMode } from "@/lib/types";
import { cn } from "@/lib/utils";
import type { PageProps } from "@/modules/types";
import { Button, Icon, IconButton } from "@/ui/core";
import { Popover, Segmented, usePopover } from "@/ui/overlay";
import { CLOCK_STYLES, type ClockStyle, FocusClock } from "./clocks";
import { useTimerView } from "./hooks";
import { TaskPicker } from "./parts";
import { type BuiltinSceneKey, detectImageDark, SceneCanvas, SCENES } from "./scenes";
import { MODE_LABEL, PHASE_LABEL, timer, type TimerSettings, useTimer } from "./timer";

export interface SavedSceneImage {
  id: string;
  path: string;
  name: string;
  dark: boolean;
}

type SceneSelection = BuiltinSceneKey | `img:${string}`;

const GALLERY_KEY = "yex-focus-gallery";
const ACTIVE_SCENE_KEY = "yex-focus-scene3";
const CLOCK_STYLE_KEY = "yex-focus-clock";

function loadInitialGallery(): SavedSceneImage[] {
  try {
    const raw = localStorage.getItem(GALLERY_KEY);
    if (raw) return JSON.parse(raw) as SavedSceneImage[];
    // Migrate legacy single custom image if present
    const legacy = localStorage.getItem("yex-focus-image");
    if (legacy) {
      const migrated: SavedSceneImage[] = [{ id: "legacy-1", path: legacy, name: "Saved image", dark: true }];
      localStorage.setItem(GALLERY_KEY, JSON.stringify(migrated));
      return migrated;
    }
  } catch {
    /* ignore */
  }
  return [];
}

function loadInitialScene(gallery: SavedSceneImage[]): SceneSelection {
  const s3 = localStorage.getItem(ACTIVE_SCENE_KEY);
  if (s3) {
    if (s3 in SCENES) return s3 as BuiltinSceneKey;
    if (s3.startsWith("img:") && gallery.some((g) => `img:${g.id}` === s3)) return s3 as SceneSelection;
  }
  const s2 = localStorage.getItem("yex-focus-scene2");
  if (s2 === "custom" && gallery[0]) return `img:${gallery[0].id}`;
  if (s2 && s2 in SCENES) return s2 as BuiltinSceneKey;
  return "paper";
}

function NumberField({ label, value, onChange, suffix = "min" }: { label: string; value: number; onChange: (v: number) => void; suffix?: string }) {
  return (
    <label className="flex h-8 items-center justify-between gap-3 rounded-lg px-2 text-base hover:bg-hover">
      <span className="text-fg-2">{label}</span>
      <span className="flex items-center gap-1.5">
        <input
          type="number"
          min={1}
          max={240}
          value={value}
          onChange={(e) => onChange(Math.max(1, Math.min(240, Number(e.target.value) || 1)))}
          className="h-6 w-12 rounded-md bg-hover text-center text-sm tabular outline-none focus:bg-selected"
        />
        <span className="w-6 text-xs text-fg-4">{suffix}</span>
      </span>
    </label>
  );
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button onClick={() => onChange(!value)} className="flex h-8 w-full items-center justify-between rounded-lg px-2 text-base hover:bg-hover">
      <span className="text-fg-2">{label}</span>
      <span className={cn("relative h-[18px] w-8 rounded-full transition-colors", value ? "bg-accent" : "bg-press")}>
        <span className={cn("absolute top-[2px] size-[14px] rounded-full bg-white shadow transition-[left] duration-200", value ? "left-[16px]" : "left-[2px]")} />
      </span>
    </button>
  );
}

function SettingsPopover() {
  const p = usePopover();
  const s = useTimer((x) => x.settings);
  const set = (patch: Partial<TimerSettings>) => timer.setSettings(patch);
  return (
    <>
      <IconButton ref={p.ref} icon={Settings02Icon} label="Timer settings" size="md" onClick={p.toggle} />
      <Popover open={p.open} onClose={p.close} anchor={p.ref} align="end" className="w-[280px] p-1.5">
        <div className="px-2 pb-1 pt-1 text-xs font-medium text-fg-3">Pomodoro</div>
        <NumberField label="Focus" value={s.focus} onChange={(focus) => set({ focus })} />
        <NumberField label="Short break" value={s.short} onChange={(short) => set({ short })} />
        <NumberField label="Long break" value={s.long} onChange={(long) => set({ long })} />
        <NumberField label="Long break every" value={s.longEvery} suffix="" onChange={(longEvery) => set({ longEvery })} />
        <div className="mx-2 my-1 h-px bg-stroke" />
        <NumberField label="Countdown" value={s.countdown} onChange={(countdown) => set({ countdown })} />
        <NumberField label="Flow focus" value={s.flowFocus} onChange={(flowFocus) => set({ flowFocus })} />
        <NumberField label="Flow break" value={s.flowBreak} onChange={(flowBreak) => set({ flowBreak })} />
        <div className="mx-2 my-1 h-px bg-stroke" />
        <Toggle label="Auto-start breaks" value={s.autoBreaks} onChange={(autoBreaks) => set({ autoBreaks })} />
        <Toggle label="Auto-start focus" value={s.autoFocus} onChange={(autoFocus) => set({ autoFocus })} />
        <Toggle label="Sound" value={s.sound} onChange={(sound) => set({ sound })} />
      </Popover>
    </>
  );
}

/* ---------------- Clock Style Picker ---------------- */

function ClockStylePreview({ style }: { style: ClockStyle }) {
  if (style === "flip")
    return (
      <div className="flex items-center gap-1">
        {["25", "00"].map((v) => (
          <span key={v} className="relative grid h-7 w-7 place-items-center rounded-md bg-[#1c1d22] text-[11px] font-bold text-white tabular">
            {v}
            <span className="absolute inset-x-0 top-1/2 h-px bg-black/70" />
          </span>
        ))}
      </div>
    );
  if (style === "matrix")
    return (
      <div className="grid grid-cols-7 gap-[2px] rounded-md bg-fg/8 px-2 py-1.5">
        {Array.from({ length: 21 }, (_, i) => (
          <span key={i} className={cn("size-[3px] rounded-[1px] bg-fg", [0, 1, 2, 4, 5, 6, 7, 9, 11, 13, 14, 15, 16, 18, 19, 20].includes(i) ? "opacity-85" : "opacity-15")} />
        ))}
      </div>
    );
  if (style === "gauge")
    return (
      <svg width="34" height="26" viewBox="0 0 34 26">
        <path d="M 5 22 A 13 13 0 1 1 29 22" fill="none" stroke="currentColor" strokeOpacity="0.18" strokeWidth="3" strokeLinecap="round" />
        <path d="M 5 22 A 13 13 0 1 1 25 8" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
    );
  if (style === "pie")
    return (
      <svg width="26" height="26" viewBox="0 0 26 26">
        <circle cx="13" cy="13" r="11" fill="currentColor" fillOpacity="0.12" />
        <path d="M 13 13 L 13 2 A 11 11 0 1 1 4 19 Z" fill="currentColor" fillOpacity="0.8" />
      </svg>
    );
  if (style === "bar")
    return (
      <div className="flex items-center gap-[2px]">
        {Array.from({ length: 8 }, (_, i) => (
          <span key={i} className={cn("h-4 w-1.5 rounded-[2px] bg-fg", i < 5 ? "opacity-85" : "opacity-15")} />
        ))}
      </div>
    );
  return <span className="font-quote text-[19px] font-light tracking-tight tabular">25:00</span>;
}

function ClockStylePicker({ value, onChange }: { value: ClockStyle; onChange: (s: ClockStyle) => void }) {
  const p = usePopover();
  return (
    <>
      <IconButton ref={p.ref} icon={Clock01Icon} label="Clock style" size="md" onClick={p.toggle} />
      <Popover open={p.open} onClose={p.close} anchor={p.ref} align="end" className="w-[310px] p-2.5">
        <div className="px-1 pb-2 text-xs font-semibold">Clock style</div>
        <div className="grid grid-cols-2 gap-1.5">
          {CLOCK_STYLES.map((c) => {
            const active = c.key === value;
            return (
              <button
                key={c.key}
                onClick={() => {
                  play("click");
                  onChange(c.key);
                }}
                className={cn(
                  "flex flex-col items-start gap-2 rounded-xl p-2.5 text-left transition-colors",
                  active ? "bg-selected shadow-[inset_0_0_0_1.5px_var(--color-fg)]" : "bg-surface-2 hover:bg-hover",
                )}
              >
                <div className="flex h-8 w-full items-center justify-center text-fg">
                  <ClockStylePreview style={c.key} />
                </div>
                <div>
                  <div className="text-xs font-semibold text-fg">{c.label}</div>
                  <div className="text-2xs text-fg-3">{c.hint}</div>
                </div>
              </button>
            );
          })}
        </div>
      </Popover>
    </>
  );
}

/* ---------------- Scene & Saved Image Library Picker ---------------- */

type SceneTab = "all" | "ascii" | "atmosphere" | "images";

function ScenePicker({
  selection,
  gallery,
  onSelect,
  onUploadFiles,
  onDeleteImage,
  onToggleImageDark,
}: {
  selection: SceneSelection;
  gallery: SavedSceneImage[];
  onSelect: (s: SceneSelection) => void;
  onUploadFiles: (files: FileList) => void;
  onDeleteImage: (id: string) => void;
  onToggleImageDark: (id: string) => void;
}) {
  const p = usePopover();
  const file = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<SceneTab>("all");

  const builtinKeys = (Object.keys(SCENES) as BuiltinSceneKey[]).filter((k) => {
    if (tab === "ascii") return SCENES[k].category === "ascii";
    if (tab === "atmosphere") return SCENES[k].category === "atmosphere";
    if (tab === "images") return false;
    return true;
  });

  const showGallery = tab === "all" || tab === "images";

  return (
    <>
      <IconButton ref={p.ref} icon={PaintBoardIcon} label="Scenes & backgrounds" size="md" onClick={p.toggle} />
      <Popover open={p.open} onClose={p.close} anchor={p.ref} align="end" className="w-[440px] p-3">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <Segmented<SceneTab>
            size="sm"
            value={tab}
            onChange={setTab}
            options={[
              { value: "all", label: "All" },
              { value: "ascii", label: "ASCII" },
              { value: "atmosphere", label: "Scenes" },
              { value: "images", label: `Saved${gallery.length ? ` (${gallery.length})` : ""}` },
            ]}
          />
          <Button size="xs" variant="outline" icon={ImageAdd01Icon} onClick={() => file.current?.click()}>
            Upload
          </Button>
        </div>

        <div className="max-h-[420px] space-y-3 overflow-y-auto p-1">
          {showGallery && (
            <div>
              <div className="mb-1.5 flex items-center justify-between px-1">
                <span className="text-2xs font-semibold uppercase tracking-[0.08em] text-fg-3">Your saved images</span>
                {gallery.length > 0 && (
                  <button onClick={() => file.current?.click()} className="flex items-center gap-1 text-2xs font-medium text-accent hover:underline">
                    <Icon icon={Add01Icon} size={11} /> Add more
                  </button>
                )}
              </div>
              {gallery.length === 0 ? (
                <button
                  onClick={() => file.current?.click()}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-stroke-strong bg-surface-2/60 px-3 py-4 text-xs font-medium text-fg-3 transition-colors hover:bg-hover hover:text-fg-2"
                >
                  <Icon icon={ImageAdd01Icon} size={15} />
                  Upload wallpapers or art — saved here to switch anytime
                </button>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {gallery.map((img) => {
                    const key: SceneSelection = `img:${img.id}`;
                    const active = selection === key;
                    const url = backend().fileUrl(img.path);
                    return (
                      <div
                        key={img.id}
                        onClick={() => {
                          play("click");
                          onSelect(key);
                        }}
                        className={cn(
                          "group relative cursor-default overflow-hidden rounded-xl bg-surface-2 text-left shadow-raised transition-transform hover:-translate-y-0.5",
                          active && "ring-2 ring-accent ring-offset-2 ring-offset-surface",
                        )}
                      >
                        <span className="relative block h-16 overflow-hidden bg-surface-2">
                          <img src={url} alt={img.name} className="size-full object-cover" loading="lazy" />
                        </span>
                        <span className="block px-2 py-1.5">
                          <span className="block truncate text-xs font-semibold">{img.name}</span>
                          <span className="block text-2xs text-fg-3">{img.dark ? "Light clock" : "Dark clock"}</span>
                        </span>
                        <span className="absolute right-1 top-1 flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                          <button
                            type="button"
                            title={img.dark ? "Switch to dark clock text" : "Switch to light clock text"}
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleImageDark(img.id);
                            }}
                            className="grid size-5 place-items-center rounded-md bg-black/65 text-white backdrop-blur-sm hover:bg-black/85"
                          >
                            <Icon icon={img.dark ? Sun03Icon : Moon02Icon} size={11} />
                          </button>
                          <button
                            type="button"
                            title="Remove saved image"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteImage(img.id);
                            }}
                            className="grid size-5 place-items-center rounded-md bg-black/65 text-white backdrop-blur-sm hover:bg-danger"
                          >
                            <Icon icon={Cancel01Icon} size={11} />
                          </button>
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {builtinKeys.length > 0 && (
            <div>
              {showGallery && <div className="mb-1.5 px-1 text-2xs font-semibold uppercase tracking-[0.08em] text-fg-3">Built-in scenes</div>}
              <div className="grid grid-cols-3 gap-2">
                {builtinKeys.map((k) => {
                  const active = selection === k;
                  return (
                    <button
                      key={k}
                      onClick={() => {
                        play("click");
                        onSelect(k);
                      }}
                      className={cn(
                        "group overflow-hidden rounded-xl bg-surface text-left shadow-raised transition-transform hover:-translate-y-0.5",
                        active && "ring-2 ring-accent ring-offset-2 ring-offset-surface",
                      )}
                    >
                      <span className="relative block h-16 overflow-hidden bg-surface-2">
                        {p.open && <SceneCanvas scene={k} preview />}
                      </span>
                      <span className="block px-2 py-1.5">
                        <span className="block truncate text-xs font-semibold">{SCENES[k].label}</span>
                        <span className="block truncate text-2xs text-fg-3">{SCENES[k].hint}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <input
          ref={file}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,image/svg+xml,image/*"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files?.length) onUploadFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </Popover>
    </>
  );
}

/* ---------------- Focus Page ---------------- */

export default function FocusPage(_: PageProps) {
  const t = useTimerView();
  const appDark = useApp((s) => s.dark);
  const { data: settingsData } = useSettings();
  const [gallery, setGallery] = useState<SavedSceneImage[]>(loadInitialGallery);
  const [selection, setSelection] = useState<SceneSelection>(() => loadInitialScene(loadInitialGallery()));
  const [clockStyle, setClockStyle] = useState<ClockStyle>(() => (localStorage.getItem(CLOCK_STYLE_KEY) as ClockStyle) || "default");
  const [tick, setTick] = useState(() => localStorage.getItem("yex-focus-tick") === "on");

  // Hydrate gallery from SQLite kv settings if localStorage was cleared
  useEffect(() => {
    const remote = settingsData?.["focus.gallery"] as SavedSceneImage[] | undefined;
    if (Array.isArray(remote) && remote.length > 0 && gallery.length === 0) {
      setGallery(remote);
      localStorage.setItem(GALLERY_KEY, JSON.stringify(remote));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsData]);

  const saveGallery = (next: SavedSceneImage[]) => {
    setGallery(next);
    localStorage.setItem(GALLERY_KEY, JSON.stringify(next));
    void backend().setSetting("focus.gallery", next);
  };

  const selectScene = (next: SceneSelection) => {
    setSelection(next);
    localStorage.setItem(ACTIVE_SCENE_KEY, next);
  };

  const selectClockStyle = (next: ClockStyle) => {
    setClockStyle(next);
    localStorage.setItem(CLOCK_STYLE_KEY, next);
  };

  const handleUploadFiles = async (files: FileList) => {
    const added: SavedSceneImage[] = [];
    for (const f of Array.from(files)) {
      if (!f.type.startsWith("image/") && !/\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(f.name)) continue;
      try {
        const ext = (f.type.split("/")[1] || f.name.split(".").pop() || "png").toLowerCase().replace("jpeg", "jpg").replace("svg+xml", "svg");
        const path = await backend().saveAttachment(new Uint8Array(await f.arrayBuffer()), ext);
        const isDark = await detectImageDark(backend().fileUrl(path));
        const cleanName = f.name.replace(/\.[^.]+$/, "").slice(0, 28) || "Custom scene";
        added.push({ id: crypto.randomUUID(), path, name: cleanName, dark: isDark });
      } catch (err) {
        toast(`Couldn't save image: ${err}`, { tone: "danger" });
      }
    }
    if (!added.length) return;
    const next = [...added, ...gallery];
    saveGallery(next);
    selectScene(`img:${added[0].id}`);
    play("pop");
    toast(added.length === 1 ? "Scene saved to your library" : `${added.length} scenes saved to your library`);
  };

  const handleDeleteImage = (id: string) => {
    const next = gallery.filter((g) => g.id !== id);
    saveGallery(next);
    if (selection === `img:${id}`) selectScene(next[0] ? `img:${next[0].id}` : "paper");
  };

  const handleToggleImageDark = (id: string) => {
    saveGallery(gallery.map((g) => (g.id === id ? { ...g, dark: !g.dark } : g)));
  };

  const activeCustom = selection.startsWith("img:") ? gallery.find((g) => `img:${g.id}` === selection) ?? null : null;
  const builtinKey: BuiltinSceneKey = !activeCustom && selection in SCENES ? (selection as BuiltinSceneKey) : "paper";
  const builtinScene: BuiltinSceneKey | "custom" = activeCustom ? "custom" : builtinKey;
  const dark = activeCustom ? activeCustom.dark : builtinKey === "paper" ? appDark : SCENES[builtinKey].dark;

  const since = useMemo(() => startOfDay().toISOString(), []);
  const { data: sessions = [] } = useList("focus_session", { filter: { kind: "focus", started_at: { gte: since } }, order_by: "started_at" });
  const todayMin = sessions.reduce((a, s) => a + s.duration_sec, 0) / 60;
  const running = t.status === "running";
  const display = t.mode === "stopwatch" ? t.elapsed : t.remaining;
  const longEvery = t.settings.longEvery;
  const whole = Math.floor(display);

  // Optional mechanical tick each second, like a desk clock.
  const lastTick = useRef(whole);
  useEffect(() => {
    if (running && tick && whole !== lastTick.current) play("flip");
    lastTick.current = whole;
  }, [whole, running, tick]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, [contenteditable='true']")) return;
      if (e.code === "Space" && !e.ctrlKey) {
        e.preventDefault();
        timer.toggle();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    document.title = t.status === "idle" ? "YEX" : `${fmtClock(display)} · ${PHASE_LABEL[t.phase]} — YEX`;
    return () => void (document.title = "YEX");
  }, [display, t.status, t.phase]);

  const glass = dark ? "bg-white/10 text-white shadow-[inset_0_0_0_1px_rgb(255_255_255/0.12)] backdrop-blur-md" : "";

  return (
    <div
      onDragOver={(e) => {
        if (Array.from(e.dataTransfer?.types ?? []).includes("Files")) e.preventDefault();
      }}
      onDrop={(e) => {
        if (e.dataTransfer?.files?.length) {
          e.preventDefault();
          void handleUploadFiles(e.dataTransfer.files);
        }
      }}
      className={cn("relative flex h-full flex-col overflow-hidden", builtinScene === "paper" ? "bg-transparent" : "bg-canvas", dark && "dark")}
    >
      <SceneCanvas scene={builtinScene} imageUrl={activeCustom ? backend().fileUrl(activeCustom.path) : null} />
      <PageHeader
        crumbs={[{ label: "Focus" }]}
        transparent
        className={dark ? "text-white" : ""}
        actions={
          <>
            <IconButton
              icon={tick ? VolumeHighIcon : VolumeOffIcon}
              label={tick ? "Ticking clock: on" : "Ticking clock: off"}
              size="md"
              onClick={() => (setTick(!tick), localStorage.setItem("yex-focus-tick", tick ? "off" : "on"))}
            />
            <ClockStylePicker value={clockStyle} onChange={selectClockStyle} />
            <ScenePicker
              selection={selection}
              gallery={gallery}
              onSelect={selectScene}
              onUploadFiles={handleUploadFiles}
              onDeleteImage={handleDeleteImage}
              onToggleImageDark={handleToggleImageDark}
            />
            <SettingsPopover />
          </>
        }
      />

      <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center px-6 pb-12">
        <Segmented<TimerMode>
          value={t.mode}
          onChange={(m) => timer.setMode(m)}
          options={(Object.keys(MODE_LABEL) as TimerMode[]).map((m) => ({ value: m, label: MODE_LABEL[m] }))}
          className={cn("mb-7", glass)}
        />

        <div className={cn("mb-3 text-xs font-semibold uppercase tracking-[0.22em]", dark ? "text-white/60" : "text-fg-3")}>
          {t.mode === "stopwatch" ? "Stopwatch" : PHASE_LABEL[t.phase]}
        </div>

        <FocusClock
          style={clockStyle}
          seconds={display}
          progress={t.progress}
          mode={t.mode}
          dark={dark}
          running={running}
          paused={t.status === "paused"}
        />

        {t.mode === "pomodoro" && (
          <div className="mt-5 flex gap-1.5" title={`Round ${(t.cycle % longEvery) + 1} of ${longEvery}`}>
            {Array.from({ length: longEvery }, (_, i) => (
              <span
                key={i}
                className={cn(
                  "h-1.5 rounded-full bg-current transition-all duration-500",
                  i < t.cycle % longEvery ? "w-5" : i === t.cycle % longEvery && t.status !== "idle" ? "w-5 opacity-50" : "w-1.5 opacity-20",
                  dark ? "text-white" : "text-fg",
                )}
              />
            ))}
          </div>
        )}

        <TaskPicker className={cn("mt-7 text-md", glass, dark && "hover:bg-white/15")} />

        <div className="mt-7 flex items-center gap-3">
          <IconButton icon={ArrowReloadHorizontalIcon} label="Reset" size="lg" className={cn("rounded-full", glass)} onClick={timer.reset} disabled={t.status === "idle" && t.elapsed === 0} />
          <button
            onClick={timer.toggle}
            className={cn(
              "flex h-12 min-w-[160px] items-center justify-center gap-2 rounded-full px-6 text-md font-semibold transition-all duration-200 hover:scale-[1.03] active:scale-95",
              dark ? "bg-white text-black shadow-[0_8px_30px_rgb(0_0_0/0.35)]" : "bg-fg text-canvas shadow-[0_6px_20px_-6px_rgb(0_0_0/0.4)]",
            )}
          >
            <Icon icon={running ? PauseIcon : PlayIcon} size={18} strokeWidth={2} />
            {running ? "Pause" : t.status === "paused" ? "Resume" : t.phase === "focus" ? "Start" : "Start break"}
          </button>
          {t.mode === "stopwatch" || t.status !== "idle" ? (
            <IconButton icon={StopIcon} label="Finish & log" size="lg" className={cn("rounded-full", glass)} onClick={() => timer.finish()} disabled={t.elapsed < 1} />
          ) : (
            <IconButton icon={NextIcon} label="Skip to next phase" size="lg" className={cn("rounded-full", glass)} onClick={timer.skip} />
          )}
        </div>
      </div>

      <div className={cn("pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between px-6 pb-5 text-sm", dark ? "text-white/70" : "text-fg-3")}>
        <div>
          <span className={cn("text-lg font-semibold tabular", dark ? "text-white" : "text-fg")}>{fmtMinutes(todayMin)}</span> focused today · {sessions.length} {sessions.length === 1 ? "session" : "sessions"}
        </div>
        <div className="font-quote text-[15px] italic" title="Through hardships to the stars">
          Per aspera ad astra
        </div>
      </div>
    </div>
  );
}
