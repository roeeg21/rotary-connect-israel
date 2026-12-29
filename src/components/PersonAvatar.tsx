import { cn } from "@/lib/utils";

function initials(name: string) {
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
  size?: "sm" | "md" | "lg" | "xl";
  className?: string | undefined;
}) {
  const dims = {
    sm: "size-9 text-xs",
    md: "size-12 text-sm",
    lg: "size-16 text-lg",
    xl: "size-20 text-2xl sm:size-24",
  }[size];

  return (
    <span
      className={cn(
        "bg-primary-soft text-primary font-heading inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold select-none",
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
