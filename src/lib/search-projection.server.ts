/**
 * What other members may see of a registered person. Every field here is copied by name from the
 * account; anything not mentioned (birth date, age, military, consent, passwords…) stays out.
 */
import { createHash } from "node:crypto";
import { clubs } from "@/data/clubs";
import { familyMembers, type FamilyMember } from "@/data/family-members";
import { members, type Bi, type ContactInfo } from "@/data/members";
import type { UserDocument } from "./accounts.server";
import { MIN_CHILD_AGE } from "./registration-schema";
import { containsWord, type RegisteredMember } from "./smart-search";

type Loose = Record<string, unknown>;
const record = (value: unknown): Loose =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Loose) : {};
const records = (value: unknown): Loose[] => (Array.isArray(value) ? value.map(record) : []);

// --- Text --------------------------------------------------------------------------------------

const EMAIL = /[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+/g;
const LONG_NUMBER = /\+?\d[\d\s().\-–]{5,}\d/g;

/** One tidy line. Contact details typed into another field would bypass the privacy choices. */
function clean(value: unknown, max = 120): string {
  if (typeof value !== "string" && typeof value !== "number") return "";
  return String(value)
    .replace(EMAIL, " ")
    .replace(LONG_NUMBER, (match) => (match.replace(/\D/g, "").length >= 9 ? " " : match))
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
}

const first = (...values: unknown[]): string => {
  for (const value of values) {
    const text = clean(value);
    if (text) return text;
  }
  return "";
};

/** Lists arrive as arrays or, in older accounts, as one comma-separated text. */
function list(...values: unknown[]): string[] {
  const items = values.flatMap((value) =>
    typeof value === "string" ? value.split(/[,;\n·]/) : Array.isArray(value) ? value : [],
  );
  const unique = new Map<string, string>();
  for (const item of items) {
    const text = clean(item);
    if (text) unique.set(normalize(text), text);
  }
  return [...unique.values()].slice(0, 20);
}

const normalize = (text: string) =>
  text
    .toLowerCase()
    .replace(/["'׳״`]/g, "")
    .replace(/[\s\-־–]+/g, " ")
    .trim();

const mentions = (text: string, phrase: string) =>
  phrase.length > 1 && containsWord(normalize(text), normalize(phrase));

const MILITARY_HINT = /צה["״]?ל|צבאי|בצבא|מילואים|\b(?:IDF|army|military|reserves)\b/i;
/** Ages and birth years. */
const AGE_HINT =
  /(?:^|\s)(?:בן|בת|גיל|בגיל|נולדתי|יליד|ילידת)\s+[^.]{0,20}\d{2}|\d{2}[\s-]*years?[\s-]*old|\b(?:aged?|born)\b[^.]{0,20}\d{2}/iu;

/** Drops the sentences of a free text that repeat something the person has not agreed to show. */
function withoutPrivateSentences(value: unknown, hidden: string[]): string {
  if (typeof value !== "string") return "";
  const sentences = value.slice(0, 4000).split(/(?<=[.!?])\s+|\n+/);
  return sentences
    .filter((part) => {
      const plain = part.replace(/\s+/g, " ").trim();
      // clean() changes the text only by taking contact details out of it
      return plain && clean(part, 4000) === plain;
    })
    .filter((part) => !AGE_HINT.test(part) && !MILITARY_HINT.test(part))
    .filter((part) => !hidden.some((phrase) => mentions(part, phrase)))
    .map((part) => clean(part, 1000))
    .join(" ")
    .slice(0, 1000);
}

// --- Hebrew and English ------------------------------------------------------------------------

const INTEREST_LABELS: Record<string, Bi> = {
  technology: { he: "טכנולוגיה", en: "Technology" },
  entrepreneurship: { he: "יזמות", en: "Entrepreneurship" },
  education: { he: "חינוך", en: "Education" },
  law: { he: "משפט", en: "Law" },
  medicine: { he: "רפואה", en: "Medicine" },
  engineering: { he: "הנדסה", en: "Engineering" },
  arts: { he: "אמנות", en: "Arts" },
  business: { he: "עסקים", en: "Business" },
  sports: { he: "ספורט", en: "Sports" },
  travel: { he: "טיולים", en: "Travel" },
  community_service: { he: "קהילה", en: "Community Service" },
  finance: { he: "פיננסים", en: "Finance" },
  real_estate: { he: "נדל״ן", en: "Real Estate" },
  media: { he: "תקשורת", en: "Media" },
  environment: { he: "סביבה", en: "Environment" },
  // Names used by older accounts
  health: { he: "בריאות", en: "Health" },
  community: { he: "קהילה", en: "Community" },
  legal: { he: "משפט", en: "Legal" },
};

function dictionary(values: (Bi | undefined)[]): Map<string, Bi> {
  const map = new Map<string, Bi>();
  for (const value of values) {
    if (!value?.he || !value.en) continue;
    for (const key of [normalize(value.he), normalize(value.en)]) {
      if (!map.has(key)) map.set(key, { he: value.he, en: value.en });
    }
  }
  return map;
}

const TERMS = dictionary([
  ...members.flatMap((m) => [
    ...[m.profession, m.position, m.industry, m.specialty, m.rotaryRole],
    ...[...m.expertise, ...m.helpWith, ...m.languages],
  ]),
  ...familyMembers.flatMap((f) => [f.profession, f.jobTitle, f.industry]),
]);

const CITIES = dictionary([
  { he: "תל אביב", en: "Tel Aviv" },
  ...members.map((m) => m.city),
  ...familyMembers.map((f) => f.location),
  // Club names are "Rotary <city>" in both languages.
  ...clubs
    .filter((club) => !/-(?:carmel|jaffa|hills)$|^e-club|^emek/.test(club.id))
    .map((club) => ({ he: club.he.replace("רוטרי ", ""), en: club.en.replace("Rotary ", "") })),
]);
for (const alias of ["תל אביב יפו", "tel aviv yafo", "tel aviv jaffa", "יפו", "jaffa"]) {
  CITIES.set(alias, { he: "תל אביב", en: "Tel Aviv" });
}

/** The same text in both languages, translated when the directory already knows the term. */
const bi = (text: string): Bi => TERMS.get(normalize(text)) ?? { he: text, en: text };

/** Only a city: a street or house number typed here must not become public. */
function city(value: unknown): Bi {
  const text = clean(value, 60);
  const exact = CITIES.get(normalize(text));
  if (exact) return exact;
  if (/[\d,]/.test(text)) {
    const part = text.split(/[\d,]+/).find((piece) => CITIES.has(normalize(piece)));
    return (part && CITIES.get(normalize(part))) || { he: "", en: "" };
  }
  return { he: text, en: text };
}

// --- The person --------------------------------------------------------------------------------

type Work = { profession: string; title: string; employer: string; industry: string };

/** Current job, from the registration schema or from the older `me.jobs` list. */
function currentWork(user: Loose): Work {
  const old = record(user["interviewProfile"]);
  const current = record(user["currentEmployment"]);
  const history = records(user["employmentHistory"]);
  const jobs = records(record(user["me"])["jobs"]);
  const recent = history.find((job) => job["isCurrent"] === true) ?? history[0] ?? {};
  const job = jobs.find((item) => !clean(item["to"])) ?? jobs[0] ?? {};
  // One job is described as a whole, so a title never appears next to another job's employer.
  const source = [current, recent].find((item) => first(item["role"], item["jobTitle"])) ?? current;
  return {
    profession: first(source["role"], source["jobTitle"], old["profession"], job["role"]),
    title: first(
      source["jobTitle"],
      source["role"],
      old["jobTitle"],
      old["profession"],
      job["role"],
    ),
    employer: first(source["employer"], old["workplace"], job["employer"]),
    industry: first(source["industry"], old["industry"]),
  };
}

function education(user: Loose): { field: string; institution: string }[] {
  const old = record(user["interviewProfile"]);
  const me = record(user["me"]);
  const history = [user["educationHistory"], old["educationHistory"], me["educationHistory"]]
    .map(records)
    .find((items) => items.length);
  const entries = (history ?? [])
    .map((item) => ({
      field: first(item["fieldOfStudy"], item["specialization"], item["degree"]),
      institution: clean(item["institution"]),
    }))
    .filter((item) => item.field || item.institution);
  if (entries.length) return entries.slice(0, 5);
  const text = first(old["education"], me["education"]);
  return text ? [{ field: text, institution: "" }] : [];
}

function rotaryRole(user: Loose): Bi | undefined {
  const titles = records(user["rotaryPositions"])
    .map((position) => bi(clean(position["title"])))
    .filter((title) => title.en)
    .slice(0, 3);
  if (!titles.length) return undefined;
  return { he: titles.map((t) => t.he).join(", "), en: titles.map((t) => t.en).join(", ") };
}

function yearJoined(user: Loose): number {
  const year = Number(
    /\d{4}/.exec(`${clean(user["joinYear"])} ${clean(user["rotaryJoinDate"])}`)?.[0],
  );
  return year >= 1905 && year <= new Date().getFullYear() ? year : 0;
}

/** Counts a child as an adult of the required age only when the stored details prove it. */
function isOldEnough(child: Loose, now: Date): boolean {
  const age = Number(child["age"]);
  if (Number.isFinite(age) && age > 0) return age >= MIN_CHILD_AGE;
  const born = new Date(clean(child["dob"]) || clean(child["dateOfBirth"]) || NaN);
  if (!Number.isNaN(born.getTime())) {
    const birthday = new Date(born);
    birthday.setFullYear(born.getFullYear() + MIN_CHILD_AGE);
    return birthday <= now;
  }
  const year = Number(child["birthYear"]);
  return year > 1900 && now.getFullYear() - year > MIN_CHILD_AGE;
}

type Relative = { person: Loose; relationship: "spouse" | "child"; name: string; last: string };

function relatives(user: Loose): Relative[] {
  const surname = clean(user["lastName"], 60);
  const older = record(user["partnerProfile"]);
  const spouse = { ...record(user["spouse"]), ...older };
  const hasSpouse = user["hasSpouse"] !== false && user["married"] !== "no";
  const entry = (person: Loose, relationship: Relative["relationship"]): Relative => {
    const last = clean(person["lastName"], 60);
    // Older accounts and the chat keep a child's whole name in one field.
    const words = (clean(person["firstName"], 60) || clean(person["name"], 80)).split(" ");
    return !last && words.length > 1
      ? { person, relationship, name: words[0] ?? "", last: words.slice(1).join(" ") }
      : { person, relationship, name: words.join(" "), last: last || surname };
  };
  return [
    ...(hasSpouse ? [entry(spouse, "spouse")] : []),
    ...records(user["children"]).map((child) => entry(child, "child")),
  ].filter((relative) => relative.name);
}

function familyMember(relative: Relative, id: string, primaryMemberId: string): FamilyMember {
  const { person } = relative;
  const job = record(person["employment"]);
  const oldJob = records(person["jobs"])[0] ?? {};
  const profession = first(person["profession"], job["role"], person["jobTitle"], oldJob["role"]);
  const title = first(job["role"], person["jobTitle"]);
  const workplace = first(job["employer"], person["workplace"], oldJob["employer"]);
  const location = city(person["city"]);
  return {
    id,
    primaryMemberId,
    relationship: relative.relationship,
    firstName: { he: relative.name, en: relative.name },
    lastName: { he: relative.last, en: relative.last },
    ...(profession && { profession: bi(profession) }),
    ...(title && { jobTitle: bi(title) }),
    ...(workplace && { workplace }),
    ...(location.en && { location }),
    searchable: true,
  };
}

export type Projection = {
  profile: RegisteredMember;
  family: FamilyMember[];
  /** Professional details only; this is also the only text ever sent for embedding. */
  text: string;
  contentHash: string;
};

/** Null when the person has not finished registering or has not agreed to be found. */
export function projectUser(
  user: UserDocument,
  publicId: string,
  now = new Date(),
): Projection | null {
  if (user.onboarded !== true || user.privacy?.allowSearch !== true) return null;
  const loose = user as unknown as Loose;
  const name = [clean(user.firstName, 60), clean(user.lastName, 60)].filter(Boolean).join(" ");
  if (!name) return null;

  const old = record(loose["interviewProfile"]);
  const me = record(loose["me"]);
  const interests = record(loose["interests"]);
  const contact = record(loose["contactInfo"]);
  const work = currentWork(loose);
  const studies = education(loose);
  const expertise = list(interests["expertise"], old["expertise"], old["skills"]);
  const helpWith = list(interests["willingToShare"], old["helpWith"]);

  const everyone = relatives(loose);
  const showFamily =
    user.privacy.showFamilyInfo === true && user.consent?.familyDataProcessing === true;
  const shown = showFamily
    ? everyone.filter((r) => r.relationship === "spouse" || isOldEnough(r.person, now))
    : [];

  const military = { ...record(old["military"]), ...record(loose["military"]) };
  const hidden = [
    ...everyone.filter((r) => !shown.includes(r)).map((r) => r.name),
    ...["unit", "dischargeRank"].map((key) => clean(military[key])),
    clean(old["militaryDischargeRank"]),
    clean(me["militaryDischargeRank"]),
  ].filter(Boolean);
  const about =
    withoutPrivateSentences(interests["additionalInfo"], hidden) ||
    withoutPrivateSentences(old["shortBio"], hidden) ||
    withoutPrivateSentences(record(loose["currentEmployment"])["description"], hidden);

  const email = user.privacy.showEmail === true ? (user.email ?? "").trim() : "";
  const phone =
    user.privacy.showPhone === true
      ? String(loose["phone"] || contact["phone"] || "")
          .replace(/[^\d+()\s-]/g, "")
          .trim()
      : "";
  const preferred = contact["preferredContact"];
  const contactInfo: ContactInfo = {
    ...(email && { email: email.slice(0, 254) }),
    ...(phone && { phone: phone.slice(0, 30) }),
    ...(preferred === "email" && email && { preferredContact: "email" as const }),
    ...(preferred === "phone" && phone && { preferredContact: "phone" as const }),
  };

  const club = clubs.find((c) => c.id === (user.clubId || user.club));
  // An unknown club id is the text the person typed.
  const clubText = first(user.customClub, user.club);
  const role = rotaryRole(loose);
  const labels = list(interests["categories"], old["interestCategories"])
    .filter((key) => key !== "other")
    .map((key) => INTEREST_LABELS[key])
    .filter((label): label is Bi => !!label);
  const photo =
    typeof user.photoId === "string" && /^[\w-]{1,100}$/.test(user.photoId) ? user.photoId : "";

  const profile: RegisteredMember = {
    id: publicId,
    name: { he: name, en: name },
    position: bi(work.title),
    company: work.employer,
    profession: bi(work.profession),
    specialty: { he: "", en: "" },
    industry: bi(work.industry),
    city: city(loose["city"] || old["city"]),
    club: club?.id ?? "",
    clubName: club ? { he: club.he, en: club.en } : { he: clubText, en: clubText },
    memberSince: yearJoined(loose),
    ...(role && { rotaryRole: role }),
    about: { he: about, en: about },
    expertise: expertise.map(bi),
    helpWith: helpWith.map(bi),
    languages: list(loose["languages"], old["languages"]).map(bi),
    interests: uniqueLabels([
      ...labels,
      ...list(interests["customInterests"], old["interests"]).map(bi),
      ...list(interests["hobbies"], old["hobbies"], me["hobbies"]).map(bi),
    ]),
    education: studies,
    accountType: "member",
    ...(photo && { photo: `/api/photos/${photo}` }),
    ...(Object.keys(contactInfo).length && { contactInfo }),
  };

  const text = professionalText(profile, [
    ...[user.firstName, user.lastName].map((part) => clean(part, 60)),
    ...everyone.flatMap((r) => [r.name, r.last]),
  ]);
  return {
    profile,
    family: shown.map((relative, i) => familyMember(relative, `${publicId}-f${i + 1}`, publicId)),
    text,
    contentHash: createHash("sha256").update(text).digest("hex"),
  };
}

const uniqueLabels = (labels: Bi[]) => [...new Map(labels.map((l) => [l.en, l])).values()];

/** Leaves out the employer and any entry naming the person or a relative. */
function professionalText(profile: RegisteredMember, names: string[]): string {
  const values = [
    ...[profile.profession, profile.position, profile.industry],
    ...[...profile.expertise, ...profile.helpWith, ...(profile.interests ?? [])],
    ...(profile.education ?? []).map(({ field }) => ({ he: field, en: field })),
  ].flatMap((value) => [value.he, value.en]);
  return [...new Set(values)]
    .filter((value) => value && !names.some((name) => name && mentions(value, name)))
    .join(" · ")
    .slice(0, 4000);
}
