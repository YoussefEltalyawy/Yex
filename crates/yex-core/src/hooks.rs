//! Entity-specific behaviour layered on the generic CRUD.
use crate::crud::{self, now_iso};
use crate::error::{invalid, Result};
use crate::schema::Entity;
use chrono::{Datelike, Duration, Local, NaiveDate, Weekday};
use rusqlite::Connection;
use serde_json::{json, Map, Value};

pub fn today() -> NaiveDate {
    Local::now().date_naive()
}

pub fn fmt_date(d: NaiveDate) -> String {
    d.format("%Y-%m-%d").to_string()
}

pub fn parse_date(v: &Value) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(v.as_str()?.get(..10)?, "%Y-%m-%d").ok()
}

pub fn before_write(conn: &Connection, e: &Entity, data: &mut Map<String, Value>, before: Option<&Map<String, Value>>) -> Result<()> {
    match e.name {
        "task" => {
            if let Some(list) = data.get_mut("subtasks").filter(|v| !v.is_null()) {
                normalize_subtasks(list)?;
            }
            if let Some(days) = data.get("repeat_days").filter(|v| !v.is_null()) {
                let ok = days.as_array().is_some_and(|a| a.iter().all(|d| d.as_str().is_some_and(|s| weekday(s).is_some())));
                if !ok {
                    return invalid("repeat_days must be an array of: sat, sun, mon, tue, wed, thu, fri");
                }
            }
            check_time(data, "due_time")?;
            // A time means nothing without its day.
            if data.get("due_date").is_some_and(Value::is_null) {
                data.insert("due_time".into(), Value::Null);
            }
            if let Some(done) = data.get("done").and_then(Value::as_bool) {
                let was = before.and_then(|b| b.get("done")).and_then(Value::as_bool).unwrap_or(false);
                if done && !was && !data.contains_key("done_at") {
                    data.insert("done_at".into(), json!(now_iso()));
                } else if !done {
                    data.insert("done_at".into(), Value::Null);
                }
            }
        }
        "focus_session" => {
            if let Some(parts) = data.get("parts").filter(|v| !v.is_null()) {
                let text = |p: &Value, k: &str| p[k].as_str().is_some_and(|s| !s.is_empty());
                let ok = parts.as_array().is_some_and(|a| a.iter().all(|p| text(p, "id") && text(p, "title") && p["sec"].as_i64().is_some_and(|n| n >= 0)));
                if !ok {
                    return invalid("parts must be an array of {id, title, sec}");
                }
            }
        }
        "lesson" => {
            if data.contains_key("notes") && !data.contains_key("notes_updated_at") {
                data.insert("notes_updated_at".into(), json!(now_iso()));
            }
        }
        "event" => {
            if let Some(days) = data.get("repeat_days").filter(|v| !v.is_null()) {
                let ok = days.as_array().is_some_and(|a| a.iter().all(|d| d.as_str().is_some_and(|s| weekday(s).is_some())));
                if !ok {
                    return invalid("repeat_days must be an array of: sat, sun, mon, tue, wed, thu, fri");
                }
            }
            check_time(data, "time")?;
            check_duration(data)?;
            if let Some(list) = data.get_mut("exceptions").filter(|v| !v.is_null()) {
                const SHAPE: &str = "exceptions must be an array of {on, skip} or {on, date, time, duration_min, title}";
                let Some(items) = list.as_array_mut() else { return invalid(SHAPE) };
                for x in items {
                    let Some(row) = x.as_object_mut() else { return invalid(SHAPE) };
                    let is_date = |v: Option<&Value>| v.is_some_and(|v| parse_date(v).is_some());
                    if !is_date(row.get("on")) || (row.contains_key("date") && !is_date(row.get("date"))) {
                        return invalid(SHAPE);
                    }
                    check_time(row, "time")?;
                    check_duration(row)?;
                }
            }
        }
        "exam" => {
            check_duration(data)?;
            // Free text used to be allowed here, so what can't be read is kept as it is.
            if let Some((h, m)) = data.get("time").and_then(Value::as_str).and_then(read_time) {
                data.insert("time".into(), json!(format!("{h:02}:{m:02}")));
            }
            let has_score = data.get("score").is_some_and(|v| !v.is_null());
            let status_given = data.contains_key("status");
            let upcoming = before.map_or(true, |b| b.get("status").and_then(Value::as_str) == Some("upcoming"));
            if has_score && !status_given && upcoming {
                data.insert("status".into(), json!("done"));
            }
        }
        "mistake" => {
            let len = data
                .get("choices")
                .or_else(|| before.and_then(|b| b.get("choices")))
                .and_then(Value::as_array)
                .map_or(0, Vec::len) as i64;
            for k in ["correct_choice", "my_choice"] {
                if let Some(i) = data.get(k).and_then(Value::as_i64) {
                    if i < 0 || (len > 0 && i >= len) {
                        return invalid(format!("{k} must be a 0-based index into choices (0..{})", len.max(1) - 1));
                    }
                }
            }
            if before.is_none() && !data.contains_key("next_review_at") {
                data.insert("next_review_at".into(), json!(fmt_date(today() + Duration::days(1))));
            }
        }
        "flashcard" => {
            let len = data
                .get("choices")
                .or_else(|| before.and_then(|b| b.get("choices")))
                .and_then(Value::as_array)
                .map_or(0, Vec::len) as i64;
            if let Some(i) = data.get("correct_choice").and_then(Value::as_i64) {
                if i < 0 || (len > 0 && i >= len) {
                    return invalid(format!("correct_choice must be a 0-based index into choices (0..{})", len.max(1) - 1));
                }
            }
            if before.is_none() && !data.contains_key("next_review_at") {
                data.insert("next_review_at".into(), json!(fmt_date(today())));
            }
        }
        "goal" => {
            if let Some(st) = data.get("status").and_then(Value::as_str) {
                let was_achieved = before.and_then(|b| b.get("status")).and_then(Value::as_str) == Some("achieved");
                if st == "achieved" && !was_achieved && !data.contains_key("achieved_at") {
                    data.insert("achieved_at".into(), json!(now_iso()));
                } else if st != "achieved" {
                    data.insert("achieved_at".into(), Value::Null);
                }
            }
        }
        "win" => {
            if before.is_none() && data.get("date").map_or(true, Value::is_null) {
                data.insert("date".into(), json!(fmt_date(today())));
            }
        }
        "journal_entry" => {
            if before.is_none() && data.get("date").map_or(true, Value::is_null) {
                data.insert("date".into(), json!(fmt_date(today())));
            }
            if let Some(en) = data.get("energy").and_then(Value::as_i64) {
                if !(1..=5).contains(&en) {
                    return invalid("energy must be between 1 and 5");
                }
            }
            if before.is_none() {
                if let Some(d) = data.get("date").and_then(Value::as_str).and_then(|s| s.get(..10)) {
                    let existing: Option<String> = conn
                        .query_row(
                            "SELECT id FROM journal_entries WHERE date = ?1 AND deleted_at IS NULL LIMIT 1",
                            [d],
                            |r| r.get(0),
                        )
                        .ok();
                    if let Some(id) = existing {
                        return invalid(format!("a journal_entry for {d} already exists (id: {id}); update it instead"));
                    }
                }
            }
        }
        _ => {}
    }
    Ok(())
}

