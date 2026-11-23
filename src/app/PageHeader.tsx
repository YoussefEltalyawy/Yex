import { Add01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { Fragment, type ReactNode } from "react";
import { navigate } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Icon } from "@/ui/core";

export interface Crumb {
  label: ReactNode;
  route?: [string, Record<string, string>?];
  lead?: ReactNode;
}

/** Draggable top bar of the content panel: history, breadcrumbs, page actions. */
export function PageHeader({ crumbs, actions, className, transparent, onAdd, addLabel = "New" }: { crumbs: Crumb[]; actions?: ReactNode; className?: string; transparent?: boolean; onAdd?: () => void; addLabel?: string }) {
  if (crumbs.length === 1 && !crumbs[0].lead)
    return (
      <header className={cn("relative z-10 flex h-[60px] shrink-0 items-center gap-3 px-6", !transparent && "bg-canvas", className)}>
        {onAdd && (
          <button onClick={onAdd} title={addLabel} className="grid size-8 place-items-center rounded-[10px] bg-surface text-fg shadow-raised transition-transform hover:scale-105 active:scale-95">
            <Icon icon={Add01Icon} size={16} strokeWidth={2.2} />
          </button>
        )}
        <h1 className="text-[22px] font-semibold tracking-[-0.02em]">{crumbs[0].label}</h1>
        <div className="flex-1" />
        {actions && <div className="flex items-center gap-1.5">{actions}</div>}
      </header>
    );
  return (
    <header className={cn("relative z-10 flex h-11 shrink-0 items-center gap-1 px-5", !transparent && "bg-canvas", className)}>
      <nav className="flex min-w-0 items-center gap-0.5 text-base">
        {crumbs.map((c, i) => (
          <Fragment key={i}>
            {i > 0 && <Icon icon={ArrowRight01Icon} size={13} className="text-fg-4" />}
            <button
              disabled={!c.route}
              onClick={() => c.route && navigate(c.route[0], c.route[1])}
              className={cn(
                "flex h-7 min-w-0 items-center gap-1.5 rounded-md px-1.5 transition-colors",
                i === crumbs.length - 1 ? "font-medium text-fg" : "text-fg-3 hover:bg-hover hover:text-fg",
                !c.route && "pointer-events-none",
              )}
            >
              {c.lead}
              <span className="truncate" dir="auto">
                {c.label}
              </span>
            </button>
          </Fragment>
        ))}
      </nav>
      <div className="flex-1" />
      {actions && <div className="flex items-center gap-1.5">{actions}</div>}
    </header>
  );
}

/** Standard scrollable page body with a comfortable reading width. */
export function PageBody({ children, className, wide }: { children: ReactNode; className?: string; wide?: boolean }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className={cn("mx-auto px-8 pb-16 pt-4", wide ? "max-w-[1180px]" : "max-w-[860px]", className)}>{children}</div>
    </div>
  );
}

export function PageTitle({ children, sub, lead, action }: { children: ReactNode; sub?: ReactNode; lead?: ReactNode; action?: ReactNode }) {
  return (
    <div className="anim-rise mb-6 flex items-end justify-between gap-4">
      <div className="min-w-0">
        {lead && <div className="mb-3">{lead}</div>}
        <h1 className="font-quote text-[28px] font-semibold leading-tight tracking-[-0.02em]" dir="auto">
          {children}
        </h1>
        {sub && <div className="mt-1 text-base text-fg-3">{sub}</div>}
      </div>
      {action}
    </div>
  );
}
