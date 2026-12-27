use anyhow::{anyhow, bail, Context, Result};
use serde_json::{json, Map, Value};
use yex_core::crud::{self, ListQuery};
use yex_core::db::Connection;
use yex_core::schema::{entity, ENTITIES};
use yex_core::{archive, calendar, hooks, overview};

pub const PROTOCOL_VERSIONS: [&str; 4] = ["2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25"];
const DEFAULT_PROTOCOL: &str = "2025-06-18";

const INSTRUCTIONS: &str = "YEX is a local student life dashboard. Data model: subject > chapter > lesson. \
Each lesson has `notes` (rich Markdown). Rich text (lesson notes, journal entries, flashcards, mistakes, vision manifesto) is Markdown with these extras — use them exactly, the editor converts them to rich formatting: \
HIGHLIGHT words/phrases inline with `==text==` (yellow marker) or `<mark data-tint=\"mint\">text</mark>` (tint: butter|mint|sky|peach|lilac|rose|teal|sand or #rrggbb). \
COLOR words inline with `<span data-color=\"rose\">text</span>` (color: muted|sky|mint|butter|peach|lilac|rose|teal or #rrggbb). \
Also `<u>underline</u>`, `<sub>sub</sub>`, `<sup>sup</sup>`, inline math `$...$`, display math `$$...$$`, chemistry via mhchem (`$\\ce{H2SO4}$`, `$$\\ce{2Fe + 3Cl2 ->[\\Delta] 2FeCl3}$$`), `- [ ]` checklists, tables, `>` quotes. \
CALLOUT CARDS are whole blocks, never inline: a line `> [!tint]` (optionally followed by a short title on the same line), then every body line prefixed with `> `, e.g. `> [!tip] Key idea\n> Body line 1\n> Body line 2` (tint: sky|mint|butter|peach|lilac|rose|sand|teal, or note|tip|warning|important|caution). \
Never write `[!...]` anywhere except as that callout header line, and never use it to highlight or color words — use `==...==`, `<mark>` or `<span data-color>` for that. \
Toggles: `<details open>\n<summary>Title</summary>\n\nBody\n</details>`. \
Mistakes (wrong-answered questions) attach to a lesson; chapter_id/subject_id are derived \
from the parent when omitted, and mistakes support spaced review via yex_review_mistake. Mistakes have a `format`: `mcq` (set `choices` as an array of option texts A,B,C,D…, plus 0-based `correct_choice` and `my_choice`; option texts may be empty strings when they are only in a pasted image) or `essay` (`my_answer` = what the student wrote, `correct_answer` = model answer, `key_points` = array of points a full-mark answer needs, optional `marks`/`max_marks`). Flashcards (`flashcard` entity) support spaced repetition via `yex_review_flashcard` and 4 formats: `basic` (`front`/`back`), `cloze` (wrap blanks in `{{...}}` inside `front`; for a list the student may recall in any order, such as conditions, factors or properties, set `any_order` = true so an answer counts in any blank. It covers every blank on the card, so use it only when they are all interchangeable: keep steps of a process, and sentences whose words point to one answer, on separate cards with `any_order` false; keep ideas that belong together, like \"X_L = X_C, thus Z = R\", in one blank; prefer several cards of about 3 to 6 blanks over one long card), `mcq` (`front`, `choices`, 0-based `correct_choice`), and `tf` (`front`, `correct_bool`). `lesson_id`/`subject_id` are optional on flashcards; use `yex_bulk_create` to generate decks from lesson notes. Subject `icon` is an icon key from the schema options (no emoji). Put the parts of one piece of work (a lecture's explanation video, classwork, homework) in that task's `subtasks`, not in separate tasks; to tick one, send the whole `subtasks` array back with its `done` changed. For chosen weekdays set `repeat` = weekly plus `repeat_days` (e.g. [\"sat\",\"tue\"]), and `increment` = true to count up the number in the title. Tasks with due_date = today appear on \
the dashboard; exams are dated quizzes/trials; focus_session rows log timer sessions, and their `parts` say how long each subtask took ({id, title, sec}). \
CALENDAR: call yex_calendar with from/to for everything on a day or week, already in order: sessions and events with their repeats worked out, tasks (including future repeats), exams, focus time really studied, reviews due, goals, wins and journal days. Use it before planning, to find free time. \
A class, private lesson or lecture is an `event` with kind = session, never a task; anything else at a set time is kind = event. One weekly class is ONE event row with `repeat` = weekly and `repeat_days`, not a row per week; `increment` counts up the number in its title. To cancel or move a single occurrence add {on: its occurrence_on, skip: true} or {on, date, time} to the event's `exceptions` array (send the whole array back); to end a series set `repeat_until`. \
Work to do is a task: give it a place in the day with `due_date` + `due_time` (HH:MM) and its length with `estimate_min`. Never create an event for a task or exam, they are on the calendar already. Vision module: `pillar` (life identity areas like Physique, Articulate, Financial Independence), `goal` (milestone/metric/habit goals inside pillars), `win` (accomplishments & achievements on the Trophy Wall), and `vision.manifesto` setting (Markdown personal manifesto via yex_settings_get/yex_settings_set). Journal module: `journal_entry` stores one daily diary entry per `date` (YYYY-MM-DD) with `title`, `content` (Markdown), `mood`, `energy` (1-5), `highlight`, and `pinned`. Dates are YYYY-MM-DD (local), datetimes \
RFC3339. Deleted things (with their children) go to the archive for 30 days: list it with yex_archive, bring something back with yex_restore. Only the student can delete for good, in the app. Call yex_schema first to learn the exact \
fields, options and defaults of each entity; yex_overview gives today's date and what matters now. The desktop app shares \
this database and reflects changes live. The app's focus timer can be remote-controlled: when the user asks to start a focus \
session, call yex_focus_start (no mode needed — it defaults to stopwatch, a free-running timer; pass task_id/subject_id to link \
the session), steer it with yex_focus_control (pause/resume/finish/reset), retarget it with yex_focus_set_task, and check \
yex_focus_status for live elapsed time. The app must be open; commands execute within a couple of seconds.";

