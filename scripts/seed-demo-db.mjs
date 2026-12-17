#!/usr/bin/env node
// Seeds a fresh real YEX SQLite database with safe fictional demo data through yex-mcp.
// Usage: node scripts/seed-demo-db.mjs --db /path/to/demo.db [--mcp /path/to/yex-mcp] [--force]
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import readline from "node:readline";

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const db = opt("db");
const force = args.includes("--force");
const defaultMcp = process.platform === "win32" ? "target/debug/yex-mcp.exe" : "target/debug/yex-mcp";
const mcp = opt("mcp") ?? defaultMcp;

if (!db || args.includes("--help")) {
  console.log("Usage: node scripts/seed-demo-db.mjs --db /path/to/demo.db [--mcp /path/to/yex-mcp] [--force]");
  process.exit(args.includes("--help") ? 0 : 2);
}
if (!existsSync(mcp)) {
  console.error(`yex-mcp not found at ${mcp}. Build it with: cargo build -p yex-mcp`);
  process.exit(1);
}

const child = spawn(mcp, ["--db", db], { stdio: ["pipe", "pipe", "inherit"] });
const rl = readline.createInterface({ input: child.stdout });
let nextId = 1;
const pending = new Map();

rl.on("line", (line) => {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  const p = pending.get(msg.id);
  if (!p) return;
  pending.delete(msg.id);
  msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result);
});

child.on("exit", (code) => {
  for (const p of pending.values()) p.reject(new Error(`yex-mcp exited with code ${code}`));
  pending.clear();
});

function rpc(method, params) {
  const id = nextId++;
  const promise = new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
  return promise;
}

async function tool(name, args = {}) {
  const result = await rpc("tools/call", { name, arguments: args });
  if (result?.isError) throw new Error(result.content?.map((c) => c.text).join("\n") || `${name} failed`);
  if (result?.structuredContent) return result.structuredContent;
  const text = result?.content?.find((c) => c.type === "text")?.text;
  return text ? JSON.parse(text) : result;
}

