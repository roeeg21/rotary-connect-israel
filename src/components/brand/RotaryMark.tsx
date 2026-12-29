/** Decorative: always shown beside the written name. */
export function RotaryWheel({ className = "h-6 w-6" }: { className?: string }) {
  return <img src="/app_logo.png" alt="" className={className} />;
}

export function Logo() {
  return (
    <span className="inline-flex items-center gap-2.5" dir="ltr">
      <RotaryWheel className="size-9 shrink-0 mix-blend-multiply" />
      <span className="flex flex-col leading-none whitespace-nowrap">
        <span className="font-heading text-primary text-[17px] font-extrabold tracking-tight">
          Rotary Connect
        </span>
        <span className="text-muted-foreground mt-1 hidden text-xs sm:block">
          Israel, District 2490
        </span>
      </span>
    </span>
  );
}
