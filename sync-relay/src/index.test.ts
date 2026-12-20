import { describe, expect, it } from "vitest";
import { SyncHub, handleRequest } from "./index";
import type { D1Database, D1PreparedStatement, D1Result, DurableObjectNamespace, DurableObjectState, Env, HibernatingWebSocket } from "./types";

/** In-memory mock of the exact SQL statements the worker uses. */
function makeD1(): D1Database {
  let seq = 0;
  let attSeq = 0;
  const rows = new Map<string, {
    entity: string; id: string; seq: number; updated_at: string;
    deleted: number; device_id: string; payload_b64: string;
  }>();
  const metas = new Map<string, { name: string; chunks: number; size_bytes: number; sha256: string; created_at: string }>();
  const chunks = new Map<string, Uint8Array>();

  const norm = (s: string) => s.replace(/\s+/g, " ").trim();

  function prepare(query: string): D1PreparedStatement {
    const sql = norm(query);
    let params: unknown[] = [];
    const stmt: D1PreparedStatement = {
      bind(...values: unknown[]) {
        params = values;
        return stmt;
      },
      async first<T>(): Promise<T | null> {
        if (sql.startsWith("SELECT v FROM sync_state WHERE k = 'att_seq'")) {
          return (attSeq ? { v: attSeq } : null) as T | null;
        }
        if (sql.startsWith("UPDATE sync_state SET v = v + 1")) {
          seq += 1;
          return { v: seq } as T;
        }
        if (sql.startsWith("SELECT entity, id, seq, updated_at, deleted, device_id, payload_b64 FROM sync_rows WHERE entity")) {
          const r = rows.get(`${params[0]}|${params[1]}`);
          return (r ? { ...r } : null) as T | null;
        }
        if (sql.startsWith("SELECT data FROM sync_attachment_chunks")) {
          const d = chunks.get(`${params[0]}|${params[1]}`);
          return (d ? { data: d } : null) as T | null;
        }
        throw new Error(`unexpected first() SQL: ${sql}`);
      },
      async all<T>(): Promise<D1Result<T>> {
        if (sql.startsWith("SELECT entity, id, seq, updated_at, deleted, device_id, payload_b64 FROM sync_rows WHERE seq >")) {
          const since = params[0] as number;
          const limit = params[1] as number;
          const out = [...rows.values()]
            .filter((r) => r.seq > since)
            .sort((a, b) => a.seq - b.seq)
            .slice(0, limit)
            .map((r) => ({ ...r }));
          return { results: out as T[], success: true, meta: {} };
        }
        if (sql.startsWith("SELECT name, chunks, size_bytes, sha256 FROM sync_attachments")) {
          const out = [...metas.values()]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((m) => ({ name: m.name, chunks: m.chunks, size_bytes: m.size_bytes, sha256: m.sha256 }));
          return { results: out as T[], success: true, meta: {} };
        }
        throw new Error(`unexpected all() SQL: ${sql}`);
      },
      async run(): Promise<D1Result> {
        if (sql.startsWith("INSERT INTO sync_state (k, v) VALUES ('att_seq', 1)")) {
          attSeq += 1;
          return { results: [], success: true, meta: {} };
        }
        if (sql.startsWith("INSERT INTO sync_rows")) {
          const [entity, id, seqN, updatedAt, deleted, deviceId, payload] = params as [string, string, number, string, number, string, string];
          rows.set(`${entity}|${id}`, { entity, id, seq: seqN, updated_at: updatedAt, deleted, device_id: deviceId, payload_b64: payload });
          return { results: [], success: true, meta: {} };
        }
        if (sql.startsWith("INSERT INTO sync_attachments")) {
          const [name, chunksN, sizeBytes, sha256, createdAt] = params as [string, number, number, string, string];
          metas.set(name, { name, chunks: chunksN, size_bytes: sizeBytes, sha256, created_at: createdAt });
          return { results: [], success: true, meta: {} };
        }
        if (sql.startsWith("INSERT INTO sync_attachment_chunks")) {
          const [name, idx, data] = params as [string, number, Uint8Array];
          chunks.set(`${name}|${idx}`, data);
          return { results: [], success: true, meta: {} };
        }
        throw new Error(`unexpected run() SQL: ${sql}`);
      },
    };
    return stmt;
  }

  return { prepare };
}

const TOKEN = "test-token-secret";
function makeEnv(): Env {
  return { DB: makeD1(), YEX_SYNC_TOKEN: TOKEN };
}

function authed(url: string, init: RequestInit = {}, token = TOKEN): Request {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  return new Request(`https://relay.test${url}`, { ...init, headers });
}

function syncBody(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({ device_id: "device-a", since_seq: 0, ...overrides });
}

