export type Id = string;

export interface Row {
  id: Id;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export type SubjectColor = "sky" | "mint" | "butter" | "peach" | "lilac" | "rose" | "sand" | "teal";
export const SUBJECT_COLORS: SubjectColor[] = ["sky", "mint", "butter", "peach", "lilac", "rose", "sand", "teal"];
export type Progress = "not_started" | "in_progress" | "done" | "revised";

export interface Subject extends Row {
  name: string;
  icon: string;
  color: SubjectColor;
  position: number;
  archived: boolean;
}

export interface Chapter extends Row {
  subject_id: Id;
  name: string;
  position: number;
  status: Progress;
}

export interface Lesson extends Row {
  chapter_id: Id;
  subject_id: Id | null;
  name: string;
  position: number;
  status: Progress;
  notes: string | null;
  notes_updated_at: string | null;
}

export type MistakeKind = "concept" | "careless" | "calculation" | "misread" | "memory" | "time" | "other";
export type MistakeStatus = "open" | "reviewing" | "mastered";

export type MistakeFormat = "mcq" | "essay";

export interface Mistake extends Row {
  title: string | null;
  format: MistakeFormat;
  question: string;
  choices: string[];
  correct_choice: number | null;
  my_choice: number | null;
  key_points: string[];
  marks: number | null;
  max_marks: number | null;
  my_answer: string | null;
  correct_answer: string | null;
  explanation: string | null;
  lesson_id: Id | null;
  chapter_id: Id | null;
  subject_id: Id | null;
  exam_id: Id | null;
  source: string | null;
  kind: MistakeKind;
  status: MistakeStatus;
  review_count: number;
  last_reviewed_at: string | null;
  next_review_at: string | null;
  tags: string[];
}

export type Priority = "none" | "low" | "medium" | "high";
export type Repeat = "none" | "daily" | "weekdays" | "weekly";
export type Weekday = "sat" | "sun" | "mon" | "tue" | "wed" | "thu" | "fri";

export interface Task extends Row {
  title: string;
  notes: string | null;
  priority: Priority;
  due_date: string | null;
  /** HH:MM on the due day: puts the task on the calendar grid. */
  due_time?: string | null;
  done: boolean;
  done_at: string | null;
  estimate_min: number | null;
  repeat: Repeat;
  /** With repeat = weekly: the days it lands on. Empty = the due date's own weekday. */
  repeat_days?: Weekday[] | null;
  /** Bump the last number in the title for each repeat (Lecture 53 → 54). */
  increment?: boolean;
  subtasks?: Subtask[] | null;
  subject_id: Id | null;
  lesson_id: Id | null;
  exam_id: Id | null;
  position: number;
}

export interface Subtask {
  id: string;
  title: string;
  done: boolean;
}

export type ExamKind = "quiz" | "trial" | "exam" | "homework" | "other";
export type ExamStatus = "upcoming" | "done" | "missed" | "cancelled";

export interface Exam extends Row {
  title: string;
  kind: ExamKind;
  subject_id: Id | null;
  chapter_id: Id | null;
  scope: string | null;
  date: string;
  time: string | null;
  duration_min?: number | null;
  status: ExamStatus;
  score: number | null;
  max_score: number | null;
  notes: string | null;
  remind: boolean;
}

/** A change to one occurrence of a series. `on` is the day the series itself puts it on. */
export interface EventException {
  on: string;
  skip?: boolean;
  date?: string;
  time?: string | null;
  duration_min?: number;
  title?: string;
}

/** A class, lesson or anything else at a set time. One row is a whole series when it repeats. */
export interface CalendarEvent extends Row {
  title: string;
  kind: "session" | "event";
  subject_id: Id | null;
  lesson_id: Id | null;
  date: string;
  /** Empty = all day. */
  time: string | null;
  duration_min: number;
  location: string | null;
  notes: string | null;
  repeat: Repeat;
  repeat_days: Weekday[] | null;
  repeat_until: string | null;
  increment: boolean;
  exceptions: EventException[] | null;
}

export type TimerMode = "pomodoro" | "countdown" | "stopwatch" | "flow";

export interface FocusSession extends Row {
  started_at: string;
  ended_at: string | null;
  duration_sec: number;
  mode: TimerMode;
  kind: "focus" | "break";
  task_id: Id | null;
  subject_id: Id | null;
  completed: boolean;
  note: string | null;
  /** Time spent on each subtask; whatever is left of duration_sec belongs to none. */
  parts?: PartTime[] | null;
}

export interface PartTime {
  id: string;
  title: string;
  sec: number;
}

export interface Pillar extends Row {
  name: string;
  identity: string | null;
  icon: string;
  color: SubjectColor;
  position: number;
  archived: boolean;
}

export type GoalKind = "milestone" | "metric" | "habit";
export type GoalStatus = "active" | "achieved" | "paused";
export type GoalHorizon = "now" | "this_year" | "three_years" | "someday";

export interface GoalStep {
  id: string;
  title: string;
  done: boolean;
}

export interface Goal extends Row {
  title: string;
  pillar_id: Id | null;
  why: string | null;
  kind: GoalKind;
  status: GoalStatus;
  horizon: GoalHorizon;
  current_value: number;
  target_value: number | null;
  unit: string | null;
  steps: GoalStep[];
  target_date: string | null;
  achieved_at: string | null;
  position: number;
}

export type WinImpact = "win" | "milestone" | "breakthrough";

export interface Win extends Row {
  title: string;
  notes: string | null;
  pillar_id: Id | null;
  goal_id: Id | null;
  date: string;
  impact: WinImpact;
}

export type JournalMood = "great" | "good" | "steady" | "tired" | "rough";

export interface JournalEntry extends Row {
  date: string;
  title: string | null;
  content: string | null;
  mood: JournalMood | null;
  energy: number | null;
  highlight: string | null;
  pinned: boolean;
}

export type FlashcardFormat = "basic" | "cloze" | "mcq" | "tf";
export type FlashcardStatus = "new" | "learning" | "mastered";

export interface Flashcard extends Row {
  format: FlashcardFormat;
  front: string;
  /** Cloze: the blanks are one unordered list. */
  any_order: boolean;
  back: string | null;
  hint: string | null;
  explanation: string | null;
  choices: string[];
  correct_choice: number | null;
  correct_bool: boolean;
  lesson_id: Id | null;
  chapter_id: Id | null;
  subject_id: Id | null;
  status: FlashcardStatus;
  review_count: number;
  last_reviewed_at: string | null;
  next_review_at: string | null;
  tags: string[];
}

export interface EntityMap {
  subject: Subject;
  chapter: Chapter;
  lesson: Lesson;
  mistake: Mistake;
  flashcard: Flashcard;
  task: Task;
  exam: Exam;
  event: CalendarEvent;
  focus_session: FocusSession;
  pillar: Pillar;
  goal: Goal;
  win: Win;
  journal_entry: JournalEntry;
}
export type EntityName = keyof EntityMap;

/** One deletion that can still be undone. Worked out in yex-core/src/archive.rs. */
export interface ArchiveItem {
  entity: EntityName;
  id: Id;
  title: string | null;
  date: string | null;
  subject: string | null;
  color: string | null;
  icon: string | null;
  deleted_at: string;
  expires_at: string;
  days_left: number;
  /** What went with it, counted. */
  contents: Partial<Record<EntityName, number>>;
  /** Parents deleted separately: a restore brings them back too. */
  needs: { entity: EntityName; id: Id; title: string | null }[];
}

export type FilterOp = { eq?: unknown; ne?: unknown; lt?: unknown; lte?: unknown; gt?: unknown; gte?: unknown; in?: unknown[]; like?: string; is_null?: boolean };
export interface ListQuery {
  filter?: Record<string, unknown | FilterOp | null>;
  order_by?: string;
  limit?: number;
  offset?: number;
  include_deleted?: boolean;
  search?: string;
  /** Only these fields (plus id and timestamps). Read such lists through a hook in query.ts whose type says so. */
  fields?: string[];
}

export interface Overview {
  today: string;
  events_today?: { id: Id; title: string; date: string; start?: string; end?: string; subject?: string }[];
  tasks_today: Task[];
  overdue_tasks: Task[];
  upcoming_exams: Exam[];
  mistakes_due_for_review: Mistake[];
  flashcards_due_for_review?: Flashcard[];
  /** True totals (the lists above are capped at 50). */
  mistakes_due_count: number;
  flashcards_due_count: number;
  focus_minutes_today: number;
  focus_minutes_last_7_days: number;
}

export interface AppInfo {
  version: string;
  data_dir: string;
  db_path: string;
  mcp_path: string | null;
  mcp_expected_path: string | null;
}

export type ReviewGrade = "again" | "hard" | "good" | "easy";

export interface SyncStatus {
  enabled: boolean;
  configured: boolean;
  syncing: boolean;
  device_id: string;
  relay_url: string;
  has_token: boolean;
  has_key: boolean;
  last_pull_seq: number;
  last_sync_at: string | null;
  last_error: string | null;
  pending_count: number;
}

export interface SyncPairing {
  qr_svg: string;
  payload_json: string;
  url: string;
  token: string;
  key: string;
}