pub struct Server {
    conn: std::result::Result<Connection, String>,
}

fn rpc_result(id: Value, result: Value) -> Value {
    json!({"jsonrpc": "2.0", "id": id, "result": result})
}

pub fn rpc_error(id: Value, code: i64, message: impl Into<String>) -> Value {
    json!({"jsonrpc": "2.0", "id": id, "error": {"code": code, "message": message.into()}})
}

fn tool_result(v: Value) -> Value {
    let text = serde_json::to_string_pretty(&v).unwrap_or_default();
    let mut r = json!({"content": [{"type": "text", "text": text}], "isError": false});
    if v.is_object() {
        r["structuredContent"] = v;
    }
    r
}

fn tool_error(e: anyhow::Error) -> Value {
    json!({"content": [{"type": "text", "text": format!("{e:#}")}], "isError": true})
}

fn str_arg<'a>(a: &'a Value, k: &str) -> Result<&'a str> {
    a.get(k).and_then(Value::as_str).ok_or_else(|| anyhow!("missing string argument '{k}'"))
}

fn obj_arg(a: &Value, k: &str) -> Result<Map<String, Value>> {
    a.get(k).and_then(Value::as_object).cloned().ok_or_else(|| anyhow!("argument '{k}' must be an object"))
}

fn as_obj(v: Value) -> Result<Map<String, Value>> {
    match v {
        Value::Object(m) => Ok(m),
        other => bail!("expected an object, got {other}"),
    }
}

fn entity_names() -> Vec<&'static str> {
    ENTITIES.iter().map(|e| e.name).collect()
}

fn tool(name: &str, description: &str, properties: Value, required: &[&str]) -> Value {
    json!({
        "name": name,
        "description": description,
        "inputSchema": {"type": "object", "properties": properties, "required": required, "additionalProperties": false},
    })
}

