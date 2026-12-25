import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Backend } from "./backend";
import type { AppInfo } from "./types";

export function createTauriBackend(): Backend {
  let dataDir = "";
  return {
    kind: "tauri",
    ready: invoke<AppInfo>("app_info").then((i) => (dataDir = i.data_dir)),
    list: (entity, query) => invoke("db_list", { entity, query: query ?? null }),
    get: (entity, id) => invoke("db_get", { entity, id }),
    create: (entity, data) => invoke("db_create", { entity, data }),
    update: (entity, id, patch) => invoke("db_update", { entity, id, patch }),
    remove: (entity, id) => invoke("db_delete", { entity, id }),
    restore: (entity, id) => invoke("db_restore", { entity, id }),
    archive: () => invoke("archive_list"),
    purge: (entity, id) => invoke("archive_purge", { entity, id }),
    emptyArchive: () => invoke("archive_empty"),
    reviewMistake: (id, grade) => invoke("mistake_review", { id, grade }),
    reviewFlashcard: (id, grade) => invoke("flashcard_review", { id, grade }),
    overview: () => invoke("get_overview"),
    settings: () => invoke("settings_all"),
    setSetting: (key, value) => invoke("setting_set", { key, value }),
    saveAttachment: (bytes, ext) => invoke("save_attachment", bytes, { headers: { "x-ext": ext } }),
    fileUrl: (rel) => (/^(https?:|data:|blob:)/.test(rel) ? rel : convertFileSrc(`${dataDir}\\${rel.replace(/\//g, "\\")}`)),
    appInfo: () => invoke("app_info"),
    onExternalChange(cb) {
      const un = listen("db-changed", cb);
      return () => void un.then((f) => f());
    },
    syncStatus: () => invoke("sync_status"),
    syncConfigure: ({ relay_url, enabled, auth_token, e2e_key }) =>
      invoke("sync_configure", {
        relayUrl: relay_url,
        enabled,
        authToken: auth_token ?? null,
        e2eKey: e2e_key ?? null,
      }),
    syncGenerateKeys: (rotateTokenOnly) => invoke("sync_generate_keys", { rotateTokenOnly: rotateTokenOnly ?? null }),
    syncGetToken: () => invoke("sync_get_token"),
    syncGetPairing: () => invoke("sync_get_pairing"),
    syncNow: () => invoke("sync_now"),
    syncTestRelay: (relayUrl) => invoke("sync_test_relay", { relayUrl }),
    syncResetCursor: () => invoke("sync_reset_cursor"),
    onSyncStatus(cb) {
      const un = listen("sync-status", (e) => cb(e.payload as never));
      return () => void un.then((f) => f());
    },
  };
}