describe("sync relay", () => {
  it("/health returns 200 without auth", async () => {
    const res = await handleRequest(new Request("https://relay.test/health"), makeEnv());
    expect(res.status).toBe(200);
    const body = await res.json() as { ok: boolean; version: number; server_time: string };
    expect(body.ok).toBe(true);
    expect(body.version).toBe(1);
    expect(typeof body.server_time).toBe("string");
  });

  it("rejects missing and wrong tokens with 401", async () => {
    const env = makeEnv();
    const noAuth = await handleRequest(new Request("https://relay.test/sync", { method: "POST", body: syncBody() }), env);
    expect(noAuth.status).toBe(401);
    const wrong = await handleRequest(authed("/sync", { method: "POST", body: syncBody() }, "wrong-token"), env);
    expect(wrong.status).toBe(401);
    // trailing/leading whitespace must fail too
    const padded = await handleRequest(authed("/sync", { method: "POST", body: syncBody() }, " " + TOKEN), env);
    expect(padded.status).toBe(401);
  });

  it("returns 500 when server token is unset", async () => {
    const env = { DB: makeD1() };
    const res = await handleRequest(authed("/sync", { method: "POST", body: syncBody() }), env);
    expect(res.status).toBe(500);
  });

  it("push/pull between two devices: monotonic seq, no self-echo, next_seq advances", async () => {
    const env = makeEnv();
    const pushItem = (id: string) => ({
      entity: "task", id, updated_at: "2026-01-01T00:00:00.000Z", deleted: false, payload_b64: "AAAA",
    });
    // Device A pushes two rows
    const r1 = await handleRequest(authed("/sync", {
      method: "POST",
      body: syncBody({ push: [pushItem("t1"), pushItem("t2")] }),
    }), env);
    expect(r1.status).toBe(200);
    const b1 = await r1.json() as { accepted: number; rejected: number; pull: unknown[]; next_seq: number; has_more: boolean };
    expect(b1.accepted).toBe(2);
    expect(b1.rejected).toBe(0);
    // no self-echo: pull is empty but next_seq advances past own rows
    expect(b1.pull).toHaveLength(0);
    expect(b1.next_seq).toBe(2);

    // Device B pulls from 0 — sees both rows in order
    const r2 = await handleRequest(authed("/sync", {
      method: "POST",
      body: syncBody({ device_id: "device-b" }),
    }), env);
    const b2 = await r2.json() as { pull: Array<{ id: string; seq: number; deleted: boolean }>; next_seq: number; has_more: boolean };
    expect(b2.pull.map((p) => p.id)).toEqual(["t1", "t2"]);
    expect(b2.pull[0].seq).toBe(1);
    expect(b2.pull[1].seq).toBe(2);
    expect(b2.next_seq).toBe(2);
    expect(b2.has_more).toBe(false);

    // Device B pushes its own row; Device A pulls it, B doesn't see own echo
    await handleRequest(authed("/sync", {
      method: "POST",
      body: syncBody({ device_id: "device-b", since_seq: 2, push: [pushItem("t3")] }),
    }), env);
    const r3 = await handleRequest(authed("/sync", {
      method: "POST",
      body: syncBody({ since_seq: 2 }),
    }), env);
    const b3 = await r3.json() as { pull: Array<{ id: string }>; next_seq: number };
    expect(b3.pull.map((p) => p.id)).toEqual(["t3"]);
    expect(b3.next_seq).toBe(3);
  });

  it("paginates with has_more", async () => {
    const env = makeEnv();
    const mk = (i: number) => ({
      entity: "task", id: `t${i}`, updated_at: `2026-01-01T00:00:${String(i).padStart(2, "0")}.000Z`,
      deleted: false, payload_b64: "AAAA",
    });
    await handleRequest(authed("/sync", {
      method: "POST",
      body: syncBody({ device_id: "device-x", push: [mk(1), mk(2), mk(3)] }),
    }), env);
    const r = await handleRequest(authed("/sync", {
      method: "POST",
      body: syncBody({ device_id: "device-y", limit: 2 }),
    }), env);
    const b = await r.json() as { pull: Array<{ id: string }>; next_seq: number; has_more: boolean };
    expect(b.pull).toHaveLength(2);
    expect(b.has_more).toBe(true);
    expect(b.next_seq).toBe(2);
    const r2 = await handleRequest(authed("/sync", {
      method: "POST",
      body: syncBody({ device_id: "device-y", limit: 2, since_seq: b.next_seq }),
    }), env);
    const b2 = await r2.json() as { pull: Array<{ id: string }>; has_more: boolean; next_seq: number };
    expect(b2.pull).toHaveLength(1);
    expect(b2.has_more).toBe(false);
    expect(b2.next_seq).toBe(3);
  });

  it("LWW conflict resolution: newer wins, older rejected, tie-break by device_id", async () => {
    const env = makeEnv();
    const item = (updatedAt: string) => ({
      entity: "task", id: "t1", updated_at: updatedAt, deleted: false, payload_b64: `payload-${updatedAt}`,
    });
    const post = (device: string, it: unknown) =>
      handleRequest(authed("/sync", { method: "POST", body: syncBody({ device_id: device, push: [it] }) }), env);

    const newer = "2026-01-02T00:00:00.000Z";
    const older = "2026-01-01T00:00:00.000Z";
    let res = await post("device-a", item(newer));
    expect((await res.json() as { accepted: number }).accepted).toBe(1);
    // older loses
    res = await post("device-b", item(older));
    expect((await res.json() as { rejected: number }).rejected).toBe(1);
    // even newer wins
    const newest = "2026-01-03T00:00:00.000Z";
    res = await post("device-b", item(newest));
    expect((await res.json() as { accepted: number }).accepted).toBe(1);
    // tie: device-c >= device-b wins, device-a < device-b loses
    res = await post("device-c", item(newest));
    expect((await res.json() as { accepted: number }).accepted).toBe(1);
    res = await post("device-a", item(newest));
    expect((await res.json() as { rejected: number }).rejected).toBe(1);
  });

  it("validates sync request bodies", async () => {
    const env = makeEnv();
    const bad = (body: string) =>
      handleRequest(authed("/sync", { method: "POST", body }), env);
    expect((await bad(JSON.stringify({ since_seq: 0 }))).status).toBe(400);
    expect((await bad(JSON.stringify({ device_id: "", since_seq: 0 }))).status).toBe(400);
    expect((await bad(JSON.stringify({ device_id: "a", since_seq: -1 }))).status).toBe(400);
    expect((await bad(JSON.stringify({ device_id: "a", since_seq: 1.5 }))).status).toBe(400);
    expect((await bad("not json")).status).toBe(400);
    const tooMany = { device_id: "a", since_seq: 0, push: Array.from({ length: 501 }, (_, i) => ({ entity: "task", id: `t${i}`, updated_at: "x", deleted: false, payload_b64: "y" })) };
    expect((await bad(JSON.stringify(tooMany))).status).toBe(400);
  });

  it("attachments: upload chunks, meta, list, download, traversal rejection", async () => {
    const env = makeEnv();
    const sha = "a".repeat(64);

    // upload two chunks
    const c0 = new Uint8Array([1, 2, 3]);
    const c1 = new Uint8Array([4, 5]);
    let res = await handleRequest(authed("/attachments/note.pdf/0", { method: "PUT", body: c0 }), env);
    expect(res.status).toBe(200);
    res = await handleRequest(authed("/attachments/note.pdf/1", { method: "PUT", body: c1 }), env);
    expect(res.status).toBe(200);

    // meta
    res = await handleRequest(authed("/attachments/note.pdf/meta", {
      method: "PUT",
      body: JSON.stringify({ chunks: 2, size_bytes: 5, sha256: sha }),
    }), env);
    expect(res.status).toBe(200);

    // list
    res = await handleRequest(authed("/attachments"), env);
    const list = await res.json() as { files: Array<{ name: string; chunks: number; size_bytes: number; sha256: string }> };
    expect(list.files).toEqual([{ name: "note.pdf", chunks: 2, size_bytes: 5, sha256: sha }]);

    // download chunk round-trip
    res = await handleRequest(authed("/attachments/note.pdf/0"), env);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/octet-stream");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(c0);
    res = await handleRequest(authed("/attachments/note.pdf/1"), env);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(c1);

    // missing chunk → 404
    res = await handleRequest(authed("/attachments/note.pdf/2"), env);
    expect(res.status).toBe(404);

    // traversal / invalid names → 400
    res = await handleRequest(authed("/attachments/..%2Fevil/0", { method: "PUT", body: c0 }), env);
    expect(res.status).toBe(400);
    res = await handleRequest(authed("/attachments/.hidden/0", { method: "PUT", body: c0 }), env);
    expect(res.status).toBe(400);

    // bad meta → 400
    res = await handleRequest(authed("/attachments/note.pdf/meta", {
      method: "PUT",
      body: JSON.stringify({ chunks: 0, size_bytes: 5, sha256: sha }),
    }), env);
    expect(res.status).toBe(400);
    res = await handleRequest(authed("/attachments/note.pdf/meta", {
      method: "PUT",
      body: JSON.stringify({ chunks: 1, size_bytes: 5, sha256: "zz" }),
    }), env);
    expect(res.status).toBe(400);

    // oversized chunk → 413
    res = await handleRequest(authed("/attachments/big.bin/0", { method: "PUT", body: new Uint8Array(900_001) }), env);
    expect(res.status).toBe(413);

    // chunk index out of range → 400
    res = await handleRequest(authed("/attachments/note.pdf/1001", { method: "PUT", body: c0 }), env);
    expect(res.status).toBe(400);
  });

  it("advertises att_seq on /sync and bumps it on attachment meta upload", async () => {
    const env: Env = { DB: makeD1(), YEX_SYNC_TOKEN: TOKEN };
    const sync = async () =>
      (await (await handleRequest(authed("/sync", { method: "POST", body: JSON.stringify({ device_id: "d1", since_seq: 0, push: [] }) }), env)).json()) as { att_seq: number };
    expect((await sync()).att_seq).toBe(0);
    await handleRequest(authed("/attachments/a.png/meta", { method: "PUT", body: JSON.stringify({ chunks: 1, size_bytes: 3, sha256: "b".repeat(64) }) }), env);
    expect((await sync()).att_seq).toBe(1);
    await handleRequest(authed("/attachments/b.png/meta", { method: "PUT", body: JSON.stringify({ chunks: 1, size_bytes: 3, sha256: "c".repeat(64) }) }), env);
    expect((await sync()).att_seq).toBe(2);
  });

  it("wakes SyncHub on accepted pushes and attachment meta, and skips sender device", async () => {
    const sockets: Array<{ ws: HibernatingWebSocket; tags: string[]; sent: string[]; closed: boolean }> = [];
    const state: DurableObjectState = {
      acceptWebSocket(ws, tags = []) {
        sockets.push({ ws, tags, sent: [], closed: false });
      },
      getWebSockets() {
        return sockets.filter((s) => !s.closed).map((s) => s.ws);
      },
      getTags(ws) {
        return sockets.find((s) => s.ws === ws)?.tags ?? [];
      },
    };
    const makeSocket = (tag: string) => {
      const entry = {
        tags: [tag],
        sent: [] as string[],
        closed: false,
        ws: {
          send(m: string | ArrayBuffer | ArrayBufferView) {
            entry.sent.push(String(m));
          },
          close() {
            entry.closed = true;
          },
        },
      };
      sockets.push(entry);
      return entry;
    };
    const pc = makeSocket("dev-pc");
    const phone = makeSocket("dev-phone");
    const hub = new SyncHub(state);
    const ns: DurableObjectNamespace = {
      idFromName: (name) => ({ toString: () => name }),
      get: () => ({ fetch: (input, init) => hub.fetch(typeof input === "string" ? new Request(input, init) : input) }),
    };
    const env: Env = { DB: makeD1(), YEX_SYNC_TOKEN: TOKEN, SYNC_HUB: ns };

    // /health advertises realtime: true when SYNC_HUB is bound
    const health = await (await handleRequest(new Request("https://relay.test/health"), env)).json() as { realtime: boolean };
    expect(health.realtime).toBe(true);

    // /ws rejects unauthenticated or non-upgrade requests
    expect((await handleRequest(new Request("https://relay.test/ws"), env)).status).toBe(401);
    expect((await handleRequest(authed("/ws"), env)).status).toBe(426);

    // Pull-only /sync does NOT wake anyone
    await handleRequest(authed("/sync", {
      method: "POST",
      body: JSON.stringify({ device_id: "dev-pc", since_seq: 0, push: [] }),
    }), env);
    expect(pc.sent).toEqual([]);
    expect(phone.sent).toEqual([]);

    // Push from dev-pc wakes dev-phone only (not dev-pc)
    await handleRequest(authed("/sync", {
      method: "POST",
      body: JSON.stringify({
        device_id: "dev-pc",
        since_seq: 0,
        push: [{ entity: "task", id: "t1", updated_at: "2026-01-01T00:00:00Z", deleted: false, payload_b64: "abc" }],
      }),
    }), env);
    expect(pc.sent).toEqual([]);
    expect(phone.sent).toHaveLength(1);
    expect(JSON.parse(phone.sent[0])).toEqual({ type: "wake", seq: 1, device_id: "dev-pc" });

    // Attachment meta PUT from dev-phone wakes dev-pc only
    const sha = "a".repeat(64);
    await handleRequest(authed("/attachments/pic.png/meta", {
      method: "PUT",
      headers: { "X-Device-Id": "dev-phone" },
      body: JSON.stringify({ chunks: 1, size_bytes: 10, sha256: sha }),
    }), env);
    expect(pc.sent).toHaveLength(1);
    expect(phone.sent).toHaveLength(1);

    // Ping/pong
    hub.webSocketMessage(phone.ws, "ping");
    expect(phone.sent[1]).toBe("pong");
  });
});
