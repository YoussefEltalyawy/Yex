use crate::crud::{self, ListQuery};
use crate::{archive, db, hooks, overview};
use rusqlite::Connection;
use serde_json::{json, Map, Value};

fn obj(v: Value) -> Map<String, Value> {
    v.as_object().unwrap().clone()
}

fn setup() -> rusqlite::Connection {
    db::open_in_memory().unwrap()
}

fn first_subject(c: &rusqlite::Connection) -> String {
    crud::list(c, "subject", &ListQuery::default()).unwrap()[0]["id"].as_str().unwrap().to_string()
}

#[test]
fn seeds_default_subjects_once() {
    let c = setup();
    db::migrate(&c).unwrap();
    let subjects = crud::list(&c, "subject", &ListQuery::default()).unwrap();
    assert_eq!(subjects.len(), 5);
    assert_eq!(subjects[0]["name"], "Math");
    assert_eq!(subjects[0]["archived"], false);
}

#[test]
fn inherits_parent_ids_and_validates() {
    let c = setup();
    let sid = first_subject(&c);
    let ch = crud::create(&c, "chapter", obj(json!({"subject_id": sid, "name": "Calculus"}))).unwrap();
    let lesson = crud::create(&c, "lesson", obj(json!({"chapter_id": ch["id"], "name": "Limits"}))).unwrap();
    assert_eq!(lesson["subject_id"], sid);
    let m = crud::create(&c, "mistake", obj(json!({"lesson_id": lesson["id"], "question": "lim x->0 sin x / x"}))).unwrap();
    assert_eq!(m["chapter_id"], ch["id"]);
    assert_eq!(m["subject_id"], sid);
    assert_eq!(m["status"], "open");
    assert_eq!(m["tags"], json!([]));
    assert!(m["next_review_at"].is_string());

    let err = crud::create(&c, "mistake", obj(json!({"question": "x", "kind": "nope"}))).unwrap_err();
    assert!(err.to_string().contains("must be one of"));
    let err = crud::create(&c, "lesson", obj(json!({"name": "x"}))).unwrap_err();
    assert!(err.to_string().contains("required"));
    let err = crud::create(&c, "lesson", obj(json!({"name": "x", "chapter_id": "missing"}))).unwrap_err();
    assert!(err.to_string().contains("not found") || err.to_string().contains("missing"));
    let err = crud::create(&c, "task", obj(json!({"title": "x", "bogus": 1}))).unwrap_err();
    assert!(err.to_string().contains("unknown field"));
}

#[test]
fn filters_ordering_and_search() {
    let c = setup();
    for (t, p, d) in [("A", "high", "2026-01-02"), ("B", "low", "2026-01-01"), ("C", "high", "2026-01-03")] {
        crud::create(&c, "task", obj(json!({"title": t, "priority": p, "due_date": d}))).unwrap();
    }
    let q = ListQuery {
        filter: obj(json!({"priority": "high", "due_date": {"gte": "2026-01-02"}})),
        order_by: Some("-due_date".into()),
        ..Default::default()
    };
    let r = crud::list(&c, "task", &q).unwrap();
    assert_eq!(r.iter().map(|t| t["title"].as_str().unwrap()).collect::<Vec<_>>(), ["C", "A"]);
    let q = ListQuery { search: Some("b".into()), ..Default::default() };
    assert_eq!(crud::list(&c, "task", &q).unwrap().len(), 1);
    let q = ListQuery { filter: obj(json!({"title": {"in": ["A", "B"]}})), ..Default::default() };
    assert_eq!(crud::list(&c, "task", &q).unwrap().len(), 2);
}

#[test]
fn soft_delete_cascades_and_restores() {
    let c = setup();
    let sid = first_subject(&c);
    let ch = crud::create(&c, "chapter", obj(json!({"subject_id": sid, "name": "Ch"}))).unwrap();
    let l = crud::create(&c, "lesson", obj(json!({"chapter_id": ch["id"], "name": "L"}))).unwrap();
    crud::create(&c, "mistake", obj(json!({"lesson_id": l["id"], "question": "q"}))).unwrap();
    let ch_id = ch["id"].as_str().unwrap();
    crud::delete(&c, "chapter", ch_id).unwrap();
    assert!(crud::list(&c, "lesson", &ListQuery::default()).unwrap().is_empty());
    assert!(crud::list(&c, "mistake", &ListQuery::default()).unwrap().is_empty());
    crud::restore(&c, "chapter", ch_id).unwrap();
    assert_eq!(crud::list(&c, "lesson", &ListQuery::default()).unwrap().len(), 1);
    assert_eq!(crud::list(&c, "mistake", &ListQuery::default()).unwrap().len(), 1);
}

