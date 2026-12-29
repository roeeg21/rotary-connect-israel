import { useLayoutEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

const useIsoLayoutEffect = typeof window === "undefined" ? () => {} : useLayoutEffect;
const item =
  "flex min-h-11 items-center rounded-full px-4 text-sm font-semibold whitespace-nowrap sm:px-5";

/**
 * A choice between views. The selected look is a second copy of the row, clipped to the active
 * button, so background and text colour move together as one piece.
 */
export function SlidingTabs<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  const row = useRef<HTMLDivElement>(null);
  const [clip, setClip] = useState<string>();

  useIsoLayoutEffect(() => {
    const el = row.current;
    if (!el) return;
    const measure = () => {
      const active = el.querySelector<HTMLElement>("[aria-pressed=true]");
      if (!active) return;
      const left = active.offsetLeft;
      const right = el.offsetWidth - left - active.offsetWidth;
      setClip(`inset(4px ${right}px 4px ${left}px round 999px)`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [value, options]);

  return (
    <div
      className={cn("-mx-5 overflow-x-auto px-5 [scrollbar-width:none] sm:mx-0 sm:px-0", className)}
    >
      <div
        ref={row}
        role="group"
        aria-label={label}
        className="bg-secondary relative inline-flex rounded-full p-1"
      >
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={o.value === value}
            onClick={() => onChange(o.value)}
            className={cn(item, !clip && o.value === value && "bg-primary text-primary-foreground")}
          >
            {o.label}
          </button>
        ))}
        {clip && (
          <div
            aria-hidden
            className="bg-primary text-primary-foreground pointer-events-none absolute inset-0 inline-flex rounded-full p-1 transition-[clip-path] duration-250 ease-in-out"
            style={{ clipPath: clip }}
          >
            {options.map((o) => (
              <span key={o.value} className={item}>
                {o.label}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
