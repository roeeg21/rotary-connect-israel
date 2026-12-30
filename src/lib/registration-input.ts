/** Server-side checks for everything a registration page can send. */
import { z } from "zod";
import { registrationDataSchema, REGISTRATION_STEPS, type RegistrationData } from "./registration-schema";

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

/** Keeps the known, valid fields of an unfinished registration and quietly leaves out the rest. */
export function sanitizeDraftData(input: unknown): Partial<RegistrationData> {
  if (!isRecord(input) || JSON.stringify(input).length > MAX_BYTES) return {};
  const relaxed = { ...registrationDataSchema.shape } as Record<string, z.ZodType>;
  for (const field of ["firstName", "lastName", "email"]) relaxed[field] = z.string().trim();
  const data: Record<string, unknown> = {};
  for (const [key, schema] of Object.entries(relaxed)) {
    if (SERVER_FIELDS.has(key) || input[key] === undefined || !withinLimits(input[key])) continue;
    const parsed = schema.safeParse(input[key]);
    if (parsed.success && parsed.data !== undefined) data[key] = parsed.data;
  }
  return data as Partial<RegistrationData>;
}

export type RegistrationProblem = { field: string; code: "missing" | "invalid" };

/** Every rule that must hold before an account exists. Unknown fields are dropped by the schema. */
export function validateRegistration(
  input: unknown,
  now = new Date(),
): { data: RegistrationData; problems: [] } | { data?: undefined; problems: RegistrationProblem[] } {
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
  const text = (key: string) => (typeof input[key] === "string" ? (input[key] as string).trim() : "");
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
  return { data: parsed.data, problems: [] };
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
