import { Link } from "@tanstack/react-router";
import { Bookmark } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";

import { PersonAvatar } from "@/components/PersonAvatar";
import type { Member } from "@/data/members";
import { useAppState } from "@/lib/app-state";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** Marks the avatar being opened, so it can travel to its place on the profile. */
function markAvatar(e: MouseEvent<HTMLElement>) {
  const avatar = e.currentTarget
    .closest("[data-person]")
    ?.querySelector<HTMLElement>("[data-avatar]");
  if (avatar) avatar.style.viewTransitionName = "person";
}

/** Covers its whole [data-person] parent; anything else clickable sits above it. */
function PersonLink({ id, name }: { id: string; name: string }) {
  return (
    <Link
      to="/profile/$id"
      params={{ id }}
      viewTransition
      onClick={markAvatar}
      className="after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:rounded-lg focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
    >
      {name}
    </Link>
  );
}

export function SaveButton({
  id,
  name,
  className,
}: {
  id: string;
  name: string;
  className?: string;
}) {
  const { t } = useI18n();
  const { isSaved, toggleSaved } = useAppState();
  const saved = isSaved(id);

  return (
    <button
      type="button"
      onClick={() => toggleSaved(id)}
      aria-label={`${saved ? t("removeSaved") : t("save")}: ${name}`}
      className={cn("btn-icon", saved && "text-primary", className)}
    >
      <Bookmark className={cn("size-5", saved && "fill-current")} strokeWidth={1.75} aria-hidden />
    </button>
  );
}

export function PersonList({ children }: { children: ReactNode }) {
  return (
    <ul data-people className="border-foreground divide-border divide-y border-t-2">
      {children}
    </ul>
  );
}

/** One line of the directory: who, what they do, where they are. For comparing people. */
export function PersonRow({
  profileId,
  name,
  photo,
  role,
  company,
  details,
  savable = true,
}: {
  profileId: string;
  name: string;
  photo?: string | undefined;
  role?: string | undefined;
  company?: string | undefined;
  details: (string | null | undefined)[];
  savable?: boolean;
}) {
  const meta = details.filter(Boolean) as string[];

  return (
    <li
      data-person
      className="hover:before:bg-secondary/70 relative isolate flex items-start gap-4 py-5 before:absolute before:-inset-x-3 before:inset-y-1.5 before:-z-10 before:rounded-lg before:transition-colors before:duration-150 md:items-center md:gap-6"
    >
      <PersonAvatar name={name} photo={photo} />
      <div className="grid min-w-0 flex-1 gap-x-8 gap-y-1 md:grid-cols-[1.1fr_1.3fr_1fr] md:items-center">
        <h3 className="text-xl">
          <PersonLink id={profileId} name={name} />
        </h3>
        <div className="text-[15px] leading-snug">
          {role && <p className="font-semibold">{role}</p>}
          {company && (
            <p>
              <bdi>{company}</bdi>
            </p>
          )}
        </div>
        <div className="text-muted-foreground flex flex-wrap gap-x-4 text-sm md:block">
          {meta.map((item) => (
            <p key={item}>
              <bdi>{item}</bdi>
            </p>
          ))}
        </div>
      </div>
      <div className="relative z-10 -my-1 w-11 shrink-0">
        {savable && <SaveButton id={profileId} name={name} />}
      </div>
    </li>
  );
}

/** A Rotary name badge: club on the band, name large, what they do. For meeting people. */
export function PersonBadge({ member, className }: { member: Member; className?: string }) {
  const { lang } = useI18n();
  const name = member.name[lang];

  return (
    <li
      data-person
      className={cn(
        "bg-card border-border hover:border-primary relative flex flex-col overflow-hidden rounded-3xl border transition-[border-color,transform] duration-150 ease-out has-[a:active]:scale-[0.98]",
        className,
      )}
    >
      <div className="bg-primary text-primary-foreground flex min-h-12 items-center justify-between gap-2 ps-5 pe-1">
        <p className="truncate text-sm font-semibold">{member.clubName[lang]}</p>
        <SaveButton
          id={member.id}
          name={name}
          className="text-primary-foreground hover:text-primary-foreground focus-visible:outline-primary-foreground relative z-10 hover:bg-white/15"
        />
      </div>
      <div className="flex flex-1 flex-col p-5">
        <h3 className="text-2xl">
          <PersonLink id={member.id} name={name} />
        </h3>
        <p className="mt-1 font-semibold">{member.position[lang]}</p>
        <div className="mt-auto flex items-end justify-between gap-4 pt-6">
          <div className="text-muted-foreground min-w-0 text-sm">
            <p className="truncate">
              <bdi>{member.company}</bdi>
            </p>
            <p>{member.city[lang]}</p>
          </div>
          <PersonAvatar name={name} photo={member.photo} />
        </div>
      </div>
    </li>
  );
}
