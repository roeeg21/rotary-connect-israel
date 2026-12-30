import Fuse from "fuse.js";
import { members, type Member, type Bi } from "@/data/members";
import { familyMembers, type FamilyMember } from "@/data/family-members";

// Types for search results
export type SearchResultType = "member" | "family";

/** A person who registered: a Member with the extra details only registration collects. */
export type RegisteredMember = Member & {
  interests?: Bi[];
  education?: { field: string; institution: string }[];
};

/** People searched in addition to the demo people. Callers decide who may see them. */
export type PeopleCorpus = { members: RegisteredMember[]; family: FamilyMember[] };

export interface SearchResult {
  id: string;
  type: SearchResultType;
  // Primary info
  name: Bi;
  profession?: Bi | undefined;
  jobTitle?: Bi | undefined;
  workplace?: string | undefined;
  location?: Bi | undefined;
  industry?: Bi | undefined;
  // Relationship info (for family members)
  relationship?: string | undefined;
  primaryMemberId?: string | undefined;
  primaryMemberName?: Bi | undefined;
  // Score and reasons
  score: number;
  reasons: string[];
  // Original data
  member?: Member | undefined;
  familyMember?: FamilyMember | undefined;
}

// Profession synonyms for better matching
const PROFESSION_SYNONYMS: Record<string, string[]> = {
  lawyer: [
    "attorney",
    "advocate",
    "legal counsel",
    "solicitor",
    "barrister",
    "עורך דין",
    "עורכת דין",
    "פרקליט",
  ],
  doctor: ["physician", "medical doctor", "md", "surgeon", "רופא", "רופאה", "דוקטור"],
  chef: ["cook", "culinary", "kitchen", "שף", "שפית", "טבח", "טבחית"],
  engineer: ["developer", "programmer", "coder", "מהנדס", "מהנדסת", "מפתח", "מפתחת"],
  teacher: ["educator", "instructor", "professor", "lecturer", "מורה", "מחנך", "מחנכת", "מרצה"],
  accountant: ["cpa", "bookkeeper", "auditor", "רואה חשבון", "רואת חשבון", "חשבונאי"],
  architect: ["designer", "planner", "אדריכל", "אדריכלית", "מתכנן"],
  nurse: ["rn", "registered nurse", "אחות", "אח", "אחות מוסמכת"],
  dentist: ["orthodontist", "dental", "רופא שיניים", "רופאת שיניים"],
  pilot: ["aviator", "captain", "first officer", "טייס", "טייסת"],
  psychologist: ["therapist", "counselor", "פסיכולוג", "פסיכולוגית", "מטפל"],
  journalist: ["reporter", "editor", "writer", "עיתונאי", "עיתונאית", "כתב", "כתבת"],
  entrepreneur: ["founder", "startup", "יזם", "יזמית", "מייסד"],
  software: ["developer", "programmer", "coder", "תוכנה", "מפתח", "מתכנת"],
};

// Military framework synonyms
const MILITARY_SYNONYMS: Record<string, string[]> = {
  idf: ["צה״ל", "צהל", "army", "military", "soldier", "officer", "קצין", "חייל", "צבא"],
  airforce: ["חיל האוויר", "טייס", "pilot", "air force"],
  navy: ["חיל הים", "navy", "naval"],
  intelligence: ["מודיעין", "intelligence", "8200", "unit 8200"],
  police: ["משטרה", "שוטר", "police", "cop", "officer"],
  security: ["שירותי ביטחון", "שב״כ", "מוסד", "security", "shin bet", "mossad"],
  national_service: ["שירות לאומי", "national service", "sherut leumi"],
};

