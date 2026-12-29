import { useCallback, useEffect, useRef, type PointerEvent, type RefObject } from "react";

/** Shortest turn from one angle to another, between -180 and 180. */
export const shortest = (delta: number) => ((((delta + 180) % 360) + 360) % 360) - 180;

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Turns a wheel by hand. While held it follows the finger exactly; when let go a spring carries
 * the speed on and settles on a tooth. It can be caught again at any moment. Angles are written
 * straight to the elements by `draw`, so React only renders when a new tooth reaches the front.
 */
export function useWheel(
  ref: RefObject<HTMLElement | null>,
  step: number,
  draw: (turn: number) => void,
) {
  const turn = useRef(0);
  const speed = useRef(0); // degrees per second
  const frame = useRef(0);
  const hold = useRef<{ id: number; x: number; y: number; angle: number; at: number } | null>(null);
  const dragging = useRef(false);

  const stop = () => cancelAnimationFrame(frame.current);

  const turnTo = useCallback(
    (target: number, damping = 22) => {
      stop();
      if (reduced()) {
        turn.current = target;
        speed.current = 0;
        draw(target);
        return;
      }
      let last = performance.now();
      const tick = (now: number) => {
        let left = Math.min(now - last, 64) / 1000;
        last = now;
        while (left > 0) {
          const dt = Math.min(left, 0.008);
          speed.current += (120 * (target - turn.current) - damping * speed.current) * dt;
          turn.current += speed.current * dt;
          left -= dt;
        }
        if (Math.abs(target - turn.current) < 0.05 && Math.abs(speed.current) < 1) {
          turn.current = target;
          speed.current = 0;
          draw(target);
          return;
        }
        draw(turn.current);
        frame.current = requestAnimationFrame(tick);
      };
      frame.current = requestAnimationFrame(tick);
    },
    [draw],
  );

  useEffect(() => stop, []);

  const angleAt = (e: PointerEvent) => {
    const box = ref.current!.getBoundingClientRect();
    const x = e.clientX - (box.left + box.width / 2);
    const y = e.clientY - (box.top + box.height / 2);
    return (Math.atan2(y, x) * 180) / Math.PI;
  };
  const settle = () => turnTo(Math.round(turn.current / step) * step);

  const handlers = {
    onPointerDown(e: PointerEvent) {
      if (hold.current || (e.pointerType === "mouse" && e.button !== 0)) return;
      stop(); // catch it mid-spin
      dragging.current = false;
      hold.current = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        angle: angleAt(e),
        at: performance.now(),
      };
    },
    onPointerMove(e: PointerEvent) {
      const h = hold.current;
      if (!h || h.id !== e.pointerId) return;
      if (!dragging.current) {
        if (Math.hypot(e.clientX - h.x, e.clientY - h.y) < 5) return;
        dragging.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      const angle = angleAt(e);
      const delta = shortest(angle - h.angle);
      const now = performance.now();
      speed.current = (delta / Math.max(now - h.at, 8)) * 1000;
      h.angle = angle;
      h.at = now;
      turn.current += delta;
      draw(turn.current);
    },
    onPointerUp(e: PointerEvent) {
      const h = hold.current;
      if (!h || h.id !== e.pointerId) return;
      hold.current = null;
      if (!dragging.current) {
        speed.current = 0;
        settle();
        return;
      }
      // A finger that rested before lifting has no speed
      if (performance.now() - h.at > 50) speed.current = 0;
      speed.current = Math.max(-900, Math.min(900, speed.current));
      turnTo(Math.round((turn.current + speed.current * 0.3) / step) * step, 17);
    },
    onPointerCancel() {
      hold.current = null;
      speed.current = 0;
      settle();
    },
  };

  return { turn, turnTo, handlers, dragging };
}
