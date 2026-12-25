//! Background exam reminders (day before from 18:00, day of from 07:00), and the archive's 30-day limit.
use chrono::{Duration, Local, Timelike};
use serde_json::{json, Value};
use tauri_plugin_notification::NotificationExt;
use yex_core::crud::{self, ListQuery};
use yex_core::{archive, db, hooks};

pub fn spawn(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(5));
        let Ok(conn) = db::open(&db::default_db_path()) else { return };
        for minute in 0u64.. {
            let _ = tick(&app, &conn);
            if minute % 60 == 0 {
                let _ = archive::expire(&conn);
            }
            std::thread::sleep(std::time::Duration::from_secs(60));
        }
    });
}

fn tick(app: &tauri::AppHandle, conn: &db::Connection) -> yex_core::Result<()> {
    let now = Local::now();
    let today = hooks::fmt_date(now.date_naive());
    let tomorrow = hooks::fmt_date(now.date_naive() + Duration::days(1));
    let q = ListQuery {
        filter: json!({"status": "upcoming", "remind": true, "date": {"in": [today, tomorrow]}})
            .as_object()
            .cloned()
            .unwrap_or_default(),
        ..Default::default()
    };
    let twelve = crud::get_setting(conn, "app.clock")?.map_or(true, |v| v != "24");
    for exam in crud::list(conn, "exam", &q)? {
        let date = exam["date"].as_str().unwrap_or_default();
        let (slot, ready, when) = if date == today {
            ("day-of", now.hour() >= 7, "Today")
        } else {
            ("day-before", now.hour() >= 18, "Tomorrow")
        };
        let key = format!("notified:{}:{}:{}", exam["id"].as_str().unwrap_or_default(), date, slot);
        if !ready || crud::get_setting(conn, &key)?.is_some() {
            continue;
        }
        let kind = exam["kind"].as_str().unwrap_or("exam");
        let at = exam["time"].as_str().map(|t| format!(" at {}", clock(t, twelve))).unwrap_or_default();
        let _ = app
            .notification()
            .builder()
            .title(format!("{when}: {}", exam["title"].as_str().unwrap_or("Exam")))
            .body(format!("{}{at}. {}", capitalize(kind), scope(&exam)))
            .show();
        crud::set_setting(conn, &key, &json!(true))?;
    }
    Ok(())
}

/// "17:30" as the app shows it: "5:30 PM" unless the 24-hour clock is on. Same as `fmtTime` in time.ts.
fn clock(t: &str, twelve: bool) -> String {
    match hooks::read_time(t) {
        Some((h, m)) if twelve => format!("{}:{m:02} {}", if h % 12 == 0 { 12 } else { h % 12 }, if h < 12 { "AM" } else { "PM" }),
        Some((h, m)) => format!("{h:02}:{m:02}"),
        None => t.to_string(),
    }
}

fn capitalize(s: &str) -> String {
    let mut c = s.chars();
    c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default()
}

fn scope(exam: &Value) -> String {
    exam["scope"].as_str().map(|s| format!("Covers: {s}")).unwrap_or_else(|| "Good luck!".into())
}

#[cfg(test)]
mod tests {
    use super::clock;

    #[test]
    fn writes_times_like_the_app() {
        assert_eq!(["00:05", "09:00", "12:00", "17:30"].map(|t| clock(t, true)), ["12:05 AM", "9:00 AM", "12:00 PM", "5:30 PM"]);
        assert_eq!(clock("17:30", false), "17:30");
        assert_eq!([clock("9:00 AM", true), clock("5:05 pm", false), clock("noon", true)], ["9:00 AM", "17:05", "noon"]);
    }
}