// Interest category synonyms
const INTEREST_SYNONYMS: Record<string, string[]> = {
  business: ["עסקים", "business", "commerce", "מסחר", "יזמות", "entrepreneurship"],
  technology: ["טכנולוגיה", "technology", "tech", "הייטק", "hi-tech", "software", "תוכנה"],
  health: ["בריאות", "health", "medical", "רפואה", "wellness"],
  education: ["חינוך", "education", "teaching", "הוראה", "academy", "אקדמיה"],
  arts: ["אמנות", "arts", "culture", "תרבות", "music", "מוזיקה"],
  sports: ["ספורט", "sports", "fitness", "כושר"],
  environment: ["סביבה", "environment", "sustainability", "קיימות", "green", "ירוק"],
  community: ["קהילה", "community", "social", "חברתי", "volunteering", "התנדבות"],
  finance: ["פיננסים", "finance", "banking", "בנקאות", "investment", "השקעות"],
  legal: ["משפט", "legal", "law", "עורכי דין"],
  real_estate: ["נדל״ן", "real estate", "property", "נכסים"],
};

// Rotary position synonyms
const ROTARY_POSITION_SYNONYMS: Record<string, string[]> = {
  president: ["נשיא", "president", "club president", "נשיא מועדון"],
  governor: ["מושל", "governor", "district governor", "מושל מחוז"],
  secretary: ["מזכיר", "secretary", "club secretary"],
  treasurer: ["גזבר", "treasurer"],
  director: ["דירקטור", "director", "board member", "חבר הנהלה"],
};

// Whole-word match. Hebrew one-letter prefixes (ב, ל, ה, ו, ש, מ, כ) and English plurals are allowed,
// so "בחיפה" matches "חיפה" but "international" does not match "rn".
export function containsWord(text: string, term: string): boolean {
  const escaped = term.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const prefix = /^[א-ת]/.test(term) ? "[בלהושמכ]?" : "";
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${prefix}${escaped}s?(?![\\p{L}\\p{N}])`, "u").test(
    text.toLowerCase(),
  );
}

// Expand query with synonyms
function expandQueryWithSynonyms(query: string): string[] {
  const terms = query.toLowerCase().split(/\s+/);
  const expanded = new Set<string>(terms);

  // All synonym maps to check
  const allSynonyms = [
    PROFESSION_SYNONYMS,
    MILITARY_SYNONYMS,
    INTEREST_SYNONYMS,
    ROTARY_POSITION_SYNONYMS,
  ];

  for (const term of terms) {
    for (const synonymMap of allSynonyms) {
      for (const [key, synonyms] of Object.entries(synonymMap)) {
        if (term === key || synonyms.some((s) => containsWord(query, s))) {
          expanded.add(key);
          synonyms.forEach((s) => expanded.add(s.toLowerCase()));
        }
      }
    }
  }

  return [...expanded];
}

// Parse natural language query to extract filters
export interface ParsedQuery {
  searchTerms: string[];
  filters: {
    relationship?: "spouse" | "child" | "member" | "family";
    location?: string;
    workplace?: string;
    profession?: string;
  };
  detectedProfession?: string | undefined; // The profession term that was detected
}

type Relationship = "member" | "spouse" | "child" | "family";
/** "בן" alone is also a first name, so it counts only in "בן של" and similar. */
const RELATIONSHIP_WORDS: Array<[Relationship, string[]]> = [
  [
    "spouse",
    "spouse|wife|husband|partner|בן זוג|בת זוג|בן הזוג|בת הזוג|בני זוג|בני הזוג|אשתו|אשת|אישתו|בעלה".split(
      "|",
    ),
  ],
  [
    "child",
    "child|children|son|daughter|kid|ילד|ילדה|ילדים|ילדיו|הבן של|הבת של|בן של|בת של|בנו של|בתו של".split(
      "|",
    ),
  ],
  ["family", "family|family member|משפחה|משפחת|בן משפחה".split("|")],
  ["member", "rotary member|member|חבר רוטרי|חברת רוטרי|חברי רוטרי".split("|")],
];
/** The query without the words that only say whom it asks for: "בת הזוג של דני" becomes "דני". */
function withoutRelationship(query: string): string {
  const possessive = /['’]s(?=\s|$)/g;
  let text = query.replace(possessive, "");
  if (!relationshipIn(query)) return text;
  const words = RELATIONSHIP_WORDS.flatMap(([, list]) => list);
  for (const word of words.sort((a, b) => b.length - a.length)) {
    text = text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${word}s?(?![\\p{L}\\p{N}])`, "giu"), " ");
  }
  text = text
    .replace(/(?<!\p{L})של(?!\p{L})/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text || query;
}

