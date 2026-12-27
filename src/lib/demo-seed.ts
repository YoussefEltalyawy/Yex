/** Realistic demo data for the browser mock (never used by the desktop app). */
import { addDays, toDateStr, weekStart } from "./dates";

type Create = (entity: string, data: Record<string, unknown>) => { id: string } & Record<string, unknown>;

const LIMITS_NOTES = `# Limits

The limit describes what **f(x)** approaches as x gets close to a value — not what f(a) *is*.

## Key results
- lim (sin x / x) = 1 as x → 0
- lim (xⁿ − aⁿ)/(x − a) = n·aⁿ⁻¹ as x → a
- Direct substitution first; if you get 0/0, factorise or use the identities above.

## Watch out
> If substitution gives k/0 (k ≠ 0), the limit **does not exist**.

- [x] Revise the factorisation tricks
- [ ] Solve exercise 3 from the book
- [ ] Ask about limits at infinity`;

const ARABIC_NOTES = `# الحال

الحال: اسم نكرة منصوب يبيّن هيئة صاحبه وقت وقوع الفعل.

## أنواع الحال
- **مفردة**: جاء الطالبُ مسرورًا.
- **جملة**: جاء الطالبُ وهو يبتسم.
- **شبه جملة**: رأيت الهلالَ بين السحاب.

> ملاحظة: صاحب الحال يكون معرفة غالبًا.`;

