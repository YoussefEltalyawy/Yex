use crate::crud::{self, ListQuery};
use crate::{db, hooks, overview};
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
