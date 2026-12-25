//! The archive: deleted things, kept for 30 days and then emptied for good.
//!
//! Deleting only stamps `deleted_at`, and everything that went in one go shares the stamp, so one deletion is one item
//! here. "For good" empties every field and sets `deleted_at` to `GONE`: the bare row has to stay, or sync would bring
//! the old content back from the relay or the phone.
use crate::crud::{self, Tx};
use crate::schema::{entity, Entity, ENTITIES};
use crate::{sync, Error, Result};
use chrono::{DateTime, Duration, SecondsFormat, Utc};
use rusqlite::{Connection, OptionalExtension};
use serde_json::{json, Map, Value};
use std::collections::HashMap;

pub const KEEP_DAYS: i64 = 30;
/// `deleted_at` of a row that was deleted for good.
pub const GONE: &str = "1970-01-01T00:00:00.000Z";
/// Longer than any title is drawn, short enough to never carry a whole note.
const TITLE_CHARS: i64 = 300;

type Key = (&'static str, String);

struct Deleted {
    at: String,
    parent: Option<Key>,
    title: Option<String>,
    date: Option<String>,
    subject_id: Option<String>,
    color: Option<String>,
    icon: Option<String>,
}

/// The one field that says what a row belongs to: a chapter's subject, a card's lesson.
fn parent_field(e: &Entity) -> Option<(&'static str, &'static str)> {
    e.fields.iter().find(|f| f.cascade).and_then(|f| f.refs.map(|r| (f.name, r)))
}

fn load(conn: &Connection) -> Result<HashMap<Key, Deleted>> {
    let mut out = HashMap::new();
    for e in ENTITIES {
        let col = |name: &str| if e.field(name).is_some() { format!("\"{name}\"") } else { "NULL".into() };
        let parent = parent_field(e);
        let titles: Vec<String> =
            std::iter::once(e.title_field).chain(e.search.iter().copied()).map(|c| format!("NULLIF(TRIM(\"{c}\"), '')")).collect();
        let sql = format!(
            "SELECT id, deleted_at, {}, SUBSTR(COALESCE({}, NULL), 1, {TITLE_CHARS}), COALESCE({}, {}), {}, {}, {}
             FROM {} WHERE deleted_at > ?",
            parent.map_or("NULL".into(), |(f, _)| format!("\"{f}\"")),
            titles.join(", "),
            col("due_date"),
            col("date"),
            col("subject_id"),
            col("color"),
            col("icon"),
            e.table
        );
        let mut stmt = conn.prepare_cached(&sql)?;
        let mut rows = stmt.query([GONE])?;
        while let Some(r) = rows.next()? {
            let parent_id: Option<String> = r.get(2)?;
            out.insert(
                (e.name, r.get(0)?),
                Deleted {
                    at: r.get(1)?,
                    parent: parent.zip(parent_id).map(|((_, entity), id)| (entity, id)),
                    title: r.get(3)?,
                    date: r.get(4)?,
                    subject_id: r.get(5)?,
                    color: r.get(6)?,
                    icon: r.get(7)?,
                },
            );
        }
    }
    Ok(out)
}

/// What was actually deleted when this row went: itself, or the parent that took it along.
fn root(all: &HashMap<Key, Deleted>, key: &Key) -> Key {
    let mut key = key.clone();
    while let Some(p) = all[&key].parent.as_ref().filter(|p| all.get(*p).is_some_and(|d| d.at == all[&key].at)) {
        key = p.clone();
    }
    key
}

fn parse(ts: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(ts).ok().map(|d| d.with_timezone(&Utc))
}

/// Nothing deleted before the archive existed was ever promised to go, so its 30 days start when the archive did.
pub(crate) fn begin(conn: &Connection) -> Result<()> {
    if sync::sync_config_get(conn, "archive_since")?.is_none() {
        sync::sync_config_set(conn, "archive_since", &crud::now_iso())?;
    }
    Ok(())
}

fn since(conn: &Connection) -> Result<String> {
    Ok(sync::sync_config_get(conn, "archive_since")?.unwrap_or_else(crud::now_iso))
}

/// Everything in the archive, newest first. One deletion is one item: `contents` counts what went with it, and `needs`
/// names the parents, deleted separately, that a restore brings back too.
pub fn list(conn: &Connection) -> Result<Vec<Value>> {
    let all = load(conn)?;
    let since = parse(&since(conn)?);
    let subjects: HashMap<String, (Option<String>, Option<String>)> = conn
        .prepare("SELECT id, name, color FROM subjects")?
        .query_map([], |r| Ok((r.get(0)?, (r.get(1)?, r.get(2)?))))?
        .collect::<rusqlite::Result<_>>()?;

    let mut contents: HashMap<Key, Map<String, Value>> = HashMap::new();
    let mut roots = vec![];
    for key in all.keys() {
        let r = root(&all, key);
        if r == *key {
            roots.push(r);
        } else {
            let n = contents.entry(r).or_default().entry(key.0).or_insert(json!(0));
            *n = json!(n.as_i64().unwrap_or(0) + 1);
        }
    }
    roots.sort_by(|a, b| (&all[b].at, &b.1).cmp(&(&all[a].at, &a.1)));

    let now = Utc::now();
    Ok(roots
        .iter()
        .map(|key| {
            let d = &all[key];
            let mut needs = vec![];
            let mut parent = d.parent.clone();
            while let Some(p) = parent.filter(|p| all.contains_key(p)) {
                let r = root(&all, &p);
                needs.push(json!({"entity": r.0, "id": r.1, "title": all[&r].title}));
                parent = all[&r].parent.clone();
            }
            let start = parse(&d.at).max(since).unwrap_or(now).min(now);
            let expires = start + Duration::days(KEEP_DAYS);
            let left = ((expires - now).num_seconds() as f64 / 86_400.0).ceil().max(0.0) as i64;
            let subject = d.subject_id.as_ref().and_then(|id| subjects.get(id));
            json!({
                "entity": key.0,
                "id": key.1,
                "title": d.title,
                "date": d.date,
                "subject": subject.and_then(|s| s.0.clone()),
                "color": d.color.clone().or_else(|| subject.and_then(|s| s.1.clone())),
                "icon": d.icon,
                "deleted_at": d.at,
                "expires_at": expires.to_rfc3339_opts(SecondsFormat::Millis, true),
                "days_left": left,
                "contents": contents.get(key).cloned().unwrap_or_default(),
                "needs": needs,
            })
        })
        .collect())
}

/// Empties one row for good and queues that for the other devices.
fn wipe(conn: &Connection, e: &Entity, id: &str) -> Result<()> {
    let now = crud::now_iso();
    let fields: String = e.fields.iter().map(|f| format!(", \"{}\" = NULL", f.name)).collect();
    conn.execute(
        &format!("UPDATE {} SET deleted_at = ?, updated_at = ?{fields} WHERE id = ?", e.table),
        [GONE, &now, id],
    )?;
    sync::mark_dirty(conn, e.name, id, &now)
}

/// Deletes one archived thing for good, with everything archived inside it. Refuses anything still in use.
pub fn purge(conn: &Connection, entity_name: &str, id: &str) -> Result<usize> {
    let e = entity(entity_name)?;
    let tx = Tx::begin(conn)?;
    let all = load(&tx)?;
    let target: Key = (e.name, id.into());
    if !all.contains_key(&target) {
        return Err(Error::Invalid(format!("{} '{id}' is not in the archive", e.name)));
    }
    let inside = |key: &Key| {
        let mut at = Some(key.clone());
        while let Some(k) = at {
            if k == target {
                return true;
            }
            at = all.get(&k).and_then(|d| d.parent.clone());
        }
        false
    };
    let mut n = 0;
    for key in all.keys().filter(|k| inside(k)) {
        wipe(&tx, entity(key.0)?, &key.1)?;
        n += 1;
    }
    tx.commit()?;
    Ok(n)
}

fn wipe_where(conn: &Connection, keep: impl Fn(&Deleted) -> bool) -> Result<usize> {
    let tx = Tx::begin(conn)?;
    let mut n = 0;
    for (key, _) in load(&tx)?.iter().filter(|(_, d)| !keep(d)) {
        wipe(&tx, entity(key.0)?, &key.1)?;
        n += 1;
    }
    tx.commit()?;
    Ok(n)
}

/// Empties the whole archive.
pub fn empty(conn: &Connection) -> Result<usize> {
    wipe_where(conn, |_| false)
}

/// Empties what has been in the archive for 30 days. Cheap when there is nothing to do.
pub fn expire(conn: &Connection) -> Result<usize> {
    let cutoff = Utc::now() - Duration::days(KEEP_DAYS);
    if parse(&since(conn)?).is_none_or(|s| s > cutoff) {
        return Ok(0);
    }
    let cutoff = cutoff.to_rfc3339_opts(SecondsFormat::Millis, true);
    let mut due = false;
    for e in ENTITIES {
        let sql = format!("SELECT 1 FROM {} WHERE deleted_at > ? AND deleted_at < ? LIMIT 1", e.table);
        due |= conn.query_row(&sql, [GONE, &cutoff], |_| Ok(())).optional()?.is_some();
    }
    if due { wipe_where(conn, |d| d.at >= cutoff) } else { Ok(0) }
}