const pad = (n) => String(n).padStart(2, "0");
function dateOffset(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function isoOffset(days, hour, minute = 0) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

async function create(entity, data) {
  return tool("yex_create", { entity, data });
}
async function bulk(entity, items) {
  if (!items.length) return { rows: [] };
  return tool("yex_bulk_create", { entity, items });
}
async function listRows(entity, limit = 500) {
  return (await tool("yex_list", { entity, limit })).rows;
}

async function main() {
  await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "yex-demo-seeder", version: "1.0" } });

  const nonSubjectEntities = ["chapter", "lesson", "mistake", "task", "exam", "focus_session", "pillar", "goal", "win", "journal_entry"];
  if (!force) {
    for (const entity of nonSubjectEntities) {
      const rows = await listRows(entity, 1);
      if (rows.length) {
        throw new Error(`${entity} already has data. Use a fresh database, or pass --force if adding demo rows is intentional.`);
      }
    }
  }

  const existingSubjects = await listRows("subject");
  const subjectNames = [
    ["Math", "function", "sky"],
    ["Physics", "atom", "lilac"],
    ["Chemistry", "flask", "mint"],
    ["Arabic", "arabic", "butter"],
    ["English", "language", "peach"],
  ];
  const subjects = {};
  for (const [name, icon, color] of subjectNames) {
    const existing = existingSubjects.find((s) => s.name === name);
    subjects[name] = existing ?? (await create("subject", { name, icon, color, position: Object.keys(subjects).length }));
  }

  const chapters = {};
  for (const [key, subject, name, position] of [
    ["calculus", "Math", "Calculus", 0],
    ["algebra", "Math", "Algebra", 1],
    ["electricity", "Physics", "Electric current", 0],
    ["mechanics", "Physics", "Mechanics", 1],
    ["transition", "Chemistry", "Transition elements", 0],
    ["grammar", "Arabic", "النحو", 0],
    ["literature", "English", "Novel & conditionals", 0],
  ]) {
    chapters[key] = await create("chapter", { subject_id: subjects[subject].id, name, position, status: "in_progress" });
  }

  const lessons = {};
  const lessonRows = [
    ["limits", "calculus", "Limits", 0, "in_progress", "# Limits\n\nThe limit describes what **f(x)** approaches as x gets close to a value — not what f(a) is.\n\n## Key results\n\n- lim (sin x / x) = 1 as x → 0\n- lim (xⁿ − aⁿ)/(x − a) = n·aⁿ⁻¹ as x → a\n- Direct substitution first; if you get 0/0, factorise or use the identities above.\n\n## Watch out\n\n> If substitution gives k/0 (k ≠ 0), the limit does not exist."],
    ["derivatives", "calculus", "Derivatives", 1, "not_started", "# Derivatives\n\nThe derivative measures instantaneous rate of change."],
    ["kirchhoff", "electricity", "Kirchhoff's laws", 0, "in_progress", "# Kirchhoff's laws\n\n- Junction rule: current in = current out.\n- Loop rule: the sum of voltage changes around a closed loop is zero.\n\n> Assign signs before substituting numbers."],
    ["iron", "transition", "Iron & its oxides", 0, "in_progress", "# Iron & its oxides\n\nCompare FeO, Fe₂O₃, and Fe₃O₄ by colour, oxidation state, and preparation."],
    ["hal", "grammar", "الحال", 0, "not_started", "# الحال\n\nالحال: اسم نكرة منصوب يبيّن هيئة صاحبه وقت وقوع الفعل.\n\n## أنواع الحال\n\n- مفردة: جاء الطالبُ مسرورًا.\n- جملة: جاء الطالبُ وهو يبتسم.\n- شبه جملة: رأيتُ الهلالَ بين السحاب.\n\n> ملاحظة: صاحب الحال يكون معرفة غالبًا."],
    ["conditionals", "literature", "Conditionals", 0, "in_progress", "# Conditionals\n\n- Zero: facts and routines.\n- First: real future possibility.\n- Second: unreal present/future.\n- Third: unreal past."],
  ];
  for (const [key, chapter, name, position, status, notes] of lessonRows) {
    lessons[key] = await create("lesson", { chapter_id: chapters[chapter].id, name, position, status, notes });
  }

  const exams = {};
  const examRows = [
    ["chemQuiz", { title: "Chemistry quiz 3", kind: "quiz", subject_id: subjects.Chemistry.id, chapter_id: chapters.transition.id, scope: "Transition elements — iron & its oxides", date: dateOffset(1), time: "17:30" }],
    ["physicsTrial", { title: "Physics trial 3", kind: "trial", subject_id: subjects.Physics.id, chapter_id: chapters.electricity.id, scope: "Electric current + electromagnetism", date: dateOffset(3), time: "09:00" }],
    ["arabicQuiz", { title: "Arabic quiz 2", kind: "quiz", subject_id: subjects.Arabic.id, chapter_id: chapters.grammar.id, scope: "الحال وشبه الجملة", date: dateOffset(6), time: "12:00" }],
    ["mathTrial", { title: "Math trial 3", kind: "trial", subject_id: subjects.Math.id, chapter_id: chapters.calculus.id, scope: "Calculus: limits & derivatives", date: dateOffset(9), time: "10:00" }],
    ["mathPast", { title: "Math trial 2", kind: "trial", subject_id: subjects.Math.id, chapter_id: chapters.calculus.id, scope: "Limits", date: dateOffset(-3), time: "10:00", score: 53, max_score: 60 }],
    ["englishPast", { title: "English trial 1", kind: "trial", subject_id: subjects.English.id, chapter_id: chapters.literature.id, scope: "Conditionals", date: dateOffset(-5), time: "12:00", score: 47, max_score: 50 }],
  ];
  for (const [key, data] of examRows) exams[key] = await create("exam", data);

  await bulk("task", [
    { title: "Finish binomial homework", priority: "high", due_date: dateOffset(-1), estimate_min: 30, subject_id: subjects.Math.id, position: 0 },
    { title: "Review Kirchhoff's mistakes", priority: "high", due_date: dateOffset(0), estimate_min: 30, subject_id: subjects.Physics.id, lesson_id: lessons.kirchhoff.id, position: 1 },
    { title: "Memorise iron oxide colours", priority: "medium", due_date: dateOffset(0), estimate_min: 20, subject_id: subjects.Chemistry.id, exam_id: exams.chemQuiz.id, position: 2 },
    { title: "Read novel chapter 4", priority: "low", due_date: dateOffset(0), estimate_min: 25, subject_id: subjects.English.id, position: 3 },
    { title: "Prepare for chemistry quiz", priority: "high", due_date: dateOffset(0), estimate_min: 45, subject_id: subjects.Chemistry.id, exam_id: exams.chemQuiz.id, position: 4 },
    { title: "Daily vocabulary (10 words)", priority: "none", due_date: dateOffset(0), estimate_min: 10, repeat: "daily", subject_id: subjects.English.id, position: 5 },
    { title: "Solve 20 limits questions", priority: "medium", due_date: dateOffset(0), estimate_min: 50, done: true, done_at: isoOffset(0, 11), subject_id: subjects.Math.id, lesson_id: lessons.limits.id, position: 6 },
  ]);

  await bulk("mistake", [
    { title: "Third conditional", format: "mcq", question: "If I ___ (study) harder, I would have passed.", choices: ["None of these", "had studied", "studied", "Infinity"], correct_choice: 1, my_choice: 2, explanation: "Third conditional uses if + past perfect, would have + past participle.", lesson_id: lessons.conditionals.id, kind: "concept", next_review_at: dateOffset(0), tags: ["grammar"] },
    { title: "Kirchhoff loop signs", format: "essay", question: "Explain how signs are assigned when applying Kirchhoff's loop rule.", my_answer: "Voltage is positive whenever the loop crosses a battery.", correct_answer: "Choose a loop direction first. Crossing a source from − to + is a rise; crossing a resistor with the current is a drop. Keep signs consistent before substituting values.", key_points: ["Choose loop direction", "Source sign depends on polarity", "Resistor sign depends on current direction", "Consistency before substitution"], marks: 2, max_marks: 5, lesson_id: lessons.kirchhoff.id, kind: "concept", next_review_at: dateOffset(0) },
    { title: "Limit of sin x/x", format: "mcq", question: "lim x→0 sin(x)/x equals:", choices: ["0", "1", "∞", "does not exist"], correct_choice: 1, my_choice: 0, explanation: "This is a standard limit used before algebraic manipulation.", lesson_id: lessons.limits.id, kind: "memory", next_review_at: dateOffset(-1) },
    { title: "Iron oxide colours", format: "essay", question: "Compare the colours of FeO, Fe₂O₃, and Fe₃O₄.", my_answer: "They are all black.", correct_answer: "FeO is black, Fe₂O₃ is reddish-brown, and Fe₃O₄ is black.", key_points: ["FeO black", "Fe₂O₃ reddish-brown", "Fe₃O₄ black"], marks: 1, max_marks: 3, lesson_id: lessons.iron.id, kind: "memory", next_review_at: dateOffset(0) },
    { title: "الحال المفردة", format: "mcq", question: "جاء الطالبُ مسرورًا. ما إعراب «مسرورًا»؟", choices: ["حال منصوبة", "نعت مرفوع", "مفعول به", "تمييز"], correct_choice: 0, my_choice: 1, explanation: "مسرورًا اسم نكرة منصوب يبين هيئة صاحبه وقت وقوع الفعل.", lesson_id: lessons.hal.id, kind: "concept", next_review_at: dateOffset(0) },
  ]);

  const sessionSubjects = [subjects.Math.id, subjects.Physics.id, subjects.Arabic.id, subjects.English.id, subjects.Chemistry.id];
  const sessions = [];
  for (let day = -29; day <= 0; day++) {
    if ((day + 29) % 7 === 5) continue;
    const count = (day + 31) % 4 === 0 ? 2 : 1;
    for (let j = 0; j < count; j++) {
      const duration = (25 + ((day * 17 + j * 11 + 60) % 35)) * 60;
      const start = isoOffset(day, j ? 17 : 9 + ((day + 40) % 4), (day * 7 + j * 13 + 60) % 50);
      sessions.push({
        started_at: start,
        ended_at: new Date(new Date(start).getTime() + duration * 1000).toISOString(),
        duration_sec: duration,
        mode: j ? "stopwatch" : "pomodoro",
        kind: "focus",
        subject_id: sessionSubjects[Math.abs(day + j) % sessionSubjects.length],
        completed: true,
      });
    }
  }
  await bulk("focus_session", sessions);

  await tool("yex_settings_set", { key: "profile.name", value: "Student" });
  await tool("yex_settings_set", {
    key: "vision.manifesto",
    value: "Build a calm, disciplined, creative life — **curious in mind, strong in body, and consistent in craft**.\n\n- **Protect deep focus**: make space for hard work without noise or friction.\n- **Keep small promises**: steady daily discipline compounds faster than bursts of motivation.\n- **Create more than you consume**: learn fundamentals, make things, and share what you build.",
  });

  const pillars = {};
  for (const [key, data] of [
    ["learning", { name: "Learning & Curiosity", identity: "A sharper mind built through reading, writing, and deliberate practice.", icon: "book-open", color: "sky", position: 0 }],
    ["health", { name: "Health & Energy", identity: "A strong, energetic body that supports long focus and a calm mood.", icon: "dumbbell", color: "mint", position: 1 }],
    ["craft", { name: "Craft & Creativity", identity: "Make useful things, finish them, and keep raising the quality bar.", icon: "palette", color: "butter", position: 2 }],
    ["scholar", { name: "Scholar & Mind", identity: "Deep first-principles thinking and excellent exam preparation.", icon: "graduation", color: "lilac", position: 3 }],
  ]) pillars[key] = await create("pillar", data);

  const goals = {};
  for (const [key, data] of [
    ["essays", { title: "Write 20 short reflective essays", pillar_id: pillars.learning.id, kind: "metric", horizon: "this_year", current_value: 7, target_value: 20, unit: "essays", position: 0 }],
    ["books", { title: "Read 12 great non-fiction & literature books", pillar_id: pillars.learning.id, kind: "metric", horizon: "this_year", current_value: 5, target_value: 12, unit: "books", position: 1 }],
    ["pullups", { title: "Reach 12 clean pull-ups", pillar_id: pillars.health.id, kind: "metric", horizon: "this_year", current_value: 8, target_value: 12, unit: "pull-ups", position: 0 }],
    ["training", { title: "Train 4× every week without missing twice", pillar_id: pillars.health.id, kind: "habit", horizon: "now", current_value: 18, unit: "sessions", position: 1 }],
    ["emergency", { title: "Build a six-month emergency fund", pillar_id: pillars.craft.id, kind: "metric", horizon: "three_years", current_value: 35, target_value: 100, unit: "%", position: 0 }],
    ["software", { title: "Ship a polished personal software project", pillar_id: pillars.craft.id, kind: "milestone", horizon: "this_year", steps: [
      { id: "s1", title: "Design the core workflow", done: true },
      { id: "s2", title: "Build a reliable desktop app", done: true },
      { id: "s3", title: "Add mobile companion sync", done: false },
      { id: "s4", title: "Prepare the public release", done: false },
    ], position: 1 }],
    ["syllabus", { title: "Master the full syllabus before finals", pillar_id: pillars.scholar.id, kind: "milestone", horizon: "now", steps: [
      { id: "m1", title: "Log & master every wrong trial question", done: true },
      { id: "m2", title: "Finish full syllabus first pass before March", done: false },
      { id: "m3", title: "Complete 15 full timed past papers per subject", done: false },
    ], position: 0 }],
  ]) goals[key] = await create("goal", data);

  await bulk("win", [
    { title: "Finished first full timed past paper", notes: "Proof that the review system and timed practice are starting to compound.", pillar_id: pillars.scholar.id, goal_id: goals.syllabus.id, date: dateOffset(-45), impact: "breakthrough" },
    { title: "Shipped a working personal software prototype", notes: "Turned a vague idea into a real tool used every day.", pillar_id: pillars.craft.id, goal_id: goals.software.id, date: dateOffset(-1), impact: "milestone" },
    { title: "88% on Math trial 2 after reviewing every limits mistake", pillar_id: pillars.scholar.id, date: dateOffset(-3), impact: "win" },
    { title: "Hit 8 strict dead-hang pull-ups", pillar_id: pillars.health.id, goal_id: goals.pullups.id, date: dateOffset(-10), impact: "win" },
  ]);

  await bulk("journal_entry", [
    { date: dateOffset(0), title: "Locked in before tomorrow's Chemistry quiz", mood: "good", energy: 4, highlight: "Finished two clean Pomodoro blocks before noon and ironed out Kirchhoff loop signs.", content: "Started the morning with two uninterrupted 25-minute blocks on **Limits** and **Physics**. Having mistakes and daily tasks in one quiet place makes it much easier to start without friction.\n\n> Small daily discipline compounds faster than bursts of motivation.\n\nTonight's plan is light: review the iron oxide colours one more time, pack early, and get eight hours of sleep before tomorrow's quiz." },
    { date: dateOffset(-1), title: "Shipping my own tools", mood: "great", energy: 5, highlight: "The first working prototype finally felt real.", content: "A small useful tool beat a perfect imaginary one. Momentum matters." },
    { date: dateOffset(-3), title: "Math trial 2 — 53/60 (88%)", mood: "good", energy: 4, highlight: "The limits review sheet worked.", content: "Most lost marks came from rushing substitution. Next time: write the givens first, then calculate." },
    { date: dateOffset(-8), title: "Long Physics trial day", mood: "tired", energy: 2, highlight: "Hard paper, useful mistakes.", content: "The paper exposed weak sign conventions in Kirchhoff loops. Painful, but exactly what review is for." },
  ]);

  console.log(`Seeded safe fictional demo data into ${db}`);
  child.kill();
}

main().catch((error) => {
  console.error(error.message);
  child.kill();
  process.exitCode = 1;
});