#[test]
fn completing_repeating_task_spawns_next() {
    let c = setup();
    let today = hooks::fmt_date(hooks::today());
    let t = crud::create(&c, "task", obj(json!({"title": "Daily review", "repeat": "daily", "due_date": today}))).unwrap();
    let done = crud::update(&c, "task", t["id"].as_str().unwrap(), obj(json!({"done": true}))).unwrap();
    assert!(done["done_at"].is_string());
    let all = crud::list(&c, "task", &ListQuery::default()).unwrap();
    assert_eq!(all.len(), 2);
    let next = all.iter().find(|x| x["done"] == false).unwrap();
    assert!(next["due_date"].as_str().unwrap() > today.as_str());
    let undone = crud::update(&c, "task", t["id"].as_str().unwrap(), obj(json!({"done": false}))).unwrap();
    assert!(undone["done_at"].is_null());
}

#[test]
fn incrementing_repeat_bumps_the_title_number() {
    assert_eq!(hooks::bump_last_number("Math lecture 53 — limits"), "Math lecture 54 — limits");
    assert_eq!(hooks::bump_last_number("Ep 09"), "Ep 10");
    assert_eq!(hooks::bump_last_number("Unit 2 lecture 99"), "Unit 2 lecture 100");
    assert_eq!(hooks::bump_last_number("محاضرة ٥٣"), "محاضرة ٥٤");
    assert_eq!(hooks::bump_last_number("Weekly lecture"), "Weekly lecture");

    let c = setup();
    let today = hooks::fmt_date(hooks::today());
    let t = crud::create(&c, "task", obj(json!({"title": "Physics lecture 53", "repeat": "weekly", "increment": true, "due_date": today}))).unwrap();
    crud::update(&c, "task", t["id"].as_str().unwrap(), obj(json!({"done": true}))).unwrap();
    let all = crud::list(&c, "task", &ListQuery::default()).unwrap();
    let next = all.iter().find(|x| x["done"] == false).unwrap();
    assert_eq!(next["title"], "Physics lecture 54");
    assert_eq!(next["increment"], true);
}

#[test]
fn subtasks_are_normalized_and_reset_on_repeat() {
    let c = setup();
    let today = hooks::fmt_date(hooks::today());
    let t = crud::create(
        &c,
        "task",
        obj(json!({"title": "Lecture 1", "repeat": "daily", "due_date": today, "subtasks": ["Classwork", {"title": "Homework", "done": true}]})),
    )
    .unwrap();
    assert_eq!(t["subtasks"][0]["title"], "Classwork");
    assert_eq!(t["subtasks"][0]["done"], false);
    assert!(t["subtasks"][0]["id"].as_str().is_some_and(|s| !s.is_empty()));
    crud::update(&c, "task", t["id"].as_str().unwrap(), obj(json!({"done": true}))).unwrap();
    let all = crud::list(&c, "task", &ListQuery::default()).unwrap();
    let next = all.iter().find(|x| x["done"] == false).unwrap();
    assert_eq!(next["subtasks"][1]["title"], "Homework");
    assert_eq!(next["subtasks"][1]["done"], false);
    let before = all.iter().find(|x| x["done"] == true).unwrap();
    assert_eq!(before["subtasks"][1]["done"], true);
    assert!(crud::create(&c, "task", obj(json!({"title": "x", "subtasks": [{"done": true}]}))).is_err());
    assert!(crud::create(&c, "task", obj(json!({"title": "x", "subtasks": "Homework"}))).is_err());
}

#[test]
fn focus_sessions_keep_the_time_of_each_part() {
    let c = setup();
    let row = |parts: Value| obj(json!({"started_at": "2026-12-26T10:00:00Z", "duration_sec": 6000, "parts": parts}));
    let s = crud::create(&c, "focus_session", row(json!([{"id": "a", "title": "Classwork", "sec": 5000}]))).unwrap();
    assert_eq!(s["parts"][0]["sec"], 5000);
    let plain = crud::create(&c, "focus_session", obj(json!({"started_at": "2026-12-26T10:00:00Z", "duration_sec": 60}))).unwrap();
    assert_eq!(plain["parts"], json!([]));
    assert!(crud::create(&c, "focus_session", row(json!([{"id": "a", "sec": 5}]))).is_err());
    assert!(crud::create(&c, "focus_session", row(json!([{"id": "a", "title": "x", "sec": -5}]))).is_err());
}

