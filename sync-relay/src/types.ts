/** Minimal Cloudflare Workers + D1 + Durable Objects types — zero external dependencies. */

export interface D1Result<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta: Record<string, unknown>;
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
}

export interface DurableObjectId {
  toString(): string;
}

export interface DurableObjectStub {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
}

export interface DurableObjectNamespace {
  idFromName(name: string): DurableObjectId;
  get(id: DurableObjectId): DurableObjectStub;
}

export interface HibernatingWebSocket {
  send(message: string | ArrayBuffer | ArrayBufferView): void;
  close(code?: number, reason?: string): void;
}

export interface DurableObjectState {
  acceptWebSocket(ws: HibernatingWebSocket, tags?: string[]): void;
  getWebSockets(tag?: string): HibernatingWebSocket[];
  getTags?(ws: HibernatingWebSocket): string[];
  setWebSocketAutoResponse?(pair: unknown): void;
}

export interface Env {
  DB: D1Database;
  YEX_SYNC_TOKEN?: string;
  SYNC_HUB?: DurableObjectNamespace;
}
