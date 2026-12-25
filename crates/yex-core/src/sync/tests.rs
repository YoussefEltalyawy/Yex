use super::*;
use crate::crud::{self, ListQuery};
use crate::db;
use serde_json::{json, Map, Value};

fn obj(v: Value) -> Map<String, Value> {
    v.as_object().unwrap().clone()
}

fn setup() -> Connection {
    db::open_in_memory().unwrap()
}

fn tick() {
    std::thread::sleep(std::time::Duration::from_millis(3));
}

fn dirty_rows(conn: &Connection) -> Vec<(String, String)> {
    let mut stmt = conn.prepare("SELECT entity, id FROM sync_dirty ORDER BY entity, id").unwrap();
    stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
        .unwrap()
        .collect::<std::result::Result<_, _>>()
        .unwrap()
}

fn first_subject_id(c: &Connection) -> String {
    crud::list(c, "subject", &ListQuery::default()).unwrap()[0]["id"].as_str().unwrap().to_string()
}

/// Simulate the relay: assign monotonic seqs to pushed rows and hand them to the peer.
fn transfer(push: Vec<PushWireRow>, device_id: &str, seq: &mut i64) -> Vec<PullWireRow> {
    push.into_iter()
        .map(|p| {
            *seq += 1;
            PullWireRow {
                entity: p.entity,
                id: p.id,
                seq: *seq,
                updated_at: p.updated_at,
                deleted: p.deleted,
                device_id: device_id.into(),
                payload_b64: p.payload_b64,
            }
        })
        .collect()
}

// ---------------------------------------------------------------------------
// Crypto
// ---------------------------------------------------------------------------

#[test]
fn crypto_round_trip_and_wire_format() {
    let key = generate_key_b64();
    let blob = encrypt_bytes(&key, b"hello yex", b"task:abc").unwrap();
    // [0x01] || nonce(12) || ct(9) || tag(16)
    assert_eq!(blob[0], E2E_VERSION);
    assert_eq!(blob.len(), 1 + 12 + 9 + 16);
    let back = decrypt_bytes(&key, &blob, b"task:abc").unwrap();
    assert_eq!(back, b"hello yex");
    // empty plaintext still round-trips
    let empty = encrypt_bytes(&key, &[], b"x").unwrap();
    assert_eq!(empty.len(), 1 + 12 + 16);
    assert_eq!(decrypt_bytes(&key, &empty, b"x").unwrap(), Vec::<u8>::new());
}

#[test]
fn crypto_rejects_wrong_key_tampering_and_wrong_aad() {
    let key = generate_key_b64();
    let blob = encrypt_bytes(&key, b"secret", b"task:abc").unwrap();

    let other_key = generate_key_b64();
    assert!(decrypt_bytes(&other_key, &blob, b"task:abc").is_err());

    let mut tampered = blob.clone();
    let n = tampered.len();
    tampered[n - 1] ^= 0x01;
    assert!(decrypt_bytes(&key, &tampered, b"task:abc").is_err());

    let mut bad_nonce = blob.clone();
    bad_nonce[1] ^= 0x01;
    assert!(decrypt_bytes(&key, &bad_nonce, b"task:abc").is_err());

    assert!(decrypt_bytes(&key, &blob, b"task:other").is_err());

    let mut bad_version = blob.clone();
    bad_version[0] = 0x02;
    assert!(decrypt_bytes(&key, &bad_version, b"task:abc").is_err());

    assert!(decrypt_bytes(&key, &blob[..10], b"task:abc").is_err());
    assert!(encrypt_bytes("not-valid-key", b"x", b"").is_err());
}

#[test]
fn keys_and_tokens_have_expected_shape() {
    let key = generate_key_b64();
    assert_eq!(STANDARD.decode(&key).unwrap().len(), 32);
    let token = generate_token();
    assert_eq!(URL_SAFE_NO_PAD.decode(&token).unwrap().len(), 32);
    assert!(!token.contains(['+', '/', '=']));
    assert_ne!(generate_key_b64(), generate_key_b64());
}

