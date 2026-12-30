/** Server-side checks for everything a registration page can send. */
import { z } from "zod";
import { dropEmpty } from "./registration-mapping";
import {
  MIN_CHILD_AGE,
  registrationDataSchema,
  REGISTRATION_STEPS,
  type RegistrationData,
} from "./registration-schema";

const MAX_TEXT = 2_000;
const MAX_ITEMS = 50;
const MAX_BYTES = 64_000;

/** Bounds every nested value; the schema itself only checks types. */
function withinLimits(value: unknown, depth = 0): boolean {
  if (depth > 8) return false;
  if (typeof value === "string") return value.length <= MAX_TEXT;
  if (Array.isArray(value)) {
    return value.length <= MAX_ITEMS && value.every((item) => withinLimits(item, depth + 1));
  }
  if (value && typeof value === "object") {
    const items = Object.values(value);
    return items.length <= 100 && items.every((item) => withinLimits(item, depth + 1));
  }
  return true;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

// Set by the server or by their own dedicated steps, never copied from a draft.
const SERVER_FIELDS = new Set(["isDraft", "lastUpdated", "currentStep", "completedSteps"]);

/** Keeps the known, valid fields of an unfinished registration and names the ones it left out. */
export function checkDraftData(input: unknown): {
  data: Partial<RegistrationData>;
  rejected: string[];
} {
  if (!isRecord(input)) return { data: {}, rejected: [] };
  if (JSON.stringify(input).length > MAX_BYTES) return { data: {}, rejected: ["registration"] };
  const relaxed = { ...registrationDataSchema.shape } as Record<string, z.ZodType>;
  for (const field of ["firstName", "lastName", "email"]) relaxed[field] = z.string().trim();
  const data: Record<string, unknown> = {};
  const rejected: string[] = [];
  for (const [key, schema] of Object.entries(relaxed)) {
    const value = SERVER_FIELDS.has(key) ? undefined : dropEmpty(input[key]);
    if (value === undefined) continue;
    const parsed = withinLimits(value) ? schema.safeParse(value) : undefined;
    if (parsed?.success) data[key] = parsed.data;
    else rejected.push(key);
  }
  return { data: data as Partial<RegistrationData>, rejected };
}

export const sanitizeDraftData = (input: unknown) => checkDraftData(input).data;

export type RegistrationProblem = { field: string; code: "missing" | "invalid" };

/** Every rule that must hold before an account exists. Unknown fields are dropped by the schema. */
export function validateRegistration(
  input: unknown,
  now = new Date(),
):
  { data: RegistrationData; problems: [] } | { data?: undefined; problems: RegistrationProblem[] } {
  if (!isRecord(input) || !withinLimits(input) || JSON.stringify(input).length > MAX_BYTES) {
    return { problems: [{ field: "registration", code: "invalid" }] };
  }
  const problems: RegistrationProblem[] = [];
  const parsed = registrationDataSchema.safeParse(input);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = String(issue.path[0] ?? "registration");
      const missing = input[field] === undefined || input[field] === "";
      problems.push({ field, code: missing ? "missing" : "invalid" });
    }
  }
  const text = (key: string) =>
    typeof input[key] === "string" ? (input[key] as string).trim() : "";
  if (!text("clubId") && !text("customClub")) problems.push({ field: "club", code: "missing" });
  const year = text("joinYear") || text("rotaryJoinDate").slice(0, 4);
  if (!year) problems.push({ field: "joinYear", code: "missing" });
  else if (!/^\d{4}$/.test(year) || Number(year) < 1905 || Number(year) > now.getFullYear()) {
    problems.push({ field: "joinYear", code: "invalid" });
  }
  if (problems.length || !parsed.success) {
    const unique = new Map(problems.map((problem) => [problem.field, problem]));
    return { problems: [...unique.values()] };
  }
  return { data: withoutHiddenFamily(parsed.data, now), problems: [] };
}

/** Drops family details the person said they do not have, and children who are too young. */
function withoutHiddenFamily(data: RegistrationData, now: Date): RegistrationData {
  const { spouse, children, ...rest } = data;
  const adults = children?.filter((child) => {
    const age = child.birthYear ? now.getFullYear() - Number(child.birthYear) : child.age;
    return age !== undefined && age >= MIN_CHILD_AGE;
  });
  return {
    ...rest,
    ...(data.hasSpouse && spouse && { spouse }),
    ...(data.hasEligibleChildren && adults?.length && { children: adults }),
  };
}

export const draftIdSchema = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);
export const stepSchema = z.enum(REGISTRATION_STEPS);

export const privacyChoicesSchema = z.object({
  allowSearch: z.boolean(),
  showEmail: z.boolean(),
  showPhone: z.boolean(),
  showFamilyInfo: z.boolean(),
});
export type PrivacyChoices = z.infer<typeof privacyChoicesSchema>;
