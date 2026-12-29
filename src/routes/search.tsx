import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { SlidersHorizontal } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";

import { PersonList } from "@/components/PersonRow";
import { SearchField } from "@/components/SearchField";
import { SearchResultCard } from "@/components/SearchResultCard";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { getSearchableFamilyMembers } from "@/data/family-members";
import { members, type Bi } from "@/data/members";
import { useAppState } from "@/lib/app-state";
import { useI18n } from "@/lib/i18n";
import { suggestSpellingCorrection } from "@/lib/smart-search";
import { useAISearch } from "@/lib/useAISearch";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/search")({
  validateSearch: (s: Record<string, unknown>) => ({ q: typeof s["q"] === "string" ? s["q"] : "" }),
  head: () => ({
    meta: [
      { title: "חיפוש ברשת רוטרי | Rotary Connect Israel" },
      {
        name: "description",
        content: "חיפוש חברי רוטרי ישראל ובני משפחתם לפי מקצוע, חברה, מומחיות ועיר.",
      },
      { property: "og:title", content: "Search the Rotary network" },
      {
        property: "og:description",
        content: "Find Rotary members and family by profession, company, expertise, and city.",
      },
    ],
  }),
  component: SearchPage,
});

type RelationshipFilter = "all" | "member" | "spouse" | "child";

const RELATIONSHIPS = [
  { value: "all", key: "allPeople" },
  { value: "member", key: "membersOnly" },
  { value: "spouse", key: "spouses" },
  { value: "child", key: "children" },
] as const;

function uniqueByEn(values: (Bi | undefined)[]) {
  const map = new Map<string, Bi>();
  for (const value of values) if (value) map.set(value.en, value);
  return [...map.values()];
}

const family = getSearchableFamilyMembers();
const CITIES = uniqueByEn([...members.map((m) => m.city), ...family.map((f) => f.location)]);
const INDUSTRIES = uniqueByEn([
  ...members.map((m) => m.industry),
  ...family.map((f) => f.industry),
]);

function FilterSelect({
  label,
  anyLabel,
  value,
  options,
  onChange,
}: {
  label: string;
  anyLabel: string;
  value: string | undefined;
  options: Bi[];
  onChange: (v: string | undefined) => void;
}) {
  const { lang } = useI18n();
  const id = useId();
  const sorted = [...options].sort((a, b) => a[lang].localeCompare(b[lang], lang));

  return (
    <div>
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      <select
        id={id}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value || undefined)}
        className="field mt-1.5"
      >
        <option value="">{anyLabel}</option>
        {sorted.map((o) => (
          <option key={o.en} value={o.en}>
            {o[lang]}
          </option>
        ))}
      </select>
    </div>
  );
}