// ---------------------------------------------------------------------------
// Dirty tracking
// ---------------------------------------------------------------------------

#[test]
fn crud_writes_mark_rows_dirty() {
    let c = setup();
    crud::create(&c, "task", obj(json!({"title": "dirty me"}))).unwrap();
    assert!(dirty_rows(&c).iter().any(|(e, _)| e == "task"));
    let before = dirty_rows(&c).len();

    let t = crud::list(&c, "task", &ListQuery::default()).unwrap()[0].clone();
    let id = t["id"].as_str().unwrap().to_string();
    c.execute("DELETE FROM sync_dirty", []).unwrap();

    crud::update(&c, "task", &id, obj(json!({"priority": "high"}))).unwrap();
    assert_eq!(dirty_rows(&c), vec![("task".into(), id.clone())]);

    c.execute("DELETE FROM sync_dirty", []).unwrap();
    crud::delete(&c, "task", &id).unwrap();
    assert_eq!(dirty_rows(&c), vec![("task".into(), id.clone())]);

    c.execute("DELETE FROM sync_dirty", []).unwrap();
    crud::restore(&c, "task", &id).unwrap();
    assert_eq!(dirty_rows(&c), vec![("task".into(), id.clone())]);

    c.execute("DELETE FROM sync_dirty", []).unwrap();
    crud::set_setting(&c, "theme", &json!("dark")).unwrap();
    assert_eq!(dirty_rows(&c), vec![("kv".into(), "theme".into())]);
    assert!(dirty_rows(&c).len() <= before + 4);
}

#[test]
fn cascade_delete_marks_children_dirty() {
    let c = setup();
    let sid = first_subject_id(&c);
    let ch = crud::create(&c, "chapter", obj(json!({"subject_id": sid, "name": "Ch"}))).unwrap();
    let lesson = crud::create(&c, "lesson", obj(json!({"chapter_id": ch["id"], "name": "L"}))).unwrap();
    c.execute("DELETE FROM sync_dirty", []).unwrap();
    crud::delete(&c, "chapter", ch["id"].as_str().unwrap()).unwrap();
    let dirty = dirty_rows(&c);
    assert!(dirty.contains(&("chapter".into(), ch["id"].as_str().unwrap().to_string())));
    assert!(dirty.contains(&("lesson".into(), lesson["id"].as_str().unwrap().to_string())));
}

#[test]
fn clear_pushed_dirty_preserves_in_flight_edits() {
    let c = setup();
    let t = crud::create(&c, "task", obj(json!({"title": "race"}))).unwrap();
    let id = t["id"].as_str().unwrap().to_string();
    let batch = collect_push_batch(&c, &generate_key_b64(), 100).unwrap();
    let pushed = batch.iter().find(|r| r.id == id).unwrap();
    let pushed_ts = pushed.updated_at.clone();

    // Simulate: the row is edited *after* the batch was collected but before the
    // relay acknowledged it. Its dirty timestamp is now newer than the push.
    tick();
    crud::update(&c, "task", &id, obj(json!({"priority": "high"}))).unwrap();

    let items: Vec<(String, String, String)> =
        batch.iter().map(|r| (r.entity.clone(), r.id.clone(), r.updated_at.clone())).collect();
    clear_pushed_dirty(&c, &items).unwrap();

    // The re-edited row is still dirty; other rows from the batch are cleared.
    let dirty = dirty_rows(&c);
    assert!(dirty.contains(&("task".into(), id.clone())), "in-flight edit must stay dirty");
    assert!(dirty.iter().all(|(e, i)| e == "task" && *i == id));
    let stored: String = c
        .query_row("SELECT updated_at FROM sync_dirty WHERE entity = 'task' AND id = ?", [id], |r| r.get(0))
        .unwrap();
    assert!(stored > pushed_ts);
}

