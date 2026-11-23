import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/** Rolling digits: each changed character slides in from above (odometer feel). */
export function Odometer({ value, className }: { value: string; className?: string }) {
  return (
    <span className={cn("inline-flex tabular", className)} aria-label={value}>
      {value.split("").map((ch, i) => (
        <span key={i} className="relative inline-block overflow-hidden">
          <span key={ch} className="inline-block" style={{ animation: "digit-in 360ms var(--ease-spring)" }}>
            {ch}
          </span>
        </span>
      ))}
    </span>
  );
}

/** Animates a number up from 0 (or its previous value) when it changes. */
export function useCountUp(target: number, ms = 700) {
  const [v, setV] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / ms);
      const e = 1 - Math.pow(1 - p, 3);
      setV(a + (target - a) * e);
      if (p < 1) raf = requestAnimationFrame(step);
      else from.current = target;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}
