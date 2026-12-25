import pkg from "../../package.json";
/**
 * In-browser implementation of the Backend that mirrors yex-core semantics
 * (defaults, validation, inherit, cascade, hooks) using the generated schema.
 * Used for `npm run dev` in a normal browser and for automated screenshots.
 */
import type { Backend } from "./backend";
import type { EntityName, ListQuery, Mistake, Overview, ReviewGrade, SyncStatus, Task } from "./types";
import schemaJson from "./schema.json";
import { seedDemo } from "./demo-seed";
import { addDays, toDateStr } from "./dates";
import { nextDue } from "./repeat";
import { bumpLastNumber } from "./utils";

type Rec = Record<string, unknown> & { id: string; created_at: string; updated_at: string; deleted_at: string | null };
interface FieldDef { name: string; kind: string; refs?: string; options?: string[]; required: boolean; default?: string; cascade?: boolean }
interface EntityDef { name: string; title_field: string; default_order: string; search: string[]; fields: FieldDef[]; inherit?: { target: string; via: string; source: string }[] }

const schema = schemaJson as unknown as EntityDef[];
const KEY = "yex-mock-v1";
const META = ["id", "created_at", "updated_at", "deleted_at"];

interface Store { rows: Record<string, Rec[]>; settings: Record<string, unknown> }

const now = () => new Date().toISOString();
const def = (name: string) => {
  const e = schema.find((x) => x.name === name);
  if (!e) throw new Error(`unknown entity '${name}'`);
  return e;
};

function cmp(a: unknown, b: unknown) {
  if (a === b) return 0;
  if (a === null || a === undefined) return -1;
  if (b === null || b === undefined) return 1;
  return a < b ? -1 : 1;
}


/** Deterministic pseudo-QR SVG for visual verification in the browser mock. */
function mockQrSvg(payload: string): string {
  const n = 29;
  let seed = 0;
  for (let i = 0; i < payload.length; i++) seed = (seed * 31 + payload.charCodeAt(i)) >>> 0;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) >>> 0;
    return seed / 0xffffffff;
  };
  const cells: string[] = [];
  const finder = (x: number, y: number) =>
    `<rect x="${x}" y="${y}" width="7" height="7" fill="#0A101B"/><rect x="${x + 1}" y="${y + 1}" width="5" height="5" fill="#FFFFFF"/><rect x="${x + 2}" y="${y + 2}" width="3" height="3" fill="#0A101B"/>`;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const inFinder = (x < 8 && y < 8) || (x >= n - 8 && y < 8) || (x < 8 && y >= n - 8);
      if (!inFinder && rand() > 0.55) cells.push(`<rect x="${x}" y="${y}" width="1" height="1" fill="#0A101B"/>`);
    }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 ${n + 8} ${n + 8}" width="220" height="220" shape-rendering="crispEdges"><rect x="-4" y="-4" width="${n + 8}" height="${n + 8}" fill="#FFFFFF"/>${finder(0, 0)}${finder(n - 7, 0)}${finder(0, n - 7)}${cells.join("")}</svg>`;
}

