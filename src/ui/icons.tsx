import {
  AlphabetArabicIcon, Atom02Icon, Award01Icon, Book02Icon, BookOpen01Icon, Brain02Icon, Building03Icon, Calculator01Icon, CodeIcon, Coins01Icon, Compass01Icon,
  CrownIcon, Dna01Icon, Dumbbell01Icon, FireIcon, FlashIcon, FunctionIcon, Globe02Icon, HeartCheckIcon, IdeaIcon, LanguageSkillIcon, LaptopIcon, Leaf01Icon, Magnet01Icon,
  Mic01Icon, MicroscopeIcon, Mortarboard01Icon, MusicNote01Icon, Notebook01Icon, PaintBoardIcon, Pen01Icon, PiIcon, PyramidIcon, Quran01Icon,
  QuillWrite01Icon, RulerIcon, SigmaIcon, StarIcon, StethoscopeIcon, Target02Icon, TestTube01Icon, TranslateIcon, Triangle01Icon, Chemistry01Icon,
} from "@hugeicons/core-free-icons";
import { cn } from "@/lib/utils";
import { Icon, type IconType } from "./core";

/** Subject icon keys (must match SUBJECT_ICONS in yex-core/src/schema.rs). */
export const SUBJECT_ICONS: Record<string, IconType> = {
  function: FunctionIcon,
  pi: PiIcon,
  sigma: SigmaIcon,
  calculator: Calculator01Icon,
  ruler: RulerIcon,
  compass: Compass01Icon,
  triangle: Triangle01Icon,
  atom: Atom02Icon,
  magnet: Magnet01Icon,
  flash: FlashIcon,
  microscope: MicroscopeIcon,
  flask: Chemistry01Icon,
  "test-tube": TestTube01Icon,
  dna: Dna01Icon,
  leaf: Leaf01Icon,
  book: Book02Icon,
  "book-open": BookOpen01Icon,
  notebook: Notebook01Icon,
  quill: QuillWrite01Icon,
  pen: Pen01Icon,
  language: LanguageSkillIcon,
  translate: TranslateIcon,
  arabic: AlphabetArabicIcon,
  quran: Quran01Icon,
  globe: Globe02Icon,
  landmark: Building03Icon,
  pyramid: PyramidIcon,
  code: CodeIcon,
  laptop: LaptopIcon,
  palette: PaintBoardIcon,
  music: MusicNote01Icon,
  dumbbell: Dumbbell01Icon,
  brain: Brain02Icon,
  idea: IdeaIcon,
  target: Target02Icon,
  star: StarIcon,
  fire: FireIcon,
  coins: Coins01Icon,
  stethoscope: StethoscopeIcon,
  graduation: Mortarboard01Icon,
  mic: Mic01Icon,
  award: Award01Icon,
  crown: CrownIcon,
  heart: HeartCheckIcon,
};

export const subjectIcon = (key: string | null | undefined) => SUBJECT_ICONS[key ?? ""] ?? Book02Icon;

/** Tinted rounded tile with the subject's icon — Craft-style. */
export function SubjectBadge({ icon, color, size = 20, className }: { icon: string | null | undefined; color: string; size?: number; className?: string }) {
  // Small sizes: a colored glyph (like Craft folder icons). Large: a soft tinted tile.
  if (size < 28) return <Icon icon={subjectIcon(icon)} size={Math.round(size * 0.85)} strokeWidth={1.7} className={cn("tint-text", `tint-${color}`, className)} />;
  return (
    <span className={cn("grid shrink-0 place-items-center tint-bg tint-text", `tint-${color}`, className)} style={{ width: size, height: size, borderRadius: Math.round(size * 0.3) }}>
      <Icon icon={subjectIcon(icon)} size={Math.round(size * 0.62)} strokeWidth={1.8} />
    </span>
  );
}
