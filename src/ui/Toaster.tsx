import { WarningCircleIcon } from "@phosphor-icons/react";
import { dismiss, useToasts } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { Icon } from "./core";
import { MotionList } from "./Motion";

export function Toaster() {
  const items = useToasts((s) => s.items);
  return (
    <div className="pointer-events-none fixed bottom-5 left-1/2 z-[60] flex -translate-x-1/2 flex-col items-center">
      <MotionList clip={false}>
        {items.map((t) => (
          <div
            key={t.id}
            className={cn(
              "anim-rise pointer-events-auto mt-2 flex h-9 items-center gap-3 rounded-xl glass pl-3.5 pr-1.5 text-sm text-fg shadow-pop",
              !t.action && "pr-3.5",
            )}
          >
            {t.tone === "danger" && <Icon icon={WarningCircleIcon} size={16} weight="fill" className="-mr-1 text-danger" />}
            <span className="max-w-[420px] truncate">{t.message}</span>
            {t.action && (
              <button
                className="h-6 rounded-md px-2 text-sm font-semibold text-accent transition-colors hover:bg-hover"
                onClick={() => {
                  t.action!.run();
                  dismiss(t.id);
                }}
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </MotionList>
    </div>
  );
}
