/** The large tinted circle and dotted arc of rotary.org. Place inside a relative, clipped section. */
export function Shapes() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      <div className="absolute -start-24 -top-40 size-[26rem] rounded-full bg-white/[0.06]" />
      <svg className="text-sky/50 absolute -end-32 -bottom-52 size-[30rem]" viewBox="0 0 200 200">
        <circle
          cx="100"
          cy="100"
          r="98"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinecap="round"
          strokeDasharray="0 6"
        />
      </svg>
    </div>
  );
}