#[test]
fn weekly_task_repeats_on_chosen_days() {
    use chrono::{Datelike, Duration, NaiveDate, Weekday};
    let d = |s: &str| NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap();
    let days = [Weekday::Tue, Weekday::Sat];
    // 2026-12-22 is a Tuesday.
    assert_eq!(hooks::next_occurrence("weekly", &days, d("2026-12-22")), Some(d("2026-12-26")));
    assert_eq!(hooks::next_occurrence("weekly", &days, d("2026-12-26")), Some(d("2026-12-29")));
    assert_eq!(hooks::next_occurrence("weekly", &[], d("2026-12-22")), Some(d("2026-12-29")));

    let c = setup();
    let today = hooks::today();
    let key = |x: NaiveDate| x.weekday().to_string().to_lowercase();
    let (a, b) = (today + Duration::days(2), today + Duration::days(5));
    let t = crud::create(
        &c,
        "task",
        obj(json!({"title": "Math Lecture 36", "repeat": "weekly", "repeat_days": [key(a), key(b)], "increment": true, "due_date": hooks::fmt_date(today)})),
    )
    .unwrap();
    crud::update(&c, "task", t["id"].as_str().unwrap(), obj(json!({"done": true}))).unwrap();
    let all = crud::list(&c, "task", &ListQuery::default()).unwrap();
    let next = all.iter().find(|x| x["done"] == false).unwrap();
    assert_eq!(next["title"], "Math Lecture 37");
    assert_eq!(next["due_date"], hooks::fmt_date(a));
    assert_eq!(next["repeat_days"], json!([key(a), key(b)]));
    crud::update(&c, "task", next["id"].as_str().unwrap(), obj(json!({"done": true}))).unwrap();
    let all = crud::list(&c, "task", &ListQuery::default()).unwrap();
    let third = all.iter().find(|x| x["done"] == false).unwrap();
    assert_eq!(third["title"], "Math Lecture 38");
    assert_eq!(third["due_date"], hooks::fmt_date(b));

    assert!(crud::create(&c, "task", obj(json!({"title": "x", "repeat_days": ["someday"]}))).is_err());
}

#[test]
fn exam_score_marks_done_and_review_ladder() {
    let c = setup();
    let e = crud::create(&c, "exam", obj(json!({"title": "Trial 1", "kind": "trial", "date": "2026-11-20"}))).unwrap();
    let e = crud::update(&c, "exam", e["id"].as_str().unwrap(), obj(json!({"score": 45, "max_score": 50}))).unwrap();
    assert_eq!(e["status"], "done");
    assert_eq!(e["score"], 45.0);

    let m = crud::create(&c, "mistake", obj(json!({"question": "q"}))).unwrap();
    let id = m["id"].as_str().unwrap();
    let m = hooks::review_mistake(&c, id, "good").unwrap();
    assert_eq!(m["review_count"], 1);
    assert_eq!(m["status"], "reviewing");
    for _ in 0..3 {
        hooks::review_mistake(&c, id, "good").unwrap();
    }
    assert_eq!(crud::get(&c, "mistake", id).unwrap()["status"], "mastered");
    assert!(hooks::review_mistake(&c, id, "meh").is_err());
}

#[test]
fn settings_and_overview() {
    let c = setup();
    crud::set_setting(&c, "theme", &json!("dark")).unwrap();
    assert_eq!(crud::get_setting(&c, "theme").unwrap(), Some(json!("dark")));
    let today = hooks::fmt_date(hooks::today());
    crud::create(&c, "task", obj(json!({"title": "Today", "due_date": today}))).unwrap();
    crud::create(
        &c,
        "focus_session",
        obj(json!({"started_at": crud::now_iso(), "duration_sec": 1500})),
    )
    .unwrap();
    let o = overview::overview(&c).unwrap();
    assert_eq!(o["tasks_today"].as_array().unwrap().len(), 1);
    assert_eq!(o["focus_minutes_today"], 25);
}

#[test]
fn auto_migration_adds_columns() {
    let c = rusqlite::Connection::open_in_memory().unwrap();
    c.execute_batch("CREATE TABLE tasks (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, title TEXT);").unwrap();
    db::migrate(&c).unwrap();
    let t = crud::create(&c, "task", obj(json!({"title": "x"}))).unwrap();
    assert_eq!(t["priority"], "none");
}

