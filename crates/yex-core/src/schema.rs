//! Declarative entity registry. Adding a module = adding entities here.
//! Tables and columns are created/extended automatically on startup.
use serde::Serialize;

#[derive(Serialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Text,
    LongText,
    Int,
    Real,
    Bool,
    Date,
    DateTime,
    Json,
    Ref,
}

impl Kind {
    pub fn sql_type(self) -> &'static str {
        match self {
            Kind::Int | Kind::Bool => "INTEGER",
            Kind::Real => "REAL",
            _ => "TEXT",
        }
    }
}

#[derive(Serialize, Clone, Copy, Debug)]
pub struct Field {
    pub name: &'static str,
    pub kind: Kind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub refs: Option<&'static str>,
    #[serde(skip_serializing_if = "<[_]>::is_empty")]
    pub options: &'static [&'static str],
    pub required: bool,
    /// JSON literal used as the SQL default.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default: Option<&'static str>,
    /// Soft-deleting the referenced row also deletes this row.
    #[serde(skip_serializing_if = "is_false")]
    pub cascade: bool,
    pub doc: &'static str,
}

fn is_false(b: &bool) -> bool {
    !*b
}

const fn f(name: &'static str, kind: Kind, doc: &'static str) -> Field {
    Field { name, kind, refs: None, options: &[], required: false, default: None, cascade: false, doc }
}
const fn text(name: &'static str, doc: &'static str) -> Field {
    f(name, Kind::Text, doc)
}
const fn long(name: &'static str, doc: &'static str) -> Field {
    f(name, Kind::LongText, doc)
}
const fn int(name: &'static str, doc: &'static str) -> Field {
    f(name, Kind::Int, doc)
}
const fn real(name: &'static str, doc: &'static str) -> Field {
    f(name, Kind::Real, doc)
}
const fn boolean(name: &'static str, doc: &'static str) -> Field {
    f(name, Kind::Bool, doc)
}
const fn date(name: &'static str, doc: &'static str) -> Field {
    f(name, Kind::Date, doc)
}
const fn datetime(name: &'static str, doc: &'static str) -> Field {
    f(name, Kind::DateTime, doc)
}
const fn json(name: &'static str, doc: &'static str) -> Field {
    f(name, Kind::Json, doc)
}
const fn reference(name: &'static str, entity: &'static str, doc: &'static str) -> Field {
    let mut x = f(name, Kind::Ref, doc);
    x.refs = Some(entity);
    x
}

impl Field {
    const fn req(mut self) -> Self {
        self.required = true;
        self
    }
    const fn opts(mut self, o: &'static [&'static str]) -> Self {
        self.options = o;
        self
    }
    const fn def(mut self, d: &'static str) -> Self {
        self.default = Some(d);
        self
    }
    const fn cascade(mut self) -> Self {
        self.cascade = true;
        self
    }
}

/// Fill `target` from `via` row's `source` column when `target` is not provided.
#[derive(Serialize, Clone, Copy, Debug)]
pub struct Inherit {
    pub target: &'static str,
    pub via: &'static str,
    pub source: &'static str,
}

const fn inh(target: &'static str, via: &'static str, source: &'static str) -> Inherit {
    Inherit { target, via, source }
}

#[derive(Serialize, Debug)]
pub struct Entity {
    pub name: &'static str,
    pub table: &'static str,
    pub module: &'static str,
    pub doc: &'static str,
    pub title_field: &'static str,
    pub default_order: &'static str,
    pub search: &'static [&'static str],
    pub fields: &'static [Field],
    #[serde(skip_serializing_if = "<[_]>::is_empty")]
    pub inherit: &'static [Inherit],
}

impl Entity {
    pub fn field(&self, name: &str) -> Option<&Field> {
        self.fields.iter().find(|f| f.name == name)
    }
}