function SearchPage() {
  const { q } = Route.useSearch();
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const { addRecentSearch, consumeGuestSearch } = useAppState();

  const [relationshipFilter, setRelationshipFilter] = useState<RelationshipFilter>("all");
  const [locationFilter, setLocationFilter] = useState<string | undefined>();
  const [industryFilter, setIndustryFilter] = useState<string | undefined>();
  const [blocked, setBlocked] = useState(false);

  // AI-powered search
  const {
    results: aiResults,
    isLoading: isSearching,
    intent: searchIntent,
    suggestedCorrections: aiCorrections,
    notFound: aiNotFound,
  } = useAISearch({
    query: q,
    limit: 100,
    enabled: !blocked,
  });

  // Spelling suggestion (from AI or fallback)
  const spellingSuggestion = useMemo(() => {
    // First check AI corrections
    if (aiCorrections && aiCorrections.length > 0) {
      return aiCorrections[0].suggested;
    }
    // Fallback to local spell check
    if (!q || q.length < 3) return null;
    const words = q.split(/\s+/);
    const suggestions = words.map((w) => suggestSpellingCorrection(w)).filter(Boolean);
    if (suggestions.length === 0) return null;
    return suggestions[0];
  }, [q, aiCorrections]);

  useEffect(() => {
    if (!q) return;
    if (!consumeGuestSearch()) {
      setBlocked(true);
      return;
    }
    setBlocked(false);
    addRecentSearch(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  // Filters narrow the results already on screen, so changing one doesn't repeat the search
  const results = useMemo(() => {
    if (blocked) return [];
    return aiResults.filter(
      (r) =>
        (relationshipFilter === "all" ||
          (relationshipFilter === "member"
            ? r.type === "member"
            : r.relationship === relationshipFilter)) &&
        (!locationFilter || r.location?.en === locationFilter) &&
        (!industryFilter || r.industry?.en === industryFilter),
    );
  }, [aiResults, relationshipFilter, locationFilter, industryFilter, blocked]);

  const activeFilters =
    [locationFilter, industryFilter].filter(Boolean).length +
    (relationshipFilter !== "all" ? 1 : 0);

  const clearFilters = () => {
    setRelationshipFilter("all");
    setLocationFilter(undefined);
    setIndustryFilter(undefined);
  };

  const filters = (
    <div className="space-y-5">
      <fieldset>
        <legend className="field-label">{t("showPeople")}</legend>
        <div className="mt-1.5 grid grid-cols-2 gap-1 lg:grid-cols-1">
          {RELATIONSHIPS.map((r) => (
            <button
              key={r.value}
              type="button"
              aria-pressed={relationshipFilter === r.value}
              onClick={() => setRelationshipFilter(r.value)}
              className={cn(
                "min-h-11 rounded-md px-3 text-start text-sm transition-colors",
                relationshipFilter === r.value
                  ? "bg-primary-soft text-primary font-bold"
                  : "hover:bg-secondary font-medium",
              )}
            >
              {t(r.key)}
            </button>
          ))}
        </div>
      </fieldset>
      <FilterSelect
        label={t("city")}
        anyLabel={t("anyCity")}
        value={locationFilter}
        options={CITIES}
        onChange={setLocationFilter}
      />
      <FilterSelect
        label={t("industry")}
        anyLabel={t("anyIndustry")}
        value={industryFilter}
        options={INDUSTRIES}
        onChange={setIndustryFilter}
      />
      {activeFilters > 0 && (
        <button type="button" onClick={clearFilters} className="text-link text-sm">
          {t("clearFilters")}
        </button>
      )}
    </div>
  );

  const count = results.length === 1 ? t("oneResult") : `${results.length} ${t("results")}`;
  const status = !isSearching
    ? count
    : results.length > 0
      ? `${count}, ${t("searchingMore")}`
      : t("searching");
  const isEmpty = !blocked && !isSearching && results.length === 0;

  return (
    <div className="container-app py-6 lg:py-10">
      <h1 className="sr-only">{q ? `${t("resultsFor")} ${q}` : t("navSearch")}</h1>
      <SearchField defaultValue={q} />

      {spellingSuggestion && (
        <p className="mt-2 flex flex-wrap items-center gap-x-2 text-sm">
          {t("searchSuggestion")}
          <Link to="/search" search={{ q: spellingSuggestion }} className="text-link">
            {spellingSuggestion}
          </Link>
        </p>
      )}

      <div className="mt-4 lg:mt-8 lg:grid lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-10">
        <aside className="hidden lg:block" aria-label={t("filters")}>
          <div className="sticky top-24">{filters}</div>
        </aside>

        <div>
          <div className="flex min-h-11 items-center justify-between gap-4">
            <p role="status" className="text-sm font-semibold">
              {!blocked && status}
            </p>
            <Sheet>
              <SheetTrigger asChild>
                <button type="button" className="btn btn-secondary lg:hidden">
                  <SlidersHorizontal className="size-4" strokeWidth={1.75} aria-hidden />
                  {t("filters")}
                  {activeFilters > 0 && ` (${activeFilters})`}
                </button>
              </SheetTrigger>
              <SheetContent side="bottom" className="max-h-[85dvh] overflow-y-auto rounded-t-lg">
                <SheetHeader>
                  <SheetTitle>{t("filters")}</SheetTitle>
                </SheetHeader>
                <div className="pt-4 pb-6">{filters}</div>
              </SheetContent>
            </Sheet>
          </div>

          <div className="mt-2">
            {isSearching && results.length === 0 && (
              <div className="sheet-surface divide-border divide-y" aria-hidden>
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="flex animate-pulse gap-4 p-4 sm:px-5">
                    <div className="bg-secondary size-12 rounded-full" />
                    <div className="flex-1 space-y-2 py-1">
                      <div className="bg-secondary h-4 w-32 rounded-sm" />
                      <div className="bg-secondary h-3 w-48 rounded-sm" />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {results.length > 0 && (
              <PersonList>
                {results.map((result) => (
                  <SearchResultCard key={`${result.type}-${result.id}`} result={result} />
                ))}
              </PersonList>
            )}

            {isEmpty && (
              <div className="sheet-surface p-5 sm:p-8">
                <h2 className="text-lg">{aiNotFound?.message[lang] ?? t("noResults")}</h2>
                <p className="text-muted-foreground mt-1 text-sm">{t("noResultsHint")}</p>
                {activeFilters > 0 && (
                  <button type="button" onClick={clearFilters} className="btn btn-secondary mt-4">
                    {t("clearFilters")}
                  </button>
                )}
                {aiNotFound && aiNotFound.alternatives.length > 0 && (
                  <div className="mt-5">
                    <p className="text-sm font-semibold">{t("tryInstead")}</p>
                    <ul className="mt-1 flex flex-wrap gap-x-6">
                      {aiNotFound.alternatives.map((alt) => (
                        <li key={alt.query}>
                          <Link
                            to="/search"
                            search={{ q: alt.query }}
                            className="text-link text-sm"
                          >
                            {alt.label[lang]}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <Dialog open={blocked} onOpenChange={(open) => !open && void navigate({ to: "/" })}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("guestLimitTitle")}</DialogTitle>
            <DialogDescription className="pt-1">{t("guestLimitBody")}</DialogDescription>
          </DialogHeader>
          <div className="mt-2 flex flex-wrap gap-2">
            <Link to="/register-form" className="btn btn-primary flex-1">
              {t("registerNow")}
            </Link>
            <Link to="/login" className="btn btn-secondary flex-1">
              {t("signIn")}
            </Link>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