#[test]
fn mcq_and_essay_mistakes() {
    let c = setup();
    let m = crud::create(&c, "mistake", obj(json!({"question": "Colour of Fe2O3?", "choices": ["Black", "Reddish-brown", "Green", "White"], "correct_choice": 1, "my_choice": 0}))).unwrap();
    assert_eq!(m["format"], "mcq");
    assert_eq!(m["choices"].as_array().unwrap().len(), 4);
    assert!(crud::create(&c, "mistake", obj(json!({"question": "q", "choices": ["a", "b"], "correct_choice": 5}))).is_err());
    let e = crud::create(&c, "mistake", obj(json!({"question": "Explain Lenz's law", "format": "essay", "key_points": ["opposes change", "conservation of energy"], "marks": 2, "max_marks": 4}))).unwrap();
    assert_eq!(e["key_points"].as_array().unwrap().len(), 2);
    assert_eq!(e["max_marks"], 4.0);
}

#[test]
fn vision_pillars_goals_and_wins() {
    let c = setup();
    let p = crud::create(&c, "pillar", obj(json!({"name": "Articulate & Well-Spoken", "identity": "Calm, clear, persuasive", "icon": "mic", "color": "sky"}))).unwrap();
    let g = crud::create(&c, "goal", obj(json!({"title": "Record 20 unscripted talks", "pillar_id": p["id"], "kind": "metric", "current_value": 5, "target_value": 20, "unit": "talks"}))).unwrap();
    assert_eq!(g["status"], "active");
    let g2 = crud::update(&c, "goal", g["id"].as_str().unwrap(), obj(json!({"status": "achieved"}))).unwrap();
    assert!(g2["achieved_at"].is_string());
    let w = crud::create(&c, "win", obj(json!({"title": "Shipped YEX v1", "goal_id": g["id"], "impact": "breakthrough"}))).unwrap();
    assert_eq!(w["pillar_id"], p["id"]);
    assert!(w["date"].is_string());
}

#[test]
fn journal_entry_per_day_and_validation() {
    let c = setup();
    let j = crud::create(&c, "journal_entry", obj(json!({"date": "2026-11-24", "title": "Clean flow day", "mood": "great", "energy": 5, "content": "Finished physics sheet."}))).unwrap();
    assert_eq!(j["pinned"], false);
    assert!(crud::create(&c, "journal_entry", obj(json!({"date": "2026-11-24", "content": "dup"}))).is_err());
    assert!(crud::create(&c, "journal_entry", obj(json!({"date": "2026-11-23", "energy": 9}))).is_err());
}

#[test]
fn flashcards_inheritance_validation_and_review_ladder() {
    let c = setup();
    let s = crud::create(&c, "subject", obj(json!({"name": "Chemistry", "color": "mint"}))).unwrap();
    let ch = crud::create(&c, "chapter", obj(json!({"subject_id": s["id"], "name": "Organic"}))).unwrap();
    let l = crud::create(&c, "lesson", obj(json!({"chapter_id": ch["id"], "name": "Alkanes"}))).unwrap();

    // Basic card inherits chapter_id and subject_id and starts due today.
    let f1 = crud::create(&c, "flashcard", obj(json!({"lesson_id": l["id"], "format": "basic", "front": "General formula?", "back": "C_nH_{2n+2}"}))).unwrap();
    assert_eq!(f1["chapter_id"], ch["id"]);
    assert_eq!(f1["subject_id"], s["id"]);
    assert_eq!(f1["status"], "new");
    assert_eq!(f1["next_review_at"], json!(hooks::fmt_date(hooks::today())));

    // Cloze & TF standalone cards work with no lesson_id.
    let f2 = crud::create(&c, "flashcard", obj(json!({"format": "cloze", "front": "Catalyst is {{Fe}}."}))).unwrap();
    assert!(f2["lesson_id"].is_null());
    let f3 = crud::create(&c, "flashcard", obj(json!({"format": "tf", "front": "Water boils at 100C.", "correct_bool": true}))).unwrap();
    assert_eq!(f3["correct_bool"], true);

    // MCQ validation rejects out-of-bounds correct_choice.
    assert!(crud::create(&c, "flashcard", obj(json!({"format": "mcq", "front": "Pick A", "choices": ["A", "B"], "correct_choice": 5}))).is_err());

    // Review ladder transitions new -> learning -> mastered, again resets.
    let r1 = hooks::review_flashcard(&c, f1["id"].as_str().unwrap(), "easy").unwrap();
    assert_eq!(r1["review_count"], 2);
    assert_eq!(r1["status"], "learning");
    let r2 = hooks::review_flashcard(&c, f1["id"].as_str().unwrap(), "easy").unwrap();
    assert_eq!(r2["review_count"], 4);
    assert_eq!(r2["status"], "mastered");
    let r3 = hooks::review_flashcard(&c, f1["id"].as_str().unwrap(), "again").unwrap();
    assert_eq!(r3["review_count"], 0);
    assert_eq!(r3["status"], "learning");

    // Overview includes due flashcards.
    let ov = overview::overview(&c).unwrap();
    assert!(ov["flashcards_due_for_review"].as_array().unwrap().len() >= 2);

    // Lists are capped at 50, the counts are not; deleted and mastered rows never count.
    let before = ov["flashcards_due_count"].as_i64().unwrap();
    for i in 0..60 {
        crud::create(&c, "flashcard", obj(json!({"format": "basic", "front": format!("Q{i}"), "back": "A"}))).unwrap();
    }
    crud::delete(&c, "flashcard", f2["id"].as_str().unwrap()).unwrap();
    let ov = overview::overview(&c).unwrap();
    assert_eq!(ov["flashcards_due_for_review"].as_array().unwrap().len(), 50);
    assert_eq!(ov["flashcards_due_count"].as_i64().unwrap(), before + 59);
}

