/** YEX sync relay — encrypted-blob relay on Cloudflare Workers + D1 + Durable Objects. */
import type { DurableObjectState, Env, HibernatingWebSocket } from "./types";

declare const WebSocketPair: {
  new (): { 0: HibernatingWebSocket; 1: HibernatingWebSocket };
};
declare const WebSocketRequestResponsePair:
  | { new (request: string, response: string): unknown }
  | undefined;

const NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
const MAX_CHUNK_BYTES = 900_000;
const MAX_CHUNK_INDEX = 1000;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** Constant-time string comparison. */
function safeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length === eb.length ? 0 : 1;
  const n = Math.max(ea.length, eb.length);
  for (let i = 0; i < n; i++) {
    diff |= (ea[i % Math.max(1, ea.length)] ?? 0) ^ (eb[i % Math.max(1, eb.length)] ?? 0);
  }
  return diff === 0;
}

function checkAuth(request: Request, env: Env): Response | null {
  if (!env.YEX_SYNC_TOKEN) return json({ error: "server misconfigured: no token" }, 500);
  const header = request.headers.get("Authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token || !safeEqual(token, env.YEX_SYNC_TOKEN)) return json({ error: "unauthorized" }, 401);
  return null;
}

interface PushItem {
  entity: string;
  id: string;
  updated_at: string;
  deleted: boolean;
  payload_b64: string;
}

interface SyncRow {
  entity: string;
  id: string;
  seq: number;
  updated_at: string;
  deleted: number;
  device_id: string;
  payload_b64: string;
}

async function handleSync(request: Request, env: Env): Promise<Response> {
  let body: {
    device_id?: unknown;
    since_seq?: unknown;
    limit?: unknown;
    push?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return json({ error: "invalid JSON body" }, 400);
  }
  if (typeof body.device_id !== "string" || body.device_id.length === 0) {
    return json({ error: "device_id must be a non-empty string" }, 400);
  }
  if (typeof body.since_seq !== "number" || !Number.isInteger(body.since_seq) || body.since_seq < 0) {
    return json({ error: "since_seq must be a non-negative integer" }, 400);
  }
  const deviceId = body.device_id;
  const sinceSeq = body.since_seq;
  let limit = typeof body.limit === "number" ? Math.floor(body.limit) : 200;
  limit = Math.min(500, Math.max(1, limit));
  const push: PushItem[] = Array.isArray(body.push) ? (body.push as PushItem[]) : [];
  if (push.length > 500) return json({ error: "push may contain at most 500 items" }, 400);
  for (const p of push) {
    if (
      typeof p.entity !== "string" || !p.entity ||
      typeof p.id !== "string" || !p.id ||
      typeof p.updated_at !== "string" || !p.updated_at ||
      typeof p.payload_b64 !== "string"
    ) {
      return json({ error: "each push item needs entity, id, updated_at, payload_b64" }, 400);
    }
  }

  let accepted = 0;
  let rejected = 0;
  for (const item of push) {
    const existing = await env.DB.prepare(
      "SELECT entity, id, seq, updated_at, deleted, device_id, payload_b64 FROM sync_rows WHERE entity = ? AND id = ?",
    ).bind(item.entity, item.id).first<SyncRow>();
    const wins =
      !existing ||
      item.updated_at > existing.updated_at ||
      (item.updated_at === existing.updated_at && deviceId >= existing.device_id);
    if (!wins) {
      rejected++;
      continue;
    }
    const row = await env.DB.prepare(
      "UPDATE sync_state SET v = v + 1 WHERE k = 'seq' RETURNING v",
    ).first<{ v: number }>();
    const nextSeq = row!.v;
    await env.DB.prepare(
      `INSERT INTO sync_rows (entity, id, seq, updated_at, deleted, device_id, payload_b64)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT(entity, id) DO UPDATE SET
         seq = excluded.seq,
         updated_at = excluded.updated_at,
         deleted = excluded.deleted,
         device_id = excluded.device_id,
         payload_b64 = excluded.payload_b64`,
    ).bind(item.entity, item.id, nextSeq, item.updated_at, item.deleted ? 1 : 0, deviceId, item.payload_b64).run();
    accepted++;
  }

  const result = await env.DB.prepare(
    "SELECT entity, id, seq, updated_at, deleted, device_id, payload_b64 FROM sync_rows WHERE seq > ?1 ORDER BY seq ASC LIMIT ?2",
  ).bind(sinceSeq, limit + 1).all<SyncRow>();
  const rows = result.results;
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  const nextSeq = page.length > 0 ? page[page.length - 1].seq : sinceSeq;
  const pull = page
    .filter((r) => r.device_id !== deviceId)
    .map((r) => ({
      entity: r.entity,
      id: r.id,
      seq: r.seq,
      updated_at: r.updated_at,
      deleted: Boolean(r.deleted),
      device_id: r.device_id,
      payload_b64: r.payload_b64,
    }));

  if (accepted > 0) {
    await notifyHub(env, deviceId, nextSeq);
  }

  // Attachment-list version: clients only GET /attachments when this changes (saves a request + a full scan per sync).
  const att = await env.DB.prepare("SELECT v FROM sync_state WHERE k = 'att_seq'").first<{ v: number }>();

  return json({
    server_time: new Date().toISOString(),
    accepted,
    rejected,
    pull,
    next_seq: nextSeq,
    has_more: hasMore,
    att_seq: att?.v ?? 0,
  });
}

function validAttachmentName(name: string): boolean {
  if (name.includes("..") || name.includes("/") || name.includes("\\")) return false;
  return NAME_RE.test(name);
}

async function handleAttachments(request: Request, env: Env, url: URL): Promise<Response> {
  const parts = url.pathname.split("/").filter((s) => s.length > 0);
  // parts[0] = "attachments"
  if (parts.length === 1 && request.method === "GET") {
    const res = await env.DB.prepare(
      "SELECT name, chunks, size_bytes, sha256 FROM sync_attachments ORDER BY name ASC",
    ).all<{ name: string; chunks: number; size_bytes: number; sha256: string }>();
    return json({ files: res.results });
  }
  if (parts.length !== 3) return json({ error: "not found" }, 404);
  const name = decodeURIComponent(parts[1]);
  if (!validAttachmentName(name)) return json({ error: "invalid attachment name" }, 400);
  const last = parts[2];

  if (last === "meta" && request.method === "PUT") {
    let body: { chunks?: unknown; size_bytes?: unknown; sha256?: unknown };
    try {
      body = await request.json();
    } catch {
      return json({ error: "invalid JSON body" }, 400);
    }
    if (typeof body.chunks !== "number" || !Number.isInteger(body.chunks) || body.chunks < 1) {
      return json({ error: "chunks must be an integer >= 1" }, 400);
    }
    if (typeof body.size_bytes !== "number" || body.size_bytes < 0) {
      return json({ error: "size_bytes must be >= 0" }, 400);
    }
    if (typeof body.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(body.sha256)) {
      return json({ error: "sha256 must be 64 lowercase hex chars" }, 400);
    }
    await env.DB.prepare(
      `INSERT INTO sync_attachments (name, chunks, size_bytes, sha256, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT(name) DO UPDATE SET
         chunks = excluded.chunks, size_bytes = excluded.size_bytes,
         sha256 = excluded.sha256, created_at = excluded.created_at`,
    ).bind(name, body.chunks, body.size_bytes, body.sha256, new Date().toISOString()).run();
    await env.DB.prepare(
      "INSERT INTO sync_state (k, v) VALUES ('att_seq', 1) ON CONFLICT(k) DO UPDATE SET v = v + 1",
    ).run();
    await notifyHub(env, request.headers.get("X-Device-Id") ?? "", 0);
    return json({ ok: true });
  }

  if (!/^\d+$/.test(last)) return json({ error: "invalid chunk index" }, 400);
  const chunkIndex = parseInt(last, 10);
  if (chunkIndex > MAX_CHUNK_INDEX) return json({ error: "chunk index out of range" }, 400);

  if (request.method === "PUT") {
    const data = await request.arrayBuffer();
    if (data.byteLength > MAX_CHUNK_BYTES) return json({ error: "chunk too large" }, 413);
    await env.DB.prepare(
      `INSERT INTO sync_attachment_chunks (name, chunk_index, data)
       VALUES (?1, ?2, ?3)
       ON CONFLICT(name, chunk_index) DO UPDATE SET data = excluded.data`,
    ).bind(name, chunkIndex, new Uint8Array(data)).run();
    return json({ ok: true });
  }

  if (request.method === "GET") {
    const row = await env.DB.prepare(
      "SELECT data FROM sync_attachment_chunks WHERE name = ? AND chunk_index = ?",
    ).bind(name, chunkIndex).first<{ data: ArrayBuffer | Uint8Array | number[] }>();
    if (!row) return json({ error: "chunk not found" }, 404);
    const bytes =
      row.data instanceof Uint8Array
        ? row.data
        : Array.isArray(row.data)
          ? new Uint8Array(row.data)
          : new Uint8Array(row.data as ArrayBuffer);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    return new Response(copy.buffer, {
      status: 200,
      headers: { "Content-Type": "application/octet-stream" },
    });
  }

  return json({ error: "method not allowed" }, 405);
}

async function notifyHub(env: Env, deviceId: string, seq: number): Promise<void> {
  if (!env.SYNC_HUB) return;
  try {
    const stub = env.SYNC_HUB.get(env.SYNC_HUB.idFromName("default"));
    await stub.fetch("https://hub/notify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ device_id: deviceId, seq }),
    });
  } catch {
    // Best-effort wake; clients still converge via fallback poll.
  }
}

