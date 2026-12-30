import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Command } from "cmdk";
import { History, Search, X } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useState } from "react";

import { PersonAvatar } from "@/components/PersonAvatar";
import { getRelationshipLabel, type Relationship } from "@/data/family-members";
import { useAppState } from "@/lib/app-state";
import { useI18n } from "@/lib/i18n";
import { getSuggestions } from "@/lib/search.functions";
import { smartSearch } from "@/lib/smart-search";

/** Matches found on the device while typing. The full search still runs on the results page. */
function useInstantMatches(query: string) {
  const q = useDeferredValue(query.trim());
  return useMemo(() => (q.length < 2 ? [] : smartSearch(q, { limit: 100 })), [q]);
}

/** Signed-in visitors also see registered people, a moment after they stop typing. */
function useSuggestions(query: string) {
  const { account } = useAppState();
  const instant = useInstantMatches(query);
  const q = query.trim().slice(0, 500);
  const [settled, setSettled] = useState(q);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(q), 250);
    return () => clearTimeout(timer);
  }, [q]);
  const { data } = useQuery({
    queryKey: ["suggestions", account?.email ?? null, settled],
    queryFn: async () => {
      const answer = await getSuggestions({ data: { query: settled } });
      return answer.ok ? answer.data : null;
    },
    enabled: !!account && settled.length >= 2,
    retry: false,
    staleTime: 30_000,
    gcTime: 60_000,
  });
  if (data && settled === q) return data;
  return { total: instant.length, people: instant.slice(0, 5) };
}

const item =
  "data-[selected=true]:bg-secondary flex min-h-12 cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-start outline-none";

/** Contents of a cmdk list: search for the text, open a person, or repeat a recent search. */
export function SearchSuggestions({ query, onDone }: { query: string; onDone: () => void }) {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const { recentSearches, clearRecentSearches, isGuest } = useAppState();
  const matches = useSuggestions(query);
  const q = query.trim();

  const search = (text: string) => {
    onDone();
    void navigate({ to: "/search", search: { q: text } });
  };

  if (!q) {
    return (
      <>
        {recentSearches.slice(0, 5).map((text) => (
          <Command.Item
            key={text}
            value={`recent ${text}`}
            onSelect={() => search(text)}
            className={item}
          >
            <History className="text-muted-foreground size-5 shrink-0" strokeWidth={1.75} />
            <bdi>{text}</bdi>
          </Command.Item>
        ))}
        {recentSearches.length > 0 && (
          <Command.Item value="clear" onSelect={clearRecentSearches} className={item}>
            <X className="text-muted-foreground size-5 shrink-0" strokeWidth={1.75} />
            <span className="text-muted-foreground text-sm">{t("clearRecent")}</span>
          </Command.Item>
        )}
      </>
    );
  }

  return (
    <>
      <Command.Item value="search" onSelect={() => search(q)} className={item}>
        <Search className="text-primary size-5 shrink-0" strokeWidth={2} />
        <span className="min-w-0 flex-1 truncate font-semibold">
          {t("searchFor")} <bdi>{q}</bdi>
        </span>
        {matches.total > 0 && (
          <span className="text-muted-foreground shrink-0 text-sm tabular-nums">
            {matches.total === 1 ? t("personCount") : `${matches.total} ${t("peopleCount")}`}
          </span>
        )}
      </Command.Item>
      {/* Guests get one search, so they see how many people match but not who */}
      {!isGuest &&
        matches.people.map((r) => {
          const id = r.type === "family" ? (r.primaryMemberId ?? r.id) : r.id;
          const relation =
            r.type === "family" && r.relationship && r.primaryMemberName
              ? `${getRelationshipLabel(r.relationship as Relationship, lang)} ${t("of")} ${r.primaryMemberName[lang]}`
              : null;
          return (
            <Command.Item
              key={`${r.type}-${r.id}`}
              value={`${r.type} ${r.id}`}
              onSelect={() => {
                onDone();
                void navigate({ to: "/profile/$id", params: { id } });
              }}
              className={item}
            >
              <PersonAvatar name={r.name[lang]} photo={r.member?.photo} size="sm" />
              <span className="min-w-0">
                <span className="block truncate font-semibold">{r.name[lang]}</span>
                <span className="text-muted-foreground block truncate text-sm">
                  {[r.jobTitle?.[lang] || r.profession?.[lang], relation]
                    .filter(Boolean)
                    .join(", ")}
                </span>
              </span>
            </Command.Item>
          );
        })}
    </>
  );
}
