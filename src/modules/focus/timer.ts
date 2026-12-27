import { create } from "zustand";
import { backend, isTauri } from "@/lib/backend";
import { invalidateAll } from "@/lib/query";
import { toast } from "@/lib/toast";
import type { Id, PartTime, TimerMode } from "@/lib/types";
import { play } from "@/lib/sound";
import { useApp } from "@/lib/store";
import { addTime, type Part, retime, type Round } from "./partTimes";

export type Phase = "focus" | "short" | "long";
export type Status = "idle" | "running" | "paused";

export interface TimerSettings {
  focus: number;
  short: number;
  long: number;
  longEvery: number;
  countdown: number;
  flowFocus: number;
  flowBreak: number;
  autoBreaks: boolean;
  autoFocus: boolean;
  sound: boolean;
}

export const DEFAULT_SETTINGS: TimerSettings = {
  focus: 25,
  short: 5,
  long: 15,
  longEvery: 4,
  countdown: 60,
  flowFocus: 52,
  flowBreak: 17,
  autoBreaks: true,
  autoFocus: false,
  sound: true,
};

export const MODE_LABEL: Record<TimerMode, string> = { pomodoro: "Pomodoro", countdown: "Countdown", stopwatch: "Stopwatch", flow: "52 / 17" };
export const PHASE_LABEL: Record<Phase, string> = { focus: "Focus", short: "Short break", long: "Long break" };

interface TimerState {
  mode: TimerMode;
  phase: Phase;
  status: Status;
  runStartedAt: number | null;
  runMonoAt: number | null;
  accumulated: number;
  sessionStartedAt: string | null;
  taskId: Id | null;
  subjectId: Id | null;
  /** The subtask being worked on, and the clock when it began. */
  part: Part | null;
  partMark: number;
  /** Time of the parts before it, in the session still running. */
  parts: PartTime[];
  /** Seconds of the clock already saved to the task before this one. */
  loggedSec: number;
  /** Sessions of this task already saved in the same sitting (Pomodoro rounds). */
  rounds: Round[];
  roundsAt: number;
  cycle: number;
  settings: TimerSettings;
}

const KEY = "yex-timer";
const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<TimerState> | null;

function initialState(): TimerState {
  const base: TimerState = {
    mode: "pomodoro",
    phase: "focus",
    status: "idle",
    runStartedAt: null,
    runMonoAt: null,
    accumulated: 0,
    sessionStartedAt: null,
    taskId: null,
    subjectId: null,
    part: null,
    partMark: 0,
    parts: [],
    loggedSec: 0,
    rounds: [],
    roundsAt: 0,
    cycle: 0,
    settings: { ...DEFAULT_SETTINGS, ...saved?.settings },
  };
  if (!saved) return base;
  const { runMonoAt: _ignored, ...rest } = saved as Partial<TimerState> & { runMonoAt?: number | null };
  const merged = { ...base, ...rest, settings: base.settings };
  if (saved.status === "running" && typeof saved.runStartedAt === "number") {
    const recoveredMs = Math.max(0, Date.now() - saved.runStartedAt);
    merged.runMonoAt = performance.now() - recoveredMs;
    merged.runStartedAt = Date.now() - recoveredMs;
  } else {
    merged.runMonoAt = null;
  }
  return merged;
}

export const useTimer = create<TimerState>(initialState);

useTimer.subscribe(({ runMonoAt: _, ...persisted }) => localStorage.setItem(KEY, JSON.stringify(persisted)));

export function targetSeconds(s: Pick<TimerState, "mode" | "phase" | "settings">) {
  const t = s.settings;
  if (s.mode === "stopwatch") return Infinity;
  if (s.mode === "countdown") return t.countdown * 60;
  if (s.mode === "flow") return (s.phase === "focus" ? t.flowFocus : t.flowBreak) * 60;
  return (s.phase === "focus" ? t.focus : s.phase === "short" ? t.short : t.long) * 60;
}

export function elapsedSeconds(
  s: Pick<TimerState, "accumulated" | "runStartedAt" | "runMonoAt" | "status">,
  wallNow = Date.now(),
  monoNow = performance.now(),
) {
  if (s.status !== "running") return s.accumulated;
  if (s.runMonoAt != null) return s.accumulated + Math.max(0, (monoNow - s.runMonoAt) / 1000);
  if (s.runStartedAt != null) return s.accumulated + Math.max(0, (wallNow - s.runStartedAt) / 1000);
  return s.accumulated;
}

const set = useTimer.setState;
const get = useTimer.getState;

async function notify(title: string, body: string) {
  try {
    if (isTauri) {
      const n = await import("@tauri-apps/plugin-notification");
      if (!(await n.isPermissionGranted()) && (await n.requestPermission()) !== "granted") return;
      n.sendNotification({ title, body });
    } else if ("Notification" in window && Notification.permission === "granted") new Notification(title, { body });
  } catch {
    /* notifications are best-effort */
  }
}

