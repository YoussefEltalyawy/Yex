import { keepPreviousData, QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { backend } from "./backend";
import type { ArchiveItem, EntityMap, EntityName, Flashcard, Id, Lesson, ListQuery, Mistake, ReviewGrade } from "./types";
import { toast } from "./toast";

/** Kept for the whole run: the data is local and small, and every page opens with what it last showed. */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, gcTime: Infinity, refetchOnWindowFocus: false, retry: false, structuralSharing: true },
  },
});

/** Every mutation or external sync can touch related rows or settings: refresh all local data. */
export const invalidateAll = () =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: ["db"] }),
    queryClient.invalidateQueries({ queryKey: ["settings"] }),
  ]);

/** `keep`: while a changed query loads, go on showing the last answer. */
export function useList<E extends EntityName>(entity: E, query?: ListQuery, enabled = true, keep = false) {
  return useQuery({
    queryKey: ["db", entity, "list", query ?? {}],
    queryFn: () => backend().list(entity, query),
    enabled,
    placeholderData: keep ? keepPreviousData : undefined,
  });
}

const OUTLINE_FIELDS = ["chapter_id", "subject_id", "name", "position", "status"] as const;
export type LessonOutline = Omit<Lesson, "notes" | "notes_updated_at">;
const outlineQuery: ListQuery = { fields: [...OUTLINE_FIELDS] };

/** Every lesson without its notes, which are most of the database's text. Use it wherever lessons are only named. */
export function useLessonOutline(enabled = true) {
  return useList("lesson", outlineQuery, enabled) as { data?: LessonOutline[]; isLoading: boolean };
}

const SCHEDULE_FIELDS = ["subject_id", "chapter_id", "lesson_id", "next_review_at", "last_reviewed_at"] as const;
export type Scheduled = Pick<Flashcard & Mistake, "id" | (typeof SCHEDULE_FIELDS)[number]>;
const scheduleQuery: ListQuery = { filter: { status: { ne: "mastered" } }, fields: [...SCHEDULE_FIELDS] };

/** When every unmastered card or mistake comes up, without its text. */
export function useReviewSchedule(entity: "flashcard" | "mistake") {
  return useList(entity, scheduleQuery) as { data?: Scheduled[]; isLoading: boolean };
}

const masteredQuery: ListQuery = { filter: { status: "mastered" }, fields: [...SCHEDULE_FIELDS] };

/** The mastered cards or mistakes, without their text. */
export function useMastered(entity: "flashcard" | "mistake") {
  return useList(entity, masteredQuery) as { data?: Scheduled[]; isLoading: boolean };
}

/** Asks for what the first screen needs before React has even started. */
export function prefetchFirstScreen() {
  const list = (entity: EntityName, query?: ListQuery) =>
    queryClient.prefetchQuery({ queryKey: ["db", entity, "list", query ?? {}], queryFn: () => backend().list(entity, query) });
  void list("subject", { filter: { archived: false } });
  void list("subject");
  void list("chapter");
  void list("lesson", outlineQuery);
  void list("flashcard", scheduleQuery);
  void list("mistake", scheduleQuery);
  void queryClient.prefetchQuery({ queryKey: ["db", "overview"], queryFn: () => backend().overview() });
  void queryClient.prefetchQuery({ queryKey: ["settings"], queryFn: () => backend().settings(), staleTime: Infinity });
}

export function useRow<E extends EntityName>(entity: E, id: Id | null | undefined) {
  return useQuery({
    queryKey: ["db", entity, "get", id],
    queryFn: () => backend().get(entity, id!),
    enabled: !!id,
  });
}

export function useOverview() {
  return useQuery({ queryKey: ["db", "overview"], queryFn: () => backend().overview() });
}

const report = (e: unknown) => toast(String(e), { tone: "danger" });

export function useCreate<E extends EntityName>(entity: E) {
  return useMutation({
    mutationFn: (data: Partial<EntityMap[E]>) => backend().create(entity, data),
    onSuccess: invalidateAll,
    onError: report,
  });
}

export function useUpdate<E extends EntityName>(entity: E) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: Id; patch: Partial<EntityMap[E]> }) => backend().update(entity, id, patch),
    // Optimistic: patch every cached list/get containing this row so toggles feel instant.
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: ["db", entity] });
      qc.setQueriesData<unknown>({ queryKey: ["db", entity] }, (old: unknown) => {
        if (Array.isArray(old)) return old.map((r: { id: string }) => (r.id === id ? { ...r, ...patch } : r));
        if (old && typeof old === "object" && (old as { id?: string }).id === id) return { ...old, ...patch };
        return old;
      });
    },
    onSettled: invalidateAll,
    onError: report,
  });
}

/** Counts deletions made here, so Settings in the sidebar, where the archive is, can show something landing in it. */
export const useArchived = create(() => ({ n: 0 }));

export function useRemove(entity: EntityName, label = "Item") {
  return useMutation({
    mutationFn: (id: Id) => backend().remove(entity, id),
    onSuccess: (_d, id) => {
      invalidateAll();
      useArchived.setState((s) => ({ n: s.n + 1 }));
      toast(`${label} moved to the archive`, {
        action: { label: "Undo", run: () => backend().restore(entity, id).then(invalidateAll, report) },
      });
    },
    onError: report,
  });
}

const ARCHIVE_KEY = ["db", "archive"];

export function useArchive() {
  return useQuery({ queryKey: ARCHIVE_KEY, queryFn: () => backend().archive() });
}

/** Restores or deletes for good. The items leave the list at once; a failure brings them back with the reason. */
export function useArchiveChange<T>(run: (item: ArchiveItem) => Promise<T>, leaves: (item: ArchiveItem, other: ArchiveItem) => boolean) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: run,
    onMutate: async (item) => {
      await qc.cancelQueries({ queryKey: ARCHIVE_KEY });
      qc.setQueryData<ArchiveItem[]>(ARCHIVE_KEY, (old) => old?.filter((o) => o.id !== item.id && !leaves(item, o)));
    },
    onSettled: invalidateAll,
    onError: report,
  });
}

export function useReview() {
  return useMutation({
    mutationFn: ({ id, grade }: { id: Id; grade: ReviewGrade }) => backend().reviewMistake(id, grade),
    onSuccess: invalidateAll,
    onError: report,
  });
}

export function useReviewFlashcard() {
  return useMutation({
    mutationFn: ({ id, grade }: { id: Id; grade: ReviewGrade }) => backend().reviewFlashcard(id, grade),
    onSuccess: invalidateAll,
    onError: report,
  });
}

export function useSettings() {
  return useQuery({ queryKey: ["settings"], queryFn: () => backend().settings(), staleTime: Infinity });
}

export function useSetting<T>(key: string, fallback: T): [T, (v: T) => void] {
  const { data } = useSettings();
  const qc = useQueryClient();
  const value = (data?.[key] as T | undefined) ?? fallback;
  const set = (v: T) => {
    qc.setQueryData(["settings"], (old: Record<string, unknown> | undefined) => ({ ...old, [key]: v }));
    backend().setSetting(key, v).catch(report);
  };
  return [value, set];
}
