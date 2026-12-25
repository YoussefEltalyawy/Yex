//! End-to-end encrypted sync engine.
//!
//! Rows are encrypted client-side with ChaCha20-Poly1305 (wire format
//! compatible with Apple CryptoKit.ChaChaPoly) and relayed through a
//! zero-knowledge Cloudflare Worker. The relay never sees plaintext.
use crate::crud::{self, Tx};
use crate::error::{Error, Result};
use crate::schema::{self, ENTITIES};
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use base64::Engine as _;
use chacha20poly1305::aead::{Aead, KeyInit, OsRng, Payload};
use chacha20poly1305::{AeadCore, ChaCha20Poly1305};
use rusqlite::types::Value as Sql;
use rusqlite::{params_from_iter, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use std::path::Path;

pub const E2E_VERSION: u8 = 0x01;
pub const ATTACHMENT_CHUNK_SIZE: usize = 512 * 1024;

// ---------------------------------------------------------------------------
// Crypto
// ---------------------------------------------------------------------------

fn random_32() -> [u8; 32] {
    ChaCha20Poly1305::generate_key(&mut OsRng).into()
}

/// 32 random bytes, standard Base64 — the shared E2E key.
pub fn generate_key_b64() -> String {
    STANDARD.encode(random_32())
}

/// 32 random bytes, URL-safe no-pad Base64 — the relay bearer token.
pub fn generate_token() -> String {
    URL_SAFE_NO_PAD.encode(random_32())
}

fn decode_key(key_b64: &str) -> Result<Vec<u8>> {
    let key = STANDARD
        .decode(key_b64)
        .map_err(|e| Error::Invalid(format!("invalid base64 sync key: {e}")))?;
    if key.len() != 32 {
        return Err(Error::Invalid(format!(
            "sync key must decode to 32 bytes, got {}",
            key.len()
        )));
    }
    Ok(key)
}

/// Encrypt `plaintext` → `[0x01] || nonce(12) || ciphertext || tag(16)`.
pub fn encrypt_bytes(key_b64: &str, plaintext: &[u8], aad: &[u8]) -> Result<Vec<u8>> {
    let key = decode_key(key_b64)?;
    let cipher = ChaCha20Poly1305::new_from_slice(&key)
        .map_err(|e| Error::Invalid(format!("bad key: {e}")))?;
    let nonce = ChaCha20Poly1305::generate_nonce(&mut OsRng); // 12 bytes
    let ct = cipher
        .encrypt(&nonce, Payload { msg: plaintext, aad })
        .map_err(|_| Error::Invalid("encryption failed".into()))?;
    let mut out = Vec::with_capacity(1 + 12 + ct.len());
    out.push(E2E_VERSION);
    out.extend_from_slice(&nonce);
    out.extend_from_slice(&ct);
    Ok(out)
}

pub fn decrypt_bytes(key_b64: &str, blob: &[u8], aad: &[u8]) -> Result<Vec<u8>> {
    if blob.len() < 1 + 12 + 16 {
        return Err(Error::Invalid("encrypted blob too short".into()));
    }
    if blob[0] != E2E_VERSION {
        return Err(Error::Invalid(format!("unsupported E2E version {:#x}", blob[0])));
    }
    let key = decode_key(key_b64)?;
    let cipher = ChaCha20Poly1305::new_from_slice(&key)
        .map_err(|e| Error::Invalid(format!("bad key: {e}")))?;
    let nonce = &blob[1..13];
    let ct = &blob[13..];
    cipher
        .decrypt(nonce.into(), Payload { msg: ct, aad })
        .map_err(|_| Error::Invalid("decryption failed: bad key, wrong AAD or tampered ciphertext".into()))
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    let mut h = Sha256::new();
    h.update(bytes);
    h.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

fn row_aad(entity: &str, id: &str) -> Vec<u8> {
    format!("{entity}:{id}").into_bytes()
}

fn chunk_aad(name: &str, index: usize) -> Vec<u8> {
    format!("att:{name}:{index}").into_bytes()
}

// ---------------------------------------------------------------------------
// Sync configuration & local state
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct SyncConfig {
    pub device_id: String,
    pub enabled: bool,
    pub relay_url: String,
    pub auth_token: String,
    pub e2e_key: String,
    pub last_pull_seq: i64,
    pub last_sync_at: Option<String>,
    pub last_error: Option<String>,
}

pub(crate) fn sync_config_get(conn: &Connection, key: &str) -> Result<Option<String>> {
    Ok(conn
        .query_row("SELECT value FROM sync_config WHERE key = ?", [key], |r| r.get(0))
        .optional()?)
}

pub(crate) fn sync_config_set(conn: &Connection, key: &str, value: &str) -> Result<()> {
    conn.execute(
        "INSERT INTO sync_config (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        rusqlite::params![key, value],
    )?;
    Ok(())
}

pub fn get_config(conn: &Connection) -> Result<SyncConfig> {
    let mut cfg = SyncConfig {
        device_id: sync_config_get(conn, "device_id")?.unwrap_or_default(),
        enabled: sync_config_get(conn, "enabled")?.as_deref() == Some("1"),
        relay_url: sync_config_get(conn, "relay_url")?.unwrap_or_default(),
        auth_token: sync_config_get(conn, "auth_token")?.unwrap_or_default(),
        e2e_key: sync_config_get(conn, "e2e_key")?.unwrap_or_default(),
        last_pull_seq: sync_config_get(conn, "last_pull_seq")?
            .and_then(|v| v.parse().ok())
            .unwrap_or(0),
        last_sync_at: sync_config_get(conn, "last_sync_at")?,
        last_error: sync_config_get(conn, "last_error")?,
    };
    if cfg.device_id.is_empty() {
        cfg.device_id = crud::new_id();
        sync_config_set(conn, "device_id", &cfg.device_id)?;
    }
    Ok(cfg)
}

pub fn save_config(conn: &Connection, cfg: &SyncConfig) -> Result<()> {
    sync_config_set(conn, "device_id", &cfg.device_id)?;
    sync_config_set(conn, "enabled", if cfg.enabled { "1" } else { "0" })?;
    sync_config_set(conn, "relay_url", &cfg.relay_url)?;
    sync_config_set(conn, "auth_token", &cfg.auth_token)?;
    sync_config_set(conn, "e2e_key", &cfg.e2e_key)?;
    sync_config_set(conn, "last_pull_seq", &cfg.last_pull_seq.to_string())?;
    match &cfg.last_sync_at {
        Some(v) => sync_config_set(conn, "last_sync_at", v)?,
        None => {
            conn.execute("DELETE FROM sync_config WHERE key = 'last_sync_at'", [])?;
        }
    };
    match &cfg.last_error {
        Some(v) => sync_config_set(conn, "last_error", v)?,
        None => {
            conn.execute("DELETE FROM sync_config WHERE key = 'last_error'", [])?;
        }
    };
    Ok(())
}

/// Last relay attachment-list version this device fully processed.
pub fn seen_att_seq(conn: &Connection) -> Result<Option<i64>> {
    Ok(sync_config_get(conn, "seen_att_seq")?.and_then(|v| v.parse().ok()))
}

pub fn set_seen_att_seq(conn: &Connection, v: Option<i64>) -> Result<()> {
    match v {
        Some(v) => sync_config_set(conn, "seen_att_seq", &v.to_string()),
        None => {
            conn.execute("DELETE FROM sync_config WHERE key = 'seen_att_seq'", [])?;
            Ok(())
        }
    }
}

pub fn set_status(
    conn: &Connection,
    last_pull_seq: i64,
    last_sync_at: Option<&str>,
    last_error: Option<&str>,
) -> Result<()> {
    sync_config_set(conn, "last_pull_seq", &last_pull_seq.to_string())?;
    if let Some(v) = last_sync_at {
        sync_config_set(conn, "last_sync_at", v)?;
    }
    match last_error {
        Some(v) => sync_config_set(conn, "last_error", v)?,
        None => {
            conn.execute("DELETE FROM sync_config WHERE key = 'last_error'", [])?;
        }
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Dirty tracking
// ---------------------------------------------------------------------------

/// Settings that only make sense on this machine (live focus timer channel for MCP); never synced.
pub const LOCAL_ONLY_SETTINGS: &[&str] = &["focus.state", "focus.command"];

fn is_local_only(entity: &str, id: &str) -> bool {
    entity == "kv" && LOCAL_ONLY_SETTINGS.contains(&id)
}

/// Mark a row as needing to be pushed. Called automatically from crud writes.
pub fn mark_dirty(conn: &Connection, entity: &str, id: &str, updated_at: &str) -> Result<()> {
    if is_local_only(entity, id) {
        return Ok(());
    }
    conn.execute(
        "INSERT INTO sync_dirty (entity, id, updated_at) VALUES (?1, ?2, ?3)
         ON CONFLICT(entity, id) DO UPDATE SET
           updated_at = MAX(sync_dirty.updated_at, excluded.updated_at)",
        rusqlite::params![entity, id, updated_at],
    )?;
    Ok(())
}

/// Enqueue every existing row of every entity (including soft-deleted) plus kv.
fn enqueue_all(conn: &Connection) -> Result<()> {
    for e in ENTITIES {
        conn.execute(
            &format!(
                "INSERT INTO sync_dirty (entity, id, updated_at)
                 SELECT ?, id, updated_at FROM {} WHERE 1=1
                 ON CONFLICT(entity, id) DO UPDATE SET
                   updated_at = MAX(sync_dirty.updated_at, excluded.updated_at)",
                e.table
            ),
            [e.name],
        )?;
    }
    conn.execute(
        "INSERT INTO sync_dirty (entity, id, updated_at)
         SELECT 'kv', key, updated_at FROM kv WHERE key NOT IN ('focus.state', 'focus.command')
         ON CONFLICT(entity, id) DO UPDATE SET
           updated_at = MAX(sync_dirty.updated_at, excluded.updated_at)",
        [],
    )?;
    Ok(())
}

/// First sync on a device that already has data: upload everything once.
pub fn ensure_initial_seed(conn: &Connection) -> Result<()> {
    if sync_config_get(conn, "initial_seeded")?.as_deref() == Some("1") {
        return Ok(());
    }
    enqueue_all(conn)?;
    sync_config_set(conn, "initial_seeded", "1")?;
    Ok(())
}

/// An older version of the app drops fields it doesn't know but still moves its cursor past the row.
/// So when this version knows different fields than the last one that synced, pull everything again.
pub fn refetch_if_schema_changed(conn: &Connection) -> Result<()> {
    let fields: Vec<String> =
        ENTITIES.iter().flat_map(|e| e.fields.iter().map(move |f| format!("{}.{}", e.name, f.name))).collect();
    let current = sha256_hex(fields.join(",").as_bytes());
    if sync_config_get(conn, "synced_schema")?.as_deref() != Some(current.as_str()) {
        sync_config_set(conn, "last_pull_seq", "0")?;
        sync_config_set(conn, "synced_schema", &current)?;
    }
    Ok(())
}

/// Forget sync progress and re-upload everything (e.g. after relay data loss).
pub fn reset_cursor(conn: &Connection) -> Result<()> {
    sync_config_set(conn, "last_pull_seq", "0")?;
    conn.execute("DELETE FROM sync_config WHERE key = 'initial_seeded'", [])?;
    conn.execute("DELETE FROM sync_attachments_synced", [])?;
    conn.execute("DELETE FROM sync_config WHERE key = 'seen_att_seq'", [])?;
    conn.execute("DELETE FROM sync_dirty", [])?;
    enqueue_all(conn)?;
    sync_config_set(conn, "initial_seeded", "1")?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Wire protocol (must match sync-relay)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
pub struct PushWireRow {
    pub entity: String,
    pub id: String,
    pub updated_at: String,
    pub deleted: bool,
    pub payload_b64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PullWireRow {
    pub entity: String,
    pub id: String,
    pub seq: i64,
    pub updated_at: String,
    pub deleted: bool,
    pub device_id: String,
    pub payload_b64: String,
}

#[derive(Debug, Serialize)]
pub struct SyncRequest {
    pub device_id: String,
    pub since_seq: i64,
    pub limit: usize,
    pub push: Vec<PushWireRow>,
}

#[derive(Debug, Deserialize)]
pub struct SyncResponse {
    pub server_time: String,
    pub accepted: usize,
    pub rejected: usize,
    pub pull: Vec<PullWireRow>,
    pub next_seq: i64,
    pub has_more: bool,
    /// Relay's attachment-list version (absent on older relays).
    #[serde(default)]
    pub att_seq: Option<i64>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct PlaintextEnvelope {
    pub v: u8,
    pub entity: String,
    pub id: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
    pub data: Map<String, Value>,
}

fn encrypt_envelope(key_b64: &str, env: &PlaintextEnvelope) -> Result<String> {
    let plaintext = serde_json::to_vec(env)?;
    let blob = encrypt_bytes(key_b64, &plaintext, &row_aad(&env.entity, &env.id))?;
    Ok(STANDARD.encode(blob))
}

fn decrypt_envelope(key_b64: &str, entity: &str, id: &str, payload_b64: &str) -> Result<PlaintextEnvelope> {
    let blob = STANDARD
        .decode(payload_b64)
        .map_err(|e| Error::Invalid(format!("invalid payload base64: {e}")))?;
    let plaintext = decrypt_bytes(key_b64, &blob, &row_aad(entity, id))?;
    let env: PlaintextEnvelope = serde_json::from_slice(&plaintext)?;
    if env.entity != entity || env.id != id {
        return Err(Error::Invalid(format!(
            "envelope mismatch: header {entity}:{id}, body {}:{}",
            env.entity, env.id
        )));
    }
    Ok(env)
}

// ---------------------------------------------------------------------------
// Push collection
// ---------------------------------------------------------------------------

fn kv_envelope(conn: &Connection, key: &str) -> Result<Option<PlaintextEnvelope>> {
    let row: Option<(String, String)> = conn
        .query_row("SELECT value, updated_at FROM kv WHERE key = ?", [key], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .optional()?;
    let Some((value, updated_at)) = row else { return Ok(None) };
    let mut data = Map::new();
    data.insert("value".into(), serde_json::from_str(&value).unwrap_or(Value::String(value)));
    Ok(Some(PlaintextEnvelope {
        v: 1,
        entity: "kv".into(),
        id: key.into(),
        updated_at,
        deleted_at: None,
        data,
    }))
}

fn entity_envelope(conn: &Connection, entity: &str, id: &str) -> Result<Option<PlaintextEnvelope>> {
    let Ok(e) = schema::entity(entity) else { return Ok(None) };
    let Some(row) = crud::get_raw(conn, e, id, true)? else { return Ok(None) };
    let obj = row.as_object().cloned().unwrap_or_default();
    let updated_at = obj.get("updated_at").and_then(Value::as_str).unwrap_or_default().to_string();
    let deleted_at = obj.get("deleted_at").and_then(Value::as_str).map(str::to_owned);
    let mut data = obj;
    for k in ["id", "updated_at", "deleted_at"] {
        data.remove(k);
    }
    Ok(Some(PlaintextEnvelope { v: 1, entity: entity.into(), id: id.into(), updated_at, deleted_at, data }))
}

/// Collect up to `limit` dirty rows as encrypted wire rows.
/// Dirty rows whose underlying data vanished are dropped from the queue.
pub fn collect_push_batch(conn: &Connection, key_b64: &str, limit: usize) -> Result<Vec<PushWireRow>> {
    // Drop anything queued before these keys became local-only.
    conn.execute("DELETE FROM sync_dirty WHERE entity = 'kv' AND id IN ('focus.state', 'focus.command')", [])?;
    let mut stmt = conn.prepare(
        "SELECT entity, id, updated_at FROM sync_dirty ORDER BY updated_at ASC LIMIT ?",
    )?;
    let dirty: Vec<(String, String, String)> = stmt
        .query_map([limit as i64], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
        .collect::<std::result::Result<_, _>>()?;
    let mut out = Vec::new();
    for (entity, id, _) in dirty {
        let env = if entity == "kv" {
            kv_envelope(conn, &id)?
        } else {
            entity_envelope(conn, &entity, &id)?
        };
        let Some(env) = env else {
            // Row is gone entirely (purged) — drop from the queue.
            conn.execute("DELETE FROM sync_dirty WHERE entity = ? AND id = ?", rusqlite::params![entity, id])?;
            continue;
        };
        let payload_b64 = encrypt_envelope(key_b64, &env)?;
        out.push(PushWireRow {
            entity,
            id,
            updated_at: env.updated_at.clone(),
            deleted: env.deleted_at.is_some(),
            payload_b64,
        });
    }
    Ok(out)
}

/// Clear pushed rows from the dirty queue — but only if they were not edited
/// again (newer `updated_at`) while the push was in flight.
pub fn clear_pushed_dirty(conn: &Connection, items: &[(String, String, String)]) -> Result<()> {
    let tx = Tx::begin(conn)?;
    for (entity, id, pushed_updated_at) in items {
        tx.execute(
            "DELETE FROM sync_dirty WHERE entity = ? AND id = ? AND updated_at <= ?",
            rusqlite::params![entity, id, pushed_updated_at],
        )?;
    }
    tx.commit()?;
    Ok(())
}


/// How many rows are waiting to be pushed.
pub fn dirty_count(conn: &Connection) -> Result<i64> {
    Ok(conn.query_row("SELECT COUNT(*) FROM sync_dirty", [], |r| r.get(0))?)
}

/// Whether this exact attachment version is already synced.
pub fn is_attachment_synced(conn: &Connection, name: &str, sha256: &str) -> Result<bool> {
    let n: i64 = conn.query_row(
        "SELECT COUNT(*) FROM sync_attachments_synced WHERE name = ? AND sha256 = ?",
        rusqlite::params![name, sha256],
        |r| r.get(0),
    )?;
    Ok(n > 0)
}

pub fn mark_attachment_synced(conn: &Connection, name: &str, sha256: &str, size_bytes: u64) -> Result<()> {
    conn.execute(
        "INSERT INTO sync_attachments_synced (name, sha256, size_bytes, synced_at)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(name) DO UPDATE SET
           sha256 = excluded.sha256, size_bytes = excluded.size_bytes, synced_at = excluded.synced_at",
        rusqlite::params![name, sha256, size_bytes as i64, crud::now_iso()],
    )?;
    Ok(())
}

pub fn clear_last_error(conn: &Connection) -> Result<()> {
    conn.execute("DELETE FROM sync_config WHERE key = 'last_error'", [])?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Pull application
// ---------------------------------------------------------------------------

#[derive(Debug, Default, Clone, Copy)]
pub struct ApplyStats {
    pub applied: usize,
    pub skipped: usize,
}

fn apply_kv(tx: &Tx, env: &PlaintextEnvelope) -> Result<bool> {
    if is_local_only("kv", &env.id) {
        return Ok(false);
    }
    let existing: Option<String> = tx
        .query_row("SELECT updated_at FROM kv WHERE key = ?", [&env.id], |r| r.get(0))
        .optional()?;
    if existing.as_deref().map_or(false, |e| env.updated_at.as_str() <= e) {
        return Ok(false);
    }
    let value = env.data.get("value").cloned().unwrap_or(Value::Null);
    tx.execute(
        "INSERT INTO kv (key, value, updated_at) VALUES (?1, ?2, ?3)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        rusqlite::params![env.id, value.to_string(), env.updated_at],
    )?;
    tx.execute(
        "DELETE FROM sync_dirty WHERE entity = 'kv' AND id = ? AND updated_at <= ?",
        rusqlite::params![env.id, env.updated_at],
    )?;
    Ok(true)
}

fn apply_known_entity(tx: &Tx, env: &PlaintextEnvelope) -> Result<bool> {
    let e = schema::entity(&env.entity)?;
    let existing: Option<String> = tx
        .query_row(&format!("SELECT updated_at FROM {} WHERE id = ?", e.table), [&env.id], |r| r.get(0))
        .optional()?;
    // The same version is applied again: it can fill fields an older app version dropped.
    if existing.as_deref().map_or(false, |ex| env.updated_at.as_str() < ex) {
        return Ok(false);
    }
    let mut cols = vec!["id".to_string(), "created_at".into(), "updated_at".into(), "deleted_at".into()];
    let mut vals = vec![
        Sql::Text(env.id.clone()),
        Sql::Text(
            env.data
                .get("created_at")
                .and_then(Value::as_str)
                .unwrap_or(&env.updated_at)
                .to_string(),
        ),
        Sql::Text(env.updated_at.clone()),
        env.deleted_at.as_ref().map_or(Sql::Null, |d| Sql::Text(d.clone())),
    ];
    let mut update_sets = vec![
        "updated_at = excluded.updated_at".to_string(),
        "deleted_at = excluded.deleted_at".into(),
    ];
    for f in e.fields {
        let Some(v) = env.data.get(f.name) else { continue };
        // Unknown/extra fields in `data` are ignored: older app versions must
        // never break on rows written by newer ones.
        let converted = crud::convert(f.name, f.kind, v)?;
        cols.push(format!("\"{}\"", f.name));
        vals.push(converted);
        update_sets.push(format!("\"{}\" = excluded.\"{}\"", f.name, f.name));
    }
    tx.execute(
        &format!(
            "INSERT INTO {} ({}) VALUES ({}) ON CONFLICT(id) DO UPDATE SET {}",
            e.table,
            cols.join(", "),
            vec!["?"; cols.len()].join(", "),
            update_sets.join(", ")
        ),
        params_from_iter(vals),
    )?;
    // The remote version is newer than anything pending locally — drop stale dirt.
    tx.execute(
        "DELETE FROM sync_dirty WHERE entity = ? AND id = ? AND updated_at <= ?",
        rusqlite::params![env.entity, env.id, env.updated_at],
    )?;
    Ok(true)
}

fn apply_unknown_entity(tx: &Tx, env: &PlaintextEnvelope) -> Result<bool> {
    let existing: Option<String> = tx
        .query_row(
            "SELECT updated_at FROM sync_unknown WHERE entity = ? AND id = ?",
            rusqlite::params![env.entity, env.id],
            |r| r.get(0),
        )
        .optional()?;
    if existing.as_deref().map_or(false, |ex| env.updated_at.as_str() <= ex) {
        return Ok(false);
    }
    tx.execute(
        "INSERT INTO sync_unknown (entity, id, updated_at, deleted_at, data_json)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(entity, id) DO UPDATE SET
           updated_at = excluded.updated_at,
           deleted_at = excluded.deleted_at,
           data_json = excluded.data_json",
        rusqlite::params![
            env.entity,
            env.id,
            env.updated_at,
            env.deleted_at,
            Value::Object(env.data.clone()).to_string(),
        ],
    )?;
    Ok(true)
}

/// Apply a pulled batch inside one transaction. Never marks rows dirty —
/// remote applications must not echo back to the relay.
pub fn apply_remote_batch(conn: &Connection, key_b64: &str, rows: &[PullWireRow]) -> Result<ApplyStats> {
    let tx = Tx::begin(conn)?;
    let mut stats = ApplyStats::default();
    for row in rows {
        let env = decrypt_envelope(key_b64, &row.entity, &row.id, &row.payload_b64)?;
        let applied = if env.entity == "kv" {
            apply_kv(&tx, &env)?
        } else if schema::entity(&env.entity).is_ok() {
            apply_known_entity(&tx, &env)?
        } else {
            apply_unknown_entity(&tx, &env)?
        };
        if applied {
            stats.applied += 1;
        } else {
            stats.skipped += 1;
        }
    }
    tx.commit()?;
    Ok(stats)
}

// ---------------------------------------------------------------------------
// Attachments
// ---------------------------------------------------------------------------

pub struct LocalAttachment {
    pub name: String,
    pub size_bytes: u64,
    pub sha256: String,
}

pub fn is_valid_attachment_name(name: &str) -> bool {
    let mut chars = name.chars();
    let Some(first) = chars.next() else { return false };
    if !first.is_ascii_alphanumeric() {
        return false;
    }
    name.len() <= 128
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-')
        && !name.contains("..")
}

/// Cheap check (names + sizes, no hashing): is there a local attachment not yet recorded as synced?
pub fn local_attachments_pending(conn: &Connection, data_dir: &Path) -> Result<bool> {
    let Ok(entries) = std::fs::read_dir(data_dir.join("attachments")) else { return Ok(false) };
    let mut stmt = conn.prepare("SELECT size_bytes FROM sync_attachments_synced WHERE name = ?")?;
    for entry in entries {
        let entry = entry?;
        if !entry.file_type()?.is_file() {
            continue;
        }
        let Some(name) = entry.file_name().to_str().map(str::to_owned) else { continue };
        if !is_valid_attachment_name(&name) {
            continue;
        }
        let size = entry.metadata()?.len() as i64;
        let synced: Option<i64> = stmt.query_row([&name], |r| r.get(0)).optional()?;
        if synced != Some(size) {
            return Ok(true);
        }
    }
    Ok(false)
}

/// Scan `data_dir/attachments` for files needing sync.
pub fn list_local_attachments(data_dir: &Path) -> Result<Vec<LocalAttachment>> {
    let dir = data_dir.join("attachments");
    let mut out = Vec::new();
    let Ok(entries) = std::fs::read_dir(&dir) else { return Ok(out) };
    for entry in entries {
        let entry = entry?;
        if !entry.file_type()?.is_file() {
            continue;
        }
        let Some(name) = entry.file_name().to_str().map(str::to_owned) else { continue };
        if !is_valid_attachment_name(&name) {
            continue;
        }
        let bytes = std::fs::read(entry.path())?;
        out.push(LocalAttachment {
            size_bytes: bytes.len() as u64,
            sha256: sha256_hex(&bytes),
            name,
        });
    }
    out.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(out)
}

/// Split into encrypted chunks. Even an empty file produces one empty chunk.
pub fn encrypt_attachment_chunks(key_b64: &str, name: &str, bytes: &[u8]) -> Result<Vec<Vec<u8>>> {
    let mut out = Vec::new();
    if bytes.is_empty() {
        out.push(encrypt_bytes(key_b64, &[], &chunk_aad(name, 0))?);
        return Ok(out);
    }
    for (i, chunk) in bytes.chunks(ATTACHMENT_CHUNK_SIZE).enumerate() {
        out.push(encrypt_bytes(key_b64, chunk, &chunk_aad(name, i))?);
    }
    Ok(out)
}

pub fn decrypt_attachment_chunks(
    key_b64: &str,
    name: &str,
    chunks: &[Vec<u8>],
    expected_sha256: &str,
) -> Result<Vec<u8>> {
    let mut out = Vec::new();
    for (i, chunk) in chunks.iter().enumerate() {
        out.extend_from_slice(&decrypt_bytes(key_b64, chunk, &chunk_aad(name, i))?);
    }
    let actual = sha256_hex(&out);
    if actual != expected_sha256 {
        return Err(Error::Invalid(format!(
            "attachment checksum mismatch: expected {expected_sha256}, got {actual}"
        )));
    }
    Ok(out)
}

// ---------------------------------------------------------------------------
// Pairing
// ---------------------------------------------------------------------------

/// Compact QR payload for pairing a new device.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PairingPayload {
    pub v: u8,
    pub url: String,
    pub token: String,
    pub key: String,
}

#[cfg(test)]
mod tests;