#[test]
fn list_json_matches_list_and_fields_narrow_it() {
    let c = conn_for_lists();
    for (name, q) in [
        ("lesson", ListQuery::default()),
        ("mistake", ListQuery::default()),
        ("task", ListQuery { order_by: Some("-created_at".into()), limit: Some(1), ..Default::default() }),
        ("exam", ListQuery::default()),
        ("win", ListQuery::default()),
        ("lesson", ListQuery { fields: Some(vec!["name".into(), "chapter_id".into()]), ..Default::default() }),
    ] {
        let rows = crud::list(&c, name, &q).unwrap();
        let text = crud::list_json(&c, name, &q).unwrap();
        assert_eq!(serde_json::from_str::<Value>(&text).unwrap(), Value::Array(rows), "{name}");
    }
    let q = ListQuery { fields: Some(vec!["name".into()]), ..Default::default() };
    let row = crud::list(&c, "lesson", &q).unwrap()[0].clone();
    assert!(row["name"].is_string() && row["id"].is_string() && row.get("notes").is_none());
    let bad = ListQuery { fields: Some(vec!["nope".into()]), ..Default::default() };
    assert!(crud::list(&c, "lesson", &bad).is_err());
}

fn conn_for_lists() -> crate::db::Connection {
    let c = db::open_in_memory().unwrap();
    let s = crud::list(&c, "subject", &ListQuery::default()).unwrap()[0]["id"].clone();
    let ch = crud::create(&c, "chapter", obj(json!({"subject_id": s, "name": "فصل \"1\""}))).unwrap()["id"].clone();
    let l = crud::create(&c, "lesson", obj(json!({"chapter_id": ch, "name": "L \\ 1", "notes": "a\n\t\"b\" \u{1} 😀"}))).unwrap()["id"].clone();
    crud::create(&c, "mistake", obj(json!({"question": "$x$", "lesson_id": l, "choices": ["a", "ب", ""], "marks": 1.5, "max_marks": 2}))).unwrap();
    // A damaged JSON column must still produce valid output.
    c.execute("UPDATE mistakes SET tags = '[broken'", []).unwrap();
    crud::create(&c, "task", obj(json!({"title": "t", "done": true, "estimate_min": 5}))).unwrap();
    crud::create(&c, "exam", obj(json!({"title": "e", "date": "2026-12-25", "score": 40, "max_score": 60.0}))).unwrap();
    c
}

#[test]
fn readers_see_commits_and_cannot_write() {
    let dir = std::env::temp_dir().join(format!("yex-reader-{}", crud::new_id()));
    let path = dir.join("yex.db");
    let c = db::open(&path).unwrap();
    let r = db::open_reader(&path).unwrap();
    crud::create(&c, "task", obj(json!({"title": "t"}))).unwrap();
    assert_eq!(crud::list(&r, "task", &ListQuery::default()).unwrap().len(), 1);
    assert!(crud::create(&r, "task", obj(json!({"title": "no"}))).is_err());
    // The writer's own edits don't count as outside changes; another connection's do.
    let v = db::data_version(&c).unwrap();
    crud::create(&c, "task", obj(json!({"title": "mine"}))).unwrap();
    assert_eq!(db::data_version(&c).unwrap(), v);
    let other = db::open(&path).unwrap();
    crud::create(&other, "task", obj(json!({"title": "theirs"}))).unwrap();
    assert_ne!(db::data_version(&c).unwrap(), v);
    drop((c, r, other));
    let _ = std::fs::remove_dir_all(dir);
}

