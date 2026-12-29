import { cn } from "@/lib/utils";

export function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("");
}

/** Decorative: the person's name is always written next to the avatar. */
export function PersonAvatar({
  name,
  photo,
  size = "md",
  className,
}: {
  name: string;
  photo?: string | undefined;
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  className?: string | undefined;
}) {
  const dims = {
    xs: "size-8 text-[11px]",
    sm: "size-9 text-xs",
    md: "size-14 text-base",
    lg: "size-20 text-2xl",
    xl: "size-24 text-3xl sm:size-32 sm:text-4xl",
  }[size];

  return (
    <span
      data-avatar
      className={cn(
        "bg-primary text-primary-foreground font-heading inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-bold select-none",
        dims,
        className,
      )}
      aria-hidden
    >
      {photo ? (
        <img src={photo} alt="" className="h-full w-full object-cover" loading="lazy" />
      ) : (
        initials(name)
      )}
    </span>
  );
}