// ---------------------------------------------------------------------------
// Two-device round trip
// ---------------------------------------------------------------------------

struct Device {
    conn: Connection,
    key: String,
    device_id: String,
}

impl Device {
    fn new(key: &str, device_id: &str) -> Self {
        let conn = setup();
        let mut cfg = get_config(&conn).unwrap();
        cfg.device_id = device_id.into();
        save_config(&conn, &cfg).unwrap();
        Device { conn, key: key.into(), device_id: device_id.into() }
    }
    fn push_batch(&self) -> Vec<PushWireRow> {
        collect_push_batch(&self.conn, &self.key, 500).unwrap()
    }
    fn clear(&self, batch: &[PushWireRow]) {
        let items: Vec<(String, String, String)> =
            batch.iter().map(|r| (r.entity.clone(), r.id.clone(), r.updated_at.clone())).collect();
        clear_pushed_dirty(&self.conn, &items).unwrap();
    }
    fn apply(&self, rows: &[PullWireRow]) -> ApplyStats {
        apply_remote_batch(&self.conn, &self.key, rows).unwrap()
    }
}

fn tasks(c: &Connection) -> Vec<Value> {
    crud::list(c, "task", &ListQuery::default()).unwrap()
}

#[test]
fn full_two_device_round_trip() {
    let key = generate_key_b64();
    let a = Device::new(&key, "device-a");
    let b = Device::new(&key, "device-b");
    let mut seq = 0i64;

    // --- Device A creates data -------------------------------------------------
    let sid = first_subject_id(&a.conn);
    let ch = crud::create(&a.conn, "chapter", obj(json!({"subject_id": sid, "name": "Mechanics"}))).unwrap();
    let lesson = crud::create(&a.conn, "lesson", obj(json!({"chapter_id": ch["id"], "name": "Newton"}))).unwrap();
    let mistake = crud::create(&a.conn, "mistake", obj(json!({
        "lesson_id": lesson["id"], "question": "F = ?", "correct_answer": "ma",
    }))).unwrap();
    let task = crud::create(&a.conn, "task", obj(json!({"title": "Revise Newton", "priority": "high"}))).unwrap();
    let exam = crud::create(&a.conn, "exam", obj(json!({"title": "Physics trial", "date": "2026-03-01", "subject_id": sid}))).unwrap();
    let journal = crud::create(&a.conn, "journal_entry", obj(json!({"date": "2026-02-20", "content": "good day", "mood": "great"}))).unwrap();
    crud::set_setting(&a.conn, "theme", &json!("dark")).unwrap();
    let doomed = crud::create(&a.conn, "task", obj(json!({"title": "will be deleted"}))).unwrap();
    tick();
    crud::delete(&a.conn, "task", doomed["id"].as_str().unwrap()).unwrap();

    // --- A pushes, B pulls and applies ------------------------------------------
    let batch = a.push_batch();
    assert!(!batch.is_empty());
    let wire = transfer(batch.clone(), &a.device_id, &mut seq);
    a.clear(&batch);

    // Dirty queue fully drained on A
    assert!(dirty_rows(&a.conn).is_empty(), "A dirty queue should be empty after push");

    // B's own initial seeding legitimately leaves dirty rows; drain them first so
    // that anything dirty after apply() can only be echo from the apply itself.
    b.conn.execute("DELETE FROM sync_dirty", []).unwrap();
    let stats = b.apply(&wire);
    assert!(stats.applied >= 7, "expected >= 7 applied, got {}", stats.applied);

    // B matches A
    let b_tasks = tasks(&b.conn);
    let bt = b_tasks.iter().find(|t| t["id"] == task["id"]).expect("task replicated");
    assert_eq!(bt["title"], "Revise Newton");
    assert_eq!(bt["priority"], "high");
    assert_eq!(bt["created_at"], task["created_at"]);

    // soft-delete tombstone replicated: row exists but deleted_at set
    let gone = crud::get_raw(&b.conn, schema::entity("task").unwrap(), doomed["id"].as_str().unwrap(), true)
        .unwrap()
        .expect("tombstone row exists on B");
    assert!(gone["deleted_at"].is_string(), "tombstone must carry deleted_at");
    assert!(!b_tasks.iter().any(|t| t["id"] == doomed["id"]), "deleted task must not appear in live list");

    // hierarchy + exam + journal replicated
    let b_mistake = crud::get(&b.conn, "mistake", mistake["id"].as_str().unwrap()).unwrap();
    assert_eq!(b_mistake["correct_answer"], "ma");
    assert_eq!(b_mistake["subject_id"], sid);
    let b_exam = crud::get(&b.conn, "exam", exam["id"].as_str().unwrap()).unwrap();
    assert_eq!(b_exam["title"], "Physics trial");
    let b_journal = crud::get(&b.conn, "journal_entry", journal["id"].as_str().unwrap()).unwrap();
    assert_eq!(b_journal["mood"], "great");

    // kv replicated
    assert_eq!(crud::get_setting(&b.conn, "theme").unwrap(), Some(json!("dark")));

    // Zero echo: applying remote rows must NOT mark anything dirty on B
    assert!(dirty_rows(&b.conn).is_empty(), "apply must not dirty rows");

    // --- B edits, A pulls back ---------------------------------------------------
    tick();
    crud::update(&b.conn, "task", task["id"].as_str().unwrap(), obj(json!({"done": true}))).unwrap();
    crud::update(&b.conn, "mistake", mistake["id"].as_str().unwrap(), obj(json!({"review_count": 1, "status": "reviewing"}))).unwrap();
    let batch_b = b.push_batch();
    // exactly the two edited rows, nothing else (no echo!)
    assert_eq!(batch_b.len(), 2, "only the two edits should be dirty, got: {:?}", batch_b.iter().map(|r| (&r.entity, &r.id)).collect::<Vec<_>>());
    let wire_b = transfer(batch_b.clone(), &b.device_id, &mut seq);
    b.clear(&batch_b);
    let stats_a = a.apply(&wire_b);
    assert_eq!(stats_a.applied, 2);
    let a_task = crud::get(&a.conn, "task", task["id"].as_str().unwrap()).unwrap();
    assert_eq!(a_task["done"], true);
    let a_mistake = crud::get(&a.conn, "mistake", mistake["id"].as_str().unwrap()).unwrap();
    assert_eq!(a_mistake["review_count"], 1);
    assert!(dirty_rows(&a.conn).is_empty());
}