export function seedDemo({ create, remove, settings }: { create: Create; remove: (entity: string, id: string, at: string) => void; settings: Record<string, unknown> }) {
  const d = (n: number) => toDateStr(addDays(new Date(), n));
  const ago = (days: number, h = 17, m = 0) => {
    const x = addDays(new Date(), -days);
    x.setHours(h, m, 0, 0);
    return x.toISOString();
  };

  const tree: [string, string, string, [string, string[]][]][] = [
    ["Math", "function", "sky", [["Calculus", ["Limits", "Derivatives", "Applications of derivatives"]], ["Algebra", ["Permutations", "Binomial theorem", "Complex numbers"]], ["Statics", ["Friction", "Moments"]]]],
    ["Physics", "atom", "lilac", [["Electric current", ["Ohm's law", "Kirchhoff's laws"]], ["Electromagnetism", ["Magnetic field of a wire", "Electromagnetic induction"]], ["Modern physics", ["Photoelectric effect"]]]],
    ["Chemistry", "flask", "mint", [["Transition elements", ["Iron", "General properties"]], ["Chemical analysis", ["Qualitative analysis", "Quantitative analysis"]], ["Organic chemistry", ["Alkanes", "Alcohols"]]]],
    ["Arabic", "arabic", "butter", [["النحو", ["الحال", "التمييز"]], ["البلاغة", ["التشبيه", "الاستعارة"]]]],
    ["English", "language", "peach", [["Grammar", ["Conditionals", "Passive voice"]], ["The novel", ["Chapters 1–5"]], ["Vocabulary", ["Unit 1", "Unit 2"]]]],
  ];

  const subjects: Record<string, string> = {};
  const lessons: Record<string, { id: string; subject: string }> = {};
  const statuses = ["done", "revised", "in_progress", "not_started"];
  tree.forEach(([name, icon, color, chapters], si) => {
    const s = create("subject", { name, icon, color, position: si });
    subjects[name] = s.id;
    chapters.forEach(([ch, ls], ci) => {
      const c = create("chapter", { subject_id: s.id, name: ch, position: ci, status: statuses[(si + ci) % 3] });
      ls.forEach((l, li) => {
        const notes = l === "Limits" ? LIMITS_NOTES : l === "الحال" ? ARABIC_NOTES : null;
        const lesson = create("lesson", { chapter_id: c.id, name: l, position: li, status: statuses[(si + ci + li) % 4], notes });
        lessons[l] = { id: lesson.id, subject: name };
      });
    });
  });

  const exams: Record<string, string> = {};
  const past: [string, string, string, number, number, number][] = [
    ["Math quiz 1", "Math", "quiz", 52, 17, 20],
    ["Physics quiz 1", "Physics", "quiz", 48, 12, 15],
    ["Chemistry trial 1", "Chemistry", "trial", 41, 46, 60],
    ["Math trial 1", "Math", "trial", 34, 44, 60],
    ["English quiz 1", "English", "quiz", 30, 18, 20],
    ["Physics trial 1", "Physics", "trial", 26, 41, 60],
    ["Arabic quiz 1", "Arabic", "quiz", 21, 32, 40],
    ["Chemistry quiz 2", "Chemistry", "quiz", 16, 18, 20],
    ["Math quiz 2", "Math", "quiz", 12, 19, 20],
    ["Physics trial 2", "Physics", "trial", 8, 50, 60],
    ["English trial 1", "English", "trial", 5, 47, 50],
    ["Math trial 2", "Math", "trial", 3, 53, 60],
  ];
  for (const [title, subj, kind, days, score, max] of past)
    exams[title] = create("exam", { title, kind, subject_id: subjects[subj], date: d(-days), time: "10:00", score, max_score: max }).id;
  const upcoming: [string, string, string, number, string | null, string][] = [
    ["Chemistry quiz 3", "Chemistry", "quiz", 1, "17:30", "Transition elements — iron & its oxides"],
    ["Physics trial 3", "Physics", "trial", 3, "09:00", "Electric current + electromagnetism"],
    ["Arabic quiz 2", "Arabic", "quiz", 6, null, "الحال والتمييز"],
    ["Math trial 3", "Math", "trial", 9, "10:00", "Calculus: limits & derivatives"],
    ["English quiz 2", "English", "quiz", 15, "12:00", "Conditionals"],
  ];
  for (const [title, subj, kind, days, time, scope] of upcoming)
    exams[title] = create("exam", { title, kind, subject_id: subjects[subj], date: d(days), time, scope }).id;

  const mistakes: [string, string, string, string, string, string, string, number][] = [
    ["Limits", "sin 3x / x as x→0", "Find lim (sin 3x)/x as x → 0", "1", "3", "Multiply and divide by 3: (sin 3x)/(3x) · 3 → 1 · 3.", "concept", 0],
    ["Limits", "0/0 with roots", "Find lim (√(x+4) − 2)/x as x → 0", "0", "1/4", "Multiply by the conjugate (√(x+4) + 2).", "calculation", -1],
    ["Derivatives", "Chain rule sign", "Differentiate y = cos²(3x)", "−6 cos 3x sin 3x", "−3 sin 6x", "Both are equal — but the book expects the simplified double-angle form.", "careless", 0],
    ["Binomial theorem", "Middle term", "Find the middle term in (2x − 1/x)¹⁰", "T₅", "T₆", "For n = 10 there are 11 terms, so the middle term is T₆.", "misread", 2],
    ["Kirchhoff's laws", "Loop direction", "Find I₂ in the circuit (see figure)", "0.4 A", "−0.4 A (opposite direction)", "Keep one loop direction consistently; a negative answer just means the opposite direction.", "concept", 0],
    ["Ohm's law", "Internal resistance", "A battery of emf 12 V and r = 1 Ω feeds 5 Ω. Find V across the terminals.", "12 V", "10 V", "V = ε − Ir, with I = ε/(R + r) = 2 A.", "concept", -2],
    ["Electromagnetic induction", "Lenz's law", "Direction of the induced current when the magnet moves away", "Clockwise", "Anticlockwise", "The induced current opposes the change — it tries to attract the receding magnet.", "concept", 1],
    ["Iron", "Oxide colours", "Colour of Fe₂O₃", "Black", "Reddish-brown", "FeO and Fe₃O₄ are black; Fe₂O₃ is reddish-brown.", "memory", 0],
    ["Qualitative analysis", "Test for Fe³⁺", "Which reagent gives a reddish-brown precipitate with Fe³⁺?", "Ammonia only", "NaOH (or NH₄OH)", "Fe(OH)₃ precipitates with any hydroxide source.", "memory", 4],
    ["Alcohols", "Oxidation products", "Product of oxidising a secondary alcohol", "Aldehyde", "Ketone", "Primary → aldehyde → acid. Secondary → ketone.", "concept", 0],
    ["الحال", "صاحب الحال", "أعرب «مسرعًا» في: أقبل الفارسُ مسرعًا", "تمييز منصوب", "حال منصوبة", "تبين هيئة الفارس وقت الإقبال، فهي حال.", "concept", 0],
    ["Conditionals", "Third conditional", "If I ___ (study) harder, I would have passed.", "studied", "had studied", "Past unreal → If + past perfect, would have + p.p.", "careless", -3],
    ["Passive voice", "Modal passive", "They must finish the project → The project ___", "must finished", "must be finished", "Modal + be + past participle.", "careless", 6],
  ];
  const essays: Record<number, { key_points: string[]; marks: number; max_marks: number }> = {
    4: { key_points: ["Choose one loop direction and keep it", "Apply ΣV = 0 around each loop", "Negative current = opposite direction"], marks: 1, max_marks: 3 },
    6: { key_points: ["Induced current opposes the change in flux", "Receding magnet → attraction", "Consequence of conservation of energy"], marks: 2, max_marks: 4 },
    10: { key_points: ["«مسرعًا» حال منصوبة", "علامة النصب الفتحة الظاهرة", "صاحب الحال: الفارس"], marks: 1, max_marks: 2 },
  };
  const distractors = ["None of these", "Cannot be determined", "Zero", "Infinity"];
  mistakes.forEach(([lesson, title, question, my, correct, explanation, kind, due], i) => {
    const l = lessons[lesson];
    const status = i % 5 === 4 ? "mastered" : i % 3 === 0 ? "open" : "reviewing";
    const essay = essays[i];
    const base = [correct, my, distractors[i % 4], distractors[(i + 1) % 4]];
    const rot = i % 4;
    const choices = [...base.slice(rot), ...base.slice(0, rot)];
    create("mistake", {
      lesson_id: l.id,
      title,
      question,
      ...(essay
        ? { format: "essay", ...essay, my_answer: my, correct_answer: correct }
        : { format: "mcq", choices, correct_choice: choices.indexOf(correct), my_choice: choices.indexOf(my), my_answer: null, correct_answer: null }),
      explanation,
      kind,
      status,
      review_count: status === "open" ? 0 : status === "mastered" ? 4 : 1 + (i % 2),
      next_review_at: d(due),
      source: i % 2 ? "School book" : "El-Moasser",
      exam_id: i === 4 ? exams["Physics trial 2"] : null,
    });
  });

  // Demo flashcards covering all 4 Gizmo-inspired formats (Basic, Cloze, MCQ, True/False)
  const demoCards: Record<string, unknown>[] = [
    {
      lesson_id: lessons["Limits"].id,
      format: "basic",
      front: "State the fundamental trig limit $\\lim_{x \\to 0} \\frac{\\sin(ax)}{x}$.",
      back: "$$\\lim_{x \\to 0} \\frac{\\sin(ax)}{x} = a$$",
      hint: "Multiply and divide by a",
      explanation: "Uses the squeeze theorem identity $\\lim_{u \\to 0} \\frac{\\sin u}{u} = 1$.",
      next_review_at: d(0),
    },
    {
      lesson_id: lessons["Iron"].id,
      format: "cloze",
      front: "In the Haber process, the catalyst is {{Fe}} and roasting iron pyrites produces {{Fe2O3}}.",
      hint: "Transition metal catalyst + reddish-brown oxide",
      explanation: "Reaction: $\\ce{N2 + 3H2 <=>[Fe, 500^\\circ C] 2NH3}$.",
      next_review_at: d(0),
    },
    {
      lesson_id: lessons["Iron"].id,
      format: "mcq",
      front: "What is the colour of ferric oxide ($\\ce{Fe2O3}$)?",
      choices: ["Black", "Reddish-brown", "Green", "Pale yellow"],
      correct_choice: 1,
      explanation: "$\\ce{FeO}$ and $\\ce{Fe3O4}$ are black; $\\ce{Fe2O3}$ (haematite) is reddish-brown.",
      next_review_at: d(0),
    },
    {
      lesson_id: lessons["Kirchhoff's laws"].id,
      format: "tf",
      front: "Kirchhoff's voltage law (KVL) is a direct consequence of conservation of charge.",
      correct_bool: false,
      explanation: "KVL reflects conservation of **energy**; KCL (current law) reflects conservation of **charge**.",
      next_review_at: d(0),
    },
    {
      lesson_id: lessons["الحال"].id,
      format: "cloze",
      front: "الحال وصف نكرة {{منصوب}} يبيّن هيئة صاحبه، وصاحب الحال يكون {{معرفة}} دائماً.",
      hint: "ما حكم الحال الإعرابي وحالة صاحبه؟",
      explanation: "الجمل وأشباه الجمل بعد المعارف أحوال، وبعد النكرات صفات.",
      next_review_at: d(0),
    },
  ];
  for (const card of demoCards) create("flashcard", card);

  const tasks: [string, number | null, string, number | null, boolean, string | null, string?][] = [
    ["Solve 20 limits questions", 0, "high", 50, true, "Limits"],
    ["Review Kirchhoff's mistakes", 0, "high", 30, false, "Kirchhoff's laws"],
    ["Memorise iron oxide colours", 0, "medium", 20, false, "Iron"],
    ["Read novel chapter 4", 0, "low", 25, false, "Chapters 1–5"],
    ["Prepare for chemistry quiz", 0, "medium", 45, false, null, "Chemistry"],
    ["Derivatives exercise set B", 1, "medium", 40, false, "Derivatives"],
    ["Physics trial — past paper 2023", 2, "high", 120, false, null, "Physics"],
    ["Arabic: التمييز summary", 4, "low", 30, false, "التمييز"],
    ["Finish binomial homework", -1, "medium", 30, false, "Binomial theorem"],
    ["Daily vocabulary (10 words)", 0, "none", 10, false, "Unit 1"],
  ];
  tasks.forEach(([title, due, priority, est, done, lesson, subj], i) => {
    create("task", {
      title,
      due_date: due === null ? null : d(due),
      priority,
      estimate_min: est,
      done,
      repeat: title.startsWith("Daily") ? "daily" : "none",
      lesson_id: lesson ? lessons[lesson].id : null,
      subject_id: subj ? subjects[subj] : undefined,
      position: i,
    });
  });
  create("task", { title: "Organise trial papers folder", done: true, due_date: d(-2), priority: "none" });

  // The week's classes, and one evening off.
  const week = weekStart();
  const on = (n: number) => toDateStr(addDays(week, n - 28));
  const sessions: [string, string, number, string, number, string[], string][] = [
    ["Physics lecture 18", "Physics", 0, "15:00", 120, ["sat", "tue"], "Dr. Hany's centre"],
    ["Math session", "Math", 1, "17:00", 90, ["sun", "wed"], "Online"],
    ["Chemistry lecture 9", "Chemistry", 2, "16:00", 120, ["mon"], "Nasr City centre"],
    ["Arabic session", "Arabic", 5, "18:30", 90, ["thu"], ""],
    ["English session", "English", 3, "19:00", 60, ["tue"], "Online"],
  ];
  for (const [title, subj, n, time, duration_min, repeat_days, location] of sessions)
    create("event", { title, subject_id: subjects[subj], date: on(n), time, duration_min, repeat: "weekly", repeat_days, increment: /\d$/.test(title), location: location || null });
  create("event", { title: "Family dinner", kind: "event", date: toDateStr(addDays(week, 6)), time: "20:00", duration_min: 120 });
  create("task", { title: "Physics problem sheet 4", due_date: d(0), due_time: "20:30", priority: "high", estimate_min: 60, subject_id: subjects.Physics });
  create("task", { title: "Revise limits", due_date: d(1), due_time: "14:00", priority: "medium", estimate_min: 45, subject_id: subjects.Math });

  // Finished lectures with the time each part took, so YEX can say what one usually takes.
  const lecture = [["v", "Explanation video"], ["c", "Classwork"], ["h", "Homework"]];
  [[7, "Magnetism", 118, 150, 75], [8, "Magnetic flux", 105, 140, 60], [9, "Forces on wires", 112, 125, 70], [10, "Motors", 98, 118, 55], [11, "Faraday's law", 92, 110, 62]].forEach(([n, name, ...min], i) => {
    const day = 30 - i * 6;
    const parts = lecture.map(([id, title], k) => ({ id, title, sec: (min[k] as number) * 60 }));
    const task = create("task", { title: `Lecture ${n}: ${name}`, due_date: d(-day), subject_id: subjects.Physics, subtasks: parts.map(({ id, title }) => ({ id, title, done: true })), done: true });
    create("focus_session", { started_at: ago(day, 14, 0), duration_sec: parts.reduce((a, p) => a + p.sec, 0), mode: "stopwatch", task_id: task.id, subject_id: subjects.Physics, parts });
  });
  create("task", { title: "Lecture 12: Electromagnetic induction", due_date: d(0), priority: "high", subject_id: subjects.Physics, subtasks: lecture.map(([id, title]) => ({ id, title, done: false })) });

  const names = Object.keys(subjects);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let day = 34; day >= 1; day--) {
    const n = day % 7 === 6 ? 0 : 1 + Math.floor(rnd() * 4);
    for (let k = 0; k < n; k++) {
      const len = [25, 25, 50, 45, 30][Math.floor(rnd() * 5)] * 60;
      const start = ago(day, 15 + k * 1, Math.floor(rnd() * 50));
      create("focus_session", {
        started_at: start,
        ended_at: new Date(new Date(start).getTime() + len * 1000).toISOString(),
        duration_sec: len,
        mode: len === 3000 ? "flow" : "pomodoro",
        subject_id: subjects[names[Math.floor(rnd() * names.length)]],
      });
    }
  }
  const morning = new Date();
  morning.setHours(Math.max(0, morning.getHours() - 3), 0, 0, 0);
  create("focus_session", { started_at: morning.toISOString(), duration_sec: 1500, mode: "pomodoro", subject_id: subjects.Math });
  create("focus_session", { started_at: new Date(morning.getTime() + 1800_000).toISOString(), duration_sec: 1500, mode: "pomodoro", subject_id: subjects.Physics });

  settings["vision.manifesto"] = `Build a calm, disciplined, creative life — **curious in mind, strong in body, and consistent in craft**.

- **Protect deep focus**: make space for hard work without noise or friction.
- **Keep small promises**: steady daily discipline compounds faster than bursts of motivation.
- **Create more than you consume**: learn fundamentals, make things, and share what you build.`;

  const pArticulate = create("pillar", {
    name: "Learning & Curiosity",
    identity: "A sharper mind built through reading, writing, and deliberate practice.",
    icon: "book-open",
    color: "sky",
    position: 0,
  });
  const pPhysique = create("pillar", {
    name: "Health & Energy",
    identity: "A strong, energetic body that supports long focus and a calm mood.",
    icon: "dumbbell",
    color: "mint",
    position: 1,
  });
  const pFinance = create("pillar", {
    name: "Craft & Creativity",
    identity: "Make useful things, finish them, and keep raising the quality bar.",
    icon: "palette",
    color: "butter",
    position: 2,
  });
  const pScholar = create("pillar", {
    name: "Scholar & Mind",
    identity: "Deep first-principles thinking and excellent exam preparation.",
    icon: "graduation",
    color: "lilac",
    position: 3,
  });

  create("goal", {
    title: "Write 20 short reflective essays",
    pillar_id: pArticulate.id,
    kind: "metric",
    horizon: "this_year",
    current_value: 7,
    target_value: 20,
    unit: "essays",
    why: "Writing sharpens structure, judgment, and clarity of thought.",
    position: 0,
  });
  create("goal", {
    title: "Read 12 great non-fiction & literature books",
    pillar_id: pArticulate.id,
    kind: "metric",
    horizon: "this_year",
    current_value: 5,
    target_value: 12,
    unit: "books",
    position: 1,
  });
  create("goal", {
    title: "Reach 12 clean pull-ups",
    pillar_id: pPhysique.id,
    kind: "metric",
    horizon: "this_year",
    current_value: 8,
    target_value: 12,
    unit: "pull-ups",
    position: 0,
  });
  create("goal", {
    title: "Train 4× every week without missing twice",
    pillar_id: pPhysique.id,
    kind: "habit",
    horizon: "now",
    current_value: 18,
    unit: "sessions",
    position: 1,
  });
  create("goal", {
    title: "Build a six-month emergency fund",
    pillar_id: pFinance.id,
    kind: "metric",
    horizon: "three_years",
    current_value: 35,
    target_value: 100,
    unit: "%",
    position: 0,
  });
  create("goal", {
    title: "Ship a polished personal software project",
    pillar_id: pFinance.id,
    kind: "milestone",
    horizon: "this_year",
    steps: [
      { id: "s1", title: "Design the core workflow", done: true },
      { id: "s2", title: "Build a reliable desktop app", done: true },
      { id: "s3", title: "Add mobile companion sync", done: false },
      { id: "s4", title: "Prepare the public release", done: false },
    ],
    position: 1,
  });
  create("goal", {
    title: "Master the full syllabus before finals",
    pillar_id: pScholar.id,
    kind: "milestone",
    horizon: "now",
    steps: [
      { id: "m1", title: "Log & master every wrong trial question", done: true },
      { id: "m2", title: "Finish full syllabus first pass before March", done: false },
      { id: "m3", title: "Complete 15 full timed past papers per subject", done: false },
    ],
    position: 0,
  });

  create("win", {
    title: "Finished first full timed past paper",
    notes: "Proof that the review system and timed practice are starting to compound.",
    pillar_id: pScholar.id,
    date: d(-45),
    impact: "breakthrough",
  });
  create("win", {
    title: "Shipped a working personal software prototype",
    notes: "Turned a vague idea into a real tool used every day.",
    pillar_id: pFinance.id,
    date: d(-1),
    impact: "milestone",
  });
  create("win", {
    title: "88% on Math trial 2 after reviewing every limits mistake",
    pillar_id: pScholar.id,
    date: d(-3),
    impact: "win",
  });
  create("win", {
    title: "Hit 8 strict dead-hang pull-ups",
    pillar_id: pPhysique.id,
    date: d(-10),
    impact: "win",
  });

  create("journal_entry", {
    date: d(0),
    title: "Locked in before tomorrow's Chemistry quiz",
    mood: "good",
    energy: 4,
    highlight: "Finished two clean Pomodoro blocks before noon and ironed out Kirchhoff loop signs.",
    content: `Started the morning with two uninterrupted 25-minute blocks on **Limits** and **Physics**. Having my mistakes and daily tasks in one quiet place makes it so much easier to start without friction.

> Small daily discipline compounds faster than bursts of motivation.

Tonight's plan is light: review the **iron oxide colours** one more time, pack early, and get 8 hours of sleep before tomorrow's quiz.`,
    pinned: true,
  });
  create("journal_entry", {
    date: d(-1),
    title: "Shipping my own tools",
    mood: "great",
    energy: 5,
    highlight: "Replaced my messy Notion + Flocus setup with YEX.",
    content: `Spent the evening refining **YEX** until it finally felt calm and fast. Every wrong-answered question now goes straight into spaced review instead of rotting in a dead Notion database.`,
    pinned: true,
  });
  create("journal_entry", {
    date: d(-3),
    title: "Math trial 2 — 53/60 (88%)",
    mood: "good",
    energy: 4,
    highlight: "Didn't drop a single mark on limits; caught where I rushed a derivative sign.",
    content: `Walked out of **Math trial 2** feeling composed. All the spaced review on \`sin 3x / x\` and conjugate limits paid off — solved those on autopilot.

Only lost marks on two careless algebra rushes near the end. Logged both mistakes immediately so they never cost me in June.`,
  });
  create("journal_entry", {
    date: d(-8),
    title: "Long Physics trial day",
    mood: "steady",
    energy: 3,
    highlight: "50/60 on Physics trial 2 despite low sleep.",
    content: `Tough paper on **Kirchhoff's laws** and internal resistance. Energy dipped halfway through, which is a reminder not to trade sleep for late-night cramming.`,
  });

  // The archive: one big deletion, a lesson deleted before its subject, and one about to go.
  const french = create("subject", { name: "French", icon: "translate", color: "rose", position: 9 });
  const unit = create("chapter", { subject_id: french.id, name: "Unité 3" });
  const verbs = create("lesson", { chapter_id: unit.id, name: "Le passé composé" });
  for (const name of ["Les voyages", "La santé"]) {
    const l = create("lesson", { chapter_id: unit.id, name });
    for (const front of ["le quai", "guérir", "l'ordonnance"]) create("flashcard", { lesson_id: l.id, front, back: "…" });
  }
  remove("lesson", verbs.id, ago(4));
  remove("subject", french.id, ago(1, 20));
  const gone: [string, Record<string, unknown>, string][] = [
    ["task", { title: "Physics sheet 12", due_date: d(1) }, ago(0, 0, 4)],
    ["mistake", { title: "Limit of $\\frac{\\sin 3x}{x}$", question: "Find the limit" }, ago(0, 0, 3)],
    ["exam", { title: "Chemistry quiz 7", kind: "quiz", date: d(5) }, ago(1, 18)],
    ["event", { title: "حصة الفيزياء", date: d(-2), time: "16:00", duration_min: 120 }, ago(4, 12)],
    ["journal_entry", { date: d(-12), content: "Slow start, better evening." }, ago(28)],
  ];
  for (const [entity, data, at] of gone) remove(entity, create(entity, data).id, at);

  settings["seeded"] = true;
}
