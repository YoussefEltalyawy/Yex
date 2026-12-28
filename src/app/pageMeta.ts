import { ArchiveIcon, FileTextIcon, GearSixIcon } from "@phosphor-icons/react";
import { useRow } from "@/lib/query";
import type { Route } from "@/lib/store";
import { navItems } from "@/modules/registry";
import type { IconType } from "@/ui/core";

/** A page's name and icon, with subjects and lessons by their own names. */
export function usePageMeta({ name, params }: Route): { title: string; icon?: IconType; badge?: { icon: string; color: string } } {
  const { data: subject } = useRow("subject", name === "subject" ? params.id : undefined);
  const { data: lesson } = useRow("lesson", name === "lesson" ? params.id : undefined);
  const { data: lessonSubject } = useRow("subject", lesson?.subject_id ?? undefined);
  if (name === "subject" && subject) return { title: subject.name, badge: { icon: subject.icon, color: subject.color } };
  if (name === "lesson" && lesson) return { title: lesson.name, badge: lessonSubject ? { icon: lessonSubject.icon, color: lessonSubject.color } : undefined };
  if (name === "settings") return { title: "Settings", icon: GearSixIcon };
  if (name === "archive") return { title: "Archive", icon: ArchiveIcon };
  const nav = navItems.find((n) => n.route === name);
  if (nav) return { title: name === "review" && params.label ? params.label : nav.label, icon: nav.icon };
  return { title: name ? name[0].toUpperCase() + name.slice(1) : "Home", icon: FileTextIcon };
}
