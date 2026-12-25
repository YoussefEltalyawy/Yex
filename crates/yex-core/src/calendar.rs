//! Everything with a date, day by day: sessions and events, tasks, exams, focus, reviews, goals, wins and the journal.
//! `src/lib/calendar.ts` expands series the same way for the app's own calendar: keep the two in step.
use crate::crud::{get_setting, list, ListQuery};
use crate::error::{invalid, Result};
use crate::hooks::{bump_last_number, fmt_date, next_occurrence, parse_date, today, weekday};
use crate::overview::start_local;
use chrono::{DateTime, Datelike, Duration, Local, NaiveDate, Weekday};
use rusqlite::Connection;
use serde_json::{json, Map, Value};
use std::collections::{BTreeMap, HashMap};

const MAX_DAYS: i64 = 92;
/// Same as DEFAULT_EXAM_DATE in the app's Countdown.tsx, for when it was never changed.
const DEFAULT_EXAM_DATE: &str = "2027-06-05";

fn q(filter: Value, order: &str) -> ListQuery {
    ListQuery { filter: filter.as_object().cloned().unwrap_or_else(Map::new), order_by: Some(order.into()), ..Default::default() }
}

fn repeats_on(row: &Value, first: NaiveDate) -> Vec<Weekday> {
    use Weekday::*;
    match row["repeat"].as_str().unwrap_or("none") {
        "daily" => vec![Sat, Sun, Mon, Tue, Wed, Thu, Fri],
        "weekdays" => vec![Sat, Sun, Mon, Tue, Wed, Thu],
        "weekly" => {
            let days: Vec<Weekday> = row["repeat_days"].as_array().into_iter().flatten().filter_map(|d| weekday(d.as_str()?)).collect();
            if days.is_empty() { vec![first.weekday()] } else { days }
        }
        _ => vec![],
    }
}

/// "17:30" plus minutes, never past midnight.
fn end_time(start: &str, minutes: i64) -> Option<String> {
    let (h, m) = crate::hooks::read_time(start)?;
    let end = (i64::from(h * 60 + m) + minutes).min(24 * 60);
    Some(format!("{:02}:{:02}", end / 60, end % 60))
}

/// The occurrences of one event between two days: (day, original day, title, time, minutes).
/// Numbering skips cancelled ones: next week still gets the lecture that didn't happen.
fn occurrences(e: &Value, from: NaiveDate, to: NaiveDate) -> Vec<(NaiveDate, NaiveDate, String, Value, i64)> {
    let mut out = vec![];
    let Some(first) = parse_date(&e["date"]) else { return out };
    let title = e["title"].as_str().unwrap_or_default().to_string();
    let minutes = e["duration_min"].as_i64().unwrap_or(60);
    let days = repeats_on(e, first);
    if days.is_empty() {
        if first >= from && first <= to {
            out.push((first, first, title, e["time"].clone(), minutes));
        }
        return out;
    }
    let changes: HashMap<NaiveDate, &Value> = e["exceptions"].as_array().into_iter().flatten().filter_map(|x| Some((parse_date(&x["on"])?, x))).collect();
    // One moved earlier can come from a day after the range.
    let mut last = changes.keys().copied().max().map_or(to, |d| d.max(to));
    if let Some(until) = parse_date(&e["repeat_until"]) {
        last = last.min(until);
    }
    let mut name = title;
    let mut day = first;
    while day <= last {
        let change = changes.get(&day);
        if days.contains(&day.weekday()) && !change.is_some_and(|x| x["skip"] == json!(true)) {
            let at = change.and_then(|x| parse_date(&x["date"])).unwrap_or(day);
            if at >= from && at <= to {
                let time = change.and_then(|x| x.get("time")).unwrap_or(&e["time"]).clone();
                let length = change.and_then(|x| x["duration_min"].as_i64()).unwrap_or(minutes);
                let title = change.and_then(|x| x["title"].as_str()).map_or_else(|| name.clone(), str::to_string);
                out.push((at, day, title, time, length));
            }
            if e["increment"] == json!(true) {
                name = bump_last_number(&name);
            }
        }
        day += Duration::days(1);
    }
    out
}

fn subject_names(conn: &Connection) -> Result<HashMap<String, Value>> {
    let q = ListQuery { fields: Some(vec!["name".into()]), ..Default::default() };
    Ok(list(conn, "subject", &q)?.into_iter().filter_map(|s| Some((s["id"].as_str()?.to_string(), s["name"].clone()))).collect())
}