export class SyncHub {
  private ctx: DurableObjectState;

  constructor(ctx: DurableObjectState) {
    this.ctx = ctx;
    if (typeof WebSocketRequestResponsePair !== "undefined" && ctx.setWebSocketAutoResponse) {
      ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/notify" && request.method === "POST") {
      let body: { device_id?: unknown; seq?: unknown } = {};
      try {
        body = await request.json();
      } catch {
        return json({ error: "invalid JSON body" }, 400);
      }
      const sender = typeof body.device_id === "string" ? body.device_id : "";
      const seq = typeof body.seq === "number" ? body.seq : 0;
      const msg = JSON.stringify({ type: "wake", seq, device_id: sender });
      let notified = 0;
      for (const ws of this.ctx.getWebSockets()) {
        const tags = this.ctx.getTags ? this.ctx.getTags(ws) : [];
        if (sender && tags.includes(sender)) continue;
        try {
          ws.send(msg);
          notified++;
        } catch {
          try {
            ws.close(1011, "send failed");
          } catch {
            // already closed
          }
        }
      }
      return json({ ok: true, notified });
    }

    if (url.pathname === "/ws" && request.method === "GET") {
      if ((request.headers.get("Upgrade") ?? "").toLowerCase() !== "websocket") {
        return json({ error: "expected Upgrade: websocket" }, 426);
      }
      const deviceId = (url.searchParams.get("device_id") ?? "").trim().slice(0, 128);
      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];
      this.ctx.acceptWebSocket(server, deviceId ? [deviceId] : []);
      return new Response(null, { status: 101, webSocket: client } as ResponseInit);
    }

