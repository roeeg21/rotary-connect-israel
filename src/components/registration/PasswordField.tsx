import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";

export function PasswordField({
  id,
  language,
  label,
  hint,
  value,
  onChange,
  autoComplete,
}: {
  id: string;
  language: "he" | "en";
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: "new-password" | "current-password";
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      <div className="relative mt-1.5">
        <input
          id={id}
          type={visible ? "text" : "password"}
          dir="ltr"
          required
          maxLength={128}
          autoComplete={autoComplete}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-describedby={hint ? `${id}-hint` : undefined}
          className="field h-12 rtl:pr-3 rtl:pl-12 rtl:text-right ltr:pr-12"
        />
        <button
          type="button"
          onClick={() => setVisible(!visible)}
          aria-label={language === "he" ? "הצגת הסיסמה" : "Show password"}
          aria-pressed={visible}
          className="btn-icon absolute end-0 top-1/2 -translate-y-1/2"
        >
          {visible ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
        </button>
      </div>
      {hint && (
        <p id={`${id}-hint`} className="text-muted-foreground mt-1.5 text-xs">
          {hint}
        </p>
      )}
    </div>
  );
}
