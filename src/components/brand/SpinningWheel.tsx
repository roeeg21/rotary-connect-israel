import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { RotaryWheel } from "@/components/brand/RotaryMark";
import { useI18n } from "@/lib/i18n";
import { useSpin } from "@/lib/use-spin";
import { cn } from "@/lib/utils";

/**
 * The Rotary wheel, turning slowly, for blue backgrounds. It rolls in fast when the page opens,
 * can be spun by hand, and gets a push whenever `pulse` changes, such as on each typed letter.
 */
export function SpinningWheel({
  pulse,
  className,
  wheelClassName,
}: {
  pulse?: string;
  className?: string;
  wheelClassName?: string;
}) {
  const { t } = useI18n();
  const wheel = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const { push, handlers } = useSpin(wheel, 10, paused);

  // Runs once on opening too, which is the roll-in
  const opened = useRef(false);
  useEffect(() => {
    push(opened.current ? 90 : 260);
    opened.current = true;
  }, [pulse, push]);

  return (
    <div className={cn("relative", className)}>
      <div
        {...handlers}
        // Clipped to the circle, so the turning corners never widen the page
        className={cn(
          "aspect-square cursor-grab touch-pan-y overflow-hidden rounded-full select-none active:cursor-grabbing",
          wheelClassName,
        )}
        aria-hidden
      >
        <div ref={wheel} data-wheel className="pointer-events-none size-full will-change-transform">
          <RotaryWheel className="size-full" />
        </div>
      </div>
      <button
        type="button"
        onClick={() => setPaused(!paused)}
        aria-label={paused ? t("playWheel") : t("pauseWheel")}
        className="bg-primary absolute end-5 bottom-4 inline-flex size-11 items-center justify-center rounded-full border border-white/60 text-white transition-[scale] duration-150 ease-out hover:border-white focus-visible:outline-white active:scale-95 motion-reduce:hidden lg:end-0 lg:bottom-0"
      >
        {paused ? (
          <Play className="size-4 fill-current" aria-hidden />
        ) : (
          <Pause className="size-4 fill-current" aria-hidden />
        )}
      </button>
    </div>
  );
}