pub const SUBJECT_COLORS: &[&str] = &["sky", "mint", "butter", "peach", "lilac", "rose", "sand", "teal"];
pub const SUBJECT_ICONS: &[&str] = &[
    "function", "pi", "sigma", "calculator", "ruler", "compass", "triangle", "atom", "magnet", "flash", "microscope", "flask",
    "test-tube", "dna", "leaf", "book", "book-open", "notebook", "quill", "pen", "language", "translate", "arabic", "quran",
    "globe", "landmark", "pyramid", "code", "laptop", "palette", "music", "dumbbell", "brain", "idea", "target", "star",
    "fire", "coins", "stethoscope", "graduation", "mic", "award", "crown", "heart",
    // Phosphor set
    "ph-math", "ph-function", "ph-pi", "ph-sigma", "ph-calculator", "ph-ruler", "ph-compass-tool", "ph-triangle",
    "ph-chart", "ph-atom", "ph-magnet", "ph-lightning", "ph-wave", "ph-planet", "ph-microscope", "ph-flask",
    "ph-test-tube", "ph-dna", "ph-leaf", "ph-plant", "ph-book", "ph-book-open", "ph-books", "ph-notebook",
    "ph-feather", "ph-pen-nib", "ph-translate", "ph-text-aa", "ph-chat", "ph-globe", "ph-bank", "ph-scroll",
    "ph-hourglass", "ph-code", "ph-laptop", "ph-palette", "ph-music", "ph-barbell", "ph-brain", "ph-lightbulb",
    "ph-target", "ph-star", "ph-fire", "ph-coins", "ph-heartbeat", "ph-graduation", "ph-microphone", "ph-trophy",
    "ph-crown", "ph-heart",
];
pub const PROGRESS: &[&str] = &["not_started", "in_progress", "done", "revised"];

