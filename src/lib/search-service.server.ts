/**
 * Everything that finds or lists people, shared by the pages and the JSON API. Registered people
 * come only from visiblePeople(), which returns nothing to guests.
 */
import { z } from "zod";
import { getFamilyMembers, type FamilyMember } from "@/data/family-members";
import { memberById, members, type Bi, type Member } from "@/data/members";
import {
  interpretQuery,
  intentToSearchOptions,
  type SearchIntent,
} from "./ai-query-interpreter.server";
import { PublicError } from "./http.server";
import { profileById } from "./member-api";
import { countBy } from "./network-counts";
import { enforceIpLimit, LIMITS, type Limit } from "./rate-limit.server";
import { visiblePeople, visiblePeopleOrNone, type RegisteredCorpus } from "./search-corpus.server";
import { findSimilar } from "./search-embeddings.server";
import { pokeSearchJobs } from "./search-index.server";
import { smartSearch, understandsQuery, type SearchResult } from "./smart-search";

// Typing sends many small requests, so suggestions have their own, wider allowance.
const SUGGEST_LIMIT: Limit = { name: "suggest-ip", max: 1200, windowSeconds: 600 };
const MAX_WORDS = 40;

const relationship = z.enum(["all", "member", "spouse", "child", "family"]);
export const searchInputSchema = z.object({
  query: z
    .string()
    .trim()
    .min(1)
    .max(500)
    // Every word costs a pass over the whole directory
    .transform((query) => query.split(/\s+/).slice(0, MAX_WORDS).join(" ")),
  limit: z.number().int().min(1).max(100).default(50),
  relationshipFilter: relationship.optional(),
  locationFilter: z.string().trim().max(100).optional(),
});
type SearchInput = z.infer<typeof searchInputSchema>;
export const personIdSchema = z.string().regex(/^[\w-]{1,80}$/);

/** Validates without repeating the schema's own error text to the visitor. */
export function parseInput<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new PublicError("invalid_input", "The request is not valid.");
  return parsed.data;
}

/** Whether the answer holds registered people and must never be cached outside this browser. */
export type Personal<T> = { data: T; personal: boolean };

/** Contact details belong on the profile page, not in every result row. */
function withoutContact(result: SearchResult): SearchResult {
  if (!result.member?.contactInfo) return result;
  const { contactInfo: _, ...member } = result.member;
  return { ...result, member };
}

// Not found message type
export interface NotFoundInfo {
  message: { he: string; en: string };
  searchedFor: { he: string; en: string };
  alternatives: Array<{
    type: "profession" | "location" | "query";
    label: { he: string; en: string };
    query: string;
  }>;
}

// Response type
export interface AISearchResponse {
  results: SearchResult[];
  intent: SearchIntent;
  totalCount: number;
  hasMore: boolean;
  suggestedCorrections: Array<{ original: string; suggested: string }>;
  notFound?: NotFoundInfo;
}

// Alternative suggestions for common searches
const PROFESSION_ALTERNATIVES: Record<string, Array<{ he: string; en: string; query: string }>> = {
  lawyer: [
    { he: "רואה חשבון", en: "Accountant", query: "רואה חשבון" },
    { he: "יועץ משפטי", en: "Legal Consultant", query: "יועץ משפטי" },
    { he: "נוטריון", en: "Notary", query: "נוטריון" },
  ],
  doctor: [
    { he: "רופא שיניים", en: "Dentist", query: "רופא שיניים" },
    { he: "פסיכולוג", en: "Psychologist", query: "פסיכולוג" },
    { he: "פיזיותרפיסט", en: "Physiotherapist", query: "פיזיותרפיסט" },
  ],
  engineer: [
    { he: "אדריכל", en: "Architect", query: "אדריכל" },
    { he: "מתכנת", en: "Software Developer", query: "מתכנת" },
    { he: "מנהל פרויקטים", en: "Project Manager", query: "מנהל פרויקטים" },
  ],
  accountant: [
    { he: "יועץ מס", en: "Tax Consultant", query: "יועץ מס" },
    { he: "עורך דין", en: "Lawyer", query: "עורך דין" },
    { he: "יועץ פיננסי", en: "Financial Advisor", query: "יועץ פיננסי" },
  ],
};

