import { Checkbox } from "@/components/ui/checkbox";
import type { PrivacyChoices } from "@/lib/registration-input";

const TEXT = {
  allowSearch: {
    he: "חברי רוטרי מחוברים יכולים למצוא אותי בחיפוש",
    en: "Signed-in Rotary members can find me in search",
  },
  showEmail: { he: "להציג להם את הדוא״ל שלי", en: "Show them my email" },
  showPhone: { he: "להציג להם את הטלפון שלי", en: "Show them my phone number" },
  showFamilyInfo: {
    he: "להציג להם את העיסוק של בת או בן הזוג ושל ילדים מגיל 28",
    en: "Show them what my partner and children aged 28 and over do",
  },
} as const;

export function PrivacyFields({
  language,
  value,
  onChange,
  showFamily = true,
  disabled = false,
}: {
  language: "he" | "en";
  value: PrivacyChoices;
  onChange: (value: PrivacyChoices) => void;
  showFamily?: boolean;
  disabled?: boolean;
}) {
  const keys = (Object.keys(TEXT) as (keyof PrivacyChoices)[]).filter(
    (key) => showFamily || key !== "showFamilyInfo",
  );
  return (
    <div className="space-y-1">
      {keys.map((key) => (
        <CheckboxRow
          key={key}
          id={`privacy-${key}`}
          label={TEXT[key][language]}
          checked={value[key]}
          onChange={(checked) => onChange({ ...value, [key]: checked })}
          // The other choices only matter for people who can be found.
          disabled={disabled || (key !== "allowSearch" && !value.allowSearch)}
        />
      ))}
    </div>
  );
}

export function CheckboxRow({
  id,
  label,
  checked,
  onChange,
  disabled,
  required,
}: {
  id: string;
  label: React.ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  required?: boolean;
}) {
  return (
    <div className="flex min-h-11 items-center gap-3">
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={(next) => onChange(next === true)}
        disabled={disabled}
        aria-required={required}
      />
      <label
        htmlFor={id}
        className={`flex-1 py-2 text-sm ${disabled ? "text-muted-foreground" : "cursor-pointer"}`}
      >
        {label}
        {required && <span className="text-destructive ms-1">*</span>}
      </label>
    </div>
  );
}