#[test]
fn lww_stale_update_rejected_newer_applied() {
    let key = generate_key_b64();
    let a = Device::new(&key, "device-a");
    let b = Device::new(&key, "device-b");
    let mut seq = 0i64;

    let task = crud::create(&a.conn, "task", obj(json!({"title": "lww"}))).unwrap();
    let id = task["id"].as_str().unwrap().to_string();
    let batch = a.push_batch();
    let wire = transfer(batch.clone(), &a.device_id, &mut seq);
    a.clear(&batch);
    b.apply(&wire);

    // B edits (newer), then craft a *stale* wire row from A's older state.
    tick();
    crud::update(&b.conn, "task", &id, obj(json!({"title": "B wins"}))).unwrap();
    let batch_b = b.push_batch();
    let wire_b = transfer(batch_b.clone(), &b.device_id, &mut seq);
    b.clear(&batch_b);

    // A applies B's newer edit
    a.apply(&wire_b);
    assert_eq!(crud::get(&a.conn, "task", &id).unwrap()["title"], "B wins");

    // Now replay A's original (stale) row to B — must be skipped
    let stale_replay = wire.iter().filter(|r| r.entity == "task" && r.id == id).cloned().collect::<Vec<_>>();
    let stats = b.apply(&stale_replay);
    assert_eq!(stats.applied, 0);
    assert_eq!(stats.skipped, 1);
    assert_eq!(crud::get(&b.conn, "task", &id).unwrap()["title"], "B wins");
}