/** Whom the words of a query ask for, such as somebody's partner. */
export function relationshipIn(query: string): Relationship | undefined {
  const text = query.replace(/['’]s(?=\s|$)/g, "");
  return RELATIONSHIP_WORDS.find(([, words]) =>
    words.some((word) => containsWord(text, word)),
  )?.[0];
}

// Simple AI-like query parser (deterministic, no external API needed)
export function parseNaturalLanguageQuery(query: string, corpus?: PeopleCorpus): ParsedQuery {
  const lowerQuery = query.toLowerCase();
  const filters: ParsedQuery["filters"] = {};
  let searchTerms: string[] = [];

  // Detect relationship filters
  const relationship = relationshipIn(query);
  if (relationship) filters.relationship = relationship;

  // Detect location filters: "in Haifa" or "בחיפה", for any city that appears in the data
  const { cities } = getEngine(corpus);
  const city = cities.find(
    (c) =>
      ["in", "at", "from"].some((p) => containsWord(lowerQuery, `${p} ${c.en}`)) ||
      containsWord(lowerQuery, `ב${c.he}`),
  );
  if (city) filters.location = city.en;

  // Detect workplace filters
  const workplaceMatch = lowerQuery.match(
    /\b(?:at|working at|works at|employed at|עובד ב|עובדת ב)\s+([a-zA-Zא-ת\s&.]+?)(?:\s*$|\s+(?:in|who|that))/i,
  );
  if (workplaceMatch?.[1]) {
    filters.workplace = workplaceMatch[1].trim();
  }

  // Remove filter words from search terms
  const cleanedQuery = lowerQuery
    .replace(/\b(show me|find|search for|looking for|מצא|חפש|הראה לי)\b/gi, "")
    .replace(/\b(members whose|people whose|family members who)\b/gi, "")
    .replace(/\b(spouses who are|children who are|spouse is|child is)\b/gi, "")
    .replace(/\b(working at|works at|employed at)\b/gi, "")
    .replace(
      /\b(in|at|from|ב)\s*(tel aviv|haifa|jerusalem|herzliya|ramat gan|netanya|תל אביב|חיפה|ירושלים|הרצליה|רמת גן|נתניה)\b/gi,
      "",
    )
    .trim();

  // Extract search terms
  searchTerms = cleanedQuery
    .split(/\s+/)
    .filter((t) => t.length > 1)
    .filter(
      (t) =>
        ![
          "the",
          "a",
          "an",
          "is",
          "are",
          "who",
          "whose",
          "that",
          "of",
          "את",
          "של",
          "עם",
          "מי",
          "שהוא",
          "שהיא",
        ].includes(t),
    );

  // Expand with synonyms
  searchTerms = [...new Set([...searchTerms, ...expandQueryWithSynonyms(searchTerms.join(" "))])];

  // Detect profession in query for strict filtering
  // The longest matching term wins, so "רופא שיניים" is a dentist rather than a doctor.
  let detectedProfession: string | undefined;
  let longestMatch = 0;
  for (const [profession, synonyms] of Object.entries(PROFESSION_SYNONYMS)) {
    for (const term of [profession, ...synonyms]) {
      if (term.length > longestMatch && containsWord(lowerQuery, term)) {
        detectedProfession = profession;
        longestMatch = term.length;
      }
    }
  }
  if (detectedProfession) filters.profession = detectedProfession;

  return { searchTerms, filters, detectedProfession };
}

// Create unified search index
interface SearchDocument {
  id: string;
  type: SearchResultType;
  name: string;
  nameHe: string;
  profession?: string | undefined;
  professionHe?: string | undefined;
  jobTitle?: string | undefined;
  jobTitleHe?: string | undefined;
  workplace?: string | undefined;
  industry?: string | undefined;
  industryHe?: string | undefined;
  location?: string | undefined;
  locationHe?: string | undefined;
  bio?: string | undefined;
  bioHe?: string | undefined;
  relationship?: string | undefined;
  primaryMemberId?: string | undefined;
  // New fields from upgraded registration
  militaryFramework?: string | undefined;
  militaryUnit?: string | undefined;
  militaryRank?: string | undefined;
  interestCategories?: string | undefined;
  expertise?: string | undefined;
  rotaryClub?: string | undefined;
  rotaryPositions?: string | undefined;
  education?: string | undefined;
  educationInstitution?: string | undefined;
  // Original data references
  _member?: Member | undefined;
  _familyMember?: FamilyMember | undefined;
}

function buildSearchDocuments(
  people: RegisteredMember[],
  relatives: FamilyMember[],
): SearchDocument[] {
  const docs: SearchDocument[] = [];

  // Add all primary members
  for (const m of people) {
    docs.push({
      id: m.id,
      type: "member",
      name: m.name.en,
      nameHe: m.name.he,
      profession: m.profession.en,
      professionHe: m.profession.he,
      jobTitle: m.position.en,
      jobTitleHe: m.position.he,
      workplace: m.company,
      industry: m.industry.en,
      industryHe: m.industry.he,
      location: m.city.en,
      locationHe: m.city.he,
      bio: m.about.en,
      bioHe: m.about.he,
      expertise: [m.specialty, ...m.expertise, ...m.helpWith]
        .flatMap((e) => [e.he, e.en])
        .join(" · "),
      rotaryClub: `${m.clubName.he} · ${m.clubName.en}`,
      ...(m.rotaryRole && { rotaryPositions: `${m.rotaryRole.he} · ${m.rotaryRole.en}` }),
      ...((m.interests?.length || m.languages.length) &&
        "interests" in m && {
          interestCategories: [...(m.interests ?? []), ...m.languages]
            .flatMap((i) => [i.he, i.en])
            .join(" · "),
        }),
      ...(m.education?.length && {
        education: m.education.map((e) => e.field).join(" · "),
        educationInstitution: m.education.map((e) => e.institution).join(" · "),
      }),
      _member: m,
    });
  }

  // Add all searchable family members
  for (const f of relatives) {
    if (!f.searchable) continue;

    docs.push({
      id: f.id,
      type: "family",
      name: f.firstName.en + " " + f.lastName.en,
      nameHe: f.firstName.he + " " + f.lastName.he,
      profession: f.profession?.en,
      professionHe: f.profession?.he,
      jobTitle: f.jobTitle?.en,
      jobTitleHe: f.jobTitle?.he,
      workplace: f.workplace,
      industry: f.industry?.en,
      industryHe: f.industry?.he,
      location: f.location?.en,
      locationHe: f.location?.he,
      bio: f.bio?.en,
      bioHe: f.bio?.he,
      relationship: f.relationship,
      primaryMemberId: f.primaryMemberId,
      _familyMember: f,
    });
  }

  return docs;
}

type Engine = {
  documents: SearchDocument[];
  fuse: Fuse<SearchDocument>;
  membersById: Map<string, RegisteredMember>;
  cities: Bi[];
};

// The demo people never change, and a loaded corpus is replaced rather than edited, so each is
// indexed once.
let demoEngine: Engine | undefined;
const engines = new WeakMap<PeopleCorpus, Engine>();

/** The same person must never be listed twice; the first entry wins. */
export function uniqueById<T extends { id: string }>(people: T[]): T[] {
  const seen = new Set<string>();
  return people.filter((person) => !seen.has(person.id) && seen.add(person.id));
}

function getEngine(corpus?: PeopleCorpus): Engine {
  if (!corpus) return (demoEngine ??= createEngine(members, familyMembers));
  let engine = engines.get(corpus);
  if (!engine) {
    engine = createEngine(
      uniqueById([...members, ...corpus.members]),
      uniqueById([...familyMembers, ...corpus.family]),
    );
    engines.set(corpus, engine);
  }
  return engine;
}

function createEngine(people: RegisteredMember[], relatives: FamilyMember[]): Engine {
  const documents = buildSearchDocuments(people, relatives);
  return {
    documents,
    membersById: new Map(people.map((m) => [m.id, m])),
    // Typed by people themselves, so a one-letter "city" must not match ordinary words.
    cities: [...people.map((m) => m.city), ...relatives.flatMap((f) => f.location ?? [])].filter(
      (c) => c.he.length > 1 && c.en.length > 1 && !SEARCH_STOP_WORDS.has(c.en.toLowerCase()),
    ),
    fuse: new Fuse(documents, {
      keys: [
        { name: "name", weight: 0.35 },
        { name: "nameHe", weight: 0.35 },
        { name: "profession", weight: 0.3 },
        { name: "professionHe", weight: 0.3 },
        { name: "jobTitle", weight: 0.2 },
        { name: "jobTitleHe", weight: 0.2 },
        { name: "workplace", weight: 0.15 },
        { name: "industry", weight: 0.1 },
        { name: "industryHe", weight: 0.1 },
        { name: "location", weight: 0.05 },
        { name: "locationHe", weight: 0.05 },
        { name: "bio", weight: 0.02 },
        { name: "bioHe", weight: 0.02 },
        // New fields from upgraded registration
        { name: "militaryFramework", weight: 0.1 },
        { name: "militaryUnit", weight: 0.08 },
        { name: "militaryRank", weight: 0.08 },
        { name: "interestCategories", weight: 0.1 },
        { name: "expertise", weight: 0.12 },
        { name: "rotaryClub", weight: 0.1 },
        { name: "rotaryPositions", weight: 0.1 },
        { name: "education", weight: 0.08 },
        { name: "educationInstitution", weight: 0.08 },
      ],
      threshold: 0.25, // Applied per search term (lower = stricter)
      distance: 100,
      minMatchCharLength: 2,
      includeScore: true,
      ignoreLocation: true,
      useExtendedSearch: false,
      isCaseSensitive: false,
      findAllMatches: true,
    }),
  };
}

const SEARCH_STOP_WORDS = new Set([
  "the",
  "a",
  "an",
  "is",
  "are",
  "who",
  "whose",
  "that",
  "of",
  "in",
  "at",
  "for",
  "and",
  "find",
  "me",
  "את",
  "של",
  "עם",
  "מי",
  "או",
  "שהוא",
  "שהיא",
]);

function documentText(doc: SearchDocument): string {
  return Object.entries(doc)
    .filter(([key, value]) => !key.startsWith("_") && key !== "id" && typeof value === "string")
    .map(([, value]) => value)
    .join(" · ");
}

// Match each term on its own and add up the scores. (Searching for all terms as one long
// string finds nothing, because no single field contains the whole string.)
function rankDocuments(
  query: string,
  { fuse, documents }: Engine,
): { item: SearchDocument; score: number }[] {
  const phrase = query.trim().toLowerCase();
  const words = [
    ...new Set(
      phrase.split(/[\s,.:;?!־]+/).filter((w) => w.length > 1 && !SEARCH_STOP_WORDS.has(w)),
    ),
  ];
  const synonyms = expandQueryWithSynonyms(phrase).filter((t) => !words.includes(t));

  const matches = (term: string): Map<SearchDocument, number> => {
    // Fuzzy matching is meaningless for very short terms ("AI" would match "Haifa").
    if (term.length <= 3) {
      return new Map(
        documents.filter((d) => containsWord(documentText(d), term)).map((d) => [d, 0.8]),
      );
    }
    return new Map(fuse.search(term).map((r) => [r.item, 1 - (r.score ?? 0)]));
  };

  const totals = new Map<SearchDocument, number>();
  const add = (found: Map<SearchDocument, number>, weight: number) =>
    found.forEach((score, doc) => totals.set(doc, (totals.get(doc) ?? 0) + score * weight));

  if (words.length > 1) add(matches(phrase), 2);
  words.forEach((word) => add(matches(word), 1));

  // Synonyms count once per document, however many of them match.
  const bestSynonym = new Map<SearchDocument, number>();
  for (const synonym of synonyms) {
    matches(synonym).forEach((score, doc) =>
      bestSynonym.set(doc, Math.max(score, bestSynonym.get(doc) ?? 0)),
    );
  }
  add(bestSynonym, 0.5);

  return [...totals].map(([item, score]) => ({ item, score })).sort((a, b) => b.score - a.score);
}

// Typo correction using Levenshtein distance
function levenshteinDistance(a: string, b: string): number {
  let previous = Array.from({ length: a.length + 1 }, (_, j) => j);
  for (let i = 1; i <= b.length; i++) {
    const current = [i];
    for (let j = 1; j <= a.length; j++) {
      const substitution = (previous[j - 1] ?? 0) + (b[i - 1] === a[j - 1] ? 0 : 1);
      current.push(Math.min(substitution, (current[j - 1] ?? 0) + 1, (previous[j] ?? 0) + 1));
    }
    previous = current;
  }
  return previous[a.length] ?? 0;
}

/** One wrong letter or two swapped ones. Another form of the word, such as a plural, is no mistake. */
export function isMisspelling(typed: string, suggested: string): boolean {
  const [a, b] = [typed.trim().toLowerCase(), suggested.trim().toLowerCase()];
  if (a.length < 4 || a.startsWith(b) || b.startsWith(a)) return false;
  const distance = levenshteinDistance(a, b);
  const letters = (word: string) => [...word].sort().join("");
  return distance === 1 || (distance === 2 && letters(a) === letters(b));
}

/** Applies the AI's corrections that really are spelling corrections, or returns null. */
export function applyCorrections(
  query: string,
  corrections: Array<{ original: string; suggested: string }>,
): string | null {
  const corrected = corrections.reduce(
    (text, { original, suggested }) =>
      isMisspelling(original, suggested) ? text.replace(original, () => suggested) : text,
    query,
  );
  return corrected === query ? null : corrected;
}

// Find closest profession match with typo tolerance
function findClosestProfession(term: string): string | null {
  // One changed letter turns almost any short word ("my", "של") into another word.
  if (term.length < 4) return null;
  const allProfessions = Object.keys(PROFESSION_SYNONYMS).concat(
    Object.values(PROFESSION_SYNONYMS).flat(),
  );

  // Words that are already part of a known profession ("עורך", "דין") are not typos.
  if (allProfessions.some((p) => containsWord(p, term))) return null;

  let closest: string | null = null;
  let minDistance = Infinity;

  for (const profession of allProfessions) {
    if (!isMisspelling(term, profession)) continue;
    const distance = levenshteinDistance(term.toLowerCase(), profession.toLowerCase());
    if (distance < minDistance) {
      minDistance = distance;
      closest = profession;
    }
  }

  return closest;
}

// Suggest spelling corrections
export function suggestSpellingCorrection(term: string): string | null {
  const closest = findClosestProfession(term);
  if (closest && closest.toLowerCase() !== term.toLowerCase()) {
    return closest;
  }
  return null;
}

/** The whole query with its first misspelled word corrected, or null. */
export function correctQuery(query: string): string | null {
  for (const word of query.split(/\s+/)) {
    const suggestion = suggestSpellingCorrection(word);
    if (suggestion) return query.replace(word, () => suggestion);
  }
  return null;
}

// Main smart search function
export function smartSearch(
  query: string,
  options: {
    limit?: number;
    relationshipFilter?: "member" | "spouse" | "child" | "family" | "all" | undefined;
    locationFilter?: string | undefined;
    corpus?: PeopleCorpus | undefined;
    /** False when somebody already decided whom the query asks for, for example the AI. */
    guessRelationship?: boolean;
  } = {},
): SearchResult[] {
  const { limit = 50, relationshipFilter = "all", locationFilter, corpus } = options;
  const { guessRelationship = true } = options;
  const engine = getEngine(corpus);

  if (!query.trim()) {
    // Return all results if no query
    return engine.documents
      .filter((doc) => {
        if (relationshipFilter === "member") return doc.type === "member";
        if (relationshipFilter === "family") return doc.type === "family";
        if (relationshipFilter === "spouse")
          return doc.type === "family" && doc.relationship === "spouse";
        if (relationshipFilter === "child")
          return doc.type === "family" && doc.relationship === "child";
        return true;
      })
      .filter((doc) => {
        if (locationFilter) {
          const loc = `${doc.location ?? ""} ${doc.locationHe ?? ""}`.toLowerCase();
          return loc.includes(locationFilter.toLowerCase());
        }
        return true;
      })
      .slice(0, limit)
      .map((doc) => documentToSearchResult(doc, 0, [], engine));
  }

  // Parse the natural language query
  const parsed = parseNaturalLanguageQuery(query, corpus);

  const ranked = rankDocuments(withoutRelationship(query), engine);

  // Convert to SearchResult and apply filters
  const results: SearchResult[] = [];

  for (const result of ranked) {
    const doc = result.item;
    let score = result.score;

    // Apply relationship filter
    const effectiveRelFilter =
      relationshipFilter !== "all"
        ? relationshipFilter
        : guessRelationship
          ? parsed.filters.relationship
          : undefined;
    if (effectiveRelFilter) {
      if (effectiveRelFilter === "member" && doc.type !== "member") continue;
      if (effectiveRelFilter === "family" && doc.type !== "family") continue;
      if (
        effectiveRelFilter === "spouse" &&
        !(doc.type === "family" && doc.relationship === "spouse")
      )
        continue;
      if (
        effectiveRelFilter === "child" &&
        !(doc.type === "family" && doc.relationship === "child")
      )
        continue;
    }

    // Apply location filter
    const effectiveLocFilter = locationFilter || parsed.filters.location;
    if (effectiveLocFilter) {
      const loc = `${doc.location ?? ""} ${doc.locationHe ?? ""}`.toLowerCase();
      if (!loc.includes(effectiveLocFilter.toLowerCase())) continue;
    }

    // Apply strict profession filter when a profession was explicitly detected
    if (parsed.detectedProfession) {
      const synonyms = PROFESSION_SYNONYMS[parsed.detectedProfession] || [];
      const allProfessionTerms = [parsed.detectedProfession, ...synonyms].map((t) =>
        t.toLowerCase(),
      );

      const docProfession = (doc.profession || "").toLowerCase();
      const docProfessionHe = (doc.professionHe || "").toLowerCase();
      const docJobTitle = (doc.jobTitle || "").toLowerCase();
      const docJobTitleHe = (doc.jobTitleHe || "").toLowerCase();

      const matchesProfession = allProfessionTerms.some(
        (term) =>
          docProfession.includes(term) ||
          docProfessionHe.includes(term) ||
          docJobTitle.includes(term) ||
          docJobTitleHe.includes(term),
      );

      if (!matchesProfession) continue;

      // Boost score for exact profession match
      score += 0.2;
    }

    // Apply workplace filter
    if (parsed.filters.workplace) {
      const workplace = (doc.workplace || "").toLowerCase();
      if (!workplace.includes(parsed.filters.workplace.toLowerCase())) continue;
    }

    // Determine match reasons
    const reasons: string[] = [];
    const queryLower = query.toLowerCase();

    if (doc.profession?.toLowerCase().includes(queryLower) || doc.professionHe?.includes(query)) {
      reasons.push(doc.profession || doc.professionHe || "");
    }
    if (doc.workplace?.toLowerCase().includes(queryLower)) {
      reasons.push(doc.workplace);
    }
    if (doc.name.toLowerCase().includes(queryLower) || doc.nameHe.includes(query)) {
      reasons.push(doc.name);
    }
    if (doc.industry?.toLowerCase().includes(queryLower) || doc.industryHe?.includes(query)) {
      reasons.push(doc.industry || doc.industryHe || "");
    }

    results.push(documentToSearchResult(doc, score, reasons.slice(0, 3), engine));
  }

  return results.slice(0, limit);
}

// Convert SearchDocument to SearchResult
function documentToSearchResult(
  doc: SearchDocument,
  score: number,
  reasons: string[],
  { membersById }: Engine,
): SearchResult {
  if (doc.type === "member" && doc._member) {
    const m = doc._member;
    return {
      id: m.id,
      type: "member",
      name: m.name,
      profession: m.profession,
      jobTitle: m.position,
      workplace: m.company,
      location: m.city,
      industry: m.industry,
      score,
      reasons,
      member: m,
    };
  } else if (doc.type === "family" && doc._familyMember) {
    const f = doc._familyMember;
    const primaryMember = membersById.get(f.primaryMemberId);
    return {
      id: f.id,
      type: "family",
      name: { he: `${f.firstName.he} ${f.lastName.he}`, en: `${f.firstName.en} ${f.lastName.en}` },
      profession: f.profession,
      jobTitle: f.jobTitle,
      workplace: f.workplace,
      location: f.location,
      industry: f.industry,
      relationship: f.relationship,
      primaryMemberId: f.primaryMemberId,
      primaryMemberName: primaryMember?.name,
      score,
      reasons,
      familyMember: f,
    };
  }

  // Fallback
  return {
    id: doc.id,
    type: doc.type,
    name: { he: doc.nameHe, en: doc.name },
    profession: doc.profession ? { he: doc.professionHe || "", en: doc.profession } : undefined,
    score,
    reasons,
  };
}

/** The city as written in the data, when some searchable person lives there. */
export function findKnownCity(name: string, corpus?: PeopleCorpus): string | undefined {
  const wanted = name.trim().toLowerCase();
  return getEngine(corpus).cities.find(
    (c) => c.he.toLowerCase() === wanted || c.en.toLowerCase() === wanted,
  )?.en;
}

const vocabularies = new WeakMap<Engine, Set<string>>();
const splitWords = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/**
 * True when every word is one the ordinary search already knows: a name, job, employer, city, field
 * or synonym. Such a query gains nothing from AI, and names in particular need not leave the server.
 */
export function understandsQuery(query: string, corpus?: PeopleCorpus): boolean {
  const engine = getEngine(corpus);
  let known = vocabularies.get(engine);
  if (!known) {
    const texts = engine.documents.flatMap((d) => [
      ...[d.name, d.nameHe, d.profession, d.professionHe, d.jobTitle, d.jobTitleHe, d.workplace],
      ...[d.industry, d.industryHe, d.location, d.locationHe, d.expertise, d.rotaryClub],
    ]);
    const synonyms = [
      PROFESSION_SYNONYMS,
      MILITARY_SYNONYMS,
      INTEREST_SYNONYMS,
      ROTARY_POSITION_SYNONYMS,
    ].flatMap((map) => Object.entries(map).flat(2));
    known = new Set([...texts, ...synonyms].flatMap((text) => (text ? splitWords(text) : [])));
    vocabularies.set(engine, known);
  }
  const words = splitWords(query).filter((word) => !SEARCH_STOP_WORDS.has(word));
  return words.every(
    (word) =>
      known.has(word) ||
      (/^[בלהושמכ][א-ת]{2,}$/.test(word) && known.has(word.slice(1))) ||
      (/^[a-z]{3,}s$/.test(word) && known.has(word.slice(0, -1))),
  );
}

// Get unique values for faceted filtering
export function getSmartSearchFacets() {
  const docs = getEngine().documents;

  const professions = new Set<string>();
  const industries = new Set<string>();
  const locations = new Set<string>();
  const workplaces = new Set<string>();

  for (const doc of docs) {
    if (doc.profession) professions.add(doc.profession);
    if (doc.industry) industries.add(doc.industry);
    if (doc.location) locations.add(doc.location);
    if (doc.workplace) workplaces.add(doc.workplace);
  }

  return {
    professions: [...professions].sort(),
    industries: [...industries].sort(),
    locations: [...locations].sort(),
    workplaces: [...workplaces].sort(),
  };
}

// Statistics
export function getSearchStats() {
  const docs = getEngine().documents;
  return {
    totalMembers: docs.filter((d) => d.type === "member").length,
    totalFamilyMembers: docs.filter((d) => d.type === "family").length,
    totalSearchable: docs.length,
  };
}
