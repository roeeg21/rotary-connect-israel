import { useCallback, useEffect, useRef, type PointerEvent, type RefObject } from "react";

/** Shortest turn from one angle to another, between -180 and 180. */
const shortest = (delta: number) => ((((delta + 180) % 360) + 360) % 360) - 180;

const MAX_SPEED = 720;
/** Seconds for a push to fade to about a third. */
const FADE = 0.9;

/**
 * Keeps an element turning. It idles at a steady speed (degrees per second), can be pushed
 * faster, and can be held and flicked by hand; every push eases back to the idle speed.
 * Angles are written straight to the element, so React never renders while it turns.
 * With reduced motion it only moves while someone is dragging it.
 */
export function useSpin(ref: RefObject<HTMLElement | null>, idle: number, paused: boolean) {
  const angle = useRef(0);
  const speed = useRef(0);
  const hold = useRef<{ id: number; angle: number; at: number } | null>(null);
  const still = useRef(false);

  const draw = useCallback(() => {
    if (ref.current) ref.current.style.transform = `rotate(${angle.current}deg)`;
  }, [ref]);

  const push = useCallback((by: number) => {
    if (still.current) return;
    speed.current = Math.min(MAX_SPEED, speed.current + by);
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let last = 0;
    let visible = false;

    const tick = (now: number) => {
      const dt = Math.min(now - last, 64) / 1000;
      last = now;
      if (!hold.current) {
        const target = paused ? 0 : idle;
        speed.current += (target - speed.current) * (1 - Math.exp(-dt / FADE));
        angle.current = (angle.current + speed.current * dt) % 360;
        draw();
      }
      frame = requestAnimationFrame(tick);
    };
    const update = () => {
      cancelAnimationFrame(frame);
      still.current = query.matches || paused;
      if (query.matches) speed.current = 0;
      else if (visible) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    };
    // No work while it is scrolled out of view
    const observer = new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting;
      update();
    });
    observer.observe(el);
    query.addEventListener("change", update);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      query.removeEventListener("change", update);
    };
  }, [ref, idle, paused, draw]);

  const angleAt = (e: PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - (box.left + box.width / 2);
    const y = e.clientY - (box.top + box.height / 2);
    return (Math.atan2(y, x) * 180) / Math.PI;
  };

  const handlers = {
    onPointerDown(e: PointerEvent) {
      if (hold.current || (e.pointerType === "mouse" && e.button !== 0)) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      hold.current = { id: e.pointerId, angle: angleAt(e), at: performance.now() };
      speed.current = 0;
    },
    onPointerMove(e: PointerEvent) {
      const h = hold.current;
      if (!h || h.id !== e.pointerId) return;
      const next = angleAt(e);
      const delta = shortest(next - h.angle);
      const now = performance.now();
      speed.current = (delta / Math.max(now - h.at, 8)) * 1000;
      h.angle = next;
      h.at = now;
      angle.current += delta;
      draw();
    },
    onPointerUp(e: PointerEvent) {
      const h = hold.current;
      if (!h || h.id !== e.pointerId) return;
      hold.current = null;
      // A finger that rested before lifting has no speed
      if (performance.now() - h.at > 50) speed.current = 0;
      speed.current = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, speed.current));
    },
    onPointerCancel(e: PointerEvent) {
      if (hold.current?.id !== e.pointerId) return;
      hold.current = null;
      speed.current = 0;
    },
  };

  return { push, handlers };
}