#[test]
fn unknown_entity_and_unknown_fields_are_tolerated() {
    let key = generate_key_b64();
    let c = setup();

    // Future entity "workout" from a newer app version
    let env = PlaintextEnvelope {
        v: 1,
        entity: "workout".into(),
        id: "w1".into(),
        updated_at: "2026-01-01T00:00:00.000Z".into(),
        deleted_at: None,
        data: obj(json!({"created_at": "2026-01-01T00:00:00.000Z", "exercise": "squat", "reps": 10})),
    };
    let payload = encrypt_envelope(&key, &env).unwrap();
    let rows = vec![PullWireRow {
        entity: "workout".into(),
        id: "w1".into(),
        seq: 1,
        updated_at: env.updated_at.clone(),
        deleted: false,
        device_id: "other".into(),
        payload_b64: payload,
    }];
    let stats = apply_remote_batch(&c, &key, &rows).unwrap();
    assert_eq!(stats.applied, 1);
    let (reps,): (i64,) = c
        .query_row("SELECT json_extract(data_json, '$.reps') FROM sync_unknown WHERE entity = 'workout' AND id = 'w1'", [], |r| {
            Ok((r.get(0)?,))
        })
        .unwrap();
    assert_eq!(reps, 10);
    // reapplying same row skips
    let stats = apply_remote_batch(&c, &key, &rows).unwrap();
    assert_eq!(stats.skipped, 1);

    // Known entity "task" carrying a field this version doesn't know
    let env2 = PlaintextEnvelope {
        v: 1,
        entity: "task".into(),
        id: "t-future".into(),
        updated_at: "2026-01-01T00:00:00.000Z".into(),
        deleted_at: None,
        data: obj(json!({
            "created_at": "2026-01-01T00:00:00.000Z",
            "title": "future task",
            "brand_new_field": "ignored safely",
        })),
    };
    let payload2 = encrypt_envelope(&key, &env2).unwrap();
    let rows2 = vec![PullWireRow {
        entity: "task".into(),
        id: "t-future".into(),
        seq: 2,
        updated_at: env2.updated_at.clone(),
        deleted: false,
        device_id: "other".into(),
        payload_b64: payload2,
    }];
    let stats = apply_remote_batch(&c, &key, &rows2).unwrap();
    assert_eq!(stats.applied, 1);
    assert_eq!(crud::get(&c, "task", "t-future").unwrap()["title"], "future task");
}

#[test]
fn envelope_mismatch_is_rejected() {
    let key = generate_key_b64();
    let c = setup();
    let env = PlaintextEnvelope {
        v: 1,
        entity: "task".into(),
        id: "real-id".into(),
        updated_at: "2026-01-01T00:00:00.000Z".into(),
        deleted_at: None,
        data: obj(json!({"created_at": "2026-01-01T00:00:00.000Z", "title": "x"})),
    };
    // Encrypted with AAD for task:real-id but relay header claims a different id
    let payload = encrypt_envelope(&key, &env).unwrap();
    let rows = vec![PullWireRow {
        entity: "task".into(),
        id: "forged-id".into(),
        seq: 1,
        updated_at: env.updated_at.clone(),
        deleted: false,
        device_id: "evil".into(),
        payload_b64: payload,
    }];
    assert!(apply_remote_batch(&c, &key, &rows).is_err());
}

// ---------------------------------------------------------------------------
// Attachments
// ---------------------------------------------------------------------------