/// "Lecture 53 — limits" → "Lecture 54 — limits". Increments the last run of digits (ASCII or
/// Arabic-Indic), keeping zero padding ("Ep 09" → "Ep 10"); titles without a number are unchanged.
pub fn bump_last_number(title: &str) -> String {
    let chars: Vec<char> = title.chars().collect();
    let digit = |c: char| -> Option<(u32, bool)> {
        if c.is_ascii_digit() {
            Some((c as u32 - '0' as u32, false))
        } else if ('٠'..='٩').contains(&c) {
            Some((c as u32 - 0x0660, true))
        } else {
            None
        }
    };
    let Some(end) = chars.iter().rposition(|&c| digit(c).is_some()) else { return title.to_string() };
    let mut start = end;
    while start > 0 && digit(chars[start - 1]).is_some() {
        start -= 1;
    }
    let arabic = digit(chars[end]).map(|d| d.1).unwrap_or(false);
    let num: String = chars[start..=end].iter().map(|&c| char::from_digit(digit(c).unwrap().0, 10).unwrap()).collect();
    let Ok(n) = num.parse::<u128>() else { return title.to_string() };
    let mut next = format!("{:0width$}", n + 1, width = num.len());
    if arabic {
        next = next.chars().map(|c| char::from_u32(0x0660 + c.to_digit(10).unwrap()).unwrap()).collect();
    }
    let mut out: String = chars[..start].iter().collect();
    out.push_str(&next);
    out.extend(&chars[end + 1..]);
    out
}