/// The calendar's titles (with their times) on one day, in order.
fn day_items(cal: &Value, date: &str) -> Vec<String> {
    let day = cal["days"].as_array().unwrap().iter().find(|d| d["date"] == date).unwrap();
    day["items"].as_array().unwrap().iter().map(|i| format!("{} {}", i["start"].as_str().unwrap_or("-"), i["title"].as_str().unwrap_or(""))).collect()
}

#[test]
fn calendar_expands_a_series_of_sessions() {
    let c = setup();
    let sid = first_subject(&c);
    // Sat 3 Jan 2026; Saturdays and Tuesdays, one cancelled and one moved out of its week.
    let e = crud::create(
        &c,
        "event",
        obj(json!({
            "title": "Lecture 9", "subject_id": sid, "date": "2026-01-03", "time": "9:05", "duration_min": 90, "increment": true,
            "repeat": "weekly", "repeat_days": ["sat", "tue"], "repeat_until": "2026-01-20",
            "exceptions": [{"on": "2026-01-06", "skip": true}, {"on": "2026-01-10", "date": "2026-01-11", "time": "18:00", "duration_min": 60},
                {"on": "2026-01-17", "title": "Revision"}]
        })),
    )
    .unwrap();
    assert_eq!(e["time"], "09:05");
    let cal = crate::calendar::range(&c, Some("2026-01-03"), Some("2026-01-31")).unwrap();
    assert_eq!(day_items(&cal, "2026-01-03"), ["09:05 Lecture 9"]);
    assert!(day_items(&cal, "2026-01-06").is_empty());
    assert!(day_items(&cal, "2026-01-10").is_empty());
    assert_eq!(day_items(&cal, "2026-01-11"), ["18:00 Lecture 10"]);
    assert_eq!(day_items(&cal, "2026-01-13"), ["09:05 Lecture 11"]);
    assert_eq!(day_items(&cal, "2026-01-20"), ["09:05 Lecture 13"]);
    assert!(day_items(&cal, "2026-01-24").is_empty());
    let first = &cal["days"][0]["items"][0];
    assert_eq!((&first["end"], &first["subject"], &first["type"]), (&json!("10:35"), &json!("Math"), &json!("session")));
    assert_eq!(cal["days"][8]["items"][0]["occurrence_on"], "2026-01-10");

    // Asking only for the later week gives the same numbers.
    let late = crate::calendar::range(&c, Some("2026-01-17"), Some("2026-01-23")).unwrap();
    assert_eq!(day_items(&late, "2026-01-17"), ["09:05 Revision"]);
}

#[test]
fn calendar_shows_everything_with_a_date() {
    let c = setup();
    let today = hooks::today();
    let day = |n: i64| hooks::fmt_date(today + chrono::Duration::days(n));
    let new = |e: &str, v: Value| crud::create(&c, e, obj(v)).unwrap();
    new("task", json!({"title": "Sheet 4", "due_date": day(0), "due_time": "17:00", "estimate_min": 45, "repeat": "daily", "increment": true}));
    new("exam", json!({"title": "Quiz", "kind": "quiz", "date": day(1), "time": "11:00"}));
    new("journal_entry", json!({"title": "A good day", "date": day(0)}));
    new("win", json!({"title": "Full marks", "date": day(0)}));
    new("event", json!({"title": "Family dinner", "kind": "event", "date": day(0), "time": null}));
    new("event", json!({"title": "Physics", "date": day(0), "time": "15:00"}));
    let noon = chrono::Local::now().date_naive().and_hms_opt(12, 0, 0).unwrap().and_local_timezone(chrono::Local).unwrap();
    new("focus_session", json!({"started_at": noon.with_timezone(&chrono::Utc).to_rfc3339(), "duration_sec": 1500, "mode": "pomodoro"}));

    let cal = crate::calendar::range(&c, Some(&day(0)), Some(&day(2))).unwrap();
    let first = day_items(&cal, &day(0));
    for want in ["- Family dinner", "- A good day", "- Full marks", "12:00 ", "15:00 Physics", "17:00 Sheet 4"] {
        assert!(first.iter().any(|x| x == want), "{want} missing in {first:?}");
    }
    assert_eq!(first.last().unwrap(), "17:00 Sheet 4");
    // Later repeats are shown but are not rows yet.
    assert_eq!(day_items(&cal, &day(1)), ["11:00 Quiz", "17:00 Sheet 5"]);
    assert_eq!(cal["days"][2]["items"][0]["future_repeat"], true);
    assert_eq!(overview::overview(&c).unwrap()["events_today"].as_array().unwrap().len(), 2);

    assert!(crate::calendar::range(&c, Some(&day(2)), Some(&day(0))).is_err());
    assert!(crate::calendar::range(&c, Some("soon"), Some(&day(0))).is_err());
    assert!(crate::calendar::range(&c, Some(&day(0)), Some(&day(200))).is_err());
}

