import {
  AlphabetArabicIcon, Atom02Icon, Award01Icon, Book02Icon, BookOpen01Icon, Brain02Icon, Building03Icon, Calculator01Icon, CodeIcon, Coins01Icon, Compass01Icon,
  CrownIcon, Dna01Icon, Dumbbell01Icon, FireIcon, FlashIcon, FunctionIcon, Globe02Icon, HeartCheckIcon, IdeaIcon, LanguageSkillIcon, LaptopIcon, Leaf01Icon, Magnet01Icon,
  Mic01Icon, MicroscopeIcon, Mortarboard01Icon, MusicNote01Icon, Notebook01Icon, PaintBoardIcon, Pen01Icon, PiIcon, PyramidIcon, Quran01Icon,
  QuillWrite01Icon, RulerIcon, SigmaIcon, StarIcon, StethoscopeIcon, Target02Icon, TestTube01Icon, TranslateIcon, Triangle01Icon, Chemistry01Icon,
} from "@hugeicons/core-free-icons";
import {
  AtomIcon as PhAtom, BankIcon as PhBank, BarbellIcon as PhBarbell, BookIcon as PhBook, BookOpenIcon as PhBookOpen, BooksIcon as PhBooks, BrainIcon as PhBrain, CalculatorIcon as PhCalculator, ChartLineUpIcon as PhChartLineUp, ChatsCircleIcon as PhChatsCircle, CodeIcon as PhCode, CoinsIcon as PhCoins, CompassToolIcon as PhCompassTool, CrownIcon as PhCrown, DnaIcon as PhDna, FeatherIcon as PhFeather, FireIcon as PhFire, FlaskIcon as PhFlask, FunctionIcon as PhFunction, GlobeHemisphereEastIcon as PhGlobeHemisphereEast, GraduationCapIcon as PhGraduationCap, HeartIcon as PhHeart, HeartbeatIcon as PhHeartbeat, HourglassIcon as PhHourglass, LaptopIcon as PhLaptop, LeafIcon as PhLeaf, LightbulbIcon as PhLightbulb, LightningIcon as PhLightning, MagnetIcon as PhMagnet, MathOperationsIcon as PhMathOperations, MicrophoneIcon as PhMicrophone, MicroscopeIcon as PhMicroscope, MusicNotesIcon as PhMusicNotes, NotebookIcon as PhNotebook, PaletteIcon as PhPalette, PenNibIcon as PhPenNib, PiIcon as PhPi, PlanetIcon as PhPlanet, PlantIcon as PhPlant, RulerIcon as PhRuler, ScrollIcon as PhScroll, SigmaIcon as PhSigma, StarIcon as PhStar, TargetIcon as PhTarget, TestTubeIcon as PhTestTube, TextAaIcon as PhTextAa, TranslateIcon as PhTranslate, TriangleIcon as PhTriangle, TrophyIcon as PhTrophy, WaveSineIcon as PhWaveSine,
} from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import { Icon, type IconType } from "./core";

/** Original subject icon set (Hugeicons). */
const CLASSIC_ICONS: Record<string, IconType> = {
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

/** Phosphor subject icons (keys prefixed "ph-"). */
const PHOSPHOR_ICONS: Record<string, IconType> = {
  "ph-math": PhMathOperations,
  "ph-function": PhFunction,
  "ph-pi": PhPi,
  "ph-sigma": PhSigma,
  "ph-calculator": PhCalculator,
  "ph-ruler": PhRuler,
  "ph-compass-tool": PhCompassTool,
  "ph-triangle": PhTriangle,
  "ph-chart": PhChartLineUp,
  "ph-atom": PhAtom,
  "ph-magnet": PhMagnet,
  "ph-lightning": PhLightning,
  "ph-wave": PhWaveSine,
  "ph-planet": PhPlanet,
  "ph-microscope": PhMicroscope,
  "ph-flask": PhFlask,
  "ph-test-tube": PhTestTube,
  "ph-dna": PhDna,
  "ph-leaf": PhLeaf,
  "ph-plant": PhPlant,
  "ph-book": PhBook,
  "ph-book-open": PhBookOpen,
  "ph-books": PhBooks,
  "ph-notebook": PhNotebook,
  "ph-feather": PhFeather,
  "ph-pen-nib": PhPenNib,
  "ph-translate": PhTranslate,
  "ph-text-aa": PhTextAa,
  "ph-chat": PhChatsCircle,
  "ph-globe": PhGlobeHemisphereEast,
  "ph-bank": PhBank,
  "ph-scroll": PhScroll,
  "ph-hourglass": PhHourglass,
  "ph-code": PhCode,
  "ph-laptop": PhLaptop,
  "ph-palette": PhPalette,
  "ph-music": PhMusicNotes,
  "ph-barbell": PhBarbell,
  "ph-brain": PhBrain,
  "ph-lightbulb": PhLightbulb,
  "ph-target": PhTarget,
  "ph-star": PhStar,
  "ph-fire": PhFire,
  "ph-coins": PhCoins,
  "ph-heartbeat": PhHeartbeat,
  "ph-graduation": PhGraduationCap,
  "ph-microphone": PhMicrophone,
  "ph-trophy": PhTrophy,
  "ph-crown": PhCrown,
  "ph-heart": PhHeart,
};

/** Subject icon keys (must match SUBJECT_ICONS in yex-core/src/schema.rs). */
export const SUBJECT_ICONS: Record<string, IconType> = { ...CLASSIC_ICONS, ...PHOSPHOR_ICONS };

/** Picker sections. */
export const SUBJECT_ICON_GROUPS: { label: string; icons: Record<string, IconType> }[] = [
  { label: "Classic", icons: CLASSIC_ICONS },
  { label: "Phosphor", icons: PHOSPHOR_ICONS },
];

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

/** Grouped icon grid used by the subject and pillar dialogs. */
export function SubjectIconPicker({ value, color, onChange }: { value: string; color: string; onChange: (key: string) => void }) {
  return (
    <div className="max-h-[232px] space-y-2.5 overflow-y-auto pr-1">
      {SUBJECT_ICON_GROUPS.map((g) => (
        <div key={g.label}>
          <div className="mb-1 text-2xs font-medium uppercase tracking-wide text-fg-4">{g.label}</div>
          <div className="grid grid-cols-10 gap-1">
            {Object.entries(g.icons).map(([k, ic]) => (
              <button
                key={k}
                type="button"
                title={k.replace(/^ph-/, "")}
                onClick={() => onChange(k)}
                className={cn("grid size-8 place-items-center rounded-lg text-fg-2 transition-colors hover:bg-hover", k === value && cn("tint-bg tint-text", `tint-${color}`))}
              >
                <Icon icon={ic} size={17} />
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
