use crate::crud;
use crate::Result;
use rusqlite::Connection;
use serde_json::{json, Value};

/// Default subjects for an Egyptian Thanaweya Amma student. Runs once.
/// Older databases stored emoji icons; map them to icon keys.
fn normalize_icons(conn: &Connection) -> Result<()> {
    let keys = crate::schema::SUBJECT_ICONS.iter().map(|k| format!("'{k}'")).collect::<Vec<_>>().join(",");
    for (emoji, key) in [("📐", "ruler"), ("➗", "calculator"), ("⚛️", "atom"), ("⚡", "flash"), ("🧲", "magnet"), ("🧪", "flask"), ("⚗️", "flask"), ("🧬", "dna"), ("🌱", "leaf"), ("📜", "quill"), ("✍️", "pen"), ("📖", "book-open"), ("🔤", "language"), ("🌍", "globe"), ("🏛️", "landmark"), ("💻", "laptop"), ("🎨", "palette"), ("🎵", "music"), ("🏋️", "dumbbell"), ("🧠", "brain"), ("💡", "idea"), ("🎯", "target"), ("⭐", "star"), ("🔥", "fire")] {
        conn.execute("UPDATE subjects SET icon = ?2 WHERE icon = ?1", [emoji, key])?;
    }
    conn.execute_batch(&format!("UPDATE subjects SET icon = 'book' WHERE icon IS NULL OR icon NOT IN ({keys});"))?;
    Ok(())
}

pub fn seed_defaults(conn: &Connection) -> Result<()> {
    normalize_icons(conn)?;
    if crud::get_setting(conn, "seeded")?.is_some() {
        return Ok(());
    }
    let subjects = [
        ("Math", "function", "sky"),
        ("Physics", "atom", "lilac"),
        ("Chemistry", "flask", "mint"),
        ("Arabic", "arabic", "butter"),
        ("English", "language", "peach"),
    ];
    for (i, (name, icon, color)) in subjects.iter().enumerate() {
        let v = json!({ "name": name, "icon": icon, "color": color, "position": i });
        if let Value::Object(m) = v {
            crud::create(conn, "subject", m)?;
        }
    }
    crud::set_setting(conn, "seeded", &json!(true))?;
    Ok(())
}
