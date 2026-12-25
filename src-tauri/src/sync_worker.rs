//! Background sync worker: pushes/pulls E2E-encrypted rows and attachments
//! through the Cloudflare relay without ever blocking the UI database mutex.
use futures_util::{SinkExt, StreamExt};
use serde::Serialize;
use serde_json::Value;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;
use tauri::Emitter;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::Message;
use yex_core::sync::{self, SyncConfig, SyncRequest, SyncResponse};
use yex_core::{crud, db};

#[derive(Debug, Clone, Serialize)]
pub struct SyncStatus {
    pub enabled: bool,
    pub configured: bool,
    pub syncing: bool,
    pub device_id: String,
    pub relay_url: String,
    pub has_token: bool,
    pub has_key: bool,
    pub last_pull_seq: i64,
    pub last_sync_at: Option<String>,
    pub last_error: Option<String>,
    pub pending_count: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct SyncPairing {
    pub qr_svg: String,
    pub payload_json: String,
    pub url: String,
    pub token: String,
    pub key: String,
}

#[derive(Clone)]
pub struct SyncHandle {
    pub trigger: Arc<(Mutex<bool>, Condvar)>,
    pub run_lock: Arc<Mutex<()>>,
    pub syncing: Arc<AtomicBool>,
    pub ws_connected: Arc<AtomicBool>,
    /// Counts sync runs, so the watcher can tell their bookkeeping from real changes.
    pub runs: Arc<AtomicU64>,
    /// ms timestamp of the last local edit wake (debounce bursts like typing).
    pub last_local_wake: Arc<AtomicU64>,
}

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// Quiet period after the last local edit before pushing, and the longest an edit may wait.
const LOCAL_DEBOUNCE: Duration = Duration::from_millis(1500);
const LOCAL_MAX_WAIT: Duration = Duration::from_secs(8);
/// Safety-net poll: realtime WebSocket covers remote changes while connected.
const POLL_CONNECTED: Duration = Duration::from_secs(300);
const POLL_OFFLINE: Duration = Duration::from_secs(30);

impl Default for SyncHandle {
    fn default() -> Self {
        Self {
            trigger: Arc::new((Mutex::new(false), Condvar::new())),
            run_lock: Arc::new(Mutex::new(())),
            syncing: Arc::new(AtomicBool::new(false)),
            ws_connected: Arc::new(AtomicBool::new(false)),
            runs: Arc::new(AtomicU64::new(0)),
            last_local_wake: Arc::new(AtomicU64::new(0)),
        }
    }
}

impl SyncHandle {
    /// A local edit happened: sync soon, coalescing bursts (typing, bulk edits) into one push.
    pub fn wake(&self) {
        self.last_local_wake.store(now_ms(), Ordering::Relaxed);
        self.notify();
    }

    /// Sync right away (remote change announced over the WebSocket, settings changed).
    pub fn wake_now(&self) {
        self.last_local_wake.store(0, Ordering::Relaxed);
        self.notify();
    }

    fn notify(&self) {
        let (lock, cvar) = &*self.trigger;
        if let Ok(mut pending) = lock.lock() {
            *pending = true;
            cvar.notify_one();
        }
    }
}

pub fn configured(cfg: &SyncConfig) -> bool {
    !cfg.relay_url.is_empty() && !cfg.auth_token.is_empty() && !cfg.e2e_key.is_empty()
}

pub fn status_of(conn: &db::Connection, handle: &SyncHandle) -> yex_core::Result<SyncStatus> {
    let cfg = sync::get_config(conn)?;
    Ok(SyncStatus {
        enabled: cfg.enabled,
        configured: configured(&cfg),
        syncing: handle.syncing.load(Ordering::Relaxed),
        device_id: cfg.device_id,
        relay_url: cfg.relay_url,
        has_token: !cfg.auth_token.is_empty(),
        has_key: !cfg.e2e_key.is_empty(),
        last_pull_seq: cfg.last_pull_seq,
        last_sync_at: cfg.last_sync_at,
        last_error: cfg.last_error,
        pending_count: sync::dirty_count(conn)?,
    })
}

fn base_url(cfg_url: &str) -> String {
    cfg_url.trim().trim_end_matches('/').to_string()
}

fn emit_status(app: &tauri::AppHandle, handle: &SyncHandle) {
    if let Ok(conn) = db::open(&db::default_db_path()) {
        if let Ok(status) = status_of(&conn, handle) {
            let _ = app.emit("sync-status", status);
        }
    }
}

struct SyncingGuard<'a> {
    app: &'a tauri::AppHandle,
    handle: &'a SyncHandle,
}

