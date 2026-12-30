/**
 * Search for the results page. Matches among the demo people appear at once; the server then adds
 * registered people (for signed-in visitors) and understands everyday language.
 */

import { useQuery } from "@tanstack/react-query";
import { useAppState } from "./app-state";
import { aiSearch, type AISearchResponse, type NotFoundInfo } from "./search.functions";
import { smartSearch, type SearchResult } from "./smart-search";

type RelationshipFilter = "all" | "member" | "spouse" | "child" | "family";

interface UseAISearchOptions {
  query: string;
  limit?: number;
  relationshipFilter?: RelationshipFilter;
  locationFilter?: string | undefined;
  enabled?: boolean;
}

interface AISearchResult {
  results: SearchResult[];
  isLoading: boolean;
  error: Error | null;
  intent?: AISearchResponse["intent"] | undefined;
  suggestedCorrections?: AISearchResponse["suggestedCorrections"] | undefined;
  notFound?: NotFoundInfo | undefined;
  isAIPowered: boolean;
}

type Answer = Pick<AISearchResponse, "results" | "suggestedCorrections"> &
  Partial<Pick<AISearchResponse, "intent" | "notFound">> & { isAIPowered: boolean };

export function useAISearch({
  query: typed,
  limit = 50,
  relationshipFilter = "all",
  locationFilter,
  enabled = true,
}: UseAISearchOptions): AISearchResult {
  const { account } = useAppState();
  const query = typed.trim().slice(0, 500);
  const searchHere = (): Answer => ({
    results: smartSearch(query, { limit, relationshipFilter, locationFilter }),
    suggestedCorrections: [],
    isAIPowered: false,
  });

  const { data, isLoading, isPlaceholderData, error } = useQuery({
    // Results depend on who is signed in, so they are never reused for someone else
    queryKey: [
      "aiSearch",
      account?.email ?? null,
      query,
      limit,
      relationshipFilter,
      locationFilter,
    ],
    queryFn: async (): Promise<Answer> => {
      const answer = await aiSearch({
        data: { query, limit, relationshipFilter, ...(locationFilter && { locationFilter }) },
      }).catch(() => undefined);
      return answer?.ok ? { ...answer.data, isAIPowered: true } : searchHere();
    },
    enabled: enabled && query.length > 0,
    // The AI can take several seconds, so show the instant on-device matches until it answers
    placeholderData: searchHere,
    staleTime: 30000, // Cache results for 30 seconds
    gcTime: 60000, // Keep in cache for 1 minute
  });

  // When no query, return everyone
  if (!query) {
    return { ...searchHere(), isLoading: false, error: null };
  }

  return {
    results: data?.results ?? [],
    isLoading: isLoading || isPlaceholderData,
    error,
    intent: data?.intent,
    suggestedCorrections: data?.suggestedCorrections,
    notFound: data?.notFound,
    isAIPowered: data?.isAIPowered ?? false,
  };
}