#[test]
fn attachment_chunks_round_trip_multi_chunk() {
    let key = generate_key_b64();
    // 600 KB + a few bytes → 2 chunks
    let mut bytes = vec![0u8; 600 * 1024 + 7];
    for (i, b) in bytes.iter_mut().enumerate() {
        *b = (i % 251) as u8;
    }
    let sha = sha256_hex(&bytes);
    let chunks = encrypt_attachment_chunks(&key, "notes.scan.pdf", &bytes).unwrap();
    assert_eq!(chunks.len(), 2);
    let back = decrypt_attachment_chunks(&key, "notes.scan.pdf", &chunks, &sha).unwrap();
    assert_eq!(back, bytes);

    // empty file → one chunk
    let empty_sha = sha256_hex(&[]);
    let chunks = encrypt_attachment_chunks(&key, "empty.bin", &[]).unwrap();
    assert_eq!(chunks.len(), 1);
    assert_eq!(decrypt_attachment_chunks(&key, "empty.bin", &chunks, &empty_sha).unwrap(), Vec::<u8>::new());
}

#[test]
fn attachment_checksum_mismatch_rejected() {
    let key = generate_key_b64();
    let bytes = b"attachment bytes".to_vec();
    let chunks = encrypt_attachment_chunks(&key, "f.bin", &bytes).unwrap();
    let wrong_sha = sha256_hex(b"different");
    assert!(decrypt_attachment_chunks(&key, "f.bin", &chunks, &wrong_sha).is_err());
    // swapped chunk order also fails (AAD binds the index)
    let two = encrypt_attachment_chunks(&key, "g.bin", &vec![7u8; ATTACHMENT_CHUNK_SIZE + 1]).unwrap();
    let swapped = vec![two[1].clone(), two[0].clone()];
    let sha = sha256_hex(&vec![7u8; ATTACHMENT_CHUNK_SIZE + 1]);
    assert!(decrypt_attachment_chunks(&key, "g.bin", &swapped, &sha).is_err());
}

#[test]
fn list_local_attachments_scans_and_validates() {
    let dir = std::env::temp_dir().join(format!("yex-sync-test-{}", crud::new_id()));
    let att = dir.join("attachments");
    std::fs::create_dir_all(&att).unwrap();
    std::fs::write(att.join("scan.pdf"), b"pdf-bytes").unwrap();
    std::fs::write(att.join(".hidden"), b"x").unwrap(); // invalid name — skipped
    std::fs::create_dir_all(att.join("subdir")).unwrap(); // not a file — skipped
    let files = list_local_attachments(&dir).unwrap();
    assert_eq!(files.len(), 1);
    assert_eq!(files[0].name, "scan.pdf");
    assert_eq!(files[0].size_bytes, 9);
    assert_eq!(files[0].sha256, sha256_hex(b"pdf-bytes"));
    std::fs::remove_dir_all(&dir).ok();

    // missing dir → empty, not an error
    let none = list_local_attachments(&dir).unwrap();
    assert!(none.is_empty());
}

// ---------------------------------------------------------------------------
// Config & seeding
// ---------------------------------------------------------------------------

#[test]
fn config_round_trip_and_device_id_autoinit() {
    let c = setup();
    let cfg = get_config(&c).unwrap();
    assert!(!cfg.device_id.is_empty(), "device_id auto-initialized");
    assert!(!cfg.enabled);
    let again = get_config(&c).unwrap();
    assert_eq!(cfg.device_id, again.device_id, "device_id stable");

    let mut cfg = cfg;
    cfg.enabled = true;
    cfg.relay_url = "https://relay.example.com".into();
    cfg.auth_token = generate_token();
    cfg.e2e_key = generate_key_b64();
    cfg.last_pull_seq = 42;
    save_config(&c, &cfg).unwrap();
    let loaded = get_config(&c).unwrap();
    assert!(loaded.enabled);
    assert_eq!(loaded.relay_url, "https://relay.example.com");
    assert_eq!(loaded.last_pull_seq, 42);

    set_status(&c, 43, Some("2026-01-01T00:00:00.000Z"), None).unwrap();
    let loaded = get_config(&c).unwrap();
    assert_eq!(loaded.last_pull_seq, 43);
    assert_eq!(loaded.last_sync_at.as_deref(), Some("2026-01-01T00:00:00.000Z"));
    assert!(loaded.last_error.is_none());
}