impl Drop for SyncingGuard<'_> {
    fn drop(&mut self) {
        self.handle.runs.fetch_add(1, Ordering::Relaxed);
        self.handle.syncing.store(false, Ordering::Relaxed);
        emit_status(self.app, self.handle);
    }
}

#[derive(Debug, serde::Deserialize)]
struct RemoteAttachment {
    name: String,
    chunks: i64,
    size_bytes: i64,
    sha256: String,
}

fn http_error(context: &str, err: impl std::fmt::Display) -> String {
    format!("{context}: {err}")
}

/// One full push+pull+attachments cycle. Blocking — call off the UI thread.
pub fn run_sync_once(app: &tauri::AppHandle, handle: &SyncHandle) -> std::result::Result<SyncStatus, String> {
    let _run_guard = handle.run_lock.lock().unwrap_or_else(|e| e.into_inner());
    handle.syncing.store(true, Ordering::Relaxed);
    handle.runs.fetch_add(1, Ordering::Relaxed);
    emit_status(app, handle);
    let _guard = SyncingGuard { app, handle };

    let result = run_sync_inner();
    let conn = db::open(&db::default_db_path()).map_err(|e| e.to_string())?;
    match result {
        Ok((applied, downloaded)) => {
            if applied > 0 || downloaded > 0 {
                crate::emit_changed(app);
            }
            status_of(&conn, handle).map_err(|e| e.to_string())
        }
        Err(msg) => {
            if let Ok(cfg) = sync::get_config(&conn) {
                let _ = sync::set_status(&conn, cfg.last_pull_seq, None, Some(&msg));
            }
            Err(msg)
        }
    }
}

fn run_sync_inner() -> std::result::Result<(usize, usize), String> {
    let conn = db::open(&db::default_db_path()).map_err(|e| e.to_string())?;
    sync::ensure_initial_seed(&conn).map_err(|e| e.to_string())?;
    sync::refetch_if_schema_changed(&conn).map_err(|e| e.to_string())?;
    let mut cfg = sync::get_config(&conn).map_err(|e| e.to_string())?;
    if !configured(&cfg) {
        return Err("configure the relay URL and generate keys first".into());
    }
    let base = base_url(&cfg.relay_url);
    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| http_error("http client", e))?;

    let mut total_applied = 0usize;
    let mut att_seq: Option<i64> = None;
    // Rows: push what's dirty, pull what's new — repeat until both quiesce.
    for _ in 0..100 {
        let push = sync::collect_push_batch(&conn, &cfg.e2e_key, 200).map_err(|e| e.to_string())?;
        let pushed_keys: Vec<(String, String, String)> = push
            .iter()
            .map(|r| (r.entity.clone(), r.id.clone(), r.updated_at.clone()))
            .collect();
        let req = SyncRequest {
            device_id: cfg.device_id.clone(),
            since_seq: cfg.last_pull_seq,
            limit: 200,
            push,
        };
        let resp = client
            .post(format!("{base}/sync"))
            .header("Authorization", format!("Bearer {}", cfg.auth_token))
            .json(&req)
            .send()
            .map_err(|e| http_error("sync request failed", e))?;
        let status = resp.status();
        if status.as_u16() == 401 {
            return Err("relay rejected the auth token (401) — check YEX_SYNC_TOKEN on the worker".into());
        }
        if !status.is_success() {
            let body = resp.text().unwrap_or_default();
            return Err(format!("relay /sync returned HTTP {}: {}", status.as_u16(), &body[..body.len().min(200)]));
        }
        let resp: SyncResponse = resp.json().map_err(|e| http_error("bad sync response", e))?;

        sync::clear_pushed_dirty(&conn, &pushed_keys).map_err(|e| e.to_string())?;
        if !resp.pull.is_empty() {
            let stats = sync::apply_remote_batch(&conn, &cfg.e2e_key, &resp.pull).map_err(|e| e.to_string())?;
            total_applied += stats.applied;
        }
        att_seq = resp.att_seq;
        cfg.last_pull_seq = resp.next_seq;
        sync::set_status(&conn, cfg.last_pull_seq, None, None).map_err(|e| e.to_string())?;
        if !resp.has_more && sync::dirty_count(&conn).map_err(|e| e.to_string())? == 0 {
            break;
        }
    }

    // Attachments: only list/compare when the relay's list changed or we have new local files.
    let data_dir = db::default_db_path().parent().map(PathBuf::from).unwrap_or_default();
    let seen = sync::seen_att_seq(&conn).map_err(|e| e.to_string())?;
    let local_pending = sync::local_attachments_pending(&conn, &data_dir).map_err(|e| e.to_string())?;
    let mut downloaded = 0usize;
    if att_seq.is_none() || att_seq != seen || local_pending {
        let (n, complete) = sync_attachments(&conn, &client, &cfg, &base)?;
        downloaded = n;
        if complete {
            sync::set_seen_att_seq(&conn, att_seq).map_err(|e| e.to_string())?;
        }
    }

    sync::set_status(&conn, cfg.last_pull_seq, Some(&crud::now_iso()), None).map_err(|e| e.to_string())?;
    Ok((total_applied, downloaded))
}

