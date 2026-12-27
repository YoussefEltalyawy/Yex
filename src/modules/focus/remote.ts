import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { backend } from "@/lib/backend";
import type { Id, TimerMode } from "@/lib/types";
import { timer, useTimer } from "./timer";

/**
 * Remote control of the focus timer for AI agents over MCP.
 * The MCP server (a separate process) writes a command into the `focus.command` setting;
 * the DB watcher invalidates queries, we pick the command up here, execute it and clear it.
 * Meanwhile `initFocusStateSync` keeps `focus.state` updated so agents can read live status.
 */

interface FocusCommand {
  id: string;
  at: number;
  action: "start" | "pause" | "resume" | "finish" | "reset" | "set_task";
  mode?: TimerMode;
  task_id?: Id | null;
  subject_id?: Id | null;
}

/** Commands older than this are ignored — a stale queue must never surprise-start the timer. */
const STALE_MS = 5 * 60_000;

function execute(cmd: FocusCommand) {
  const s = useTimer.getState();
  switch (cmd.action) {
    case "start": {
      if (cmd.mode && s.status === "idle" && s.mode !== cmd.mode) timer.setMode(cmd.mode);
      if ("task_id" in cmd || "subject_id" in cmd) timer.setTask(cmd.task_id ?? null, cmd.subject_id ?? null);
      timer.start();
      break;
    }
    case "pause":
      timer.pause();
      break;
    case "resume":
      timer.start();
      break;
    case "finish":
      void timer.finish();
      break;
    case "reset":
      timer.reset();
      break;
    case "set_task":
      timer.setTask(cmd.task_id ?? null, cmd.subject_id ?? null);
      break;
  }
}

/** Mounted once in the shell: consumes focus commands written by the MCP server. */
export function useFocusRemote() {
  const { data: settings } = useQuery({ queryKey: ["db", "settings-live"], queryFn: () => backend().settings() });
  const processed = useRef<string | null>(null);
  const cmd = settings?.["focus.command"] as FocusCommand | null | undefined;
  useEffect(() => {
    if (!cmd || typeof cmd !== "object" || !cmd.id || processed.current === cmd.id) return;
    processed.current = cmd.id;
    if (typeof cmd.at === "number" && Math.abs(Date.now() - cmd.at) <= STALE_MS) {
      try {
        execute(cmd);
      } catch {
        /* a bad command must never break the shell */
      }
    }
    backend().setSetting("focus.command", null).catch(() => {});
  }, [cmd]);
}

let syncStarted = false;

/** Persist the live timer state into the `focus.state` setting so MCP clients can read it. */
export function initFocusStateSync() {
  if (syncStarted) return;
  syncStarted = true;
  const write = () => {
    const s = useTimer.getState();
    backend()
      .setSetting("focus.state", {
        status: s.status,
        mode: s.mode,
        phase: s.phase,
        cycle: s.cycle,
        task_id: s.taskId,
        subject_id: s.subjectId,
        part: s.part?.title ?? null,
        accumulated: Math.round(s.accumulated * 10) / 10,
        run_started_at: s.runStartedAt,
        session_started_at: s.sessionStartedAt,
        updated_at: Date.now(),
      })
      .catch(() => {});
  };
  useTimer.subscribe(write);
  write();
}