const mockRand = (len: number, alphabet: string) => Array.from({ length: len }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");

interface MockSyncState {
  enabled: boolean;
  relay_url: string;
  auth_token: string;
  e2e_key: string;
  last_pull_seq: number;
  last_sync_at: string | null;
  last_error: string | null;
}

export function createMockBackend(): Backend {
  const params = new URLSearchParams(location.search);
  let store: Store;
  const saved = !params.has("reset") && localStorage.getItem(KEY);
  if (saved) store = JSON.parse(saved);
  else {
    store = { rows: Object.fromEntries(schema.map((e) => [e.name, []])), settings: {} };
  }
  let saveTimer = 0;
  const persist = () => {
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => localStorage.setItem(KEY, JSON.stringify(store)), 150);
  };
  const table = (e: string) => (store.rows[e] ??= []);
  const live = (e: string, id: unknown) => table(e).find((r) => r.id === id && !r.deleted_at);

  const syncState: MockSyncState = {
    enabled: false,
    relay_url: "",
    auth_token: "",
    e2e_key: "",
    last_pull_seq: 0,
    last_sync_at: null,
    last_error: null,
  };
  let syncListeners: ((s: SyncStatus) => void)[] = [];
  const syncStatusNow = (syncing = false): SyncStatus => ({
    enabled: syncState.enabled,
    configured: !!(syncState.relay_url && syncState.auth_token && syncState.e2e_key),
    syncing,
    device_id: "mock-device-browser",
    relay_url: syncState.relay_url,
    has_token: !!syncState.auth_token,
    has_key: !!syncState.e2e_key,
    last_pull_seq: syncState.last_pull_seq,
    last_sync_at: syncState.last_sync_at,
    last_error: syncState.last_error,
    pending_count: 0,
  });
  const emitSync = (s: SyncStatus) => syncListeners.forEach((cb) => cb(s));

  function list(entity: string, q: ListQuery = {}): Rec[] {
    const e = def(entity);
    let rows = table(entity).filter((r) => q.include_deleted || !r.deleted_at);
    for (const [k, v] of Object.entries(q.filter ?? {})) {
      if (!META.includes(k) && !e.fields.some((f) => f.name === k)) throw new Error(`unknown field '${k}' on ${entity}`);
      if (v === null) rows = rows.filter((r) => r[k] === null || r[k] === undefined);
      else if (typeof v === "object" && !Array.isArray(v)) {
        for (const [op, val] of Object.entries(v as Record<string, unknown>)) {
          rows = rows.filter((r) => {
            const x = r[k];
            switch (op) {
              case "eq": return x === val;
              case "ne": return x !== val;
              case "lt": return x !== null && x !== undefined && cmp(x, val) < 0;
              case "lte": return x !== null && x !== undefined && cmp(x, val) <= 0;
              case "gt": return x !== null && x !== undefined && cmp(x, val) > 0;
              case "gte": return x !== null && x !== undefined && cmp(x, val) >= 0;
              case "in": return (val as unknown[]).includes(x);
              case "like": return String(x ?? "").toLowerCase().includes(String(val).replace(/%/g, "").toLowerCase());
              case "is_null": return (x === null || x === undefined) === (val ?? true);
              default: throw new Error(`unknown filter operator '${op}'`);
            }
          });
        }
      } else rows = rows.filter((r) => r[k] === v);
    }
    const s = q.search?.trim().toLowerCase();
    if (s) rows = rows.filter((r) => e.search.some((f) => String(r[f] ?? "").toLowerCase().includes(s)));
    const order = (q.order_by ?? e.default_order).split(",").map((p) => p.trim()).filter(Boolean);
    rows = [...rows].sort((a, b) => {
      for (const p of order) {
        const desc = p.startsWith("-");
        const f = desc ? p.slice(1) : p;
        const c = cmp(a[f], b[f]);
        if (c) return desc ? -c : c;
      }
      return 0;
    });
    const off = q.offset ?? 0;
    const page = rows.slice(off, q.limit && q.limit > 0 ? off + q.limit : undefined);
    if (!q.fields) return page.map((r) => ({ ...r }));
    const unknown = q.fields.find((k) => !META.includes(k) && !e.fields.some((f) => f.name === k));
    if (unknown) throw new Error(`unknown field '${unknown}' on ${entity}`);
    const keep = [...META, ...q.fields];
    return page.map((r) => Object.fromEntries(keep.map((k) => [k, r[k] ?? null])) as Rec);
  }

  function validate(e: EntityDef, data: Record<string, unknown>) {
    for (const [k, v] of Object.entries(data)) {
      if (META.includes(k)) continue;
      const f = e.fields.find((x) => x.name === k);
      if (!f) throw new Error(`unknown field '${k}' on ${e.name}`);
      if (v === null || v === undefined) {
        if (f.required) throw new Error(`field '${k}' is required`);
        continue;
      }
      if (f.options?.length && !f.options.includes(v as string)) throw new Error(`field '${k}' must be one of: ${f.options.join(", ")}`);
      if (f.refs && !live(f.refs, v)) throw new Error(`field '${k}' references missing ${f.refs} '${v}'`);
    }
  }

  function inherit(e: EntityDef, data: Record<string, unknown>, explicit: string[]) {
    for (const i of e.inherit ?? []) {
      if (!(i.via in data)) continue;
      if (explicit.includes(i.target) && data[i.target] != null) continue;
      const viaEntity = e.fields.find((f) => f.name === i.via)?.refs;
      const parent = viaEntity && data[i.via] ? live(viaEntity, data[i.via]) : undefined;
      if (parent) data[i.target] = parent[i.source] ?? null;
    }
  }

  function beforeWrite(entity: string, data: Record<string, unknown>, before?: Rec) {
    if (entity === "task" && typeof data.done === "boolean") {
      if (data.done && !before?.done && !("done_at" in data)) data.done_at = now();
      else if (!data.done) data.done_at = null;
    }
    if (entity === "lesson" && "notes" in data && !("notes_updated_at" in data)) data.notes_updated_at = now();
    if (entity === "exam" && data.score != null && !("status" in data) && (!before || before.status === "upcoming")) data.status = "done";
    if (entity === "mistake" && !before && !("next_review_at" in data)) data.next_review_at = toDateStr(addDays(new Date(), 1));
    if (entity === "flashcard" && !before && !("next_review_at" in data)) data.next_review_at = toDateStr(new Date());
    if (entity === "goal" && typeof data.status === "string") {
      if (data.status === "achieved" && before?.status !== "achieved" && !("achieved_at" in data)) data.achieved_at = now();
      else if (data.status !== "achieved") data.achieved_at = null;
    }
    if (entity === "win" && !before && !data.date) data.date = toDateStr(new Date());
    if (entity === "journal_entry") {
      if (!before && !data.date) data.date = toDateStr(new Date());
      if (!before && data.date && table("journal_entry").some((r) => !r.deleted_at && r.date === data.date)) {
        throw new Error(`a journal_entry for ${data.date} already exists; update it instead`);
      }
    }
  }

  function create(entity: string, input: Record<string, unknown>, silent = false): Rec {
    const e = def(entity);
    const data: Record<string, unknown> = { ...input };
    for (const m of META) if (m !== "id") delete data[m];
    const explicit = Object.keys(data);
    inherit(e, data, explicit);
    beforeWrite(entity, data);
    for (const f of e.fields) {
      if (data[f.name] === undefined || (data[f.name] === null && f.default)) data[f.name] = f.default ? JSON.parse(f.default) : null;
      if (f.required && data[f.name] == null) throw new Error(`field '${f.name}' is required to create a ${entity}`);
    }
    validate(e, data);
    const t = now();
    const row = { ...data, id: (data.id as string) || crypto.randomUUID(), created_at: t, updated_at: t, deleted_at: null } as Rec;
    table(entity).push(row);
    if (!silent) persist();
    return { ...row };
  }

  function update(entity: string, id: string, input: Record<string, unknown>): Rec {
    const e = def(entity);
    const row = live(entity, id);
    if (!row) throw new Error(`${entity} '${id}' not found`);
    const before = { ...row };
    const patch: Record<string, unknown> = { ...input };
    for (const m of META) delete patch[m];
    inherit(e, patch, Object.keys(patch));
    beforeWrite(entity, patch, before);
    validate(e, patch);
    Object.assign(row, patch, { updated_at: now() });
    if (entity === "task" && row.done && !before.done && row.repeat !== "none") {
      const next = nextDue(row as unknown as Task);
      const { title, notes, priority, estimate_min, repeat, repeat_days, increment, subtasks, subject_id, lesson_id, position } = row as unknown as Task;
      create("task", { title: increment ? bumpLastNumber(title) : title, notes, priority, estimate_min, repeat, repeat_days, increment, subtasks: (subtasks ?? []).map((s) => ({ ...s, done: false })), subject_id, lesson_id, position, due_date: next });
    }
    persist();
    return { ...row };
  }

  function setDeleted(entity: string, id: string, ts: string | null, match: string | null) {
    const row = table(entity).find((r) => r.id === id && (match ? r.deleted_at === match : !r.deleted_at));
    if (!row) return false;
    row.deleted_at = ts;
    row.updated_at = now();
    for (const child of schema)
      for (const f of child.fields.filter((f) => f.cascade && f.refs === entity))
        for (const c of table(child.name).filter((r) => r[f.name] === id && (match ? r.deleted_at === match : !r.deleted_at)))
          setDeleted(child.name, c.id, ts, match);
    return true;
  }

  const wrap = <T,>(fn: () => T): Promise<T> => {
    try {
      return Promise.resolve(structuredClone(fn()));
    } catch (err) {
      return Promise.reject(err instanceof Error ? err.message : String(err));
    }
  };

  if (!saved) {
    seedDemo({ create: (e, d) => create(e, d, true), settings: store.settings });
    persist();
  }

  return {
    kind: "mock",
    list: (entity, q) => wrap(() => list(entity, q)) as never,
    get: (entity, id) =>
      wrap(() => {
        const r = live(entity, id);
        if (!r) throw new Error(`${entity} '${id}' not found`);
        return r;
      }) as never,
    create: (entity, data) => wrap(() => create(entity, data as Record<string, unknown>)) as never,
    update: (entity, id, patch) => wrap(() => update(entity, id, patch as Record<string, unknown>)) as never,
    remove: (entity, id) =>
      wrap(() => {
        if (!setDeleted(entity, id, now(), null)) throw new Error(`${entity} '${id}' not found`);
        persist();
      }),
    restore: (entity: EntityName, id) =>
      wrap(() => {
        const r = table(entity).find((x) => x.id === id);
        if (r?.deleted_at) setDeleted(entity, id, null, r.deleted_at);
        persist();
        return r;
      }) as never,
    reviewMistake: (id, grade: ReviewGrade) =>
      wrap(() => {
        const ladder = [1, 3, 7, 14, 30, 60];
        const m = live("mistake", id) as unknown as Mistake;
        if (!m) throw new Error(`mistake '${id}' not found`);
        const c = m.review_count ?? 0;
        const stage = (n: number) => ladder[Math.min(Math.max(n, 0), ladder.length - 1)];
        const [count, days] =
          grade === "again" ? [0, 1] : grade === "hard" ? [c, Math.min(stage(c), 3)] : grade === "good" ? [c + 1, stage(c)] : [c + 2, stage(c + 1)];
        return update("mistake", id, {
          review_count: count,
          last_reviewed_at: now(),
          next_review_at: toDateStr(addDays(new Date(), days)),
          status: count >= 4 && grade !== "again" ? "mastered" : "reviewing",
        });
      }) as never,
    reviewFlashcard: (id, grade: ReviewGrade) =>
      wrap(() => {
        const ladder = [1, 3, 7, 14, 30, 60];
        const f = live("flashcard", id);
        if (!f) throw new Error(`flashcard '${id}' not found`);
        const c = (f.review_count as number | undefined) ?? 0;
        const stage = (n: number) => ladder[Math.min(Math.max(n, 0), ladder.length - 1)];
        const [count, days] =
          grade === "again" ? [0, 1] : grade === "hard" ? [c, Math.min(stage(c), 3)] : grade === "good" ? [c + 1, stage(c)] : [c + 2, stage(c + 1)];
        return update("flashcard", id, {
          review_count: count,
          last_reviewed_at: now(),
          next_review_at: toDateStr(addDays(new Date(), days)),
          status: count >= 4 && grade !== "again" ? "mastered" : "learning",
        });
      }) as never,
    overview: () =>
      wrap((): Overview => {
        const today = toDateStr(new Date());
        const start = new Date();
        start.setHours(0, 0, 0, 0);
        const weekStart = addDays(start, -6).toISOString();
        const sessions = list("focus_session", { filter: { kind: "focus", started_at: { gte: weekStart } } });
        const dueCount = (e: "mistake" | "flashcard") =>
          list(e, { filter: { status: { ne: "mastered" } } }).filter((r) => !r.next_review_at || String(r.next_review_at).slice(0, 10) <= today).length;
        const sum = (xs: Rec[]) => Math.floor(xs.reduce((a, s) => a + (s.duration_sec as number), 0) / 60);
        return {
          today,
          tasks_today: list("task", { filter: { due_date: today } }) as never,
          overdue_tasks: list("task", { filter: { done: false, due_date: { lt: today } }, order_by: "due_date" }) as never,
          upcoming_exams: list("exam", { filter: { status: "upcoming", date: { gte: today, lte: toDateStr(addDays(new Date(), 21)) } } }) as never,
          mistakes_due_for_review: list("mistake", { filter: { status: { ne: "mastered" }, next_review_at: { lte: today } }, order_by: "next_review_at", limit: 50 }) as never,
          flashcards_due_for_review: list("flashcard", { filter: { status: { ne: "mastered" }, next_review_at: { lte: today } }, order_by: "next_review_at", limit: 50 }) as never,
          mistakes_due_count: dueCount("mistake"),
          flashcards_due_count: dueCount("flashcard"),
          focus_minutes_today: sum(sessions.filter((s) => (s.started_at as string) >= start.toISOString())),
          focus_minutes_last_7_days: sum(sessions),
        };
      }),
    settings: () => wrap(() => store.settings),
    setSetting: (key, value) =>
      wrap(() => {
        store.settings[key] = value;
        persist();
      }),
    saveAttachment: (bytes, ext) =>
      new Promise((resolve) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result as string);
        r.readAsDataURL(new Blob([bytes as BlobPart], { type: ext === "svg" ? "image/svg+xml" : `image/${ext}` }));
      }),
    fileUrl: (rel) => rel,
    appInfo: async () => ({ version: `${pkg.version}-web`, data_dir: "(browser storage)", db_path: "(browser storage)", mcp_path: null, mcp_expected_path: "C:\\Program Files\\YEX\\yex-mcp.exe" }),
    onExternalChange(cb) {
      const handler = () => {
        try {
          const raw = localStorage.getItem(KEY);
          if (raw) store = JSON.parse(raw) as Store;
        } catch {
          // ignore malformed localStorage
        }
        cb();
      };
      window.addEventListener("yex-mock-external-change", handler);
      return () => window.removeEventListener("yex-mock-external-change", handler);
    },
    syncStatus: () => Promise.resolve(syncStatusNow()),
    syncConfigure: ({ relay_url, enabled, auth_token, e2e_key }) =>
      wrap(() => {
        syncState.relay_url = relay_url.trim().replace(/\/+$/, "");
        syncState.enabled = enabled;
        if (auth_token !== undefined) syncState.auth_token = auth_token;
        if (e2e_key !== undefined) syncState.e2e_key = e2e_key;
        if (enabled && (!syncState.auth_token || !syncState.e2e_key)) throw new Error("generate encryption keys before enabling sync");
        return syncStatusNow();
      }),
    syncGenerateKeys: (rotateTokenOnly) =>
      wrap(() => {
        syncState.auth_token = mockRand(43, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_");
        if (!rotateTokenOnly || !syncState.e2e_key) syncState.e2e_key = btoa(String.fromCharCode(...Array.from({ length: 32 }, () => Math.floor(Math.random() * 256))));
        return { auth_token: syncState.auth_token, e2e_key: syncState.e2e_key };
      }),
    syncGetToken: () =>
      wrap(() => {
        if (!syncState.auth_token) throw new Error("generate keys first");
        return syncState.auth_token;
      }),
    syncGetPairing: () =>
      wrap(() => {
        if (!syncState.relay_url || !syncState.auth_token || !syncState.e2e_key) throw new Error("configure the relay URL and generate keys first");
        const payload = JSON.stringify({ v: 1, url: syncState.relay_url, token: syncState.auth_token, key: syncState.e2e_key });
        return { qr_svg: mockQrSvg(payload), payload_json: payload, url: syncState.relay_url, token: syncState.auth_token, key: syncState.e2e_key };
      }),
    syncNow: () =>
      new Promise<SyncStatus>((resolve) => {
        emitSync(syncStatusNow(true));
        setTimeout(() => {
          if (!syncState.enabled || !syncState.relay_url) {
            syncState.last_error = "sync is not configured";
          } else {
            syncState.last_error = null;
            syncState.last_sync_at = new Date().toISOString();
            syncState.last_pull_seq += 1;
          }
          const final = syncStatusNow();
          emitSync(final);
          resolve(final);
        }, 900);
      }),
    syncTestRelay: (relayUrl) =>
      new Promise((resolve, reject) => {
        setTimeout(() => {
          if (/^https?:\/\/.+\./.test(relayUrl.trim())) resolve({ ok: true, version: 1, server_time: new Date().toISOString() });
          else reject("health check failed: invalid relay URL");
        }, 700);
      }),
    syncResetCursor: () =>
      wrap(() => {
        syncState.last_pull_seq = 0;
        return syncStatusNow();
      }),
    onSyncStatus(cb) {
      syncListeners.push(cb);
      return () => {
        syncListeners = syncListeners.filter((x) => x !== cb);
      };
    },
  };
}