#[test]
fn times_are_checked_and_follow_the_day() {
    let c = setup();
    let make = |e: &str, v: Value| crud::create(&c, e, obj(v));
    for bad in ["25:00", "9", "ab:cd", "9:7x"] {
        assert!(make("task", json!({"title": "x", "due_date": "2026-01-03", "due_time": bad})).is_err(), "{bad}");
    }
    assert!(make("event", json!({"title": "x", "date": "2026-01-03", "duration_min": 0})).is_err());
    assert!(make("event", json!({"title": "x", "date": "2026-01-03", "exceptions": [{"skip": true}]})).is_err());
    let t = make("task", json!({"title": "x", "due_date": hooks::fmt_date(hooks::today()), "due_time": "17:30", "repeat": "daily"})).unwrap();
    crud::update(&c, "task", t["id"].as_str().unwrap(), obj(json!({"done": true}))).unwrap();
    let next = crud::list(&c, "task", &ListQuery { filter: obj(json!({"done": false})), ..Default::default() }).unwrap();
    assert_eq!(next[0]["due_time"], "17:30");
    let cleared = crud::update(&c, "task", next[0]["id"].as_str().unwrap(), obj(json!({"due_date": null}))).unwrap();
    assert!(cleared["due_time"].is_null());
}

fn age(c: &Connection, table: &str, id: &str, days: i64) {
    let at = (chrono::Utc::now() - chrono::Duration::days(days)).to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
    c.execute(&format!("UPDATE {table} SET deleted_at = ?1 WHERE id = ?2"), [&at, id]).unwrap();
}

fn id_of(v: &serde_json::Value) -> &str {
    v["id"].as_str().unwrap()
}

/// subject > chapter > two lessons, one with a card and a mistake.
fn study_tree(c: &Connection) -> [String; 4] {
    let s = crud::create(c, "subject", obj(json!({"name": "Optics", "color": "mint"}))).unwrap();
    let ch = crud::create(c, "chapter", obj(json!({"subject_id": s["id"], "name": "Light"}))).unwrap();
    let l1 = crud::create(c, "lesson", obj(json!({"chapter_id": ch["id"], "name": "Lenses"}))).unwrap();
    let l2 = crud::create(c, "lesson", obj(json!({"chapter_id": ch["id"], "name": "Mirrors"}))).unwrap();
    crud::create(c, "flashcard", obj(json!({"lesson_id": l1["id"], "front": "f", "back": "b"}))).unwrap();
    crud::create(c, "mistake", obj(json!({"lesson_id": l1["id"], "question": "q"}))).unwrap();
    [&s, &ch, &l1, &l2].map(|v| id_of(v).to_string())
}

#[test]
fn archive_shows_one_deletion_as_one_item() {
    let c = setup();
    assert!(archive::list(&c).unwrap().is_empty());
    let [s, ..] = study_tree(&c);
    crud::create(&c, "task", obj(json!({"title": "Stays"}))).unwrap();
    crud::delete(&c, "subject", &s).unwrap();
    let items = archive::list(&c).unwrap();
    assert_eq!(items.len(), 1);
    let i = &items[0];
    assert_eq!((i["entity"].as_str(), i["title"].as_str(), i["color"].as_str()), (Some("subject"), Some("Optics"), Some("mint")));
    assert_eq!(i["contents"], json!({"chapter": 1, "lesson": 2, "flashcard": 1, "mistake": 1}));
    assert_eq!(i["days_left"], 30);
    assert_eq!(i["needs"], json!([]));
    crud::restore(&c, "subject", &s).unwrap();
    assert!(archive::list(&c).unwrap().is_empty());
    assert_eq!(crud::list(&c, "flashcard", &ListQuery::default()).unwrap().len(), 1);
}