fn sync_attachments(
    conn: &db::Connection,
    client: &reqwest::blocking::Client,
    cfg: &SyncConfig,
    base: &str,
) -> std::result::Result<(usize, bool), String> {
    let resp = client
        .get(format!("{base}/attachments"))
        .header("Authorization", format!("Bearer {}", cfg.auth_token))
        .send()
        .map_err(|e| http_error("attachments list failed", e))?;
    if !resp.status().is_success() {
        return Err(format!("relay /attachments returned HTTP {}", resp.status().as_u16()));
    }
    #[derive(serde::Deserialize)]
    struct FileList {
        files: Vec<RemoteAttachment>,
    }
    let list: FileList = resp.json().map_err(|e| http_error("bad attachments response", e))?;

    let data_dir = db::default_db_path().parent().map(PathBuf::from).unwrap_or_default();
    let locals = sync::list_local_attachments(&data_dir).map_err(|e| e.to_string())?;
    let auth = || format!("Bearer {}", cfg.auth_token);

    // Upload local files the relay doesn't have (in this exact version).
    for loc in &locals {
        let remote_has = list.files.iter().any(|r| r.name == loc.name && r.sha256 == loc.sha256);
        if remote_has {
            let _ = sync::mark_attachment_synced(conn, &loc.name, &loc.sha256, loc.size_bytes);
            continue;
        }
        let path = data_dir.join("attachments").join(&loc.name);
        let bytes = std::fs::read(&path).map_err(|e| format!("read {}: {e}", loc.name))?;
        let chunks = sync::encrypt_attachment_chunks(&cfg.e2e_key, &loc.name, &bytes).map_err(|e| e.to_string())?;
        for (i, chunk) in chunks.iter().enumerate() {
            let r = client
                .put(format!("{base}/attachments/{}/{i}", loc.name))
                .header("Authorization", auth())
                .header("Content-Type", "application/octet-stream")
                .body(chunk.clone())
                .send()
                .map_err(|e| http_error("chunk upload failed", e))?;
            if !r.status().is_success() {
                return Err(format!("chunk upload {}:{} returned HTTP {}", loc.name, i, r.status().as_u16()));
            }
        }
        let r = client
            .put(format!("{base}/attachments/{}/meta", loc.name))
            .header("Authorization", auth())
            .header("X-Device-Id", &cfg.device_id)
            .json(&serde_json::json!({
                "chunks": chunks.len(),
                "size_bytes": loc.size_bytes,
                "sha256": loc.sha256,
            }))
            .send()
            .map_err(|e| http_error("meta upload failed", e))?;
        if !r.status().is_success() {
            return Err(format!("meta upload {} returned HTTP {}", loc.name, r.status().as_u16()));
        }
        sync::mark_attachment_synced(conn, &loc.name, &loc.sha256, loc.size_bytes).map_err(|e| e.to_string())?;
    }

    // Download remote files we don't have locally in this exact version.
    let mut downloaded = 0usize;
    let mut complete = true;
    for rem in &list.files {
        if !sync::is_valid_attachment_name(&rem.name) {
            continue;
        }
        let local_has = locals.iter().any(|l| l.name == rem.name && l.sha256 == rem.sha256);
        if local_has {
            continue;
        }
        let mut chunks: Vec<Vec<u8>> = Vec::with_capacity(rem.chunks.max(0) as usize);
        let mut failed = false;
        for i in 0..rem.chunks {
            let r = client
                .get(format!("{base}/attachments/{}/{i}", rem.name))
                .header("Authorization", auth())
                .send()
                .map_err(|e| http_error("chunk download failed", e))?;
            if !r.status().is_success() {
                failed = true;
                break;
            }
            chunks.push(r.bytes().map_err(|e| http_error("chunk read failed", e))?.to_vec());
        }
        if failed {
            complete = false; // incomplete upload on the relay — retry next cycle, don't fail this one
            continue;
        }
        let plain = sync::decrypt_attachment_chunks(&cfg.e2e_key, &rem.name, &chunks, &rem.sha256)
            .map_err(|e| format!("decrypt {}: {e}", rem.name))?;
        let dir = data_dir.join("attachments");
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let tmp = dir.join(format!(".{}.tmp", rem.name));
        std::fs::write(&tmp, &plain).map_err(|e| e.to_string())?;
        std::fs::rename(&tmp, dir.join(&rem.name)).map_err(|e| e.to_string())?;
        sync::mark_attachment_synced(conn, &rem.name, &rem.sha256, rem.size_bytes.max(0) as u64)
            .map_err(|e| e.to_string())?;
        downloaded += 1;
    }
    Ok((downloaded, complete))
}