/** A sitting is over after this long without a round: tomorrow's times start from zero. */
const SITTING_MS = 2 * 60 * 60_000;
const NO_TIMES = { partMark: 0, parts: [] as PartTime[], loggedSec: 0 };
const NEW_SITTING = { ...NO_TIMES, rounds: [] as Round[] };

/** The session still running, with its parts up to `elapsed` on the clock. */
export function liveRound(s: TimerState, elapsed = elapsedSeconds(s)): Round {
  if (s.phase !== "focus") return { id: null, startedAt: null, sec: 0, parts: [] };
  const at = Math.min(elapsed, targetSeconds(s));
  return {
    id: null,
    startedAt: s.sessionStartedAt,
    sec: Math.max(0, at - s.loggedSec),
    parts: s.part ? addTime(s.parts, s.part, at - s.partMark) : s.parts,
  };
}
export const sitting = (s: TimerState, elapsed?: number) => [liveRound(s, elapsed), ...s.rounds];

/** What the last session came to, shown on the Focus page when it ends. */
export interface Summary {
  taskId: Id;
  endedAt: string;
  rounds: Round[];
}
export const useSummary = create<{ summary: Summary | null }>(() => ({ summary: null }));

/** Shows the summary when there are parts to show and the student is there to see it. */
function summarise(taskId: Id | null, rounds: Round[]) {
  if (!taskId || useApp.getState().route.name !== "focus" || !rounds.some((r) => r.parts.length)) return false;
  useSummary.setState({ summary: { taskId, endedAt: new Date().toISOString(), rounds } });
  return true;
}

/** Saves the parts of rounds that a correction changed. */
export function saveParts(before: Round[], after: Round[]) {
  const changed = after.filter((r, i) => r.id && r !== before[i]);
  if (!changed.length) return;
  void Promise.all(changed.map((r) => backend().update("focus_session", r.id!, { parts: whole(r.parts) })))
    .then(invalidateAll)
    .catch((e) => toast(`Couldn't save the time: ${e}`, { tone: "danger" }));
}
const whole = (parts: PartTime[]) => parts.map((p) => ({ ...p, sec: Math.round(p.sec) })).filter((p) => p.sec >= 30);

/** Saves the session up to `elapsed` on the clock. Returns it as saved, or null when there was nothing to save. */
async function log(s: TimerState, elapsed: number, completed: boolean): Promise<Round | null> {
  const round = liveRound(s, elapsed);
  const durationSec = round.sec;
  if (s.phase !== "focus" || durationSec < 60) return null;
  const parts = whole(round.parts);
  return backend()
    .create("focus_session", {
      started_at: s.sessionStartedAt ?? new Date(Date.now() - durationSec * 1000).toISOString(),
      ended_at: new Date().toISOString(),
      duration_sec: Math.round(durationSec),
      mode: s.mode,
      kind: "focus",
      task_id: s.taskId,
      subject_id: s.taskId ? undefined : s.subjectId,
      completed,
      parts,
    })
    .then((row) => {
      void invalidateAll();
      return { ...round, id: row.id, parts };
    })
    .catch((e) => {
      toast(`Couldn't log session: ${e}`, { tone: "danger" });
      return null;
    });
}

