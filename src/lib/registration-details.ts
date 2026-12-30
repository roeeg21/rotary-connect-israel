/** The collected answers as an editable list, shared by the page and the server. No AI involved. */
import type { ConversationState } from "./conversation";
import { rememberFacts } from "./conversation-memory";
import { clubs } from "../data/clubs";
import {
  canonicalizeInterviewPath,
  getInterviewQuestions,
  type InterviewQuestion,
} from "./registration-interview";

type Text = readonly [he: string, en: string];
type Input = "text" | "email" | "tel" | "number" | "list" | "boolean" | "select";
type FieldSpec = { label: Text; input?: Input; options?: Record<string, Text> };

const FRAMEWORKS = {
  idf: ["צה״ל", "IDF"],
  police: ["משטרה", "Police"],
  security: ["שירותי ביטחון", "Security services"],
  national_service: ["שירות לאומי", "National service"],
  none: ["לא שירתתי", "Did not serve"],
} as const;
const EMPLOYMENT = {
  employed: ["שכיר/ה", "Employed"],
  self_employed: ["עצמאי/ת", "Self-employed"],
  retired: ["בגמלאות", "Retired"],
  seeking: ["בחיפוש עבודה", "Looking for work"],
  other: ["אחר", "Other"],
} as const;
const POSITION_LEVELS = {
  club: ["מועדון", "Club"],
  district: ["מחוז", "District"],
  national: ["ארצי", "National"],
  international: ["בינלאומי", "International"],
} as const;

const profile: Record<string, FieldSpec> = {
  firstName: { label: ["שם פרטי", "First name"] },
  lastName: { label: ["שם משפחה", "Last name"] },
  email: { label: ["דוא״ל", "Email"], input: "email" },
  age: { label: ["גיל", "Age"], input: "number" },
  dateOfBirth: { label: ["תאריך לידה", "Date of birth"] },
  phone: { label: ["טלפון", "Phone"], input: "tel" },
  city: { label: ["עיר", "City"] },
  country: { label: ["מדינה", "Country"] },
};
const work: Record<string, FieldSpec> = {
  profession: { label: ["עיסוק", "Occupation"] },
  jobTitle: { label: ["תפקיד", "Job title"] },
  workplace: { label: ["מקום עבודה", "Workplace"] },
  industry: { label: ["ענף", "Industry"] },
  employmentStatus: {
    label: ["מצב תעסוקה", "Employment"],
    input: "select",
    options: EMPLOYMENT,
  },
  retirementYear: { label: ["שנת פרישה", "Retirement year"], input: "number" },
  experience: { label: ["ניסיון", "Experience"] },
  skills: { label: ["כישורים", "Skills"], input: "list" },
};
const education: Record<string, FieldSpec> = {
  degree: { label: ["תואר", "Degree"] },
  fieldOfStudy: { label: ["תחום לימודים", "Field of study"] },
  institution: { label: ["מוסד לימודים", "Institution"] },
  graduationYear: { label: ["שנת סיום", "Graduation year"], input: "number" },
  specialization: { label: ["התמחות", "Specialization"] },
  postGraduationActivities: { label: ["לאחר הלימודים", "After graduation"] },
  completedDuringMilitaryService: {
    label: ["לימודים במהלך השירות", "Studied during service"],
    input: "boolean",
  },
};
const military: Record<string, FieldSpec> = {
  framework: { label: ["מסגרת שירות", "Service"], input: "select", options: FRAMEWORKS },
  unit: { label: ["חיל או יחידה", "Unit"] },
  role: { label: ["תפקיד בשירות", "Role in service"] },
  dischargeRank: { label: ["דרגת שחרור", "Rank at discharge"] },
  dischargeYear: { label: ["שנת שחרור", "Discharge year"], input: "number" },
  commandExperience: { label: ["ניסיון פיקודי", "Command experience"] },
};
const interests: Record<string, FieldSpec> = {
  hobbies: { label: ["תחביבים", "Hobbies"], input: "list" },
  interests: { label: ["תחומי עניין", "Interests"], input: "list" },
  expertise: { label: ["מומחיות", "Expertise"], input: "list" },
  volunteering: { label: ["התנדבות", "Volunteering"] },
  boards: { label: ["פעילות ציבורית", "Boards and community"] },
  goals: { label: ["מטרות ברשת", "Networking goals"] },
  helpWith: { label: ["אפשר לעזור ב", "Can help with"], input: "list" },
  languages: { label: ["שפות", "Languages"], input: "list" },
  shortBio: { label: ["אודות", "About"] },
};
const spouse: Record<string, FieldSpec> = {
  firstName: { label: ["שם פרטי", "First name"] },
  lastName: { label: ["שם משפחה", "Last name"] },
  age: { label: ["גיל", "Age"], input: "number" },
  profession: { label: ["עיסוק", "Occupation"] },
  jobTitle: { label: ["תפקיד", "Job title"] },
  workplace: { label: ["מקום עבודה", "Workplace"] },
  education: { label: ["השכלה", "Education"] },
};
const child: Record<string, FieldSpec> = {
  name: { label: ["שם", "Name"] },
  age: { label: ["גיל", "Age"], input: "number" },
  dateOfBirth: { label: ["תאריך לידה", "Date of birth"] },
  profession: { label: ["עיסוק", "Occupation"] },
  workplace: { label: ["מקום עבודה", "Workplace"] },
  education: { label: ["לימודים", "Studies"] },
  institution: { label: ["מוסד לימודים", "Institution"] },
};
const position: Record<string, FieldSpec> = {
  title: { label: ["תפקיד", "Position"] },
  level: { label: ["רמה", "Level"], input: "select", options: POSITION_LEVELS },
  fromYear: { label: ["משנת", "From"], input: "number" },
  toYear: { label: ["עד שנת", "To"], input: "number" },
};
const rotary: Record<string, FieldSpec> = {
  customClub: { label: ["מועדון רוטרי", "Rotary club"] },
  joinYear: { label: ["שנת הצטרפות", "Year joined"], input: "number" },
  rotaryJoinDate: { label: ["תאריך הצטרפות", "Date joined"] },
  previousClub: { label: ["מועדון קודם", "Previous club"] },
};
const booleans: Record<string, FieldSpec> = {
  hasSpouse: { label: ["בן או בת זוג", "Partner"], input: "boolean" },
  hasChildren: { label: ["ילדים", "Children"], input: "boolean" },
};

