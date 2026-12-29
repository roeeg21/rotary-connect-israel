import { Command } from "cmdk";
import { Search } from "lucide-react";
import { useEffect, useState } from "react";

import { SearchSuggestions } from "@/components/SearchSuggestions";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** Search from any page, also with Cmd/Ctrl+K. Opens instantly: it's a tool, not a moment. */
export function QuickSearch({ className }: { className?: string }) {
  const { t, dir } = useI18n();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "KeyK" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function change(next: boolean) {
    setOpen(next);
    setValue("");
  }

  return (
    <>
      <button
        type="button"
        onClick={() => change(true)}
        aria-label={t("quickSearch")}
        className={cn("btn-icon", className)}
      >
        <Search className="size-5" strokeWidth={2} aria-hidden />
      </button>
      <Dialog open={open} onOpenChange={change}>
        <DialogContent
          dir={dir}
          className="top-[12vh] max-w-xl translate-y-0 gap-0 p-0 data-[state=closed]:animate-none data-[state=open]:animate-none"
        >
          <DialogTitle className="sr-only">{t("quickSearch")}</DialogTitle>
          <DialogDescription className="sr-only">{t("searchPlaceholder")}</DialogDescription>
          <Command shouldFilter={false} loop label={t("quickSearch")}>
            <div className="border-border flex items-center gap-3 border-b ps-5 pe-14">
              <Search className="size-5 shrink-0" strokeWidth={2} aria-hidden />
              <Command.Input
                value={value}
                onValueChange={setValue}
                placeholder={t("searchHint")}
                aria-label={t("searchPlaceholder")}
                className="placeholder:text-muted-foreground h-16 min-w-0 flex-1 bg-transparent text-lg outline-none"
              />
            </div>
            <Command.List className="max-h-[50dvh] overflow-y-auto p-2">
              <SearchSuggestions query={value} onDone={() => change(false)} />
            </Command.List>
          </Command>
        </DialogContent>
      </Dialog>
    </>
  );
}