pub fn tools() -> Vec<Value> {
    let ent = json!({"type": "string", "enum": entity_names(), "description": "Entity type"});
    let id = json!({"type": "string", "description": "Row id (UUID)"});
    vec![
        tool(
            "yex_schema",
            "Describe all YEX entities and their fields (kind, options, required, default, references, docs). Call this first.",
            json!({"entity": {"type": "string", "enum": entity_names(), "description": "Only describe this entity"}}),
            &[],
        ),
        tool(
            "yex_overview",
            "Snapshot of what matters now: today's date, today's sessions and events, today's and overdue tasks, upcoming exams (21 days), mistakes due for review, focus minutes today / last 7 days.",
            json!({}),
            &[],
        ),
        tool(
            "yex_calendar",
            "The calendar between two dates: every day with its sessions and events (repeats worked out), tasks, exams, focus sessions, reviews due, goals, wins and journal, in time order. Items without 'start' have no set time. Change an item through its 'entity' and 'id'; 'occurrence_on' names one occurrence of a repeating event. At most 92 days.",
            json!({
                "from": {"type": "string", "description": "First day, YYYY-MM-DD. Default: today"},
                "to": {"type": "string", "description": "Last day, YYYY-MM-DD. Default: 6 days after from"},
            }),
            &[],
        ),
        tool(
            "yex_list",
            "List rows of an entity with optional filtering, sorting, paging and text search. Soft-deleted rows are excluded unless include_deleted is true.",
            json!({
                "entity": ent,
                "filter": {"type": "object", "additionalProperties": true, "description": "{field: value} for equality, {field: null} for IS NULL, or {field: {\"gte\"|\"gt\"|\"lte\"|\"lt\"|\"ne\"|\"eq\": x, \"in\": [..], \"like\": \"%x%\", \"is_null\": bool}}. Example: {\"chapter_id\": \"...\", \"status\": {\"ne\": \"done\"}}"},
                "order_by": {"type": "string", "description": "Comma separated fields, '-' prefix for descending, e.g. \"due_date,-created_at\". Defaults to the entity's natural order."},
                "limit": {"type": "integer", "minimum": 1, "maximum": 500, "default": 50},
                "offset": {"type": "integer", "minimum": 0, "default": 0},
                "search": {"type": "string", "description": "Case-insensitive substring search over the entity's text fields"},
                "include_deleted": {"type": "boolean", "default": false},
            }),
            &["entity"],
        ),
        tool("yex_get", "Fetch a single row by id.", json!({"entity": ent, "id": id}), &["entity", "id"]),
        tool(
            "yex_create",
            "Create a row. Unknown fields are rejected; omitted fields take their defaults; parent ids are inherited where possible (e.g. lesson.subject_id from chapter_id). Returns the created row.",
            json!({"entity": ent, "data": {"type": "object", "additionalProperties": true, "description": "Field values, see yex_schema"}}),
            &["entity", "data"],
        ),
        tool(
            "yex_update",
            "Patch a row: only the given fields change. Setting task.done = true completes it (repeating tasks spawn the next occurrence). Returns the updated row.",
            json!({"entity": ent, "id": id, "patch": {"type": "object", "additionalProperties": true, "description": "Fields to change"}}),
            &["entity", "id", "patch"],
        ),
        tool(
            "yex_delete",
            "Move a row to the archive with its cascading children (e.g. a chapter's lessons and their mistakes). It stays there for 30 days; undo with yex_restore.",
            json!({"entity": ent, "id": id}),
            &["entity", "id"],
        ),
        tool(
            "yex_restore",
            "Restore a deleted row from the archive together with the children deleted with it. Parents that were deleted too come back as well. Returns the row.",
            json!({"entity": ent, "id": id}),
            &["entity", "id"],
        ),
        tool(
            "yex_archive",
            "What was deleted and can still be restored, newest first. One deletion is one item: 'contents' counts what went with it, 'needs' names deleted parents a restore brings back too, 'days_left' is how long it stays. Restore with yex_restore using the item's entity and id.",
            json!({
                "entity": {"type": "string", "enum": entity_names(), "description": "Only this entity"},
                "limit": {"type": "integer", "minimum": 1, "maximum": 500, "default": 50},
            }),
            &[],
        ),
        tool(
            "yex_review_mistake",
            "Record a spaced-repetition review of a mistake: again (forgot) | hard | good | easy. Updates review_count, status and next_review_at.",
            json!({"id": id, "grade": {"type": "string", "enum": ["again", "hard", "good", "easy"]}}),
            &["id", "grade"],
        ),
        tool(
            "yex_review_flashcard",
            "Record a spaced-repetition review of a flashcard: again (forgot) | hard | good | easy. Updates review_count, status and next_review_at.",
            json!({"id": id, "grade": {"type": "string", "enum": ["again", "hard", "good", "easy"]}}),
            &["id", "grade"],
        ),
        tool(
            "yex_bulk_create",
            "Create many rows of one entity in order (e.g. all lessons of a chapter, or a batch of mistakes). Stops at the first error, reporting how many were created.",
            json!({"entity": ent, "items": {"type": "array", "minItems": 1, "items": {"type": "object", "additionalProperties": true}}}),
            &["entity", "items"],
        ),
        tool(
            "yex_find",
            "Search text across entities (names, titles, notes, questions...). Returns {entity: [{id, title}]} with up to 10 matches per entity.",
            json!({
                "query": {"type": "string", "minLength": 1},
                "entities": {"type": "array", "items": {"type": "string", "enum": entity_names()}, "description": "Restrict to these entities (default: all)"},
            }),
            &["query"],
        ),
        tool(
            "yex_settings_get",
            "Read an app setting (JSON value) by key. Omit key to get all settings.",
            json!({"key": {"type": "string"}}),
            &[],
        ),
        tool(
            "yex_settings_set",
            "Write an app setting: any JSON value under a key.",
            json!({"key": {"type": "string"}, "value": {"description": "Any JSON value"}}),
            &["key", "value"],
        ),
        tool(
            "yex_focus_start",
            "Start (or resume) the focus timer in the YEX desktop app — the app must be open. When the user just says 'start a session' use the default: stopwatch mode, which simply counts up until finished. Only pass another mode when the user asks for it. Optionally link the session to a task and/or subject (find ids with yex_list/yex_find). Confirm afterwards with yex_focus_status.",
            json!({
                "mode": {"type": "string", "enum": ["pomodoro", "countdown", "stopwatch", "flow"], "description": "Timer mode. Default: stopwatch. Only applied when the timer is idle — never interrupts a running session."},
                "task_id": {"type": "string", "description": "Task row id to focus on"},
                "subject_id": {"type": "string", "description": "Subject row id"},
            }),
            &[],
        ),
        tool(
            "yex_focus_control",
            "Control the current focus session in the desktop app: 'pause', 'resume', 'finish' (end now and log the time as a focus_session), or 'reset' (stop without logging).",
            json!({"action": {"type": "string", "enum": ["pause", "resume", "finish", "reset"]}}),
            &["action"],
        ),
        tool(
            "yex_focus_set_task",
            "Set the task/subject linked to the current focus session (works while idle or running). Pass neither to clear the link.",
            json!({
                "task_id": {"type": "string", "description": "Task row id"},
                "subject_id": {"type": "string", "description": "Subject row id"},
            }),
            &[],
        ),
        tool(
            "yex_focus_status",
            "Live state of the focus timer in the desktop app: status (idle/running/paused), mode, phase, elapsed_sec computed to now, linked task/subject ids. If the app hasn't reported yet it is probably not open — commands queue up but only execute while the app is running.",
            json!({}),
            &[],
        ),
    ]
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Drop a command into the `focus.command` setting; the desktop app picks it up through its
/// database watcher within a second or two, executes it against the live timer and clears it.
fn queue_focus_command(c: &Connection, action: &str, extra: Map<String, Value>) -> Result<Value> {
    let mut cmd = Map::new();
    cmd.insert("id".into(), json!(format!("{:x}-{:x}", now_ms(), std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.subsec_nanos()).unwrap_or(0))));
    cmd.insert("at".into(), json!(now_ms()));
    cmd.insert("action".into(), json!(action));
    for (k, v) in extra {
        cmd.insert(k, v);
    }
    let v = Value::Object(cmd);
    crud::set_setting(c, "focus.command", &v)?;
    Ok(json!({
        "queued": true,
        "command": v,
        "note": "The desktop app executes queued commands within a couple of seconds while it's open. Verify with yex_focus_status.",
    }))
}

