/** Messages that ordinary code understands completely, so they never reach the AI. */
import type { ConversationState } from "./conversation";
import { isValidPhone } from "./registration-checks";
import { MIN_CHILD_AGE, type InterviewUpdate } from "./registration-interview";

export type Command = "finish" | "review" | "skip" | "yes" | "no";

const COMMANDS: Array<[Command, RegExp]> = [
  [
    "finish",
    /^(?:finish|finish registration|confirm|done|סיום|סיום ההרשמה|לסיום ההרשמה|אישור|אישור הפרטים|מאשר|מאשרת|סיימתי)$/,
  ],
  ["review", /^(?:review|summary|show summary|סיכום|הצגת הסיכום|לסיכום)$/],
  [
    "skip",
    /^(?:skip|skip these questions|skip this|later|next|continue|דלג|דלגי|לדלג|דילוג|דלג\/י|לדלג על השאלות האלה|אחר כך|המשך|הלאה|מעדיף לא לענות|מעדיפה לא לענות|prefer not to say|i don'?t know|don'?t know|don'?t remember|i don'?t remember|לא יודע|לא יודעת|לא זוכר|לא זוכרת)$/,
  ],
  ["yes", /^(?:yes|yep|yeah|correct|right|true|כן|נכון|בטח|יש|יש לי)$/],
  ["no", /^(?:no|nope|none|no i don'?t|not really|לא|אין|אין לי|לא היה|לא היו|ללא)$/],
];

export function readCommand(message: string, state: ConversationState): Command | undefined {
  const text = message
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[.!,]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const command = COMMANDS.find(([, pattern]) => pattern.test(text))?.[0];
  // In front of the summary, "yes" means "these details are right".
  if (command === "yes" && state.currentStage === "review" && !state.pendingQuestions.length) {
    return "finish";
  }
  return command;
}

export type SimpleAnswer = {
  updates: InterviewUpdate[];
  declined: string[];
  /** "Yes" to a question that needs more than a yes. */
  needsDetails?: boolean;
};

const BOOLEAN =
  /^(?:hasSpouse|hasChildren|hasEligibleChildren|profile\.hasHigherEducation|profile\.educationHistory\.\d+\.completedDuringMilitaryService)$/;
const NUMERIC = /(?:^|\.)(?:age|phone|joinYear|graduationYear)$/;
const PLAIN_TEXT =
  /^(?:profile\.(?:firstName|lastName|city|profession)|customClub|spouse\.firstName)$/;
const NAME = /^[\p{L}][\p{L}'’׳״"-]*$/u;
/** Words that show the message is a sentence rather than a bare value. */
const SENTENCE_WORD =
  /^(?:i|i'm|my|me|is|am|are|the|a|not|no|don't|what|why|how|who|when|where|and|or|but|in|at|hello|hi|hey|thanks|thank|please|name|age|club|אני|שמי|שלי|לא|אין|יש|מה|למה|איך|מי|מתי|איפה|האם|הוא|היא|זה|של|עם|גם|אבל|שלום|היי|תודה|בבקשה|בן|בת|גיל|גר|גרה|שם)$/iu;

function plainWords(message: string, max: number): string[] | undefined {
  const words = message.replace(/[.!]+$/, "").split(/\s+/);
  const isPlain =
    words.length <= max && words.every((word) => NAME.test(word) && !SENTENCE_WORD.test(word));
  return isPlain ? words : undefined;
}

export function readSimpleAnswer(
  message: string,
  state: ConversationState,
  today = new Date(),
): SimpleAnswer | undefined {
  const pending = state.pendingQuestions;
  const only = pending.length === 1 ? pending[0]! : undefined;
  const isPending = (path: string) => pending.includes(path);
  const answer = (path: string, value: string): SimpleAnswer => ({
    updates: [{ path, value }],
    declined: [],
  });
  const command = readCommand(message, state);

  if (command === "yes" && only) {
    if (BOOLEAN.test(only)) return answer(only, "true");
    return { updates: [], declined: [], needsDetails: true };
  }
  if (command === "no" && pending.length) {
    const updates = pending
      .filter((path) => BOOLEAN.test(path) || path === "profile.military.framework")
      .map((path) => ({ path, value: BOOLEAN.test(path) ? "false" : "none" }));
    const answered = new Set(updates.map((item) => item.path));
    return { updates, declined: pending.filter((path) => !answered.has(path)) };
  }

  const text = message.replace(/[.!]+$/, "").trim();
  if (/^[^\s@]+@[^\s@]+$/.test(text) || (only === "profile.email" && !/\s/.test(text))) {
    return answer("profile.email", text);
  }
  if (/^\+?[\d\s().-]{8,20}$/.test(text)) {
    const isDate = /^\d{1,4}[-./]\d{1,2}[-./]\d{1,4}$/.test(text);
    if (!isDate && (isValidPhone(text) || only === "profile.phone")) {
      return answer("profile.phone", text);
    }
    if (isDate && isPending("profile.age") && !isPending("joinYear")) {
      return answer("profile.dateOfBirth", text);
    }
  }
  if (/^\d{4}$/.test(text)) {
    const year = Number(text);
    const canBeBirthYear = isPending("profile.age") && year <= today.getFullYear() - 18;
    const yearPaths = pending.filter((path) => /(?:joinYear|graduationYear)$/.test(path));
    if (canBeBirthYear && !yearPaths.length) return answer("profile.dateOfBirth", text);
    if (!isPending("profile.age") && yearPaths.length === 1) return answer(yearPaths[0]!, text);
    return undefined;
  }
  if (/^\d{1,3}$/.test(text)) {
    // The greeting asks for the age, so a first message can be just that.
    const isAge = Number(text) >= 18 && Number(text) <= 120;
    if (!pending.length && isAge && !state.profile.age && !state.profile.dateOfBirth) {
      return answer("profile.age", text);
    }
    const agePaths = pending.filter((path) => /(?:^|\.)age$/.test(path));
    if (agePaths.length === 1) return answer(agePaths[0]!, text);
    if (only === "children" && Number(text) < MIN_CHILD_AGE) {
      return answer("hasEligibleChildren", "false");
    }
    return undefined;
  }

  const words = plainWords(text, 3);
  if (!words) return undefined;
  if (isPending("profile.firstName") && isPending("profile.lastName") && !isPending("customClub")) {
    if (words.length < 2) return undefined;
    return {
      updates: [
        { path: "profile.firstName", value: words[0]! },
        { path: "profile.lastName", value: words.slice(1).join(" ") },
      ],
      declined: [],
    };
  }
  // Words cannot answer an open question about a number, so they belong to the only other one.
  const wordy = pending.filter((path) => !NUMERIC.test(path));
  if (wordy.length === 1 && PLAIN_TEXT.test(wordy[0]!)) return answer(wordy[0]!, text);
  return undefined;
}
