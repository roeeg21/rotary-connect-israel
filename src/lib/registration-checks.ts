/** Rules that decide whether a value can be right. Used for AI output and for direct edits alike. */
import type { ConfirmationIssue, ConversationState, ValueProblem } from "./conversation";
import {
  ageFromBirthDate,
  applyInterviewUpdates,
  canonicalizeInterviewPath,
  MIN_CHILD_AGE,
  normalizeBirthDate,
  normalizeYear,
  type InterviewUpdate,
} from "./registration-interview";

/** Brackets and dots of the "hidden detail" mark are refused too, so a cut address is asked again. */
const EMAIL = /^[^\s@,;[\]•]+@[^\s@,;[\]•]+\.[^\s@,;.[\]•]{2,}$/;
/** Rotary was founded in 1905. */
const FIRST_ROTARY_YEAR = 1905;
const YEAR_RANGE: Record<string, (now: number) => [number, number]> = {
  joinYear: (now) => [FIRST_ROTARY_YEAR, now],
  rotaryJoinDate: (now) => [FIRST_ROTARY_YEAR, now],
  fromYear: (now) => [FIRST_ROTARY_YEAR, now + 3],
  toYear: (now) => [FIRST_ROTARY_YEAR, now + 5],
  graduationYear: (now) => [1920, now + 8],
  dischargeYear: (now) => [1930, now + 5],
  retirementYear: (now) => [1930, now + 40],
};

export function isValidPhone(value: string): boolean {
  if (!/^\+?[\d\s().-]+$/.test(value)) return false;
  const digits = value.replace(/\D/g, "");
  if (digits.startsWith("0")) return digits.length === 9 || digits.length === 10;
  return digits.length >= 8 && digits.length <= 15;
}

/** The reason a value cannot be right, or undefined when it can be saved. */
export function findValueProblem(
  { path, value }: InterviewUpdate,
  today = new Date(),
): ValueProblem | undefined {
  const canonical = canonicalizeInterviewPath(path);
  const field = canonical.split(".").at(-1)!;
  const text = value.trim();
  if (field === "email") return EMAIL.test(text) ? undefined : "invalid_email";
  if (field === "phone") return isValidPhone(text) ? undefined : "invalid_phone";
  if (YEAR_RANGE[field]) {
    const year = Number(
      field === "rotaryJoinDate" ? normalizeBirthDate(text)?.slice(0, 4) : normalizeYear(text),
    );
    const [first, last] = YEAR_RANGE[field](today.getFullYear());
    if (!(year >= first && year <= last)) return "invalid_year";
    const date = normalizeBirthDate(text);
    const isRealDate = !date || ageFromBirthDate(date, today) !== undefined;
    return field === "rotaryJoinDate" && !isRealDate ? "invalid_date" : undefined;
  }
  if (field === "dateOfBirth") {
    const date = normalizeBirthDate(text);
    const age = date ? ageFromBirthDate(date, today) : undefined;
    if (age === undefined) return "invalid_date";
    return !canonical.startsWith("children.") && age < 18 ? "under_18" : undefined;
  }
  if (field === "age") {
    const age = Number(text.match(/(?<!\d)\d{1,3}(?!\d)/)?.[0] ?? NaN);
    if (!(age >= 0 && age <= 130)) return "invalid_age";
    return !canonical.startsWith("children.") && age < 18 ? "under_18" : undefined;
  }
  return undefined;
}

export type CheckedUpdates = {
  accepted: InterviewUpdate[];
  problems: Array<{ path: string; code: ValueProblem }>;
  conflicts: ConfirmationIssue[];
};

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Splits proposed updates into ones to save, impossible values, and ones that contradict something.
 * `settled` holds paths the person was just asked about: their answer there is final.
 */