fn ws_url_for(relay_url: &str, device_id: &str) -> Option<String> {
    let base = base_url(relay_url);
    let ws_base = if let Some(rest) = base.strip_prefix("https://") {
        format!("wss://{rest}")
    } else if let Some(rest) = base.strip_prefix("http://") {
        format!("ws://{rest}")
    } else {
        return None;
    };
    Some(format!("{ws_base}/ws?device_id={device_id}"))
}

fn is_wake_payload(text: &str) -> bool {
    serde_json::from_str::<Value>(text)
        .ok()
        .and_then(|v| v.get("type").and_then(Value::as_str).map(|t| t == "wake"))
        .unwrap_or(false)
}

async fn run_ws_loop(handle: SyncHandle) {
    let mut backoff_secs = 1u64;
    let mut dropped = false;
    loop {
        let cfg = db::open(&db::default_db_path())
            .ok()
            .and_then(|c| sync::get_config(&c).ok());
        let Some(cfg) = cfg.filter(|c| c.enabled && configured(c)) else {
            handle.ws_connected.store(false, Ordering::Relaxed);
            tokio::time::sleep(Duration::from_secs(3)).await;
            continue;
        };
        let Some(ws_url) = ws_url_for(&cfg.relay_url, &cfg.device_id) else {
            tokio::time::sleep(Duration::from_secs(5)).await;
            continue;
        };
        let mut req = match ws_url.into_client_request() {
            Ok(r) => r,
            Err(_) => {
                tokio::time::sleep(Duration::from_secs(5)).await;
                continue;
            }
        };
        if let Ok(val) = HeaderValue::from_str(&format!("Bearer {}", cfg.auth_token)) {
            req.headers_mut().insert("Authorization", val);
        }

        let connected = tokio::time::timeout(
            Duration::from_secs(15),
            tokio_tungstenite::connect_async(req),
        )
        .await;
        if let Ok(Ok((mut ws, _))) = connected {
            handle.ws_connected.store(true, Ordering::Relaxed);
            backoff_secs = 1;
            if dropped {
                handle.wake_now();
            }
            let mut ping = tokio::time::interval(Duration::from_secs(30));
            ping.tick().await;
            loop {
                tokio::select! {
                    msg = ws.next() => match msg {
                        Some(Ok(Message::Text(txt))) => {
                            if is_wake_payload(txt.as_str()) {
                                handle.wake_now();
                            }
                        }
                        Some(Ok(Message::Ping(p))) => {
                            if ws.send(Message::Pong(p)).await.is_err() { break; }
                        }
                        Some(Ok(Message::Pong(_))) | Some(Ok(Message::Binary(_))) => {}
                        _ => break,
                    },
                    _ = ping.tick() => {
                        let still_same = db::open(&db::default_db_path())
                            .ok()
                            .and_then(|c| sync::get_config(&c).ok())
                            .map(|c| c.enabled && c.relay_url == cfg.relay_url && c.auth_token == cfg.auth_token)
                            .unwrap_or(false);
                        if !still_same || ws.send(Message::Text("ping".into())).await.is_err() {
                            break;
                        }
                    }
                }
            }
            let _ = ws.close(None).await;
        }
        handle.ws_connected.store(false, Ordering::Relaxed);
        dropped = true;
        tokio::time::sleep(Duration::from_secs(backoff_secs)).await;
        backoff_secs = (backoff_secs * 2).min(15);
    }
}