#[test]
fn restoring_brings_deleted_parents_back() {
    let c = setup();
    let [s, ch, l1, l2] = study_tree(&c);
    crud::delete(&c, "lesson", &l1).unwrap();
    std::thread::sleep(std::time::Duration::from_millis(5));
    crud::delete(&c, "subject", &s).unwrap();
    let items = archive::list(&c).unwrap();
    assert_eq!(items.len(), 2);
    assert_eq!(items[0]["entity"], "subject");
    assert_eq!(items[0]["contents"], json!({"chapter": 1, "lesson": 1}));
    assert_eq!(items[1]["title"], "Lenses");
    assert_eq!(items[1]["subject"], "Optics");
    assert_eq!(items[1]["needs"], json!([{"entity": "subject", "id": s, "title": "Optics"}]));
    crud::restore(&c, "lesson", &l1).unwrap();
    for (e, id) in [("subject", &s), ("chapter", &ch), ("lesson", &l1), ("lesson", &l2)] {
        crud::get(&c, e, id).unwrap();
    }
    assert_eq!(crud::list(&c, "mistake", &ListQuery::default()).unwrap().len(), 1);
    assert!(archive::list(&c).unwrap().is_empty());
}

#[test]
fn deleting_for_good_empties_the_rows_and_tells_other_devices() {
    let c = setup();
    let [s, _, l1, _] = study_tree(&c);
    assert!(archive::purge(&c, "subject", &s).is_err(), "still in use");
    crud::delete(&c, "lesson", &l1).unwrap();
    std::thread::sleep(std::time::Duration::from_millis(5));
    crud::delete(&c, "subject", &s).unwrap();
    c.execute("DELETE FROM sync_dirty", []).unwrap();
    // Everything inside goes too, even what was deleted earlier.
    assert_eq!(archive::purge(&c, "subject", &s).unwrap(), 6);
    assert!(archive::list(&c).unwrap().is_empty());
    let name: Option<String> = c.query_row("SELECT name FROM lessons WHERE id = ?", [&l1], |r| r.get(0)).unwrap();
    assert_eq!(name, None);
    let queued: i64 = c.query_row("SELECT COUNT(*) FROM sync_dirty", [], |r| r.get(0)).unwrap();
    assert_eq!(queued, 6);
    assert!(crud::restore(&c, "subject", &s).unwrap_err().to_string().contains("for good"));
    let all = ListQuery { include_deleted: true, ..Default::default() };
    assert!(!crud::list(&c, "lesson", &all).unwrap().iter().any(|l| id_of(l) == l1));
}

#[test]
fn archive_empties_itself_after_thirty_days() {
    let c = setup();
    let ids: Vec<String> = ["Old", "Recent", "Live"]
        .iter()
        .map(|t| id_of(&crud::create(&c, "task", obj(json!({"title": t}))).unwrap()).to_string())
        .collect();
    for id in &ids[..2] {
        crud::delete(&c, "task", id).unwrap();
    }
    age(&c, "tasks", &ids[0], 31);
    age(&c, "tasks", &ids[1], 28);
    // Deleted before there was an archive: the 30 days start with the archive.
    assert_eq!(archive::expire(&c).unwrap(), 0);
    assert!(archive::list(&c).unwrap().iter().all(|i| i["days_left"] == 30));

    c.execute("UPDATE sync_config SET value = '2020-01-01T00:00:00.000Z' WHERE key = 'archive_since'", []).unwrap();
    assert_eq!(archive::list(&c).unwrap().iter().map(|i| i["days_left"].as_i64().unwrap()).collect::<Vec<_>>(), [2, 0]);
    assert_eq!(archive::expire(&c).unwrap(), 1);
    assert_eq!(archive::expire(&c).unwrap(), 0);
    let left = archive::list(&c).unwrap();
    assert_eq!(left.iter().map(|i| i["title"].as_str().unwrap()).collect::<Vec<_>>(), ["Recent"]);
    crud::get(&c, "task", &ids[2]).unwrap();
    assert_eq!(archive::empty(&c).unwrap(), 1);
    crud::get(&c, "task", &ids[2]).unwrap();
}

#[test]
fn a_day_never_gets_two_journal_entries_from_the_archive() {
    let c = setup();
    let a = crud::create(&c, "journal_entry", obj(json!({"date": "2026-12-01", "title": "First"}))).unwrap();
    crud::delete(&c, "journal_entry", id_of(&a)).unwrap();
    let b = crud::create(&c, "journal_entry", obj(json!({"date": "2026-12-01", "title": "Second"}))).unwrap();
    assert!(crud::restore(&c, "journal_entry", id_of(&a)).is_err());
    crud::delete(&c, "journal_entry", id_of(&b)).unwrap();
    crud::restore(&c, "journal_entry", id_of(&a)).unwrap();
}