export type DetailItem = {
  path: string;
  label: string;
  /** For reading. */
  text: string;
  /** For the editing field, in the form the server accepts. */
  value: string;
  input: Input;
  options?: Array<{ value: string; label: string }>;
  required: boolean;
};
export type DetailGroup = { id: string; title: string; items: DetailItem[] };

const REQUIRED = new Set([
  "profile.firstName",
  "profile.lastName",
  "profile.email",
  "profile.age",
  "profile.dateOfBirth",
  "customClub",
  "joinYear",
]);

function read(state: ConversationState, path: string): unknown {
  let value: unknown = state;
  for (const part of path.split(".")) {
    value =
      value && typeof value === "object" && Object.hasOwn(value, part)
        ? (value as Record<string, unknown>)[part]
        : undefined;
  }
  return value;
}

export function listDetails(state: ConversationState): DetailGroup[] {
  const at = state.language === "he" ? 0 : 1;
  const yesNo = [
    { value: "true", label: at ? "Yes" : "כן" },
    { value: "false", label: at ? "No" : "לא" },
  ];
  const items = (prefix: string, specs: Record<string, FieldSpec>) =>
    Object.entries(specs).flatMap(([field, spec]): DetailItem[] => {
      const path = prefix + field;
      let value = read(state, path);
      if (path === "customClub" && !value && state.clubId) {
        const club = clubs.find((item) => item.id === state.clubId);
        value = club ? club[state.language] : state.clubId;
      }
      if (value === undefined || value === null || value === "") return [];
      if (Array.isArray(value) && !value.length) return [];
      const raw = Array.isArray(value) ? value.join(", ") : String(value);
      const input = spec.input ?? "text";
      const options =
        input === "boolean"
          ? yesNo
          : spec.options &&
            Object.entries(spec.options).map(([key, text]) => ({ value: key, label: text[at] }));
      return [
        {
          path,
          label: spec.label[at],
          text: options?.find((option) => option.value === raw)?.label ?? raw,
          value: raw,
          input,
          ...(options && { options }),
          required: REQUIRED.has(path),
        },
      ];
    });
  const group = (id: string, title: Text, list: DetailItem[]) => ({
    id,
    title: title[at],
    items: list,
  });
  const numbered = (title: Text, index: number, total: number): Text =>
    total > 1 ? [`${title[0]} ${index + 1}`, `${title[1]} ${index + 1}`] : title;
  const records = (
    id: string,
    title: Text,
    path: string,
    list: unknown[] | undefined,
    specs: Record<string, FieldSpec>,
  ) =>
    (list ?? []).map((_, index, all) =>
      group(
        `${id}-${index}`,
        numbered(title, index, all.length),
        items(`${path}.${index}.`, specs),
      ),
    );
  return [
    group("account", ["פרטים אישיים", "Personal"], items("profile.", profile)),
    group("rotary", ["רוטרי", "Rotary"], items("", rotary)),
    ...records(
      "position",
      ["תפקיד ברוטרי", "Rotary position"],
      "rotaryPositions",
      state.rotaryPositions,
      position,
    ),
    group("work", ["עבודה", "Work"], items("profile.", work)),
    ...records(
      "education",
      ["השכלה", "Education"],
      "profile.educationHistory",
      state.profile.educationHistory,
      education,
    ),
    group("military", ["שירות", "Service"], items("profile.military.", military)),
    group("interests", ["תחומי עניין", "Interests"], items("profile.", interests)),
    group("family", ["משפחה", "Family"], [...items("", booleans)]),
    group("spouse", ["בן או בת הזוג", "Partner"], items("spouse.", spouse)),
    ...records("child", ["ילד/ה בוגר/ת", "Adult child"], "children", state.children, child),
  ].filter((item) => item.items.length);
}