const LOCATION_ALTERNATIVES: Record<string, Array<{ he: string; en: string; query: string }>> = {
  "tel aviv": [
    { he: "רמת גן", en: "Ramat Gan", query: "רמת גן" },
    { he: "הרצליה", en: "Herzliya", query: "הרצליה" },
    { he: "גבעתיים", en: "Givatayim", query: "גבעתיים" },
  ],
  jerusalem: [
    { he: "מודיעין", en: "Modiin", query: "מודיעין" },
    { he: "בית שמש", en: "Beit Shemesh", query: "בית שמש" },
    { he: "מעלה אדומים", en: "Maale Adumim", query: "מעלה אדומים" },
  ],
  haifa: [
    { he: "קריות", en: "Krayot", query: "קריות" },
    { he: "נהריה", en: "Nahariya", query: "נהריה" },
    { he: "עכו", en: "Acre", query: "עכו" },
  ],
};

function generateNotFoundInfo(query: string, intent: SearchIntent): NotFoundInfo {
  const alternatives: NotFoundInfo["alternatives"] = [];

  // Generate message based on what was searched for
  let searchedForHe = query;
  let searchedForEn = query;

  const prof = intent.entities.professions[0];
  if (prof) {
    searchedForHe = prof;
    searchedForEn = intent.entities.professions[1] || prof;

    // Add profession alternatives
    const profLower = prof.toLowerCase();
    for (const [key, alts] of Object.entries(PROFESSION_ALTERNATIVES)) {
      if (profLower.includes(key) || key.includes(profLower)) {
        alternatives.push(
          ...alts.slice(0, 3).map((alt) => ({
            type: "profession" as const,
            label: { he: alt.he, en: alt.en },
            query: alt.query,
          })),
        );
        break;
      }
    }
  }

  const loc = intent.entities.locations[0];
  if (loc) {
    if (searchedForHe !== query) {
      searchedForHe += ` ב${loc}`;
      searchedForEn += ` in ${intent.entities.locations[1] || loc}`;
    } else {
      searchedForHe = loc;
      searchedForEn = intent.entities.locations[1] || loc;
    }

    // Add location alternatives
    const locLower = loc.toLowerCase();
    for (const [key, alts] of Object.entries(LOCATION_ALTERNATIVES)) {
      if (locLower.includes(key) || key.includes(locLower)) {
        alternatives.push(
          ...alts.slice(0, 2).map((alt) => ({
            type: "location" as const,
            label: { he: alt.he, en: alt.en },
            query:
              intent.entities.professions.length > 0
                ? `${intent.entities.professions[0]} ${alt.query}`
                : alt.query,
          })),
        );
        break;
      }
    }
  }

  // Add general alternatives if we don't have enough
  if (alternatives.length < 3) {
    const generalAlternatives = [
      { type: "query" as const, label: { he: "עורך דין", en: "Lawyer" }, query: "עורך דין" },
      { type: "query" as const, label: { he: "רופא", en: "Doctor" }, query: "רופא" },
      { type: "query" as const, label: { he: "מהנדס", en: "Engineer" }, query: "מהנדס" },
      {
        type: "query" as const,
        label: { he: "רואה חשבון", en: "Accountant" },
        query: "רואה חשבון",
      },
    ];

    const remaining = 3 - alternatives.length;
    alternatives.push(...generalAlternatives.slice(0, remaining));
  }

  return {
    message: {
      he: `לא מצאנו תוצאות עבור "${searchedForHe}"`,
      en: `We couldn't find results for "${searchedForEn}"`,
    },
    searchedFor: {
      he: searchedForHe,
      en: searchedForEn,
    },
    alternatives: alternatives.slice(0, 4),
  };
}

