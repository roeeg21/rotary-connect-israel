import { useNavigate } from "@tanstack/react-router";
import { Search } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { useI18n } from "@/lib/i18n";

export function SearchField({ defaultValue = "" }: { defaultValue?: string }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(defaultValue);

  // Keep the field in step when the search changes from a suggestion or the back button
  useEffect(() => setValue(defaultValue), [defaultValue]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const q = value.trim();
    if (!q) {
      inputRef.current?.focus();
      return;
    }
    void navigate({ to: "/search", search: { q } });
  }

  return (
    <form
      onSubmit={onSubmit}
      role="search"
      className="border-input bg-card focus-within:border-primary focus-within:ring-primary flex h-14 w-full items-center gap-2 rounded-lg border ps-4 pe-1.5 focus-within:ring-1"
    >
      <Search className="text-muted-foreground size-5 shrink-0" strokeWidth={1.75} aria-hidden />
      <input
        ref={inputRef}
        type="search"
        enterKeyHint="search"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={t("searchHint")}
        aria-label={t("searchPlaceholder")}
        className="text-foreground placeholder:text-muted-foreground h-full min-w-0 flex-1 bg-transparent text-base text-ellipsis outline-none"
      />
      <button type="submit" className="btn btn-primary shrink-0">
        {t("searchAction")}
      </button>
    </form>
  );
}
