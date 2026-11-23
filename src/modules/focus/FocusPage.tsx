import { ArrowReloadHorizontalIcon, Image01Icon, NextIcon, PaintBoardIcon, PauseIcon, PlayIcon, Settings02Icon, StopIcon, VolumeHighIcon, VolumeOffIcon } from "@hugeicons/core-free-icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { PageHeader } from "@/app/PageHeader";
import { backend } from "@/lib/backend";
import { fmtClock, fmtMinutes, startOfDay } from "@/lib/dates";
import { useList } from "@/lib/query";
import { play } from "@/lib/sound";
import type { TimerMode } from "@/lib/types";
import { cn } from "@/lib/utils";
import type { PageProps } from "@/modules/types";
import { Icon, IconButton } from "@/ui/core";
import { Odometer } from "@/ui/Motion";
import { Popover, Segmented, usePopover } from "@/ui/overlay";
import { useTimerView } from "./hooks";
import { TaskPicker } from "./parts";
import { SceneCanvas, type SceneKey, SCENES } from "./scenes";
import { MODE_LABEL, PHASE_LABEL, timer, type TimerSettings, useTimer } from "./timer";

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


function ScenePicker({ scene, image, onChange, onImage }: { scene: SceneKey; image: string | null; onChange: (s: SceneKey) => void; onImage: (rel: string) => void }) {
  const p = usePopover();
  const file = useRef<HTMLInputElement>(null);
  return (
    <>
      <IconButton ref={p.ref} icon={PaintBoardIcon} label="Scene" size="md" onClick={p.toggle} />
      <Popover open={p.open} onClose={p.close} anchor={p.ref} align="end" className="w-[400px] p-2.5">
        <div className="px-1 pb-2 text-xs font-semibold">Scene</div>
        <div className="grid grid-cols-3 gap-2">
          {(Object.keys(SCENES) as SceneKey[]).map((k) => (
            <button
              key={k}
              onClick={() => (k === "custom" && !image ? file.current?.click() : (play("click"), onChange(k)))}
              className={cn("group overflow-hidden rounded-xl text-left shadow-raised transition-transform hover:-translate-y-0.5", k === scene && "ring-2 ring-accent ring-offset-2 ring-offset-surface")}
            >
              <span className="relative block h-16 overflow-hidden bg-surface-2">
                {p.open && <SceneCanvas scene={k} image={k === "custom" && image ? backend().fileUrl(image) : null} />}
                {k === "custom" && !image && (
                  <span className="absolute inset-0 grid place-items-center text-white/80">
                    <Icon icon={Image01Icon} size={20} />
                  </span>
                )}
              </span>
              <span className="block px-2 py-1.5">
                <span className="block text-xs font-semibold">{SCENES[k].label}</span>
                <span className="block text-2xs text-fg-3">{SCENES[k].hint}</span>
              </span>
            </button>
          ))}
        </div>
        <button onClick={() => file.current?.click()} className="mt-2 flex h-8 w-full items-center justify-center gap-2 rounded-lg text-sm font-medium text-fg-2 hover:bg-hover">
          <Icon icon={Image01Icon} size={15} /> {image ? "Change your image…" : "Use your own image…"}
        </button>
        <input
          ref={file}
          type="file"
          accept="image/*"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const ext = (f.type.split("/")[1] || "png").replace("jpeg", "jpg");
            onImage(await backend().saveAttachment(new Uint8Array(await f.arrayBuffer()), ext));
            e.target.value = "";
          }}
        />
      </Popover>
    </>
  );
}

/** Analog stopwatch dial: 60 ticks, a sweeping second hand and a minute arc. */
function Dial({ seconds, dark }: { seconds: number; dark: boolean }) {
  const s = seconds % 60;
  const m = (seconds / 60) % 60;
  const ink = dark ? "rgb(255 255 255" : "rgb(var(--fg-rgb)";
  return (
    <svg viewBox="0 0 200 200" className="pointer-events-none absolute inset-0 size-full">
      {Array.from({ length: 60 }, (_, i) => {
        const a = (i / 60) * Math.PI * 2;
        const r1 = i % 5 === 0 ? 86 : 90;
        const lit = i <= Math.floor(s);
        return <line key={i} x1={100 + Math.sin(a) * r1} y1={100 - Math.cos(a) * r1} x2={100 + Math.sin(a) * 95} y2={100 - Math.cos(a) * 95} stroke={`${ink} / ${lit ? 0.85 : 0.18})`} strokeWidth={i % 5 === 0 ? 1.6 : 0.8} strokeLinecap="round" />;
      })}
      <circle cx="100" cy="100" r="80" fill="none" stroke={`${ink} / 0.08)`} strokeWidth="1" />
      <circle cx="100" cy="100" r="80" fill="none" stroke="rgb(var(--accent-rgb))" strokeWidth="1.5" strokeDasharray={`${(m / 60) * 502.6} 502.6`} transform="rotate(-90 100 100)" strokeLinecap="round" />
      <g style={{ transform: `rotate(${Math.floor(s) * 6}deg)`, transformOrigin: "100px 100px", transition: "transform 250ms cubic-bezier(0.34,1.5,0.64,1)" }}>
        <line x1="100" y1="26" x2="100" y2="2" stroke="#e5484d" strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="100" cy="2.5" r="2.2" fill="#e5484d" />
      </g>
    </svg>
  );
}