/// Drops empty values, so agents read only what is there.
fn item(v: Value) -> Value {
    match v {
        Value::Object(m) => Value::Object(m.into_iter().filter(|(_, v)| !v.is_null()).collect()),
        v => v,
    }
}

fn event_items(conn: &Connection, from: NaiveDate, to: NaiveDate, names: &HashMap<String, Value>) -> Result<Vec<(NaiveDate, Value)>> {
    let mut out = vec![];
    for e in list(conn, "event", &q(json!({"date": {"lte": fmt_date(to + Duration::days(366))}}), "date, time"))? {
        let repeats = e["repeat"].as_str().is_some_and(|r| r != "none");
        for (day, on, title, time, minutes) in occurrences(&e, from, to) {
            let end = time.as_str().and_then(|t| end_time(t, minutes));
            out.push((
                day,
                item(json!({
                    "type": e["kind"], "entity": "event", "id": e["id"], "title": title,
                    "start": time, "end": end,
                    "subject": e["subject_id"].as_str().and_then(|s| names.get(s)), "location": e["location"],
                    "occurrence_on": repeats.then(|| fmt_date(on)),
                })),
            ));
        }
    }
    Ok(out)
}

/// Sessions and events only, with series expanded.
pub fn events_between(conn: &Connection, from: NaiveDate, to: NaiveDate) -> Result<Vec<Value>> {
    let mut out: Vec<(NaiveDate, Value)> = event_items(conn, from, to, &subject_names(conn)?)?;
    out.sort_by_key(|(d, v)| (*d, v["start"].as_str().unwrap_or_default().to_string()));
    Ok(out
        .into_iter()
        .map(|(d, mut v)| {
            v["date"] = json!(fmt_date(d));
            v
        })
        .collect())
}

fn local_time(iso: &Value) -> Option<DateTime<Local>> {
    DateTime::parse_from_rfc3339(iso.as_str()?).ok().map(|d| d.with_timezone(&Local))
}