/// Background sync: WebSocket wake-up for <1s pulls, debounced pushes, fallback poll (5 min connected, 30s offline).
pub fn spawn(app: tauri::AppHandle, handle: SyncHandle) {
    let ws_handle = handle.clone();
    tauri::async_runtime::spawn(run_ws_loop(ws_handle));

    std::thread::spawn(move || loop {
        {
            let (lock, cvar) = &*handle.trigger;
            let mut pending = lock.lock().unwrap_or_else(|e| e.into_inner());
            let wait = if handle.ws_connected.load(Ordering::Relaxed) { POLL_CONNECTED } else { POLL_OFFLINE };
            // Drain one wait cycle; a wake() sets pending=true and notifies.
            let (p, _timeout) = cvar
                .wait_timeout(pending, wait)
                .unwrap_or_else(|e| e.into_inner());
            pending = p;
            *pending = false;
        }
        // Debounce local edits: wait for a quiet moment (bounded) so a typing burst becomes one push.
        let started = now_ms();
        loop {
            let last = handle.last_local_wake.load(Ordering::Relaxed);
            let quiet = now_ms().saturating_sub(last);
            if last == 0 || quiet >= LOCAL_DEBOUNCE.as_millis() as u64 || now_ms() - started >= LOCAL_MAX_WAIT.as_millis() as u64 {
                break;
            }
            std::thread::sleep(Duration::from_millis(250));
        }
        handle.last_local_wake.store(0, Ordering::Relaxed);
        let Ok(conn) = db::open(&db::default_db_path()) else { continue };
        let Ok(cfg) = sync::get_config(&conn) else { continue };
        drop(conn);
        if cfg.enabled && configured(&cfg) {
            let _ = run_sync_once(&app, &handle);
        }
    });
}

pub fn test_relay_health(relay_url: &str) -> std::result::Result<Value, String> {
    let base = base_url(relay_url);
    if !(base.starts_with("https://") || base.starts_with("http://")) {
        return Err("relay URL must start with https:// (or http://)".into());
    }
    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| e.to_string())?;
    let resp = client
        .get(format!("{base}/health"))
        .send()
        .map_err(|e| format!("health check failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("/health returned HTTP {}", resp.status().as_u16()));
    }
    let json: Value = resp.json().map_err(|e| e.to_string())?;
    if json["ok"] != Value::Bool(true) {
        return Err("/health did not return ok".into());
    }
    Ok(json)
}

pub fn build_pairing_qr(cfg: &SyncConfig) -> std::result::Result<SyncPairing, String> {
    if cfg.relay_url.is_empty() || cfg.auth_token.is_empty() || cfg.e2e_key.is_empty() {
        return Err("configure the relay URL and generate keys first".into());
    }
    let payload = sync::PairingPayload {
        v: 1,
        url: base_url(&cfg.relay_url),
        token: cfg.auth_token.clone(),
        key: cfg.e2e_key.clone(),
    };
    let payload_json = serde_json::to_string(&payload).map_err(|e| e.to_string())?;
    let code = qrcode::QrCode::new(payload_json.as_bytes()).map_err(|e| e.to_string())?;
    let svg = code
        .render::<qrcode::render::svg::Color>()
        .min_dimensions(220, 220)
        .quiet_zone(true)
        .dark_color(qrcode::render::svg::Color("#0A101B"))
        .light_color(qrcode::render::svg::Color("#FFFFFF"))
        .build();
    Ok(SyncPairing {
        qr_svg: svg,
        payload_json,
        url: base_url(&cfg.relay_url),
        token: cfg.auth_token.clone(),
        key: cfg.e2e_key.clone(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_ws_url_and_parses_wake() {
        assert_eq!(
            ws_url_for("https://sync.example.com/", "dev-pc").as_deref(),
            Some("wss://sync.example.com/ws?device_id=dev-pc")
        );
        assert_eq!(
            ws_url_for("http://127.0.0.1:8787", "dev-pc").as_deref(),
            Some("ws://127.0.0.1:8787/ws?device_id=dev-pc")
        );
        assert!(is_wake_payload(r#"{"type":"wake","seq":3,"device_id":"phone"}"#));
        assert!(!is_wake_payload("pong"));
        assert!(!is_wake_payload(r#"{"type":"other"}"#));
    }
}
