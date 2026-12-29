import { useRef } from "react";

import { initials } from "@/components/PersonAvatar";
import { members, type Bi } from "@/data/members";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** The Rotary wheel has 24 teeth, so 24 members stand in for them. */
const TEETH = 24;
const STEP = 360 / TEETH;
const RADIUS = 45;
const MAX_LIT = 7;

export type WheelPerson = { id: string; name: Bi };
const base: WheelPerson[] = members.slice(0, TEETH);

/** Shortest turn from one angle to another, between -180 and 180. */
const shortest = (delta: number) => ((((delta + 180) % 360) + 360) % 360) - 180;

/** Seats the matches side by side around the tooth that needs the smallest turn to reach the front. */
function gather(matches: WheelPerson[], front: number, turn: number) {
  const seated = [...base];
  const distance = (slot: number) => shortest(front - slot * STEP - turn);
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
    const offset = n % 2 ? (n + 1) / 2 : -n / 2;
    const slot = (lead + offset + TEETH) % TEETH;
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

/**
 * Members arranged as the teeth of the Rotary wheel. Give it matches and it turns them to
 * the front and lights them gold. Purely visual: results are always written out elsewhere.
 */
export function PeopleWheel({
  matches,
  front,
  onBlue = false,
  className,
}: {
  matches?: WheelPerson[] | undefined;
  /** Where the front is, in degrees clockwise from the top. */
  front: number;
  onBlue?: boolean;
  className?: string;
}) {
  const { lang } = useI18n();
  const rotation = useRef(front);
  const active = !!matches?.length;
  let seated = base;
  if (active) {
    const next = gather(matches, front, rotation.current);
    seated = next.seated;
    rotation.current = next.turn;
  }
  const turn = rotation.current;

  return (
    <div className={cn("wheel-in @container aspect-square select-none", className)} aria-hidden>
      <img
        src="/app_logo.png"
        alt=""
        className={cn(
          "absolute top-1/2 left-1/2 w-[17cqw] -translate-1/2 rounded-full",
          !onBlue && "mix-blend-multiply",
        )}
      />
      <div
        className="absolute inset-0 transition-transform duration-500 ease-in-out"
        style={{ transform: `rotate(${turn}deg)` }}
      >
        {seated.map((member, i) => {
          const lit = active && matches.some((m) => m.id === member.id);
          return (
            <span key={i} className="absolute size-0" style={polar(i)}>
              <span
                className={cn(
                  "absolute flex size-[9.6cqw] items-center justify-center rounded-full text-[3cqw] font-bold transition-[transform,background-color,color] duration-500 ease-in-out",
                  lit
                    ? "bg-gold text-gold-foreground"
                    : active
                      ? onBlue
                        ? "bg-white/15 text-white"
                        : "bg-primary-soft text-primary"
                      : onBlue
                        ? "text-primary bg-white"
                        : "bg-primary text-primary-foreground",
                )}
                style={{
                  left: "-4.8cqw",
                  top: "-4.8cqw",
                  transform: `rotate(${-turn}deg) scale(${lit ? 1.18 : 1})`,
                }}
              >
                {initials(member.name[lang])}
              </span>
            </span>
          );
        })}
      </div>
    </div>
  );
}