/** Only values shown in the list can be edited, which keeps this narrower than the AI whitelist. */
export function isEditableDetail(state: ConversationState, path: string): boolean {
  return (
    missingRequired(state).some((question) => question.key === path) ||
    listDetails(state).some((group) => group.items.some((item) => item.path === path))
  );
}

/** Removes one optional value and remembers that the person does not want to give it. */
export function clearDetail(state: ConversationState, path: string): ConversationState {
  const next = structuredClone(state);
  const parts = path.split(".");
  const field = parts.pop()!;
  const parent = parts.length ? read(next, parts.join(".")) : next;
  if (parent && typeof parent === "object") delete (parent as Record<string, unknown>)[field];
  next.children = next.children.filter((item) => item.age !== undefined || item.dateOfBirth);
  next.skippedFields = [...new Set([...(next.skippedFields ?? []), path])];
  return rememberFacts(next);
}

export function missingRequired(state: ConversationState): InterviewQuestion[] {
  return getInterviewQuestions(state, true)
    .filter((question) => question.required)
    .map((question) => ({ ...question, key: canonicalizeInterviewPath(question.key) }));
}

const REQUIRED_COUNT = 6;

export type RegistrationProgress = { percent: number; done: number; total: number };

/** Required details count for most of the bar, so it only looks full when an account is possible. */
export function registrationProgress(state: ConversationState): RegistrationProgress {
  const done = REQUIRED_COUNT - missingRequired(state).length;
  const open = getInterviewQuestions(state).filter((question) => !question.required).length;
  const answered = listDetails(state)
    .flatMap((group) => group.items)
    .filter((item) => !item.required).length;
  const passed =
    answered + new Set(state.skippedFields).size + (state.memory?.deferredFields.length ?? 0);
  const optional = passed + open ? passed / (passed + open) : 1;
  const inReview = state.currentStage === "review" || state.currentStage === "completed";
  const share = inReview ? 1 : optional;
  return {
    percent: Math.round((done / REQUIRED_COUNT) * 75 + share * 25),
    done,
    total: REQUIRED_COUNT,
  };
}