export const timer = {
  start() {
    const s = get();
    if (s.status === "running") return;
    play("start");
    useSummary.setState({ summary: null });
    set({
      ...(s.status === "idle" && s.rounds.length && Date.now() - s.roundsAt > SITTING_MS ? { rounds: [] } : null),
      status: "running",
      runStartedAt: Date.now(),
      runMonoAt: performance.now(),
      sessionStartedAt: s.status === "idle" ? new Date().toISOString() : s.sessionStartedAt,
    });
  },
  pause() {
    const s = get();
    if (s.status !== "running") return;
    play("pause");
    set({ status: "paused", accumulated: elapsedSeconds(s), runStartedAt: null, runMonoAt: null });
  },
  toggle() {
    if (get().status === "running") timer.pause();
    else timer.start();
  },
  reset() {
    set({ status: "idle", accumulated: 0, runStartedAt: null, runMonoAt: null, sessionStartedAt: null, ...NEW_SITTING });
  },
  setMode(mode: TimerMode) {
    set({ mode, phase: "focus", status: "idle", accumulated: 0, runStartedAt: null, runMonoAt: null, sessionStartedAt: null, cycle: 0, ...NEW_SITTING });
  },
  setTask(taskId: Id | null, subjectId: Id | null = null) {
    const s = get();
    if (taskId === s.taskId) return set({ subjectId });
    const elapsed = elapsedSeconds(s);
    const { sec } = liveRound(s);
    const begun = s.phase === "focus" && s.status !== "idle";
    const next = { taskId, subjectId, part: null, parts: [], rounds: [] };
    if (begun && sec >= 60 && (s.taskId || s.subjectId)) {
      // The clock runs on, but the time so far belongs to what was being worked on.
      set({ ...next, loggedSec: elapsed, partMark: elapsed, sessionStartedAt: new Date().toISOString() });
      void log(s, elapsed, true).then((r) => r && toast(`${Math.round(r.sec / 60)} min saved to what you were on before`, { tone: "success" }));
    } else set({ ...next, partMark: begun && sec >= 60 ? elapsed : s.loggedSec });
  },
  /** Closes the time of the part so far and begins another (null: none). */
  setPart(part: Part | null) {
    const s = get();
    if (part?.id === s.part?.id) return set({ part });
    set({ part, parts: liveRound(s).parts, partMark: s.phase === "focus" ? elapsedSeconds(s) : 0 });
  },
  /** Corrects a part's time. The difference moves to or from the part being worked on, so the session keeps its length. */
  correctPart(part: Part, sec: number) {
    const s = get();
    const before = sitting(s);
    const current = s.part?.id === part.id ? null : s.part;
    const [live, ...rounds] = retime(before, part, sec, [current, null], current);
    set({ parts: live.parts, partMark: s.phase === "focus" ? elapsedSeconds(s) : 0, rounds });
    saveParts(before, [live, ...rounds]);
  },
  setSettings(patch: Partial<TimerSettings>) {
    set((s) => ({ settings: { ...s.settings, ...patch } }));
  },
  syncWallClock() {
    const s = get();
    if (s.status !== "running" || s.runMonoAt == null || s.runStartedAt == null) return;
    const monoDeltaMs = Math.max(0, performance.now() - s.runMonoAt);
    const nowWall = Date.now();
    const driftMs = nowWall - s.runStartedAt - monoDeltaMs;
    if (Math.abs(driftMs) <= 2000) return;
    const nextRunStartedAt = Math.round(nowWall - monoDeltaMs);
    const parsedStart = s.sessionStartedAt ? Date.parse(s.sessionStartedAt) : NaN;
    const nextSessionStartedAt = Number.isFinite(parsedStart)
      ? new Date(parsedStart + driftMs).toISOString()
      : s.sessionStartedAt;
    set({ runStartedAt: nextRunStartedAt, sessionStartedAt: nextSessionStartedAt });
  },
  /** End the current session early, logging the time spent. */
  async finish() {
    timer.syncWallClock();
    const s = get();
    const elapsed = elapsedSeconds(s);
    timer.reset();
    const round = await log(s, elapsed, s.mode === "stopwatch");
    if (summarise(s.taskId, round ? [...s.rounds, round] : s.rounds)) return;
    if (round) toast(`Logged ${Math.round(round.sec / 60)} min of focus`, { tone: "success" });
  },
  /** Jump to the next phase without logging. */
  skip() {
    advance(false);
  },
  /** Called by the engine when a timed phase reaches zero. */
  async complete() {
    const s = get();
    const secs = targetSeconds(s);
    advance(true);
    if (s.settings.sound) play(s.phase === "focus" ? "complete" : "start");
    notify(s.phase === "focus" ? "Focus session complete" : "Break's over", s.phase === "focus" ? "Nice work — take a breather." : "Ready for the next round?");
    const round = await log(s, secs, true);
    if (!round) return;
    if (s.mode === "countdown") return void summarise(s.taskId, [round]);
    // The next round of the same task goes on counting its parts.
    if (get().taskId === s.taskId && get().mode === s.mode) set((x) => ({ rounds: [...x.rounds, round], roundsAt: Date.now() }));
  },
};

function advance(fromCompletion: boolean) {
  const s = get();
  if (s.mode === "countdown" || s.mode === "stopwatch") return timer.reset();
  let phase: Phase;
  let cycle = s.cycle;
  if (s.phase === "focus") {
    cycle += fromCompletion ? 1 : 0;
    phase = s.mode === "pomodoro" && cycle > 0 && cycle % s.settings.longEvery === 0 && fromCompletion ? "long" : "short";
  } else phase = "focus";
  const auto = phase === "focus" ? s.settings.autoFocus : s.settings.autoBreaks;
  set({
    ...NO_TIMES,
    phase,
    cycle,
    accumulated: 0,
    status: auto && fromCompletion ? "running" : "idle",
    runStartedAt: auto && fromCompletion ? Date.now() : null,
    runMonoAt: auto && fromCompletion ? performance.now() : null,
    sessionStartedAt: auto && fromCompletion ? new Date().toISOString() : null,
  });
}