/** Reciprocal rank fusion: people found by both searches rise, others keep their order. */
export function mergeRankings(
  keyword: SearchResult[],
  semantic: { result: SearchResult; score: number }[],
): SearchResult[] {
  const merged = new Map<string, { result: SearchResult; rank: number }>();
  const add = (result: SearchResult, position: number) => {
    const known = merged.get(result.id);
    merged.set(result.id, {
      result: known?.result ?? result,
      rank: (known?.rank ?? 0) + 1 / (60 + position),
    });
  };
  keyword.forEach(add);
  semantic.forEach(({ result, score }, position) => add({ ...result, score }, position));
  return [...merged.values()].sort((a, b) => b.rank - a.rank).map(({ result }) => result);
}

async function addSimilar(
  query: string,
  results: SearchResult[],
  filters: Pick<SearchInput, "relationshipFilter" | "locationFilter">,
  corpus: RegisteredCorpus | undefined,
): Promise<SearchResult[]> {
  if (!corpus || understandsQuery(query, corpus)) return results;
  const similar = await findSimilar(query, corpus.embeddings);
  if (!similar.length) return results;
  // An empty search applies the same filters and gives results in the same shape.
  const allowed = new Map(
    smartSearch("", { ...filters, corpus, limit: Infinity }).map((r) => [r.id, r]),
  );
  return mergeRankings(
    results,
    similar.flatMap(({ id, score }) => {
      const result = allowed.get(id);
      return result ? [{ result, score }] : [];
    }),
  );
}

export async function searchWithAi(input: SearchInput): Promise<Personal<AISearchResponse>> {
  await enforceIpLimit(LIMITS.searchPerIp);
  pokeSearchJobs();
  const corpus = await visiblePeopleOrNone();
  const { query, limit } = input;
  const intent = await interpretQuery(query, corpus);
  const options = intentToSearchOptions(intent, corpus);
  const locationFilter = input.locationFilter || options.locationFilter;
  const chosen = input.relationshipFilter === "all" ? undefined : input.relationshipFilter;
  const text = options.searchTerms.join(" ").slice(0, 500) || query;
  const run = (relationshipFilter: SearchInput["relationshipFilter"]) =>
    smartSearch(text, {
      limit,
      relationshipFilter,
      locationFilter,
      corpus,
      guessRelationship: false,
    });

  let relationshipFilter = chosen ?? options.relationshipFilter;
  let results = run(relationshipFilter);
  // A guessed family filter must not hide the only matches; one the visitor chose stays.
  if (!results.length && !chosen && relationshipFilter !== "all") {
    relationshipFilter = "all";
    results = run(relationshipFilter);
  }
  if (intent.searchType !== "person") {
    results = await addSimilar(query, results, { relationshipFilter, locationFilter }, corpus);
  }
  results = results.slice(0, limit);
  return {
    personal: !!corpus,
    data: {
      results: results.map(withoutContact),
      intent,
      totalCount: results.length,
      hasMore: results.length >= limit,
      suggestedCorrections: intent.corrections,
      ...(!results.length && { notFound: generateNotFoundInfo(query, intent) }),
    },
  };
}

export async function searchWithoutAi(input: SearchInput): Promise<Personal<SearchResult[]>> {
  await enforceIpLimit(LIMITS.searchPerIp);
  pokeSearchJobs();
  const corpus = await visiblePeopleOrNone();
  const { query, ...options } = input;
  return {
    personal: !!corpus,
    data: smartSearch(query, { ...options, corpus }).map(withoutContact),
  };
}

export async function readIntent(input: { query: string }): Promise<SearchIntent> {
  await enforceIpLimit(LIMITS.searchPerIp);
  return interpretQuery(input.query, await visiblePeopleOrNone());
}

export type Suggestions = { total: number; people: SearchResult[] };

