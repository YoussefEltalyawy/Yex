import { useEffect, useState } from "react";
import { useRow } from "@/lib/query";
import { pickPart } from "./partTimes";
import { elapsedSeconds, targetSeconds, timer, useTimer } from "./timer";

/** Re-renders every `ms` while the timer runs. */
export function useNow(ms = 250, active = true) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms, active]);
  return now;
}

export function useTimerView() {
  const s = useTimer();
  const now = useNow(250, s.status === "running");
  const elapsed = elapsedSeconds(s, now);
  const target = targetSeconds(s);
  const remaining = Number.isFinite(target) ? Math.max(0, target - elapsed) : elapsed;
  const progress = Number.isFinite(target) ? Math.min(1, elapsed / target) : 0;
  return { ...s, elapsed, target, remaining, progress };
}

/** Keeps the timer on an open subtask, wherever it was ticked: here, in Tasks, on the phone or by an agent. */
function usePartEngine() {
  const taskId = useTimer((s) => s.taskId);
  const part = useTimer((s) => s.part);
  const task = useRow("task", taskId).data;
  useEffect(() => {
    if (taskId && !task) return;
    const next = pickPart(!task || task.done ? [] : (task.subtasks ?? []), part);
    if (next?.id !== part?.id || next?.title !== part?.title) timer.setPart(next);
  }, [taskId, task, part]);
}

/** Mounted once in the shell: detects completion even when the Focus page is closed. */
export function TimerEngine() {
  usePartEngine();
  const status = useTimer((s) => s.status);
  useEffect(() => {
    if (status !== "running") return;
    const id = setInterval(() => {
      timer.syncWallClock();
      const s = useTimer.getState();
      if (s.status === "running" && elapsedSeconds(s) >= targetSeconds(s)) timer.complete();
    }, 500);
    return () => clearInterval(id);
  }, [status]);
  return null;
}