    return json({ error: "not found" }, 404);
  }

  webSocketMessage(ws: HibernatingWebSocket, message: string | ArrayBuffer): void {
    if (message === "ping") {
      try {
        ws.send("pong");
      } catch {
        // ignore
      }
    }
  }

  webSocketClose(ws: HibernatingWebSocket, code: number, reason: string): void {
    try {
      ws.close(code, reason);
    } catch {
      // ignore
    }
  }

  webSocketError(ws: HibernatingWebSocket): void {
    try {
      ws.close(1011, "error");
    } catch {
      // ignore
    }
  }
}

export async function handleRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === "/health" && request.method === "GET") {
    return json({
      ok: true,
      version: 1,
      realtime: Boolean(env.SYNC_HUB),
      server_time: new Date().toISOString(),
    });
  }
  const authError = checkAuth(request, env);
  if (authError) return authError;

  if (url.pathname === "/ws" && request.method === "GET") {
    if (!env.SYNC_HUB) return json({ error: "realtime sync not configured" }, 501);
    if ((request.headers.get("Upgrade") ?? "").toLowerCase() !== "websocket") {
      return json({ error: "expected Upgrade: websocket" }, 426);
    }
    const stub = env.SYNC_HUB.get(env.SYNC_HUB.idFromName("default"));
    return stub.fetch(request);
  }
  if (url.pathname === "/sync" && request.method === "POST") {
    return handleSync(request, env);
  }
  if (url.pathname === "/attachments" || url.pathname.startsWith("/attachments/")) {
    return handleAttachments(request, env, url);
  }
  return json({ error: "not found" }, 404);
}

export default { fetch: handleRequest };