pub static ENTITIES: &[Entity] = &[
    Entity {
        name: "subject",
        table: "subjects",
        module: "study",
        doc: "A school subject (e.g. Math, Physics). Top of the study hierarchy: subject > chapter > lesson.",
        title_field: "name",
        default_order: "position, created_at",
        search: &["name"],
        fields: &[
            text("name", "Display name").req(),
            text("icon", "Icon key").opts(SUBJECT_ICONS).def("\"book\""),
            text("color", "Pastel color key").opts(SUBJECT_COLORS).def("\"sky\""),
            real("position", "Sort order (ascending)").def("0"),
            boolean("archived", "Hidden from the sidebar").def("false"),
        ],
        inherit: &[],
    },
    Entity {
        name: "chapter",
        table: "chapters",
        module: "study",
        doc: "A chapter / unit inside a subject.",
        title_field: "name",
        default_order: "position, created_at",
        search: &["name"],
        fields: &[
            reference("subject_id", "subject", "Owning subject").req().cascade(),
            text("name", "Chapter name").req(),
            real("position", "Sort order within the subject").def("0"),
            text("status", "Study progress").opts(PROGRESS).def("\"not_started\""),
        ],
        inherit: &[],
    },
    Entity {
        name: "lesson",
        table: "lessons",
        module: "study",
        doc: "A lesson inside a chapter. Each lesson has a Notes page (markdown) and a list of mistakes (wrong-answered questions).",
        title_field: "name",
        default_order: "position, created_at",
        search: &["name", "notes"],
        fields: &[
            reference("chapter_id", "chapter", "Owning chapter").req().cascade(),
            reference("subject_id", "subject", "Owning subject (derived from chapter if omitted)"),
            text("name", "Lesson name").req(),
            real("position", "Sort order within the chapter").def("0"),
            text("status", "Study progress").opts(PROGRESS).def("\"not_started\""),
            long("notes", "Lesson notes as rich Markdown (supports callout blocks — a `> [!tint] Optional title` line then `> `-prefixed body lines, tint sky|mint|butter|peach|lilac|rose|sand|teal; never use `[!...]` inline —, toggles `<details open><summary>...</summary>...</details>`, highlights `==text==` or `<mark data-tint=\"...|#rrggbb\">`, text colors `<span data-color=\"...|#rrggbb\">`, `<u>underline</u>`, `<sub>sub</sub>`, `<sup>sup</sup>`, inline/display math `$...$` / `$$...$$`, chemistry equations `\\ce{...}`, checklists `- [ ]`, and tables)"),
            datetime("notes_updated_at", "Last time the notes were edited"),
        ],
        inherit: &[inh("subject_id", "chapter_id", "subject_id")],
    },
    Entity {
        name: "mistake",
        table: "mistakes",
        module: "study",
        doc: "A wrong-answered question to learn from, usually attached to a lesson. Supports spaced review (use the review action).",
        title_field: "title",
        default_order: "-created_at",
        search: &["title", "question", "correct_answer", "explanation", "source"],
        fields: &[
            text("title", "Short label for the question"),
            text("format", "Question format: mcq = multiple choice, essay = written/long answer").opts(&["mcq", "essay"]).def("\"mcq\""),
            long("question", "The question (Markdown, may contain images)").req(),
            json("choices", "MCQ: option texts in order (A, B, C, D…). Use empty strings when the options are only in the question image").def("[]"),
            int("correct_choice", "MCQ: 0-based index of the correct option"),
            int("my_choice", "MCQ: 0-based index of the option I picked"),
            long("my_answer", "Essay: what I wrote. MCQ: why I picked my option (optional)"),
            long("correct_answer", "Essay: the model answer. MCQ: optional note on the correct option"),
            json("key_points", "Essay: points a full-mark answer must include (array of strings)").def("[]"),
            real("marks", "Marks I got"),
            real("max_marks", "Maximum marks for the question"),
            long("explanation", "Why / the key idea to remember (Markdown)"),
            reference("lesson_id", "lesson", "Lesson this question belongs to").cascade(),
            reference("chapter_id", "chapter", "Chapter (derived from lesson if omitted)"),
            reference("subject_id", "subject", "Subject (derived from lesson/chapter if omitted)"),
            reference("exam_id", "exam", "Quiz / trial where the mistake happened"),
            text("source", "Where the question came from (book, teacher, trial...)"),
            text("kind", "Type of mistake")
                .opts(&["concept", "careless", "calculation", "misread", "memory", "time", "other"])
                .def("\"concept\""),
            text("status", "Learning state").opts(&["open", "reviewing", "mastered"]).def("\"open\""),
            int("review_count", "How many times it was reviewed").def("0"),
            datetime("last_reviewed_at", "Last review time"),
            date("next_review_at", "Next spaced-review date (YYYY-MM-DD)"),
            json("tags", "Array of tag strings").def("[]"),
        ],
        inherit: &[
            inh("chapter_id", "lesson_id", "chapter_id"),
            inh("subject_id", "lesson_id", "subject_id"),
            inh("subject_id", "chapter_id", "subject_id"),
        ],
    },
    Entity {
        name: "flashcard",
        table: "flashcards",
        module: "study",
        doc: "A memorization flashcard with spaced repetition. Supports basic (front/back), cloze (fill-in-the-blank using {{...}}), mcq (multiple choice), and tf (true/false). Optionally linked to a lesson/chapter/subject.",
        title_field: "front",
        default_order: "-created_at",
        search: &["front", "back", "hint", "explanation"],
        fields: &[
            text("format", "Card format: basic = front/back, cloze = fill-in-the-blank using {{...}}, mcq = multiple choice, tf = true/false")
                .opts(&["basic", "cloze", "mcq", "tf"])
                .def("\"basic\""),
            long("front", "Prompt / front of card (Markdown, math in $...$; for cloze wrap blanks in {{...}}, e.g. $x = $ {{$\\frac{1}{2}$}})").req(),
            boolean("any_order", "Cloze with 2+ blanks: true = the blanks are one unordered list, so each answer counts in whichever blank it is typed (each once). Keep false when a blank's place matters: steps in order, or words around the blank that point to one answer").def("false"),
            long("back", "Answer / back of card (Markdown, used by basic; optional note for other formats)"),
            text("hint", "Optional short hint shown before revealing (one line; math in $...$)"),
            long("explanation", "Why / extra context shown after answering (Markdown)"),
            json("choices", "MCQ: option texts in order (A, B, C, D…; one line each, math in $...$)").def("[]"),
            int("correct_choice", "MCQ: 0-based index of the correct option"),
            boolean("correct_bool", "True/False: whether the statement is true").def("true"),
            reference("lesson_id", "lesson", "Optional lesson this card belongs to").cascade(),
            reference("chapter_id", "chapter", "Chapter (derived from lesson if omitted)"),
            reference("subject_id", "subject", "Subject (derived from lesson/chapter if omitted)"),
            text("status", "Learning state").opts(&["new", "learning", "mastered"]).def("\"new\""),
            int("review_count", "How many times reviewed").def("0"),
            datetime("last_reviewed_at", "Last review time"),
            date("next_review_at", "Next spaced-review date (YYYY-MM-DD)"),
            json("tags", "Array of tag strings").def("[]"),
        ],
        inherit: &[
            inh("chapter_id", "lesson_id", "chapter_id"),
            inh("subject_id", "lesson_id", "subject_id"),
            inh("subject_id", "chapter_id", "subject_id"),
        ],
    },
    Entity {
        name: "task",
        table: "tasks",
        module: "tasks",
        doc: "A to-do. Tasks with due_date = today appear on the dashboard. Completing a repeating task creates the next occurrence.",
        title_field: "title",
        default_order: "done, position, created_at",
        search: &["title", "notes"],
        fields: &[
            text("title", "What to do").req(),
            long("notes", "Details (Markdown)"),
            text("priority", "Priority").opts(&["none", "low", "medium", "high"]).def("\"none\""),
            date("due_date", "Day the task is planned for (YYYY-MM-DD)"),
            text("due_time", "Optional start time on that day, HH:MM (24h). Puts the task on the calendar grid, estimate_min long; empty = any time that day"),
            boolean("done", "Completed").def("false"),
            datetime("done_at", "Completion time (set automatically)"),
            int("estimate_min", "Estimated minutes"),
            text("repeat", "Recurrence. weekdays = every day except Friday; for chosen days use weekly + repeat_days").opts(&["none", "daily", "weekdays", "weekly"]).def("\"none\""),
            json("repeat_days", "With repeat = weekly: days it repeats on, any of \"sat\",\"sun\",\"mon\",\"tue\",\"wed\",\"thu\",\"fri\" (e.g. [\"sat\",\"tue\"]). Empty = same weekday as due_date").def("[]"),
            boolean("increment", "Repeating tasks: bump the last number in the title for each new occurrence (Lecture 53 → Lecture 54)").def("false"),
            json("subtasks", "Parts of the task, e.g. explanation video, classwork, homework: array of {id, title, done}; plain strings also work, ids are filled in. The next repeat starts with the same parts unticked").def("[]"),
            reference("subject_id", "subject", "Related subject"),
            reference("lesson_id", "lesson", "Related lesson"),
            reference("exam_id", "exam", "Related quiz / trial"),
            real("position", "Manual sort order").def("0"),
        ],
        inherit: &[inh("subject_id", "lesson_id", "subject_id")],
    },
    Entity {
        name: "exam",
        table: "exams",
        module: "exams",
        doc: "A dated assessment: quiz, trial (mock exam), exam or homework. Holds the score once done.",
        title_field: "title",
        default_order: "date, time",
        search: &["title", "scope", "notes"],
        fields: &[
            text("title", "Name, e.g. 'Physics trial 3'").req(),
            text("kind", "Type").opts(&["quiz", "trial", "exam", "homework", "other"]).def("\"quiz\""),
            reference("subject_id", "subject", "Subject"),
            reference("chapter_id", "chapter", "Main chapter covered"),
            text("scope", "What's included (free text)"),
            date("date", "Date (YYYY-MM-DD)").req(),
            text("time", "Time of day HH:MM (24h)"),
            int("duration_min", "Length in minutes (empty = 60 for a quiz, 120 for the rest)"),
            text("status", "State").opts(&["upcoming", "done", "missed", "cancelled"]).def("\"upcoming\""),
            real("score", "Obtained score"),
            real("max_score", "Maximum score"),
            long("notes", "Notes / reflection (Markdown)"),
            boolean("remind", "Send reminders").def("true"),
        ],
        inherit: &[inh("subject_id", "chapter_id", "subject_id")],
    },
    Entity {
        name: "event",
        table: "events",
        module: "calendar",
        doc: "Something that happens at a set time: a session (class, private lesson, lecture) or any other event. One row is a whole series when it repeats. Tasks and exams appear on the calendar by themselves, never copy them here. To read a day or week with everything on it, use the calendar range, not this list.",
        title_field: "title",
        default_order: "date, time",
        search: &["title", "location", "notes"],
        fields: &[
            text("title", "Name, e.g. 'Physics session' or 'Lecture 12'").req(),
            text("kind", "session = class, lesson or lecture; event = anything else").opts(&["session", "event"]).def("\"session\""),
            reference("subject_id", "subject", "Subject (derived from lesson if omitted)"),
            reference("lesson_id", "lesson", "Lesson it covers"),
            date("date", "Day it happens, or the first day of a series (YYYY-MM-DD)").req(),
            text("time", "Start time HH:MM (24h); empty = all day"),
            int("duration_min", "Length in minutes").def("60"),
            text("location", "Where: centre, teacher, room or link"),
            long("notes", "Notes (Markdown)"),
            text("repeat", "Recurrence. weekdays = every day except Friday; for chosen days use weekly + repeat_days").opts(&["none", "daily", "weekdays", "weekly"]).def("\"none\""),
            json("repeat_days", "With repeat = weekly: any of \"sat\",\"sun\",\"mon\",\"tue\",\"wed\",\"thu\",\"fri\". Empty = same weekday as date").def("[]"),
            date("repeat_until", "Last day of the series; empty = no end"),
            boolean("increment", "Series: count up the last number in the title each time (Lecture 12 → Lecture 13)").def("false"),
            json("exceptions", "Changes to single occurrences of a series: array of {on: original date, skip: true} to cancel one, or {on, date, time, duration_min, title} to change one (give only what differs)").def("[]"),
        ],
        inherit: &[inh("subject_id", "lesson_id", "subject_id")],
    },
    Entity {
        name: "focus_session",
        table: "focus_sessions",
        module: "focus",
        doc: "A logged focus (or break) session from the timer. duration_sec is the actual focused time.",
        title_field: "note",
        default_order: "-started_at",
        search: &["note"],
        fields: &[
            datetime("started_at", "Start time (RFC3339)").req(),
            datetime("ended_at", "End time (RFC3339)"),
            int("duration_sec", "Actual duration in seconds").req(),
            text("mode", "Timer mode").opts(&["pomodoro", "countdown", "stopwatch", "flow"]).def("\"pomodoro\""),
            text("kind", "Session type").opts(&["focus", "break"]).def("\"focus\""),
            reference("task_id", "task", "Task worked on"),
            reference("subject_id", "subject", "Subject (derived from task if omitted)"),
            boolean("completed", "Ran to completion").def("true"),
            text("note", "Optional note"),
            json("parts", "Time spent on each subtask of the task: array of {id, title, sec}, where id is the subtask's id. What is left of duration_sec belongs to no part").def("[]"),
        ],
        inherit: &[inh("subject_id", "task_id", "subject_id")],
    },
    Entity {
        name: "pillar",
        table: "pillars",
        module: "vision",
        doc: "A life pillar / identity area in the Vision module (e.g. Articulate & Well-Spoken, Physique, Financial Independence).",
        title_field: "name",
        default_order: "position, created_at",
        search: &["name", "identity"],
        fields: &[
            text("name", "Pillar name").req(),
            text("identity", "First-person identity statement — who I am becoming in this area"),
            text("icon", "Icon key").opts(SUBJECT_ICONS).def("\"compass\""),
            text("color", "Color key").opts(SUBJECT_COLORS).def("\"sky\""),
            real("position", "Sort order (ascending)").def("0"),
            boolean("archived", "Hidden from active view").def("false"),
        ],
        inherit: &[],
    },
    Entity {
        name: "goal",
        table: "goals",
        module: "vision",
        doc: "A life goal, measurable target, or ongoing identity habit inside a life pillar.",
        title_field: "title",
        default_order: "status, position, created_at",
        search: &["title", "why"],
        fields: &[
            text("title", "Goal title").req(),
            reference("pillar_id", "pillar", "Life pillar this goal belongs to").cascade(),
            long("why", "Why this matters / notes (Markdown)"),
            text("kind", "Goal type: milestone = steps/outcome, metric = numeric target, habit = ongoing standard")
                .opts(&["milestone", "metric", "habit"])
                .def("\"milestone\""),
            text("status", "State").opts(&["active", "achieved", "paused"]).def("\"active\""),
            text("horizon", "Time horizon")
                .opts(&["now", "this_year", "three_years", "someday"])
                .def("\"this_year\""),
            real("current_value", "Current numeric progress (metric value or habit check-ins)").def("0"),
            real("target_value", "Target numeric value (for metric goals)"),
            text("unit", "Unit label for metric goals (e.g. kg, books, USD, EGP, sessions)"),
            json("steps", "Array of {id, title, done} sub-milestones").def("[]"),
            date("target_date", "Optional target date (YYYY-MM-DD)"),
            datetime("achieved_at", "Timestamp when achieved (set automatically)"),
            real("position", "Manual sort order").def("0"),
        ],
        inherit: &[],
    },
    Entity {
        name: "win",
        table: "wins",
        module: "vision",
        doc: "An accomplishment, milestone, or breakthrough on the personal Wins / Trophy Wall.",
        title_field: "title",
        default_order: "-date, -created_at",
        search: &["title", "notes"],
        fields: &[
            text("title", "What was accomplished").req(),
            long("notes", "Story, reflection, or attached screenshot (Markdown)"),
            reference("pillar_id", "pillar", "Related life pillar"),
            reference("goal_id", "goal", "Goal this accomplishment came from"),
            date("date", "Date of accomplishment (YYYY-MM-DD, defaults to today)").req(),
            text("impact", "Scale of accomplishment")
                .opts(&["win", "milestone", "breakthrough"])
                .def("\"win\""),
        ],
        inherit: &[inh("pillar_id", "goal_id", "pillar_id")],
    },
    Entity {
        name: "journal_entry",
        table: "journal_entries",
        module: "journal",
        doc: "A daily journal / diary page (one per calendar date YYYY-MM-DD). Holds personal reflection alongside the day's automatic activity footprint.",
        title_field: "title",
        default_order: "-date",
        search: &["title", "content", "highlight"],
        fields: &[
            date("date", "Calendar day (YYYY-MM-DD, unique per live entry)").req(),
            text("title", "Optional headline / chapter title for the day"),
            long("content", "Free-form journal entry (Markdown, may include images)"),
            text("mood", "How the day felt").opts(&["great", "good", "steady", "tired", "rough"]),
            int("energy", "Energy / focus level from 1 to 5"),
            text("highlight", "Optional one-line highlight of the day"),
            boolean("pinned", "Starred / bookmarked day").def("false"),
        ],
        inherit: &[],
    },
];

pub fn entity(name: &str) -> crate::Result<&'static Entity> {
    ENTITIES.iter().find(|e| e.name == name).ok_or_else(|| {
        crate::Error::Invalid(format!(
            "unknown entity '{name}'. Known entities: {}",
            ENTITIES.iter().map(|e| e.name).collect::<Vec<_>>().join(", ")
        ))
    })
}