#[test]
fn initial_seed_enqueues_everything_once() {
    let c = setup();
    let t = crud::create(&c, "task", obj(json!({"title": "pre-existing"}))).unwrap();
    crud::set_setting(&c, "some_key", &json!(1)).unwrap();
    c.execute("DELETE FROM sync_dirty", []).unwrap();

    ensure_initial_seed(&c).unwrap();
    let dirty = dirty_rows(&c);
    assert!(dirty.contains(&("task".into(), t["id"].as_str().unwrap().to_string())));
    assert!(dirty.contains(&("kv".into(), "some_key".into())));
    // default seeded subjects are included too
    assert!(dirty.iter().any(|(e, _)| e == "subject"));
    let count = dirty.len();

    // second call is a no-op
    c.execute("DELETE FROM sync_dirty", []).unwrap();
    ensure_initial_seed(&c).unwrap();
    assert!(dirty_rows(&c).is_empty());
    assert!(count > 0);
}

#[test]
fn reset_cursor_reenqueues_all() {
    let c = setup();
    crud::create(&c, "task", obj(json!({"title": "x"}))).unwrap();
    ensure_initial_seed(&c).unwrap();
    set_status(&c, 99, None, None).unwrap();
    c.execute("DELETE FROM sync_dirty", []).unwrap();
    reset_cursor(&c).unwrap();
    assert!(!dirty_rows(&c).is_empty());
    assert_eq!(get_config(&c).unwrap().last_pull_seq, 0);
}

#[test]
fn fields_dropped_by_an_older_version_are_filled_after_the_update() {
    let (a, b) = (setup(), setup());
    let key = generate_key_b64();
    a.execute("DELETE FROM sync_dirty", []).unwrap();
    let t = crud::create(&a, "task", obj(json!({"title": "Lecture 36", "subtasks": ["Homework"], "repeat": "weekly", "repeat_days": ["sat", "tue"]}))).unwrap();
    let id = t["id"].as_str().unwrap();
    let rows = transfer(collect_push_batch(&a, &key, 200).unwrap(), "dev-a", &mut 0);
    apply_remote_batch(&b, &key, &rows).unwrap();
    // What an older version leaves behind: the row and cursor are current, the new fields are empty.
    b.execute("UPDATE tasks SET subtasks = '[]', repeat_days = '[]' WHERE id = ?", [id]).unwrap();
    set_status(&b, 99, None, None).unwrap();

    refetch_if_schema_changed(&b).unwrap();
    assert_eq!(get_config(&b).unwrap().last_pull_seq, 0);
    apply_remote_batch(&b, &key, &rows).unwrap();
    let got = crud::get(&b, "task", id).unwrap();
    assert_eq!(got["subtasks"][0]["title"], "Homework");
    assert_eq!(got["repeat_days"], json!(["sat", "tue"]));

    // Only once per schema.
    set_status(&b, 99, None, None).unwrap();
    refetch_if_schema_changed(&b).unwrap();
    assert_eq!(get_config(&b).unwrap().last_pull_seq, 99);
}

#[test]
fn collect_push_batch_drops_purged_rows() {
    let c = setup();
    let t = crud::create(&c, "task", obj(json!({"title": "purge me"}))).unwrap();
    let id = t["id"].as_str().unwrap().to_string();
    // hard-delete the row behind sync's back
    c.execute("DELETE FROM tasks WHERE id = ?", [id.clone()]).unwrap();
    let batch = collect_push_batch(&c, &generate_key_b64(), 500).unwrap();
    assert!(!batch.iter().any(|r| r.id == id));
    assert!(!dirty_rows(&c).iter().any(|(e, i)| e == "task" && *i == id));
}

