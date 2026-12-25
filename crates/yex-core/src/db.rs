use crate::schema::{Field, ENTITIES};
use crate::Result;
pub use rusqlite::Connection;
use serde_json::Value;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub const APP_IDENTIFIER: &str = "app.yex.desktop";

/// `YEX_DB` env var, otherwise `%APPDATA%/app.yex.desktop/yex.db` (same dir Tauri uses).
pub fn default_db_path() -> PathBuf {
    if let Ok(p) = std::env::var("YEX_DB") {
        return PathBuf::from(p);
    }
    let base = std::env::var("APPDATA")
        .map(PathBuf::from)
        .or_else(|_| std::env::var("HOME").map(|h| PathBuf::from(h).join(".config")))
        .unwrap_or_else(|_| PathBuf::from("."));
    base.join(APP_IDENTIFIER).join("yex.db")
}

pub fn open(path: &Path) -> Result<Connection> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    // The structure only needs checking once per process; the sync worker reopens the file many times a minute.
    static CHECKED: Mutex<Option<HashSet<PathBuf>>> = Mutex::new(None);
    let is_checked = path.exists()
        && CHECKED.lock().unwrap_or_else(|e| e.into_inner()).as_ref().is_some_and(|s| s.contains(path));
    let conn = Connection::open(path)?;
    configure(&conn)?;
    if !is_checked {
        migrate(&conn)?;
        CHECKED.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_with(HashSet::new).insert(path.to_path_buf());
    }
    Ok(conn)
}

/// A connection that can only read. In WAL mode it never waits for a writer, and sees everything committed so far.
/// The file must already have been set up by `open`.
pub fn open_reader(path: &Path) -> Result<Connection> {
    let conn = Connection::open(path)?;
    configure(&conn)?;
    conn.execute_batch("PRAGMA query_only = ON;")?;
    Ok(conn)
}

pub fn open_in_memory() -> Result<Connection> {
    let conn = Connection::open_in_memory()?;
    configure(&conn)?;
    migrate(&conn)?;
    Ok(conn)
}

fn configure(conn: &Connection) -> Result<()> {
    conn.busy_timeout(std::time::Duration::from_secs(5))?;
    conn.set_prepared_statement_cache_capacity(64);
    conn.execute_batch(
        "PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = OFF; PRAGMA temp_store = MEMORY;",
    )?;
    Ok(())
}

/// Changes whenever *another* connection commits. Cheap to poll.
pub fn data_version(conn: &Connection) -> Result<i64> {
    Ok(conn.query_row("PRAGMA data_version", [], |r| r.get(0))?)
}

fn sql_default(f: &Field) -> Option<String> {
    let v: Value = serde_json::from_str(f.default?).ok()?;
    Some(match v {
        Value::Bool(b) => (b as i32).to_string(),
        Value::Number(n) => n.to_string(),
        Value::String(s) => format!("'{}'", s.replace('\'', "''")),
        other => format!("'{}'", other.to_string().replace('\'', "''")),
    })
}

fn column_def(f: &Field) -> String {
    let mut s = format!("\"{}\" {}", f.name, f.kind.sql_type());
    if let Some(d) = sql_default(f) {
        s.push_str(" DEFAULT ");
        s.push_str(&d);
    }
    s
}

/// Creates missing tables / columns / indexes from the entity registry.
pub fn migrate(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);",
    )?;
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS sync_config (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS sync_dirty (
          entity TEXT NOT NULL,
          id TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (entity, id)
        );
        CREATE TABLE IF NOT EXISTS sync_unknown (
          entity TEXT NOT NULL,
          id TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          deleted_at TEXT,
          data_json TEXT NOT NULL,
          PRIMARY KEY (entity, id)
        );
        CREATE TABLE IF NOT EXISTS sync_attachments_synced (
          name TEXT PRIMARY KEY,
          sha256 TEXT NOT NULL,
          size_bytes INTEGER NOT NULL,
          synced_at TEXT NOT NULL
        );",
    )?;
    for e in ENTITIES {
        let mut cols = vec![
            "id TEXT PRIMARY KEY".to_string(),
            "created_at TEXT NOT NULL".into(),
            "updated_at TEXT NOT NULL".into(),
            "deleted_at TEXT".into(),
        ];
        cols.extend(e.fields.iter().map(column_def));
        conn.execute_batch(&format!("CREATE TABLE IF NOT EXISTS {} ({});", e.table, cols.join(", ")))?;

        let existing: Vec<String> = conn
            .prepare(&format!("PRAGMA table_info({})", e.table))?
            .query_map([], |r| r.get::<_, String>(1))?
            .collect::<std::result::Result<_, _>>()?;
        for f in e.fields.iter().filter(|f| !existing.iter().any(|c| c == f.name)) {
            conn.execute_batch(&format!("ALTER TABLE {} ADD COLUMN {};", e.table, column_def(f)))?;
        }
        conn.execute_batch(&format!(
            "CREATE INDEX IF NOT EXISTS idx_{t}_deleted ON {t}(deleted_at);",
            t = e.table
        ))?;
        for f in e.fields.iter().filter(|f| f.refs.is_some()) {
            conn.execute_batch(&format!(
                "CREATE INDEX IF NOT EXISTS idx_{t}_{c} ON {t}({c});",
                t = e.table,
                c = f.name
            ))?;
        }
    }
    crate::seed::seed_defaults(conn)?;
    crate::archive::begin(conn)?;
    Ok(())
}