export function checkUpdates(
  state: ConversationState,
  updates: InterviewUpdate[],
  options: { settled?: string[]; isCorrection?: boolean; today?: Date } = {},
): CheckedUpdates {
  const today = options.today ?? new Date();
  const settled = new Set(options.settled ?? []);
  const result: CheckedUpdates = { accepted: [], problems: [], conflicts: [] };
  const byPath = new Map<string, InterviewUpdate[]>();
  for (const update of updates) {
    const path = canonicalizeInterviewPath(update.path);
    const value = update.value.trim();
    if (!value) continue;
    const code = findValueProblem({ path, value }, today);
    if (code) result.problems.push({ path, code });
    else byPath.set(path, [...(byPath.get(path) ?? []), { path, value }]);
  }
  // The same detail given twice in one message, with two different values.
  for (const [path, values] of byPath) {
    const last = values.at(-1)!;
    if (!options.isCorrection && values.some((item) => !same(item.value, last.value))) {
      result.conflicts.push({ path, reason: "two_values", updates: [] });
      byPath.delete(path);
    } else byPath.set(path, [last]);
  }
  const pick = (path: string) => byPath.get(path)?.[0];
  const hold = (reason: ConfirmationIssue["reason"], path: string, held: string[]) => {
    const items = held.flatMap((key) => byPath.get(key) ?? []);
    held.forEach((key) => byPath.delete(key));
    result.conflicts.push({ path, reason, updates: items });
  };

  const replaces = (path: string) => options.isCorrection || settled.has(path);
  const age = pick("profile.age");
  const newBirthDate = pick("profile.dateOfBirth");
  const birthDate = newBirthDate
    ? normalizeBirthDate(newBirthDate.value)
    : state.profile.dateOfBirth;
  const saidAge = age && Number(age.value.match(/\d{1,3}/)?.[0]);
  const ageByDate = birthDate ? ageFromBirthDate(birthDate, today) : undefined;
  if (
    saidAge &&
    ageByDate !== undefined &&
    Math.abs(saidAge - ageByDate) > 1 &&
    (newBirthDate || !replaces("profile.age"))
  ) {
    hold("age_date", "profile.age", ["profile.age", "profile.dateOfBirth"]);
  } else if (age && birthDate && ageByDate !== undefined && !replaces("profile.age")) {
    // The date is more precise and agrees, so the age adds nothing.
    byPath.delete("profile.age");
  }

  // Someone cannot have joined Rotary as a child.
  const joinPath = pick("rotaryJoinDate") ? "rotaryJoinDate" : "joinYear";
  const joined = pick(joinPath);
  const knownAge = pick("profile.age") ? saidAge : (ageByDate ?? state.profile.age);
  if (joined && knownAge && !settled.has("joinYear")) {
    const year = Number(normalizeYear(joined.value));
    if (year < today.getFullYear() - knownAge + 16) {
      hold("join_age", "joinYear", ["joinYear", "rotaryJoinDate"]);
    }
  }

  const spousePaths = [...byPath.keys()].filter((path) => path.startsWith("spouse."));
  const spouseAnswer = pick("hasSpouse");
  const deniesSpouse = spouseAnswer
    ? /^(?:false|no|לא|0)$/i.test(spouseAnswer.value)
    : state.hasSpouse === false;
  if (spousePaths.length && deniesSpouse && !(options.isCorrection && !spouseAnswer)) {
    byPath.set("hasSpouse", [{ path: "hasSpouse", value: "true" }]);
    hold("family", "hasSpouse", ["hasSpouse", ...spousePaths]);
  } else if (spousePaths.length && !spouseAnswer) {
    byPath.set("hasSpouse", [{ path: "hasSpouse", value: "true" }]);
  }

  // Details about a grown child answer both questions about children.
  const childAges = [...byPath.values()]
    .flat()
    .filter(({ path }) => /^children\.\d+\.(?:age|dateOfBirth)$/.test(path))
    .map(({ path, value }) =>
      path.endsWith("age")
        ? Number(value.match(/\d{1,3}/)?.[0])
        : (ageFromBirthDate(normalizeBirthDate(value) ?? "", today) ?? 0),
    );
  if (childAges.length) {
    const eligible = childAges.some((value) => value >= MIN_CHILD_AGE);
    byPath.set("hasChildren", [{ path: "hasChildren", value: "true" }]);
    if (eligible || !state.children.length) {
      byPath.set("hasEligibleChildren", [{ path: "hasEligibleChildren", value: `${eligible}` }]);
    }
  }

  result.accepted = [...byPath.values()].flat();
  return result;
}

/** Saves checked values and drops any open issue they settle. */
export function applyChecked(
  state: ConversationState,
  updates: InterviewUpdate[],
  today = new Date(),
): ConversationState {
  const next = applyInterviewUpdates(state, updates, today);
  const saved = new Set(updates.map((item) => canonicalizeInterviewPath(item.path)));
  // A club named by the person replaces one that was chosen from the list.
  if (saved.has("customClub") && !saved.has("clubId")) delete next.clubId;
  // An age answers a question about a birth date, and the other way round.
  if (saved.has("profile.dateOfBirth")) saved.add("profile.age");
  if (saved.has("rotaryJoinDate")) saved.add("joinYear");
  const open = <T extends { path: string }>(items: T[] | undefined) =>
    (items ?? []).filter((item) => !saved.has(item.path));
  next.validationErrors = open(next.validationErrors);
  next.needsConfirmation = open(next.needsConfirmation);
  return next;
}
