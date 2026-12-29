import { Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { RotaryWheel } from "@/components/brand/RotaryMark";
import { initials } from "@/components/PersonAvatar";
import { members, type Bi } from "@/data/members";
import { useI18n } from "@/lib/i18n";
import { shortest, useWheel } from "@/lib/use-wheel";
import { cn } from "@/lib/utils";

/** The Rotary wheel has 24 teeth, so 24 members stand in for them. The front is at the top. */
const TEETH = 24;
const STEP = 360 / TEETH;
const RADIUS = 44;
const MAX_LIT = 7;
const mod = (n: number) => ((n % TEETH) + TEETH) % TEETH;

export type WheelPerson = {
  id: string;
  profileId: string;
  name: Bi;
  role?: Bi | undefined;
  city?: Bi | undefined;
};
const base: WheelPerson[] = members.slice(0, TEETH).map((m) => ({
  id: m.id,
  profileId: m.id,
  name: m.name,
  role: m.position,
  city: m.city,
}));

/** Seats the matches side by side around the tooth that needs the smallest turn to reach the front. */
function gather(matches: WheelPerson[], turn: number) {
  const seated = [...base];
  const distance = (slot: number) => shortest(-slot * STEP - turn);
  const slots = base.map((_, i) => i);
  const own = slots.filter((i) => matches.some((m) => m.id === base[i]?.id));
  const lead = (own.length ? own : slots).reduce((a, b) =>
    Math.abs(distance(b)) < Math.abs(distance(a)) ? b : a,
  );
  // Whoever already sits at the lead tooth stays there
  const ordered = [...matches].sort(
    (a, b) => Number(b.id === base[lead]?.id) - Number(a.id === base[lead]?.id),
  );
  ordered.slice(0, MAX_LIT).forEach((person, n) => {
    const slot = mod(lead + (n % 2 ? (n + 1) / 2 : -n / 2));
    const from = seated.findIndex((p) => p.id === person.id);
    const displaced = seated[slot];
    if (from >= 0 && displaced) seated[from] = displaced;
    seated[slot] = person;
  });
  return { seated, turn: turn + distance(lead) };
}

const polar = (index: number) => {
  const angle = (index * STEP * Math.PI) / 180;
  return {
    left: `${(50 + RADIUS * Math.sin(angle)).toFixed(3)}%`,
    top: `${(50 - RADIUS * Math.cos(angle)).toFixed(3)}%`,
  };
};

const NONE: WheelPerson[] = [];

/**
 * Members as the teeth of the Rotary wheel, for blue backgrounds. Drag or flick it, or pick
 * someone, to bring them into the gold ring at the front. Matches gather there and light gold.
 *
 * The people themselves are hidden from assistive tech and the tab order: the buttons and the
 * live text in the middle offer the same thing without 24 stops.
 */
export function PeopleWheel({
  matches = NONE,
  matchCount = 0,
  hideMatches = false,
  details = true,
  className,
  detailsClassName,
}: {
  matches?: WheelPerson[];
  matchCount?: number;
  /** Guests see how many people match, not who. */
  hideMatches?: boolean;
  /** Show the person at the front in the middle; otherwise the Rotary emblem. */
  details?: boolean;
  className?: string;
  detailsClassName?: string;
}) {
  const { lang, dir, t } = useI18n();
  const wheel = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const discs = useRef<(HTMLSpanElement | null)[]>([]);
  const [front, setFront] = useState(0);
  const [hovered, setHovered] = useState<number | null>(null);
  const [touched, setTouched] = useState(false);
  const [seated, setSeated] = useState(base);

  const draw = useCallback((turn: number) => {
    if (ring.current) ring.current.style.transform = `rotate(${turn}deg)`;
    for (const disc of discs.current) if (disc) disc.style.transform = `rotate(${-turn}deg)`;
    setFront(mod(Math.round(-turn / STEP)));
  }, []);
  const { turn, turnTo, handlers, dragging } = useWheel(wheel, STEP, draw);

  const key = matches.map((m) => m.id).join();
  useEffect(() => {
    if (!matches.length) {
      setSeated(base);
      return;
    }
    const next = gather(matches, turn.current);
    setSeated(next.seated);
    setHovered(null);
    turnTo(next.turn);
    // `key` stands for the list, which is a new array on every keystroke
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, turnTo]);

  const active = matches.length > 0;
  const secret = active && hideMatches;
  const person = seated[hovered ?? front];
  const bringToFront = (slot: number) => {
    setTouched(true);
    setHovered(null);
    turnTo(turn.current + shortest(-slot * STEP - turn.current));
  };
  /** Settle on whole teeth even when pressed again mid-turn. */
  const move = (by: number) => bringToFront(mod(front + by));

  return (
    <div className={cn("@container relative aspect-square select-none", className)}>
      <div
        ref={wheel}
        {...handlers}
        onPointerMove={(e) => {
          handlers.onPointerMove(e);
          if (dragging.current && !touched) setTouched(true);
          if (dragging.current && hovered !== null) setHovered(null);
        }}
        className="wheel-in absolute inset-0 cursor-grab touch-pan-y rounded-full active:cursor-grabbing"
        aria-hidden
      >
        <div ref={ring} className="absolute inset-0 will-change-transform">
          {seated.map((p, i) => {
            const lit = active && matches.some((m) => m.id === p.id);
            return (
              <span key={i} className="absolute size-0" style={polar(i)}>
                <span
                  ref={(el) => {
                    discs.current[i] = el;
                  }}
                  className="absolute -top-[4.9cqw] -left-[4.9cqw] size-[9.8cqw]"
                >
                  <span
                    data-disc={p.id}
                    onClick={() => !dragging.current && bringToFront(i)}
                    onPointerEnter={(e) =>
                      e.pointerType === "mouse" && !e.buttons && !secret && setHovered(i)
                    }
                    onPointerLeave={() => setHovered(null)}
                    className={cn(
                      "flex size-full items-center justify-center rounded-full text-[3cqw] font-bold transition-[scale,background-color,color] duration-200 ease-out active:scale-95",
                      hovered === i && "scale-110",
                      lit
                        ? "bg-gold text-gold-foreground"
                        : active
                          ? "bg-white/15 text-white"
                          : "text-primary bg-white",
                    )}
                  >
                    {initials(p.name[lang])}
                  </span>
                </span>
              </span>
            );
          })}
        </div>
        {/* The front: people turn into this ring */}
        <svg
          className="text-gold pointer-events-none absolute top-[6%] left-1/2 w-[14cqw] -translate-1/2"
          viewBox="0 0 100 100"
        >
          <circle
            cx="50"
            cy="50"
            r="47"
            fill="none"
            stroke="currentColor"
            strokeWidth="4"
            strokeDasharray="8.2 6.56"
          />
        </svg>
      </div>

      {details ? (
        <div
          role="group"
          aria-label={t("wheelLabel")}
          className={cn(
            "absolute left-1/2 flex w-[17rem] -translate-1/2 flex-col items-center text-center",
            detailsClassName,
          )}
        >
          <div aria-live="polite" className="flex min-h-[7.25rem] flex-col justify-end">
            {secret ? (
              <>
                <p className="font-heading text-2xl font-semibold">
                  {matchCount === 1 ? t("matchOne") : `${matchCount} ${t("match")}`}
                </p>
                <p className="mt-1">{t("matchGuest")}</p>
              </>
            ) : (
              person && (
                <>
                  <p className="font-heading text-2xl leading-tight font-semibold sm:text-3xl">
                    {person.name[lang]}
                  </p>
                  <p className="mt-1 font-semibold">{person.role?.[lang]}</p>
                  <p className="text-white/85">{person.city?.[lang]}</p>
                </>
              )
            )}
          </div>
          {!secret && person && (
            <div className="mt-4 flex items-center gap-2" dir="ltr">
              <button
                type="button"
                onClick={() => move(-1)}
                aria-label={t(dir === "rtl" ? "nextPerson" : "previousPerson")}
                className={arrow}
              >
                <ChevronLeft className="size-5" aria-hidden />
              </button>
              <Link
                to="/profile/$id"
                params={{ id: person.profileId }}
                viewTransition
                className="btn btn-sky focus-visible:outline-white"
              >
                {t("toProfile")}
              </Link>
              <button
                type="button"
                onClick={() => move(1)}
                aria-label={t(dir === "rtl" ? "previousPerson" : "nextPerson")}
                className={arrow}
              >
                <ChevronRight className="size-5" aria-hidden />
              </button>
            </div>
          )}
          <p
            className={cn(
              "mt-3 text-sm text-white/85 transition-opacity duration-200",
              (touched || active) && "opacity-0",
            )}
          >
            {t("wheelHint")}
          </p>
        </div>
      ) : (
        <RotaryWheel className="pointer-events-none absolute top-1/2 left-1/2 w-[24cqw] -translate-1/2" />
      )}
    </div>
  );
}

const arrow =
  "inline-flex size-11 items-center justify-center rounded-full border border-white/50 transition-[background-color,scale] duration-150 ease-out hover:bg-white/15 focus-visible:outline-white active:scale-95";