/// "17:30", "9:05" or "9:00 AM" (which older iPhone versions stored) as hours and minutes.
pub fn read_time(s: &str) -> Option<(u32, u32)> {
    let s = s.trim().to_ascii_lowercase();
    let (clock, half) = match s.strip_suffix('m').and_then(|x| x.strip_suffix(['a', 'p']).map(|c| (c, x.ends_with('p')))) {
        Some((c, pm)) => (c.trim_end().to_string(), Some(pm)),
        None => (s, None),
    };
    let (h, m) = clock.split_once(':')?;
    let (h, m) = (h.parse::<u32>().ok()?, m.get(..2)?.parse::<u32>().ok()?);
    let h = match half {
        Some(pm) if (1..=12).contains(&h) => h % 12 + if pm { 12 } else { 0 },
        Some(_) => return None,
        None => h,
    };
    (h < 24 && m < 60).then_some((h, m))
}

/// "9:05" is stored as "09:05", so times sort and compare as text. Empty clears it.
fn check_time(data: &mut Map<String, Value>, key: &str) -> Result<()> {
    let Some(v) = data.get(key).filter(|v| !v.is_null()) else { return Ok(()) };
    let s = v.as_str().unwrap_or("?").trim();
    let clean = if s.is_empty() {
        Value::Null
    } else {
        match read_time(s) {
            Some((h, m)) => json!(format!("{h:02}:{m:02}")),
            _ => return invalid(format!("{key} must be HH:MM (24h)")),
        }
    };
    data.insert(key.into(), clean);
    Ok(())
}

fn check_duration(data: &Map<String, Value>) -> Result<()> {
    match data.get("duration_min").and_then(Value::as_i64) {
        Some(n) if !(5..=1440).contains(&n) => invalid("duration_min must be between 5 and 1440"),
        _ => Ok(()),
    }
}

/// Accepts plain strings and rows without id/done, so agents can send ["Classwork", "Homework"].
fn normalize_subtasks(list: &mut Value) -> Result<()> {
    const SHAPE: &str = "subtasks must be an array of {id, title, done}";
    let Some(items) = list.as_array_mut() else { return invalid(SHAPE) };
    for item in items {
        if item.is_string() {
            *item = json!({ "title": item.take() });
        }
        let Some(row) = item.as_object_mut() else { return invalid(SHAPE) };
        if row.get("title").and_then(Value::as_str).map_or(true, |t| t.trim().is_empty()) {
            return invalid("every subtask needs a title");
        }
        if row.get("id").and_then(Value::as_str).map_or(true, str::is_empty) {
            row.insert("id".into(), json!(uuid::Uuid::now_v7().to_string()));
        }
        if !row.get("done").is_some_and(Value::is_boolean) {
            row.insert("done".into(), json!(false));
        }
    }
    Ok(())
}

pub fn weekday(key: &str) -> Option<Weekday> {
    Some(match key {
        "sat" => Weekday::Sat,
        "sun" => Weekday::Sun,
        "mon" => Weekday::Mon,
        "tue" => Weekday::Tue,
        "wed" => Weekday::Wed,
        "thu" => Weekday::Thu,
        "fri" => Weekday::Fri,
        _ => return None,
    })
}

/// `days` (task.repeat_days) only applies to weekly; empty means the same weekday next week.
pub fn next_occurrence(repeat: &str, days: &[Weekday], from: NaiveDate) -> Option<NaiveDate> {
    match repeat {
        "daily" => Some(from + Duration::days(1)),
        "weekly" if !days.is_empty() => (1..=7).map(|n| from + Duration::days(n)).find(|d| days.contains(&d.weekday())),
        "weekly" => Some(from + Duration::days(7)),
        "weekdays" => {
            let mut d = from + Duration::days(1);
            // Egyptian week: Friday (and optionally Saturday) off; skip Friday only.
            while d.weekday() == Weekday::Fri {
                d += Duration::days(1);
            }
            Some(d)
        }
        _ => None,
    }
}

