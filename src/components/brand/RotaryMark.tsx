/** Decorative: always shown beside the written name. */
export function RotaryWheel({ className = "h-6 w-6" }: { className?: string }) {
  return <img src="/rotary-wheel.svg" alt="" className={className} />;
}

export function Logo() {
  return (
    <span className="inline-flex items-center gap-2.5" dir="ltr">
      <RotaryWheel className="size-10 shrink-0" />
      <span className="flex flex-col leading-none whitespace-nowrap">
        <span className="font-heading text-[17px] font-bold tracking-tight">Rotary Connect</span>
        <span className="mt-1 hidden text-xs text-white/80 sm:block">Israel, District 2490</span>
      </span>
    </span>
  );
}
