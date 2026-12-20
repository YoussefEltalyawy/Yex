use serde_json::{json, Map, Value};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{Emitter, Manager, State};
use yex_core::crud::{self, ListQuery};
use yex_core::{db, hooks, overview, schema, sync, Result};

mod reminders;
mod sync_worker;

use sync_worker::{SyncHandle, SyncPairing, SyncStatus};

pub struct Db(pub Mutex<db::Connection>);

fn with<T>(state: &State<Db>, f: impl FnOnce(&db::Connection) -> Result<T>) -> Result<T> {
    let conn = state.0.lock().unwrap_or_else(|e| e.into_inner());
    f(&conn)
}

#[tauri::command]
fn db_schema() -> Value {
    serde_json::to_value(schema::ENTITIES).unwrap_or(Value::Null)
}

#[tauri::command]
fn db_list(state: State<Db>, entity: String, query: Option<ListQuery>) -> Result<Vec<Value>> {
    with(&state, |c| crud::list(c, &entity, &query.unwrap_or_default()))
}

#[tauri::command]
fn db_get(state: State<Db>, entity: String, id: String) -> Result<Value> {
    with(&state, |c| crud::get(c, &entity, &id))
}

#[tauri::command]
fn db_create(state: State<Db>, handle: State<SyncHandle>, entity: String, data: Map<String, Value>) -> Result<Value> {
    let out = with(&state, |c| crud::create(c, &entity, data))?;
    handle.wake();
    Ok(out)
}

#[tauri::command]
fn db_update(state: State<Db>, handle: State<SyncHandle>, entity: String, id: String, patch: Map<String, Value>) -> Result<Value> {
    let out = with(&state, |c| crud::update(c, &entity, &id, patch))?;
    handle.wake();
    Ok(out)
}

#[tauri::command]
fn db_delete(state: State<Db>, handle: State<SyncHandle>, entity: String, id: String) -> Result<()> {
    with(&state, |c| crud::delete(c, &entity, &id))?;
    handle.wake();
    Ok(())
}

#[tauri::command]
fn db_restore(state: State<Db>, handle: State<SyncHandle>, entity: String, id: String) -> Result<Value> {
    let out = with(&state, |c| crud::restore(c, &entity, &id))?;
    handle.wake();
    Ok(out)
}

#[tauri::command]
fn mistake_review(state: State<Db>, handle: State<SyncHandle>, id: String, grade: String) -> Result<Value> {
    let out = with(&state, |c| hooks::review_mistake(c, &id, &grade))?;
    handle.wake();
    Ok(out)
}

#[tauri::command]
fn flashcard_review(state: State<Db>, handle: State<SyncHandle>, id: String, grade: String) -> Result<Value> {
    let out = with(&state, |c| hooks::review_flashcard(c, &id, &grade))?;
    handle.wake();
    Ok(out)
}

#[tauri::command]
fn get_overview(state: State<Db>) -> Result<Value> {
    with(&state, overview::overview)
}

#[tauri::command]
fn settings_all(state: State<Db>) -> Result<Map<String, Value>> {
    with(&state, crud::all_settings)
}

#[tauri::command]
fn setting_set(state: State<Db>, handle: State<SyncHandle>, key: String, value: Value) -> Result<()> {
    with(&state, |c| crud::set_setting(c, &key, &value))?;
    handle.wake();
    Ok(())
}

fn data_dir() -> PathBuf {
    db::default_db_path().parent().map(PathBuf::from).unwrap_or_default()
}

/// Raw-body command: bytes in, relative path (`attachments/<id>.<ext>`) out.
#[tauri::command]
fn save_attachment(request: tauri::ipc::Request, handle: State<SyncHandle>) -> std::result::Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected raw bytes".into());
    };
    let ext: String = request
        .headers()
        .get("x-ext")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("png")
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(8)
        .collect();
    let dir = data_dir().join("attachments");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let name = format!("{}.{}", crud::new_id(), if ext.is_empty() { "bin" } else { &ext });
    std::fs::write(dir.join(&name), bytes).map_err(|e| e.to_string())?;
    handle.wake();
    Ok(format!("attachments/{name}"))
}

// ---------------------------------------------------------------------------
// Sync commands
// ---------------------------------------------------------------------------

#[tauri::command]
fn sync_status(state: State<Db>, handle: State<SyncHandle>) -> Result<SyncStatus> {
    with(&state, |c| sync_worker::status_of(c, &handle))
}

#[tauri::command]
fn sync_configure(
    state: State<Db>,
    handle: State<SyncHandle>,
    relay_url: String,
    enabled: bool,
    auth_token: Option<String>,
    e2e_key: Option<String>,
) -> Result<SyncStatus> {
    let url = relay_url.trim().trim_end_matches('/').to_string();
    if !url.is_empty() && !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err(yex_core::Error::Invalid("relay URL must start with https:// (or http://)".into()));
    }
    with(&state, |c| {
        let mut cfg = sync::get_config(c)?;
        cfg.relay_url = url;
        cfg.enabled = enabled;
        if let Some(t) = auth_token {
            cfg.auth_token = t.trim().to_string();
        }
        if let Some(k) = e2e_key {
            cfg.e2e_key = k.trim().to_string();
        }
        if cfg.enabled && cfg.relay_url.is_empty() {
            return Err(yex_core::Error::Invalid("save your relay URL before enabling sync".into()));
        }
        if cfg.enabled && (cfg.auth_token.is_empty() || cfg.e2e_key.is_empty()) {
            return Err(yex_core::Error::Invalid("generate encryption keys before enabling sync".into()));
        }
        sync::save_config(c, &cfg)
    })?;
    if enabled {
        handle.wake_now();
    }
    with(&state, |c| sync_worker::status_of(c, &handle))
}

