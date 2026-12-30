import { useEffect, useRef } from "react";

import { CODE_LENGTH } from "@/lib/auth-shared";

/** One field for the emailed code: pasting, phone autofill and screen readers all just work. */
export function CodeInput({
  id,
  label,
  value,
  onChange,
  onComplete,
  disabled,
  errorId,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (code: string) => void;
  onComplete: (code: string) => void;
  disabled?: boolean;
  /** Id of the visible error message, when there is one. */
  errorId?: string | undefined;
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!disabled) input.current?.focus();
  }, [disabled]);

  return (
    <div>
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      <input
        ref={input}
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        dir="ltr"
        value={value}
        onChange={(event) => {
          const code = event.target.value.replace(/\D/g, "").slice(0, CODE_LENGTH);
          onChange(code);
          if (code.length === CODE_LENGTH && code !== value) onComplete(code);
        }}
        disabled={disabled}
        aria-invalid={!!errorId}
        aria-describedby={errorId}
        className="field mt-1.5 h-14 text-center text-2xl font-bold tracking-[0.4em] tabular-nums"
      />
    </div>
  );
}