export default function FocusPage(_: PageProps) {
  const t = useTimerView();
  const [scene, setScene] = useState<SceneKey>(() => {
    const s = localStorage.getItem("yex-focus-scene2") as SceneKey;
    return s && s in SCENES ? s : "paper";
  });
  const [image, setImage] = useState<string | null>(() => localStorage.getItem("yex-focus-image"));
  const [tick, setTick] = useState(() => localStorage.getItem("yex-focus-tick") === "on");
  useEffect(() => localStorage.setItem("yex-focus-scene2", scene), [scene]);
  const since = useMemo(() => startOfDay().toISOString(), []);
  const { data: sessions = [] } = useList("focus_session", { filter: { kind: "focus", started_at: { gte: since } }, order_by: "started_at" });
  const todayMin = sessions.reduce((a, s) => a + s.duration_sec, 0) / 60;
  const dark = SCENES[scene].dark;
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
    <div className={cn("relative flex h-full flex-col overflow-hidden bg-canvas", dark && "dark")}>
      <SceneCanvas scene={scene} image={image ? backend().fileUrl(image) : null} />
      <PageHeader
        crumbs={[{ label: "Focus" }]}
        transparent
        className={dark ? "text-white" : ""}
        actions={
          <>
            <IconButton icon={tick ? VolumeHighIcon : VolumeOffIcon} label={tick ? "Ticking clock: on" : "Ticking clock: off"} size="md" onClick={() => (setTick(!tick), localStorage.setItem("yex-focus-tick", tick ? "off" : "on"))} />
            <ScenePicker scene={scene} image={image} onChange={setScene} onImage={(rel) => (setImage(rel), localStorage.setItem("yex-focus-image", rel), setScene("custom"))} />
            <SettingsPopover />
          </>
        }
      />
      <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center px-6 pb-12">
        <Segmented<TimerMode>
          value={t.mode}
          onChange={(m) => timer.setMode(m)}
          options={(Object.keys(MODE_LABEL) as TimerMode[]).map((m) => ({ value: m, label: MODE_LABEL[m] }))}
          className={cn("mb-8", glass)}
        />
        {t.mode !== "stopwatch" && <div className={cn("mb-1 text-xs font-semibold uppercase tracking-[0.22em]", dark ? "text-white/60" : "text-fg-3")}>{PHASE_LABEL[t.phase]}</div>}
        <div className="relative grid place-items-center">
          {t.mode === "stopwatch" && (
            <div className="absolute size-[340px]">
              <Dial seconds={t.elapsed} dark={dark} />
            </div>
          )}
          <div
            className={cn(
              "relative select-none font-quote font-light leading-none tracking-[-0.04em] transition-opacity duration-300",
              t.mode === "stopwatch" ? "py-[120px] text-[76px]" : "text-[150px]",
              t.status === "paused" && "opacity-50",
              dark ? "text-white drop-shadow-[0_2px_24px_rgb(0_0_0/0.35)]" : "text-fg",
            )}
            style={running && t.mode !== "stopwatch" ? { animation: "float-slow 6s ease-in-out infinite" } : undefined}
          >
            <Odometer value={fmtClock(display)} />
          </div>
        </div>
        {t.mode !== "stopwatch" && (
          <div className={cn("mt-6 h-[3px] w-[380px] max-w-full overflow-hidden rounded-full", dark ? "bg-white/15" : "bg-press")}>
            <div className={cn("h-full rounded-full transition-[width] duration-500 ease-linear", dark ? "bg-white" : "bg-fg")} style={{ width: `${t.progress * 100}%` }} />
          </div>
        )}
        {t.mode === "pomodoro" && (
          <div className="mt-4 flex gap-1.5" title={`Round ${(t.cycle % longEvery) + 1} of ${longEvery}`}>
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
        <TaskPicker className={cn("mt-8 text-md", glass, dark && "hover:bg-white/15")} />

        <div className="mt-8 flex items-center gap-3">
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