#[tauri::command]
fn sync_generate_keys(state: State<Db>, rotate_token_only: Option<bool>) -> Result<Value> {
    with(&state, |c| {
        let mut cfg = sync::get_config(c)?;
        cfg.auth_token = sync::generate_token();
        if rotate_token_only != Some(true) || cfg.e2e_key.is_empty() {
            cfg.e2e_key = sync::generate_key_b64();
        }
        sync::save_config(c, &cfg)?;
        Ok(json!({ "auth_token": cfg.auth_token, "e2e_key": cfg.e2e_key }))
    })
}

#[tauri::command]
fn sync_get_token(state: State<Db>) -> Result<String> {
    let cfg = with(&state, sync::get_config)?;
    if cfg.auth_token.is_empty() {
        return Err(yex_core::Error::Invalid("generate keys first".into()));
    }
    Ok(cfg.auth_token)
}

#[tauri::command]
fn sync_get_pairing(state: State<Db>) -> std::result::Result<SyncPairing, String> {
    let cfg = with(&state, sync::get_config).map_err(|e| e.to_string())?;
    sync_worker::build_pairing_qr(&cfg)
}

#[tauri::command]
async fn sync_now(app: tauri::AppHandle, handle: State<'_, SyncHandle>) -> std::result::Result<SyncStatus, String> {
    let handle = handle.inner().clone();
    tauri::async_runtime::spawn_blocking(move || sync_worker::run_sync_once(&app, &handle))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn sync_test_relay(relay_url: String) -> std::result::Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || sync_worker::test_relay_health(&relay_url))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn sync_reset_cursor(state: State<Db>, handle: State<SyncHandle>) -> Result<SyncStatus> {
    with(&state, sync::reset_cursor)?;
    handle.wake_now();
    with(&state, |c| sync_worker::status_of(c, &handle))
}

#[tauri::command]
fn app_info(app: tauri::AppHandle) -> Value {
    let exe_dir = std::env::current_exe().ok().and_then(|p| p.parent().map(PathBuf::from));
    let mcp = exe_dir.map(|d| d.join(if cfg!(windows) { "yex-mcp.exe" } else { "yex-mcp" }));
    json!({
        "version": app.package_info().version.to_string(),
        "data_dir": data_dir(),
        "db_path": db::default_db_path(),
        "mcp_path": mcp.as_ref().filter(|p| p.exists()),
        "mcp_expected_path": mcp,
    })
}

/// Polls SQLite's data_version on its own connection; fires when another
/// process (e.g. the MCP server) commits, so the UI can refresh.
fn spawn_db_watcher(app: tauri::AppHandle, handle: SyncHandle) {
    std::thread::spawn(move || {
        let Ok(conn) = db::open(&db::default_db_path()) else { return };
        let mut last = db::data_version(&conn).unwrap_or(0);
        loop {
            std::thread::sleep(Duration::from_millis(250));
            if let Ok(v) = db::data_version(&conn) {
                if v != last {
                    last = v;
                    // The sync worker's own bookkeeping commits (cursor, last_sync_at) also bump data_version.
                    // Reacting to those re-woke sync after every run — an endless request loop. Only real
                    // outbound edits (e.g. from the MCP server) need a sync; the UI refresh is still cheap.
                    let dirty = yex_core::sync::dirty_count(&conn).unwrap_or(0) > 0;
                    if dirty {
                        handle.wake();
                    }
                    if dirty || !handle.syncing.load(std::sync::atomic::Ordering::Relaxed) {
                        let _ = app.emit("db-changed", ());
                    }
                }
            }
        }
    });
}

/// Ask WebView2 to trim memory while YEX is minimized (keeps RAM low in the background).
#[cfg(windows)]
fn set_low_memory(window: &tauri::WebviewWindow, low: bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    use windows_core::Interface;
    let _ = window.with_webview(move |wv| unsafe {
        let Ok(core) = wv.controller().CoreWebView2() else { return };
        if let Ok(c) = core.cast::<ICoreWebView2_19>() {
            let level = if low { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW } else { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL };
            let _ = c.SetMemoryUsageTargetLevel(level);
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let conn = db::open(&db::default_db_path()).expect("failed to open YEX database");
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(Db(Mutex::new(conn)))
        .manage(SyncHandle::default())
        .on_window_event(|window, event| {
            #[cfg(windows)]
            if let tauri::WindowEvent::Resized(_) = event {
                if let Some(w) = window.app_handle().get_webview_window(window.label()) {
                    set_low_memory(&w, w.is_minimized().unwrap_or(false));
                }
            }
            if let tauri::WindowEvent::Focused(true) = event {
                let _ = window.app_handle().emit("db-changed", ());
            }
        })
        .setup(|app| {
            let _ = app.asset_protocol_scope().allow_directory(data_dir(), true);
            let sync_handle = app.state::<SyncHandle>().inner().clone();
            spawn_db_watcher(app.handle().clone(), sync_handle.clone());
            sync_worker::spawn(app.handle().clone(), sync_handle);
            reminders::spawn(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            db_schema,
            db_list,
            db_get,
            db_create,
            db_update,
            db_delete,
            db_restore,
            mistake_review,
            flashcard_review,
            get_overview,
            settings_all,
            setting_set,
            save_attachment,
            sync_status,
            sync_configure,
            sync_generate_keys,
            sync_get_token,
            sync_get_pairing,
            sync_now,
            sync_test_relay,
            sync_reset_cursor,
            app_info
        ])
        .run(tauri::generate_context!())
        .expect("error while running YEX");
}