impl Server {
    pub fn new(conn: std::result::Result<Connection, String>) -> Self {
        Self { conn }
    }

    /// Handle one decoded JSON-RPC message. Returns `None` for notifications and responses.
    pub fn handle(&self, msg: Value) -> Option<Value> {
        let Value::Object(m) = msg else {
            return Some(rpc_error(Value::Null, -32600, "invalid request: expected a JSON object"));
        };
        let id = m.get("id").cloned();
        let Some(method) = m.get("method").and_then(Value::as_str) else {
            return id.filter(|_| !m.contains_key("result") && !m.contains_key("error"))
                .map(|id| rpc_error(id, -32600, "invalid request: missing method"));
        };
        let id = id?;
        let params = m.get("params").cloned().unwrap_or(Value::Null);
        Some(match method {
            "initialize" => {
                let requested = params["protocolVersion"].as_str().unwrap_or_default();
                let version = PROTOCOL_VERSIONS.iter().find(|v| **v == requested).copied().unwrap_or(DEFAULT_PROTOCOL);
                rpc_result(id, json!({
                    "protocolVersion": version,
                    "capabilities": {"tools": {"listChanged": false}},
                    "serverInfo": {"name": "yex", "version": env!("CARGO_PKG_VERSION")},
                    "instructions": INSTRUCTIONS,
                }))
            }
            "ping" => rpc_result(id, json!({})),
            "tools/list" => rpc_result(id, json!({"tools": tools()})),
            "resources/list" => rpc_result(id, json!({"resources": []})),
            "resources/templates/list" => rpc_result(id, json!({"resourceTemplates": []})),
            "prompts/list" => rpc_result(id, json!({"prompts": []})),
            "tools/call" => {
                let Some(name) = params["name"].as_str() else {
                    return Some(rpc_error(id, -32602, "tools/call requires a 'name'"));
                };
                if !tools().iter().any(|t| t["name"] == name) {
                    return Some(rpc_error(id, -32602, format!("unknown tool '{name}'")));
                }
                let args = match &params["arguments"] {
                    Value::Null => json!({}),
                    a => a.clone(),
                };
                rpc_result(id, self.call(name, &args).map_or_else(tool_error, tool_result))
            }
            _ => rpc_error(id, -32601, format!("method not found: {method}")),
        })
    }