#[test]
fn push_payload_is_actually_encrypted() {
    let c = setup();
    let key = generate_key_b64();
    crud::create(&c, "task", obj(json!({"title": "super secret title"}))).unwrap();
    let batch = collect_push_batch(&c, &key, 500).unwrap();
    let row = batch.iter().find(|r| r.entity == "task").unwrap();
    // The plaintext title must not appear anywhere in the payload
    assert!(!row.payload_b64.contains("super secret"));
    let raw = STANDARD.decode(&row.payload_b64).unwrap();
    assert_eq!(raw[0], E2E_VERSION);
    // wrong key cannot decrypt it
    assert!(decrypt_envelope(&generate_key_b64(), "task", &row.id, &row.payload_b64).is_err());
}

#[test]
fn focus_channel_settings_are_never_synced() {
    let c = setup();
    c.execute("DELETE FROM sync_dirty", []).unwrap();
    crud::set_setting(&c, "focus.state", &json!({"status": "running"})).unwrap();
    crud::set_setting(&c, "focus.command", &json!({"id": "x"})).unwrap();
    assert!(dirty_rows(&c).is_empty());
    crud::set_setting(&c, "countdown.date", &json!("2027-06-01")).unwrap();
    assert_eq!(dirty_rows(&c), vec![("kv".into(), "countdown.date".into())]);
    // Initial seed / re-sync skips them too.
    reset_cursor(&c).unwrap();
    assert!(!dirty_rows(&c).iter().any(|(e, id)| e == "kv" && id.starts_with("focus.")));
}

#[test]
fn local_attachments_pending_uses_names_and_sizes() {
    let c = setup();
    let dir = std::env::temp_dir().join(format!("yex-sync-pending-{}", crud::new_id()));
    assert!(!local_attachments_pending(&c, &dir).unwrap()); // no folder
    let att = dir.join("attachments");
    std::fs::create_dir_all(&att).unwrap();
    std::fs::write(att.join("a.png"), b"12345").unwrap();
    assert!(local_attachments_pending(&c, &dir).unwrap());
    mark_attachment_synced(&c, "a.png", &sha256_hex(b"12345"), 5).unwrap();
    assert!(!local_attachments_pending(&c, &dir).unwrap());
    std::fs::write(att.join("b.png"), b"x").unwrap();
    assert!(local_attachments_pending(&c, &dir).unwrap());
    std::fs::remove_dir_all(&dir).ok();

    assert_eq!(seen_att_seq(&c).unwrap(), None);
    set_seen_att_seq(&c, Some(7)).unwrap();
    assert_eq!(seen_att_seq(&c).unwrap(), Some(7));
}

#[test]
fn deleted_for_good_stays_gone_on_every_device() {
    let (a, b, key) = (setup(), setup(), generate_key_b64());
    let send = |from: &Connection, to: &Connection| {
        let rows: Vec<PullWireRow> = collect_push_batch(from, &key, 500)
            .unwrap()
            .into_iter()
            .map(|r| PullWireRow { entity: r.entity, id: r.id, seq: 1, updated_at: r.updated_at, deleted: r.deleted, device_id: "x".into(), payload_b64: r.payload_b64 })
            .collect();
        apply_remote_batch(to, &key, &rows).unwrap();
        rows
    };
    let t = crud::create(&a, "task", obj(json!({"title": "secret"}))).unwrap();
    let id = t["id"].as_str().unwrap();
    let original = send(&a, &b);
    std::thread::sleep(std::time::Duration::from_millis(5));
    crud::delete(&a, "task", id).unwrap();
    send(&a, &b);
    assert_eq!(crate::archive::list(&b).unwrap().len(), 1);
    std::thread::sleep(std::time::Duration::from_millis(5));
    crate::archive::purge(&a, "task", id).unwrap();
    send(&a, &b);
    let title = |c: &Connection| c.query_row("SELECT title FROM tasks WHERE id = ?", [id], |r| r.get::<_, Option<String>>(0)).unwrap();
    assert!(crate::archive::list(&b).unwrap().is_empty());
    assert_eq!(title(&b), None);
    // Downloading everything again doesn't bring the old content back.
    apply_remote_batch(&a, &key, &original).unwrap();
    assert_eq!(title(&a), None);
}
