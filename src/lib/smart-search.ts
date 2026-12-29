import Fuse from "fuse.js";
import { members, type Member, type Bi } from "@/data/members";
import {
  familyMembers,
  type FamilyMember,
  getRelationshipLabel,
} from "@/data/family-members";

// Types for search results
export type SearchResultType = "member" | "family";

export interface SearchResult {
  id: string;
  type: SearchResultType;
  // Primary info
  name: Bi;
  profession?: Bi;
  jobTitle?: Bi;
  workplace?: string;
  location?: Bi;
  industry?: Bi;
  // Relationship info (for family members)
  relationship?: string;
  primaryMemberId?: string;
  primaryMemberName?: Bi;
  // Score and reasons
  score: number;
  reasons: string[];
  // Original data
  member?: Member;
  familyMember?: FamilyMember;
}

// Profession synonyms for better matching
const PROFESSION_SYNONYMS: Record<string, string[]> = {
  lawyer: ["attorney", "advocate", "legal counsel", "solicitor", "barrister", "עורך דין", "עורכת דין", "פרקליט"],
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
function containsWord(text: string, term: string): boolean {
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
        if (
          term === key ||
          synonyms.some((s) => containsWord(query, s))
        ) {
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
  detectedProfession?: string; // The profession term that was detected
}

// Simple AI-like query parser (deterministic, no external API needed)
export function parseNaturalLanguageQuery(query: string): ParsedQuery {
  const lowerQuery = query.toLowerCase();
  const filters: ParsedQuery["filters"] = {};
  let searchTerms: string[] = [];

  // Detect relationship filters
  const spousePatterns = [
    /\b(spouse|wife|husband|partner|בן זוג|בת זוג|אשת|בעל)\b/i,
    /\b(whose (?:spouse|wife|husband|partner)s? (?:is|are))\b/i,
    /\b(spouses who)\b/i,
  ];
  const childPatterns = [
    /\b(child|children|son|daughter|kid|ילד|ילדה|בן|בת)\b/i,
    /\b(whose (?:child|children|son|daughter)s? (?:is|are))\b/i,
    /\b(children who)\b/i,
  ];
  const familyPatterns = [/\b(family|family member|משפחה|בן משפחה)\b/i];
  const memberPatterns = [/\b(member|rotary member|חבר רוטרי)\b/i];

  if (spousePatterns.some((p) => p.test(lowerQuery))) {
    filters.relationship = "spouse";
  } else if (childPatterns.some((p) => p.test(lowerQuery))) {
    filters.relationship = "child";
  } else if (familyPatterns.some((p) => p.test(lowerQuery))) {
    filters.relationship = "family";
  } else if (memberPatterns.some((p) => p.test(lowerQuery))) {
    filters.relationship = "member";
  }

  // Detect location filters: "in Haifa" or "בחיפה", for any city that appears in the data
  const cities = [...members.map((m) => m.city), ...familyMembers.flatMap((f) => f.location ?? [])];
  const city = cities.find(
    (c) =>
      ["in", "at", "from"].some((p) => containsWord(lowerQuery, `${p} ${c.en}`)) ||
      containsWord(lowerQuery, `ב${c.he}`),
  );
  if (city) filters.location = city.en;

  // Detect workplace filters
  const workplaceMatch = lowerQuery.match(
    /\b(?:at|working at|works at|employed at|עובד ב|עובדת ב)\s+([a-zA-Zא-ת\s&.]+?)(?:\s*$|\s+(?:in|who|that))/i
  );
  if (workplaceMatch) {
    filters.workplace = workplaceMatch[1].trim();
  }

  // Remove filter words from search terms
  let cleanedQuery = lowerQuery
    .replace(/\b(show me|find|search for|looking for|מצא|חפש|הראה לי)\b/gi, "")
    .replace(/\b(members whose|people whose|family members who)\b/gi, "")
    .replace(/\b(spouses who are|children who are|spouse is|child is)\b/gi, "")
    .replace(/\b(working at|works at|employed at)\b/gi, "")
    .replace(/\b(in|at|from|ב)\s*(tel aviv|haifa|jerusalem|herzliya|ramat gan|netanya|תל אביב|חיפה|ירושלים|הרצליה|רמת גן|נתניה)\b/gi, "")
    .trim();

  // Extract search terms
  searchTerms = cleanedQuery
    .split(/\s+/)
    .filter((t) => t.length > 1)
    .filter(
      (t) =>
        !["the", "a", "an", "is", "are", "who", "whose", "that", "of", "את", "של", "עם", "מי", "שהוא", "שהיא"].includes(t)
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
  profession?: string;
  professionHe?: string;
  jobTitle?: string;
  jobTitleHe?: string;
  workplace?: string;
  industry?: string;
  industryHe?: string;
  location?: string;
  locationHe?: string;
  bio?: string;
  bioHe?: string;
  relationship?: string;
  primaryMemberId?: string;
  // New fields from upgraded registration
  militaryFramework?: string;
  militaryUnit?: string;
  militaryRank?: string;
  interestCategories?: string;
  expertise?: string;
  rotaryClub?: string;
  rotaryPositions?: string;
  education?: string;
  educationInstitution?: string;
  // Original data references
  _member?: Member;
  _familyMember?: FamilyMember;
}

function buildSearchDocuments(): SearchDocument[] {
  const docs: SearchDocument[] = [];

  // Add all primary members
  for (const m of members) {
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
      _member: m,
    });
  }

  // Add all searchable family members
  for (const f of familyMembers) {
    if (!f.searchable) continue;

    const primaryMember = members.find((m) => m.id === f.primaryMemberId);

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

// Fuse.js instance for fuzzy search
let fuseInstance: Fuse<SearchDocument> | null = null;
let searchDocuments: SearchDocument[] = [];

function getFuseInstance(): Fuse<SearchDocument> {
  if (!fuseInstance) {
    searchDocuments = buildSearchDocuments();
    fuseInstance = new Fuse(searchDocuments, {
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
    });
  }
  return fuseInstance;
}

const SEARCH_STOP_WORDS = new Set([
  "the", "a", "an", "is", "are", "who", "whose", "that", "of", "in", "at", "for", "and", "find", "me",
  "את", "של", "עם", "מי", "או", "שהוא", "שהיא",
]);

function documentText(doc: SearchDocument): string {
  return Object.entries(doc)
    .filter(([key, value]) => !key.startsWith("_") && key !== "id" && typeof value === "string")
    .map(([, value]) => value)
    .join(" · ");
}

// Match each term on its own and add up the scores. (Searching for all terms as one long
// string finds nothing, because no single field contains the whole string.)
function rankDocuments(query: string): { item: SearchDocument; score: number }[] {
  const fuse = getFuseInstance();
  const phrase = query.trim().toLowerCase();
  const words = [
    ...new Set(phrase.split(/[\s,.:;?!־]+/).filter((w) => w.length > 1 && !SEARCH_STOP_WORDS.has(w))),
  ];
  const synonyms = expandQueryWithSynonyms(phrase).filter((t) => !words.includes(t));

  const matches = (term: string): Map<SearchDocument, number> => {
    // Fuzzy matching is meaningless for very short terms ("AI" would match "Haifa").
    if (term.length <= 3) {
      return new Map(
        searchDocuments.filter((d) => containsWord(documentText(d), term)).map((d) => [d, 0.8]),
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
  const matrix: number[][] = [];

  for (let i = 0; i <= b.length; i++) {
    matrix[i] = [i];
  }
  for (let j = 0; j <= a.length; j++) {
    matrix[0][j] = j;
  }

  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1,
          matrix[i][j - 1] + 1,
          matrix[i - 1][j] + 1
        );
      }
    }
  }

  return matrix[b.length][a.length];
}

// Find closest profession match with typo tolerance
function findClosestProfession(term: string): string | null {
  const allProfessions = Object.keys(PROFESSION_SYNONYMS).concat(
    Object.values(PROFESSION_SYNONYMS).flat()
  );

  // Words that are already part of a known profession ("עורך", "דין") are not typos.
  if (allProfessions.some((p) => containsWord(p, term))) return null;

  const maxDistance = term.length <= 4 ? 1 : 2;
  let closest: string | null = null;
  let minDistance = Infinity;

  for (const profession of allProfessions) {
    const distance = levenshteinDistance(term.toLowerCase(), profession.toLowerCase());
    if (distance < minDistance && distance <= maxDistance) {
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

// Main smart search function
export function smartSearch(
  query: string,
  options: {
    limit?: number;
    relationshipFilter?: "member" | "spouse" | "child" | "family" | "all";
    locationFilter?: string;
  } = {}
): SearchResult[] {
  const { limit = 50, relationshipFilter = "all", locationFilter } = options;

  if (!query.trim()) {
    // Return all results if no query
    const docs = searchDocuments.length > 0 ? searchDocuments : buildSearchDocuments();
    return docs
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
      .map((doc) => documentToSearchResult(doc, 0, []));
  }

  // Parse the natural language query
  const parsed = parseNaturalLanguageQuery(query);

  const ranked = rankDocuments(query);

  // Convert to SearchResult and apply filters
  const results: SearchResult[] = [];

  for (const result of ranked) {
    const doc = result.item;
    let score = result.score;

    // Apply relationship filter
    const effectiveRelFilter = relationshipFilter !== "all" ? relationshipFilter : parsed.filters.relationship;
    if (effectiveRelFilter) {
      if (effectiveRelFilter === "member" && doc.type !== "member") continue;
      if (effectiveRelFilter === "family" && doc.type !== "family") continue;
      if (effectiveRelFilter === "spouse" && !(doc.type === "family" && doc.relationship === "spouse")) continue;
      if (effectiveRelFilter === "child" && !(doc.type === "family" && doc.relationship === "child")) continue;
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
      const allProfessionTerms = [parsed.detectedProfession, ...synonyms].map(t => t.toLowerCase());

      const docProfession = (doc.profession || "").toLowerCase();
      const docProfessionHe = (doc.professionHe || "").toLowerCase();
      const docJobTitle = (doc.jobTitle || "").toLowerCase();
      const docJobTitleHe = (doc.jobTitleHe || "").toLowerCase();

      const matchesProfession = allProfessionTerms.some(term =>
        docProfession.includes(term) ||
        docProfessionHe.includes(term) ||
        docJobTitle.includes(term) ||
        docJobTitleHe.includes(term)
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

    results.push(documentToSearchResult(doc, score, reasons.slice(0, 3)));
  }

  return results.slice(0, limit);
}

// Convert SearchDocument to SearchResult
function documentToSearchResult(
  doc: SearchDocument,
  score: number,
  reasons: string[]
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
    const primaryMember = members.find((m) => m.id === f.primaryMemberId);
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

// Get unique values for faceted filtering
export function getSmartSearchFacets() {
  const docs = searchDocuments.length > 0 ? searchDocuments : buildSearchDocuments();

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
  const docs = searchDocuments.length > 0 ? searchDocuments : buildSearchDocuments();
  return {
    totalMembers: docs.filter((d) => d.type === "member").length,
    totalFamilyMembers: docs.filter((d) => d.type === "family").length,
    totalSearchable: docs.length,
  };
}
