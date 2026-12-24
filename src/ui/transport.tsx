import type { Icon as PhosphorIcon, IconProps } from "@phosphor-icons/react";
import { forwardRef, type ReactNode } from "react";

/** Solid transport glyphs with soft corners: Phosphor's sharp filled triangle clashes with the round controls. */
function glyph(name: string, children: ReactNode) {
  const G = forwardRef<SVGSVGElement, IconProps>(function Glyph({ size = 16, className }, ref) {
    return (
      <svg ref={ref} width={size} height={size} viewBox="0 0 256 256" fill="currentColor" stroke="currentColor" strokeLinejoin="round" strokeWidth={0} className={className} aria-hidden>
        {children}
      </svg>
    );
  });
  G.displayName = name;
  return G as PhosphorIcon;
}

export const PlayIcon = glyph("PlayIcon", <path d="M66 54v148l126-74z" strokeWidth={36} />);
export const PauseIcon = glyph(
  "PauseIcon",
  <>
    <rect x={56} y={48} width={54} height={160} rx={24} />
    <rect x={146} y={48} width={54} height={160} rx={24} />
  </>,
);
export const StopIcon = glyph("StopIcon", <rect x={52} y={52} width={152} height={152} rx={44} />);
export const SkipForwardIcon = glyph(
  "SkipForwardIcon",
  <>
    <path d="M60 62v132l108-66z" strokeWidth={34} />
    <rect x={186} y={52} width={32} height={152} rx={16} />
  </>,
);