    fn call(&self, name: &str, a: &Value) -> Result<Value> {
        if name == "yex_schema" {
            return Ok(match a.get("entity").and_then(Value::as_str) {
                Some(e) => serde_json::to_value(entity(e)?)?,
                None => json!({"entities": ENTITIES}),
            });
        }
        let c = self.conn.as_ref().map_err(|e| anyhow!("database unavailable: {e}"))?;
        Ok(match name {
            "yex_overview" => overview::overview(c)?,
            "yex_calendar" => {
                let day = |k: &str| a.get(k).and_then(Value::as_str);
                calendar::range(c, day("from"), day("to"))?
            }
            "yex_list" => {
                let ent = str_arg(a, "entity")?;
                let mut q: ListQuery = serde_json::from_value(json!({
                    "filter": a.get("filter").filter(|f| !f.is_null()).cloned().unwrap_or(json!({})),
                    "order_by": a.get("order_by"),
                    "offset": a.get("offset"),
                    "search": a.get("search"),
                    "include_deleted": a.get("include_deleted").and_then(Value::as_bool).unwrap_or(false),
                }))
                .context("invalid list arguments")?;
                q.limit = Some(a.get("limit").and_then(Value::as_i64).unwrap_or(50).clamp(1, 500));
                let rows = crud::list(c, ent, &q)?;
                json!({"entity": ent, "count": rows.len(), "offset": q.offset.unwrap_or(0), "rows": rows})
            }
            "yex_get" => crud::get(c, str_arg(a, "entity")?, str_arg(a, "id")?)?,
            "yex_create" => crud::create(c, str_arg(a, "entity")?, obj_arg(a, "data")?)?,
            "yex_update" => crud::update(c, str_arg(a, "entity")?, str_arg(a, "id")?, obj_arg(a, "patch")?)?,
            "yex_delete" => {
                let (ent, id) = (str_arg(a, "entity")?, str_arg(a, "id")?);
                crud::delete(c, ent, id)?;
                json!({"deleted": true, "entity": ent, "id": id})
            }
            "yex_restore" => crud::restore(c, str_arg(a, "entity")?, str_arg(a, "id")?)?,
            "yex_archive" => {
                let mut items = archive::list(c)?;
                if let Some(e) = a.get("entity").and_then(Value::as_str) {
                    entity(e)?;
                    items.retain(|i| i["entity"] == e);
                }
                let total = items.len();
                items.truncate(a.get("limit").and_then(Value::as_i64).unwrap_or(50).clamp(1, 500) as usize);
                json!({"total": total, "keep_days": archive::KEEP_DAYS, "items": items})
            }
            "yex_review_mistake" => hooks::review_mistake(c, str_arg(a, "id")?, str_arg(a, "grade")?)?,
            "yex_review_flashcard" => hooks::review_flashcard(c, str_arg(a, "id")?, str_arg(a, "grade")?)?,
            "yex_bulk_create" => {
                let ent = str_arg(a, "entity")?;
                let items = a.get("items").and_then(Value::as_array).ok_or_else(|| anyhow!("argument 'items' must be an array"))?;
                let mut created = vec![];
                for (i, item) in items.iter().enumerate() {
                    match as_obj(item.clone()).and_then(|d| Ok(crud::create(c, ent, d)?)) {
                        Ok(row) => created.push(row),
                        Err(e) => bail!(
                            "item {i} failed: {e:#}. {} of {} items were created before the error (ids: {}); fix the item and resend only items[{i}..]",
                            created.len(),
                            items.len(),
                            serde_json::to_string(&created.iter().map(|r| &r["id"]).collect::<Vec<_>>())?
                        ),
                    }
                }
                json!({"entity": ent, "created": created.len(), "rows": created})
            }
            "yex_find" => {
                let query = str_arg(a, "query")?;
                let wanted: Vec<&str> = match a.get("entities").and_then(Value::as_array) {
                    Some(arr) => arr.iter().filter_map(Value::as_str).collect(),
                    None => entity_names(),
                };
                let q = ListQuery { search: Some(query.into()), limit: Some(10), ..Default::default() };
                let mut out = Map::new();
                for name in wanted {
                    let e = entity(name)?;
                    let hits: Vec<Value> = crud::list(c, name, &q)?
                        .iter()
                        .map(|r| {
                            let title = std::iter::once(e.title_field)
                                .chain(e.search.iter().copied())
                                .find_map(|f| r[f].as_str().filter(|s| !s.is_empty()))
                                .map(|s| s.chars().take(100).collect::<String>());
                            json!({"id": r["id"], "title": title})
                        })
                        .collect();
                    if !hits.is_empty() {
                        out.insert(name.into(), hits.into());
                    }
                }
                Value::Object(out)
            }
            "yex_settings_get" => match a.get("key").and_then(Value::as_str) {
                Some(k) => json!({"key": k, "value": crud::get_setting(c, k)?}),
                None => Value::Object(crud::all_settings(c)?),
            },
            "yex_settings_set" => {
                let k = str_arg(a, "key")?;
                let v = a.get("value").ok_or_else(|| anyhow!("missing argument 'value'"))?;
                crud::set_setting(c, k, v)?;
                json!({"key": k, "value": v})
            }
            "yex_focus_start" => {
                let mut extra = Map::new();
                for k in ["mode", "task_id", "subject_id"] {
                    if let Some(v) = a.get(k) {
                        if !v.is_null() {
                            extra.insert(k.into(), v.clone());
                        }
                    }
                }
                // Default session type is the stopwatch: a free-running timer the user ends when done.
                if !extra.contains_key("mode") {
                    extra.insert("mode".into(), json!("stopwatch"));
                }
                queue_focus_command(c, "start", extra)?
            }
            "yex_focus_control" => queue_focus_command(c, str_arg(a, "action")?, Map::new())?,
            "yex_focus_set_task" => {
                let mut extra = Map::new();
                extra.insert("task_id".into(), a.get("task_id").cloned().unwrap_or(Value::Null));
                extra.insert("subject_id".into(), a.get("subject_id").cloned().unwrap_or(Value::Null));
                queue_focus_command(c, "set_task", extra)?
            }
            "yex_focus_status" => match crud::get_setting(c, "focus.state")? {
                None => json!({"status": "unknown", "note": "The desktop app hasn't reported its timer state yet — make sure YEX is open, then try again."}),
                Some(mut v) => {
                    let acc = v["accumulated"].as_f64().unwrap_or(0.0);
                    let run_start = v["run_started_at"].as_u64().unwrap_or(0);
                    let elapsed = if v["status"].as_str() == Some("running") && run_start > 0 {
                        acc + now_ms().saturating_sub(run_start) as f64 / 1000.0
                    } else {
                        acc
                    };
                    v["elapsed_sec"] = json!((elapsed * 10.0).round() / 10.0);
                    v
                }
            },
            other => bail!("unknown tool '{other}'"),
        })
    }
}