/// Every day from `from` (default today) to `to` (default a week) with everything on it, timed things in order after the untimed ones.
pub fn range(conn: &Connection, from: Option<&str>, to: Option<&str>) -> Result<Value> {
    let day = |s: &str, k: &str| NaiveDate::parse_from_str(s, "%Y-%m-%d").or_else(|_| invalid(format!("{k} must be YYYY-MM-DD")));
    let a = from.map_or(Ok(today()), |s| day(s, "from"))?;
    let b = to.map_or(Ok(a + Duration::days(6)), |s| day(s, "to"))?;
    let (from, to) = (fmt_date(a), fmt_date(b));
    if b < a {
        return invalid("to must not be before from");
    }
    if (b - a).num_days() >= MAX_DAYS {
        return invalid(format!("ask for at most {MAX_DAYS} days at a time"));
    }
    let names = subject_names(conn)?;
    let subject = |row: &Value| row["subject_id"].as_str().and_then(|s| names.get(s)).cloned();
    let between = json!({"gte": from, "lte": to});
    let mut days: BTreeMap<NaiveDate, Vec<Value>> = (0..=(b - a).num_days()).map(|n| (a + Duration::days(n), vec![])).collect();
    let mut add = |d: NaiveDate, v: Value| {
        if let Some(list) = days.get_mut(&d) {
            list.push(item(v));
        }
    };

    for (d, v) in event_items(conn, a, b, &names)? {
        add(d, v);
    }
    let task_item = |t: &Value, title: &str, planned: bool| {
        let minutes = t["estimate_min"].as_i64();
        json!({
            "type": "task", "entity": "task", "id": t["id"], "title": title, "start": t["due_time"],
            "end": t["due_time"].as_str().zip(minutes).and_then(|(s, m)| end_time(s, m)), "estimate_min": minutes,
            "done": if planned { Value::Null } else { t["done"].clone() },
            "priority": t["priority"].as_str().filter(|p| *p != "none"), "subject": subject(t),
            // Not a row yet: it is created when the one before it is completed.
            "future_repeat": planned.then_some(true),
        })
    };
    for t in list(conn, "task", &q(json!({"due_date": between}), "position"))? {
        if let Some(d) = parse_date(&t["due_date"]) {
            add(d, task_item(&t, t["title"].as_str().unwrap_or_default(), false));
        }
    }
    for t in list(conn, "task", &q(json!({"done": false, "repeat": {"ne": "none"}, "due_date": {"lte": to}}), "position"))? {
        let Some(first) = parse_date(&t["due_date"]) else { continue };
        let on = repeats_on(&t, first);
        let mut title = t["title"].as_str().unwrap_or_default().to_string();
        let mut next = next_occurrence("weekly", &on, first);
        while let Some(d) = next.filter(|d| *d <= b) {
            // Completing a late task skips the days already missed, without counting them.
            if d >= today() {
                if t["increment"] == json!(true) {
                    title = bump_last_number(&title);
                }
                if d >= a {
                    add(d, task_item(&t, &title, true));
                }
            }
            next = next_occurrence("weekly", &on, d);
        }
    }
    for e in list(conn, "exam", &q(json!({"date": between}), "date, time"))? {
        if let Some(d) = parse_date(&e["date"]) {
            let minutes = e["duration_min"].as_i64().unwrap_or(if e["kind"] == json!("quiz") { 60 } else { 120 });
            add(d, json!({
                "type": e["kind"], "entity": "exam", "id": e["id"], "title": e["title"], "start": e["time"],
                "end": e["time"].as_str().and_then(|s| end_time(s, minutes)), "status": e["status"], "subject": subject(&e),
                "scope": e["scope"], "score": e["score"], "max_score": e["max_score"],
            }));
        }
    }
    let around = json!({"gte": start_local(a), "lt": start_local(b + Duration::days(1))});
    for s in list(conn, "focus_session", &q(json!({"kind": "focus", "started_at": around}), "started_at"))? {
        if let Some(at) = local_time(&s["started_at"]) {
            let start = at.format("%H:%M").to_string();
            let minutes = (s["duration_sec"].as_i64().unwrap_or(0) + 30) / 60;
            add(at.date_naive(), json!({
                "type": "focus", "entity": "focus_session", "id": s["id"], "title": s["note"], "start": start,
                "end": end_time(&start, minutes), "minutes": minutes, "subject": subject(&s), "task_id": s["task_id"],
            }));
        }
    }
    let t = today();
    let mut due: BTreeMap<NaiveDate, i64> = BTreeMap::new();
    for entity in ["mistake", "flashcard"] {
        let q = ListQuery { fields: Some(vec!["next_review_at".into()]), ..q(json!({"status": {"ne": "mastered"}}), "next_review_at") };
        for r in list(conn, entity, &q)? {
            // Whatever is late is waiting today.
            *due.entry(parse_date(&r["next_review_at"]).unwrap_or(t).max(t)).or_default() += 1;
        }
    }
    for (d, n) in due {
        add(d, json!({"type": "reviews", "title": format!("{n} due for review"), "count": n}));
    }
    for g in list(conn, "goal", &q(json!({"target_date": between}), "target_date"))? {
        if let Some(d) = parse_date(&g["target_date"]) {
            add(d, json!({"type": "goal", "entity": "goal", "id": g["id"], "title": g["title"], "status": g["status"]}));
        }
    }
    for w in list(conn, "win", &q(json!({"date": between}), "date"))? {
        if let Some(d) = parse_date(&w["date"]) {
            add(d, json!({"type": "win", "entity": "win", "id": w["id"], "title": w["title"]}));
        }
    }
    let journal = ListQuery { fields: Some(vec!["date".into(), "title".into(), "mood".into()]), ..q(json!({"date": between}), "date") };
    for j in list(conn, "journal_entry", &journal)? {
        if let Some(d) = parse_date(&j["date"]) {
            add(d, json!({"type": "journal", "entity": "journal_entry", "id": j["id"], "title": j["title"], "mood": j["mood"]}));
        }
    }
    let first_exam = get_setting(conn, "thanaweya.exam_date")?.unwrap_or(json!(DEFAULT_EXAM_DATE));
    if let Some(d) = parse_date(&first_exam) {
        add(d, json!({"type": "milestone", "title": "First Thanaweya Amma exam"}));
    }

    let days: Vec<Value> = days
        .into_iter()
        .map(|(d, mut items)| {
            items.sort_by_key(|v| v["start"].as_str().unwrap_or_default().to_string());
            json!({"date": fmt_date(d), "weekday": d.format("%A").to_string(), "items": items})
        })
        .collect();
    Ok(json!({"today": fmt_date(t), "from": from, "to": to, "days": days}))
}
