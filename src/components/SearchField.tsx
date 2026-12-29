import { useNavigate } from "@tanstack/react-router";
import { Command } from "cmdk";
import { Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { SearchSuggestions } from "@/components/SearchSuggestions";
import { useAppState } from "@/lib/app-state";
import { useI18n } from "@/lib/i18n";

export function SearchField({
  defaultValue = "",
  onQueryChange,
}: {
  defaultValue?: string;
  onQueryChange?: (query: string) => void;
}) {
  const { t, dir } = useI18n();
  const navigate = useNavigate();
  const { recentSearches } = useAppState();
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const showList = open && (value.trim() !== "" || recentSearches.length > 0);

  // Keep the field in step when the search changes from a suggestion or the back button
  useEffect(() => setValue(defaultValue), [defaultValue]);

  function change(next: string) {
    setValue(next);
    setOpen(true);
    onQueryChange?.(next);
  }

  function submit() {
    const q = value.trim();
    if (!q) {
      inputRef.current?.focus();
      return;
    }
    setOpen(false);
    void navigate({ to: "/search", search: { q } });
  }

  return (
    <Command
      shouldFilter={false}
      loop
      dir={dir}
      role="search"
      label={t("searchPlaceholder")}
      className="relative w-full"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && showList) {
          e.preventDefault();
          setOpen(false);
        }
        // With the list closed there is no highlighted item for Enter to pick
        if (e.key === "Enter" && !showList && e.target === inputRef.current) {
          e.preventDefault();
          submit();
        }
      }}
    >
      <div className="border-foreground bg-card focus-within:border-primary focus-within:ring-primary flex h-16 items-center gap-3 rounded-full border-2 ps-6 pe-2 focus-within:ring-1 in-[.bg-primary]:border-white in-[.bg-primary]:focus-within:border-gold in-[.bg-primary]:focus-within:ring-gold in-[.bg-primary]:focus-within:ring-2">
        <Search className="text-foreground size-6 shrink-0" strokeWidth={2} aria-hidden />
        <Command.Input
          ref={inputRef}
          enterKeyHint="search"
          value={value}
          onValueChange={change}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          placeholder={t("searchHint")}
          aria-label={t("searchPlaceholder")}
          aria-expanded={showList}
          className="placeholder:text-muted-foreground h-full min-w-0 flex-1 bg-transparent text-foreground text-lg text-ellipsis outline-none"
        />
        <button type="button" onClick={submit} className="btn btn-primary min-h-12 shrink-0">
          {t("searchAction")}
        </button>
      </div>
      {showList && (
        <Command.List
          // Keep focus in the field while choosing with the mouse
          onMouseDown={(e) => e.preventDefault()}
          className="pop-in bg-card border-border shadow-raised absolute inset-x-0 top-full z-30 text-foreground mt-2 max-h-[min(24rem,60dvh)] overflow-y-auto rounded-3xl border p-2"
        >
          <SearchSuggestions query={value} onDone={() => setOpen(false)} />
        </Command.List>
      )}
    </Command>
  );
}