pub fn after_update(conn: &Connection, e: &Entity, before: &Value, after: &Value) -> Result<()> {
    if e.name == "task" && after["done"] == json!(true) && before["done"] != json!(true) {
        let repeat = after["repeat"].as_str().unwrap_or("none");
        let base = parse_date(&after["due_date"]).unwrap_or_else(today);
        let days: Vec<Weekday> = after["repeat_days"].as_array().into_iter().flatten().filter_map(|d| weekday(d.as_str()?)).collect();
        if let Some(mut next) = next_occurrence(repeat, &days, base) {
            while next < today() {
                next = next_occurrence(repeat, &days, next).unwrap();
            }
            let mut data = Map::new();
            for k in ["title", "notes", "priority", "due_time", "estimate_min", "repeat", "repeat_days", "increment", "subtasks", "subject_id", "lesson_id", "position"] {
                if !after[k].is_null() {
                    data.insert(k.into(), after[k].clone());
                }
            }
            if after["increment"] == json!(true) {
                if let Some(t) = after["title"].as_str() {
                    data.insert("title".into(), json!(bump_last_number(t)));
                }
            }
            for s in data.get_mut("subtasks").and_then(Value::as_array_mut).into_iter().flatten() {
                s["done"] = json!(false);
            }
            data.insert("due_date".into(), json!(fmt_date(next)));
            crud::create(conn, "task", data)?;
        }
    }
    Ok(())
}

/// Spaced-repetition review for a mistake. grade: again | hard | good | easy.
pub fn review_mistake(conn: &Connection, id: &str, grade: &str) -> Result<Value> {
    const LADDER: [i64; 6] = [1, 3, 7, 14, 30, 60];
    let m = crud::get(conn, "mistake", id)?;
    let count = m["review_count"].as_i64().unwrap_or(0);
    let stage = |c: i64| LADDER[(c.max(0) as usize).min(LADDER.len() - 1)];
    let (new_count, days) = match grade {
        "again" => (0, 1),
        "hard" => (count, stage(count).min(3)),
        "good" => (count + 1, stage(count)),
        "easy" => (count + 2, stage(count + 1)),
        other => return invalid(format!("grade must be again|hard|good|easy, got '{other}'")),
    };
    let status = if new_count >= 4 && grade != "again" { "mastered" } else { "reviewing" };
    let mut patch = Map::new();
    patch.insert("review_count".into(), json!(new_count));
    patch.insert("last_reviewed_at".into(), json!(now_iso()));
    patch.insert("next_review_at".into(), json!(fmt_date(today() + Duration::days(days))));
    patch.insert("status".into(), json!(status));
    crud::update(conn, "mistake", id, patch)
}

/// Spaced-repetition review for a flashcard. grade: again | hard | good | easy.
pub fn review_flashcard(conn: &Connection, id: &str, grade: &str) -> Result<Value> {
    const LADDER: [i64; 6] = [1, 3, 7, 14, 30, 60];
    let c = crud::get(conn, "flashcard", id)?;
    let count = c["review_count"].as_i64().unwrap_or(0);
    let stage = |n: i64| LADDER[(n.max(0) as usize).min(LADDER.len() - 1)];
    let (new_count, days) = match grade {
        "again" => (0, 1),
        "hard" => (count, stage(count).min(3)),
        "good" => (count + 1, stage(count)),
        "easy" => (count + 2, stage(count + 1)),
        other => return invalid(format!("grade must be again|hard|good|easy, got '{other}'")),
    };
    let status = if new_count >= 4 && grade != "again" { "mastered" } else { "learning" };
    let mut patch = Map::new();
    patch.insert("review_count".into(), json!(new_count));
    patch.insert("last_reviewed_at".into(), json!(now_iso()));
    patch.insert("next_review_at".into(), json!(fmt_date(today() + Duration::days(days))));
    patch.insert("status".into(), json!(status));
    crud::update(conn, "flashcard", id, patch)
}
