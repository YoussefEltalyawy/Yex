import { ArchiveIcon, CalendarBlankIcon, CaretRightIcon, CheckIcon, CopyIcon, DatabaseIcon, FolderIcon, KeyboardIcon, MagicWandIcon, MinusIcon, PaletteIcon, PlusIcon, SpeakerHighIcon, TimerIcon, UserIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { PageHeader } from "@/app/PageHeader";
import SyncSection from "@/modules/settings/SyncSection";
import { backend, isTauri } from "@/lib/backend";
import { useArchive, useSetting } from "@/lib/query";
import { type ColorPalette, navigate, type TabLook, type ThemePref, useApp, type WindowMaterial } from "@/lib/store";
import { type ClockStyle, fmtTime } from "@/lib/time";
import { toast } from "@/lib/toast";
import { play, soundPrefs } from "@/lib/sound";
import { applyArabicScale, type ArabicScale, getArabicScale } from "@/lib/arabicFont";
import { cn, plural } from "@/lib/utils";
import { DEFAULT_SETTINGS, timer, useTimer } from "@/modules/focus/timer";
import type { PageProps } from "@/modules/types";
import { Button, Card, Icon, type IconType, Input, Kbd } from "@/ui/core";
import { Collapse } from "@/ui/Motion";
import { DatePicker, Segmented, Switch } from "@/ui/overlay";
import { formatDate, parseDate } from "@/lib/dates";
import { DEFAULT_EXAM_DATE, DEFAULT_START_DATE } from "@/modules/home/Countdown";

function Section({ id, icon, title, desc, children }: { id: string; icon: IconType; title: string; desc?: string; children: React.ReactNode }) {
  return (
    <section id={`s-${id}`} className="anim-rise scroll-mt-6">
      <div className="mb-3 flex items-center gap-2">
        <Icon icon={icon} size={16} className="text-fg-3" />
        <h2 className="text-md font-semibold">{title}</h2>
      </div>
      {desc && <p className="-mt-1.5 mb-3 text-sm text-fg-3">{desc}</p>}
      <Card className="divide-y divide-stroke">{children}</Card>
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 px-4 py-3">
      <div className="min-w-0">
        <div className="text-base">{label}</div>
        {hint && <div className="mt-0.5 text-xs text-fg-3">{hint}</div>}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}

/** The open tab of each style, in miniature. */
function TabLookIcon({ look }: { look: TabLook }) {
  return (
    <svg viewBox="0 0 18 12" width={18} height={12} fill="none" aria-hidden>
      {look === "pebble" && <rect x="1.5" y="2" width="15" height="8" rx="4" stroke="currentColor" strokeOpacity="0.55" />}
      {look === "ink" && (
        <>
          <rect x="1.5" y="1.5" width="15" height="9" rx="2.5" stroke="currentColor" strokeOpacity="0.55" />
          <path d="M5 10.5h8" stroke="var(--accent)" strokeWidth="2" />
        </>
      )}
      {look === "folio" && (
        <>
          <path d="M0 10.5h18" stroke="currentColor" strokeOpacity="0.35" />
          <path d="M3.5 10V4A2.5 2.5 0 0 1 6 1.5h6A2.5 2.5 0 0 1 14.5 4v6" stroke="currentColor" strokeOpacity="0.55" />
          <path d="M3 10.5h12" stroke="var(--accent)" strokeWidth="2" />
        </>
      )}
    </svg>
  );
}

function CopyBlock({ code, label }: { code: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="px-4 py-3">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-sm font-medium">{label}</span>
        <Button
          size="xs"
          variant="ghost"
          icon={copied ? CheckIcon : CopyIcon}
          onClick={() => {
            navigator.clipboard.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <pre className="selectable overflow-x-auto rounded-lg bg-surface-2 px-3 py-2.5 font-mono text-xs leading-relaxed text-fg-2 shadow-[inset_0_0_0_1px_var(--color-stroke)]">{code}</pre>
    </div>
  );
}

const TOOLS = [
  ["yex_overview", "Today's tasks, overdue items, upcoming exams, due reviews, focus minutes"],
  ["yex_schema", "Describes every entity and field so the agent knows the data model"],
  ["yex_list / yex_get / yex_find", "Query and search subjects, chapters, lessons, mistakes, tasks, exams, sessions"],
  ["yex_create / yex_bulk_create", "Add anything — e.g. a whole chapter's lessons in one go"],
  ["yex_update / yex_delete / yex_restore", "Edit or (soft) delete with undo"],
  ["yex_review_mistake", "Grade a spaced-review card"],
  ["yex_focus_start / yex_focus_control / yex_focus_status", "Remote-control the focus timer — start a stopwatch session linked to a task, pause, finish, inspect"],
  ["yex_settings_get / yex_settings_set", "Read or change app settings"],
];

const SHORTCUTS: [string, string][] = [
  ["Ctrl K", "Search & commands"],
  ["Ctrl J", "Open today's journal"],
  ["Ctrl N", "New task"],
  ["Ctrl + / −", "Zoom the interface in / out"],
  ["Ctrl 0", "Reset interface size"],
  ["Ctrl 1–9", "Jump to Home, Focus, Tasks, Calendar, Exams, Review, Analytics, Vision, Journal"],
  ["Ctrl Shift Space", "Start / pause the focus timer"],
  ["Ctrl \\", "Toggle sidebar"],
  ["Alt ← / →", "Back / forward"],
  ["Space", "Start/pause (Focus) · show/hide answer (Review)"],
  ["1 – 4", "Grade a review card"],
  ["Ctrl Enter", "Save a mistake"],
];

const fmtDate = (s: string) => formatDate(parseDate(s), { month: "long", day: "numeric", year: "numeric" });

function ArchiveSection() {
  const { data } = useArchive();
  return (
    <Section id="archive" icon={ArchiveIcon} title="Archive">
      <button onClick={() => navigate("archive")} className="group flex w-full items-center justify-between gap-6 rounded-[inherit] px-4 py-3 text-left transition-colors hover:bg-hover">
        <span className="min-w-0">
          <span className="block text-base">Deleted things</span>
          <span className="mt-0.5 block text-xs text-fg-3">Whatever you delete waits here for 30 days before it goes for good</span>
        </span>
        <span className="flex shrink-0 items-center gap-2 text-sm text-fg-3">
          {data && <span className="anim-fade tabular">{data.length ? plural(data.length, "item") : "Empty"}</span>}
          <Icon icon={CaretRightIcon} size={14} className="transition-transform duration-200 group-hover:translate-x-0.5" />
        </span>
      </button>
    </Section>
  );
}

function ThanaweyaSection() {
  const [examDate, setExamDate] = useSetting("thanaweya.exam_date", DEFAULT_EXAM_DATE);
  const [startDate, setStartDate] = useSetting("thanaweya.start_date", DEFAULT_START_DATE);
  const row = (value: string, onChange: (v: string) => void) => (
    <DatePicker value={value} onChange={(d) => d && onChange(d)} allowClear={false} className="h-8 rounded-lg px-2.5 text-sm font-medium shadow-[inset_0_0_0_1px_var(--color-stroke)]">
      <Icon icon={CalendarBlankIcon} size={14} className="text-fg-3" />
      {fmtDate(value)}
    </DatePicker>
  );
  return (
    <Section id="thanaweya" icon={CalendarBlankIcon} title="Thanaweya Amma countdown" desc="The countdown card on Home — the night sky brightens toward dawn as the exam nears.">
      <Row label="Journey start" hint="When the road began — used for the progress bar">{row(startDate, setStartDate)}</Row>
      <Row label="First exam" hint="The day it all ends — the countdown counts down to this">{row(examDate, setExamDate)}</Row>
    </Section>
  );
}

export default function SettingsPage({ params }: PageProps) {
  const theme = useApp((s) => s.theme);
  const material = useApp((s) => s.material);
  const acrylicTint = useApp((s) => s.acrylicTint);
  const colorPalette = useApp((s) => s.colorPalette);
  const zoom = useApp((s) => s.zoom);
  const tabsEnabled = useApp((s) => s.tabsEnabled);
  const tabLook = useApp((s) => s.tabLook);
  const searchBar = useApp((s) => s.searchBar);
  const clock = useApp((s) => s.clock);
  // Synced to the iPhone, and read by the exam reminders.
  const [, saveClock] = useSetting<ClockStyle>("app.clock", clock);
  const [name, setName] = useSetting("profile.name", "");
  const [draft, setDraft] = useState(name);
  const ts = useTimer((s) => s.settings);
  const [sound, setSound] = useState(soundPrefs.get());
  const [arScale, setArScale] = useState<ArabicScale>(getArabicScale());
  const { data: info } = useQuery({ queryKey: ["app-info"], queryFn: () => backend().appInfo() });
  const scrolled = useRef(false);
  useEffect(() => setDraft(name), [name]);
  useEffect(() => {
    if (params.section && !scrolled.current) {
      scrolled.current = true;
      setTimeout(() => document.getElementById(`s-${params.section}`)?.scrollIntoView({ behavior: "smooth" }), 100);
    }
  }, [params.section]);

  const mcpPath = info?.mcp_path ?? info?.mcp_expected_path ?? "C:\\path\\to\\yex-mcp.exe";
  const json = JSON.stringify({ mcpServers: { yex: { command: mcpPath, args: [] } } }, null, 2);

  const openFolder = async () => {
    if (!isTauri || !info) return toast("Available in the desktop app");
    const { openPath } = await import("@tauri-apps/plugin-opener");
    openPath(info.data_dir).catch((e) => toast(String(e), { tone: "danger" }));
  };

  return (
    <>
      <PageHeader crumbs={[{ label: "Settings" }]} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[720px] space-y-9 px-8 pb-24 pt-6">

          <Section id="profile" icon={UserIcon} title="Profile">
            <Row label="Your name" hint="Used in the greeting on Home">
              <Input className="w-56" placeholder="e.g. Youssef" value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => draft !== name && setName(draft.trim())} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
            </Row>
          </Section>

          <ArchiveSection />

          <ThanaweyaSection />

          <Section id="appearance" icon={PaletteIcon} title="Appearance">
            <Row label="Theme" hint="System follows Windows' light/dark setting">
              <Segmented<ThemePref>
                value={theme}
                onChange={(t) => useApp.getState().setTheme(t)}
                options={[
                  { value: "system", label: "System" },
                  { value: "light", label: "Light" },
                  { value: "dark", label: "Dark" },
                ]}
              />
            </Row>
            <Row label="Color palette" hint="YEX Navy & Cream uses the deep navy and warm whitish-yellow from the YEX icon">
              <Segmented<ColorPalette>
                value={colorPalette}
                onChange={(p) => useApp.getState().setColorPalette(p)}
                options={[
                  { value: "classic", label: "Classic" },
                  {
                    value: "yex",
                    label: (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="inline-flex size-3 overflow-hidden rounded-full ring-1 ring-black/15">
                          <span className="w-1/2 bg-[#053261]" />
                          <span className="w-1/2 bg-[#efedcf]" />
                        </span>
                        Navy & Cream
                      </span>
                    ),
                  },
                  { value: "navy-accent", label: "Navy accent" },
                ]}
              />
            </Row>
            <Row label="Time format" hint={`Used everywhere a time is shown, like ${fmtTime("17:30")}`}>
              <Segmented<ClockStyle>
                value={clock}
                onChange={(c) => {
                  useApp.getState().setClock(c);
                  saveClock(c);
                }}
                options={[
                  { value: "12", label: "AM/PM" },
                  { value: "24", label: "24-hour" },
                ]}
              />
            </Row>
            <Row label="Interface size" hint="Zoom the whole app — Ctrl + / Ctrl − / Ctrl 0 to reset">
              <Button size="sm" variant="outline" icon={MinusIcon} aria-label="Zoom out" onClick={() => useApp.getState().setZoom(zoom - 0.05)} />
              <span className="w-12 text-center text-sm font-medium tabular">{Math.round(zoom * 100)}%</span>
              <Button size="sm" variant="outline" icon={PlusIcon} aria-label="Zoom in" onClick={() => useApp.getState().setZoom(zoom + 0.05)} />
              {zoom !== 1 && (
                <Button size="sm" variant="ghost" onClick={() => useApp.getState().setZoom(1)}>
                  Reset
                </Button>
              )}
            </Row>
            <Row label="Search bar" hint="Show the search box at the top. Ctrl+K opens search either way; without the box, tabs move up into its place">
              <Switch label="Search bar" checked={searchBar} onChange={(v) => useApp.getState().setSearchBar(v)} />
            </Row>
            <Row label="Tabs" hint="Keep several pages open, like a browser — Ctrl+T new tab, Ctrl+W close, Ctrl+Tab switch, right-click a tab to close several, Ctrl/middle-click a sidebar item to open it in a new tab">
              <Switch label="Tabs" checked={tabsEnabled} onChange={(v) => useApp.getState().setTabsEnabled(v)} />
            </Row>
            <Collapse open={tabsEnabled}>
              <Row label="Tab style" hint="How the open tab stands out">
                <Segmented<TabLook>
                  value={tabLook}
                  onChange={(l) => useApp.getState().setTabLook(l)}
                  options={(["pebble", "ink", "folio"] as const).map((look) => ({
                    value: look,
                    label: (
                      <span className="inline-flex items-center gap-1.5">
                        <TabLookIcon look={look} />
                        {look[0].toUpperCase() + look.slice(1)}
                      </span>
                    ),
                  }))}
                />
              </Row>
            </Collapse>
            <Row label="Arabic text size" hint="Arabic script looks smaller than Latin at the same size — this enlarges only Arabic letters, everywhere">
              <Segmented<ArabicScale>
                size="sm"
                value={arScale}
                onChange={(v) => {
                  setArScale(v);
                  applyArabicScale(v);
                }}
                options={[
                  { value: "normal", label: "Normal" },
                  { value: "large", label: "Large" },
                  { value: "larger", label: "Larger" },
                ]}
              />
              <span className="ms-2 text-sm text-fg-2" dir="rtl">
                أبجد هوز
              </span>
            </Row>
            <Row label="Window style" hint="Acrylic blurs what's behind the window into frosted glass; Mica tints softly from your desktop wallpaper">
              <Segmented<WindowMaterial>
                value={material}
                onChange={(m) => useApp.getState().setMaterial(m)}
                options={[
                  { value: "solid", label: "Solid" },
                  { value: "mica", label: "Mica" },
                  { value: "acrylic", label: "Acrylic" },
                ]}
              />
            </Row>
            {material === "acrylic" && (
              <Row label="Glass tint" hint="Lower = clearer glass blur, higher = more frosted tint">
                <span className="text-xs text-fg-3 tabular">{Math.round(acrylicTint * 100)}%</span>
                <input
                  type="range"
                  min={0.14}
                  max={0.78}
                  step={0.02}
                  value={acrylicTint}
                  onChange={(e) => useApp.getState().setAcrylicTint(Number(e.target.value))}
                  className="w-36 accent-[var(--accent)]"
                />
              </Row>
            )}
          </Section>

          <Section id="sound" icon={SpeakerHighIcon} title="Sound" desc="Small tactile sounds when you tick tasks, switch pages, start the timer and grade reviews.">
            <Row label="Interface sounds">
              <Switch
                label="Interface sounds"
                checked={sound.on}
                onChange={(v) => {
                  soundPrefs.set(v);
                  setSound(soundPrefs.get());
                }}
              />
            </Row>
            <Row label="Volume">
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={sound.vol}
                disabled={!sound.on}
                onChange={(e) => {
                  soundPrefs.set(true, Number(e.target.value));
                  setSound(soundPrefs.get());
                }}
                onPointerUp={() => play("tick")}
                className="w-40 accent-[var(--accent)]"
              />
            </Row>
          </Section>

          <Section id="focus" icon={TimerIcon} title="Focus timer" desc="Fine-tune durations from the gear on the Focus page.">
            <Row label="Pomodoro" hint={`${ts.focus} min focus · ${ts.short} min short break · ${ts.long} min long break every ${ts.longEvery}`}>
              <Button size="sm" variant="ghost" onClick={() => timer.setSettings(DEFAULT_SETTINGS)}>
                Reset to defaults
              </Button>
            </Row>
          </Section>

          <SyncSection />

          <Section id="agents" icon={MagicWandIcon} title="AI agents (MCP)" desc="Let Claude, Cursor or any MCP-capable agent read and organise your YEX data — log mistakes from a photo, plan your week, build a chapter's lessons, summarise your progress.">
            <Row label="MCP server" hint={<span className="selectable break-all font-mono">{mcpPath}</span>}>
              <span className={cn("rounded-md px-1.5 py-0.5 text-xs font-medium", info?.mcp_path ? "tint-mint tint-bg tint-text" : "bg-hover text-fg-3")}>{info?.mcp_path ? "Installed" : "Not found"}</span>
            </Row>
            <CopyBlock label="Claude Desktop · Cursor (mcpServers config)" code={json} />
            <CopyBlock label="Claude Code" code={`claude mcp add yex -- "${mcpPath}"`} />
            <div className="px-4 py-3">
              <div className="mb-2 text-sm font-medium">What agents can do</div>
              <ul className="space-y-1.5">
                {TOOLS.map(([n, d]) => (
                  <li key={n} className="flex gap-3 text-sm">
                    <code className="shrink-0 font-mono text-xs text-accent">{n}</code>
                    <span className="text-fg-3">{d}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-fg-4">Changes made by agents appear in the app instantly. Everything stays on this computer.</p>
            </div>
          </Section>

          <Section id="data" icon={DatabaseIcon} title="Data" desc="YEX is local-first: one SQLite file on this PC. Back it up by copying the folder.">
            <Row label="Database" hint={<span className="selectable break-all font-mono">{info?.db_path}</span>}>
              <Button size="sm" variant="outline" icon={FolderIcon} onClick={openFolder}>
                Open folder
              </Button>
            </Row>
          </Section>

          <Section id="shortcuts" icon={KeyboardIcon} title="Keyboard shortcuts">
            {SHORTCUTS.map(([k, d]) => (
              <Row key={k} label={d}>
                <span className="flex gap-1">
                  {k.split(" ").map((x) => (
                    <Kbd key={x}>{x}</Kbd>
                  ))}
                </span>
              </Row>
            ))}
          </Section>

          <div className="flex items-center gap-3 pt-2 text-xs text-fg-4">
            <img src="/yex-icon.png" alt="" className="size-6 rounded-[6px]" />
            YEX {info?.version} · made for focused study
          </div>
        </div>
      </div>
    </>
  );
}