/** Matches while typing, for signed-in people; null tells a guest's page to use its own list. */
export async function suggestPeople(query: string): Promise<Personal<Suggestions | null>> {
  await enforceIpLimit(SUGGEST_LIMIT);
  const corpus = await visiblePeopleOrNone();
  if (!corpus) return { personal: false, data: null };
  const results = smartSearch(query, { limit: 100, corpus });
  return {
    personal: true,
    data: { total: results.length, people: results.slice(0, 5).map(withoutContact) },
  };
}

/** Contact details of registered people are given one profile at a time, never as a list. */
function withoutRegisteredContact(person: Member): Member {
  if (!person.contactInfo || memberById(person.id)) return person;
  const { contactInfo: _, ...rest } = person;
  return rest;
}

// --- People ------------------------------------------------------------------------------------

export async function listMembers(): Promise<Personal<Member[]>> {
  await enforceIpLimit(LIMITS.searchPerIp);
  const corpus = await visiblePeopleOrNone();
  return {
    personal: !!corpus,
    data: corpus ? [...members, ...corpus.members.map(withoutRegisteredContact)] : members,
  };
}

/** Newest registrations first, then the demo people marked as new. */
export async function listNewMembers(limit: number): Promise<Personal<Member[]>> {
  await enforceIpLimit(LIMITS.searchPerIp);
  const corpus = await visiblePeopleOrNone();
  const people = [...(corpus?.members ?? []), ...members].filter((m) => m.isNew);
  return { personal: !!corpus, data: people.slice(0, limit).map(withoutRegisteredContact) };
}

export async function findPeople(ids: string[]): Promise<Personal<Member[]>> {
  await enforceIpLimit(LIMITS.searchPerIp);
  const corpus = await visiblePeopleOrNone();
  const people = [...new Set(ids)].flatMap((id) => profileById(id, corpus) ?? []);
  return { personal: !!corpus, data: people.map(withoutRegisteredContact) };
}

export async function findPerson(id: string): Promise<Personal<Member | undefined>> {
  await enforceIpLimit(LIMITS.searchPerIp);
  const demo = profileById(id);
  if (demo) return { personal: false, data: demo };
  const corpus = await visiblePeople();
  return { personal: !!corpus, data: profileById(id, corpus) };
}

export async function findFamily(memberId: string): Promise<Personal<FamilyMember[]>> {
  await enforceIpLimit(LIMITS.searchPerIp);
  if (memberById(memberId)) return { personal: false, data: getFamilyMembers(memberId) };
  const corpus = await visiblePeople();
  return {
    personal: !!corpus,
    data: (corpus?.family ?? []).filter((f) => f.primaryMemberId === memberId && f.searchable),
  };
}

// --- Browsing ----------------------------------------------------------------------------------

export type NetworkGroup = Bi & {
  count: number;
  people: { id: string; name: Bi; photo?: string | undefined }[];
};
export type NetworkGroups = Record<
  "industries" | "professions" | "expertise" | "locations",
  NetworkGroup[]
>;

/** Null for guests, whose page already holds the demo groups. */
export async function loadNetworkGroups(): Promise<Personal<NetworkGroups | null>> {
  await enforceIpLimit(LIMITS.searchPerIp);
  const corpus = await visiblePeopleOrNone();
  if (!corpus?.members.length) return { personal: !!corpus, data: null };
  const everyone = [...members, ...corpus.members];
  const group = (get: (m: Member) => Bi[]): NetworkGroup[] =>
    countBy(get, everyone).map(({ people, ...category }) => ({
      ...category,
      people: people.slice(0, 3).map(({ id, name, photo }) => ({ id, name, photo })),
    }));
  return {
    personal: true,
    data: {
      industries: group((m) => [m.industry]),
      professions: group((m) => [m.profession]),
      expertise: group((m) => m.expertise),
      locations: group((m) => [m.city]),
    },
  };
}
