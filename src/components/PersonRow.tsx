import { Link } from "@tanstack/react-router";
import { Bookmark } from "lucide-react";
import type { ReactNode } from "react";

import { PersonAvatar } from "@/components/PersonAvatar";
import { useAppState } from "@/lib/app-state";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** One bordered sheet of people, divided like a contacts list. */
export function PersonList({ children }: { children: ReactNode }) {
  return <ul className="sheet-surface divide-border divide-y overflow-hidden">{children}</ul>;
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
    <li className="hover:bg-secondary/60 relative flex items-start gap-4 p-4 transition-colors sm:px-5">
      <PersonAvatar name={name} photo={photo} />
      <div className="min-w-0 flex-1">
        <h3 className="text-base">
          {/* The link covers the whole row; the save button sits above it */}
          <Link
            to="/profile/$id"
            params={{ id: profileId }}
            className="after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:rounded-md focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
          >
            {name}
          </Link>
        </h3>
        {role && <p className="text-sm">{role}</p>}
        {company && (
          <p className="text-sm">
            <bdi>{company}</bdi>
          </p>
        )}
        {meta.length > 0 && (
          <p className="text-muted-foreground mt-1 flex flex-wrap gap-x-4 text-[13px]">
            {meta.map((item) => (
              <bdi key={item}>{item}</bdi>
            ))}
          </p>
        )}
      </div>
      {savable && <SaveButton id={profileId} name={name} className="relative z-10 -my-1 -me-2" />}
    </li>
  );
}
