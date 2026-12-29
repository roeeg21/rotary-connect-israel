import { z } from "zod/v4";
import type { ConversationState } from "./conversation";
import { hasFact } from "./conversation-memory";
import { canonicalizeInterviewPath } from "./registration-interview";

export const replyAssessmentSchema = z.object({
  repeatedFields: z.array(z.string()),
  repeatedQuestions: z.array(z.string()),
  unansweredRequests: z.array(z.string()),
  requestedFields: z.array(z.string()).optional(),
});
export type ReplyAssessment = z.infer<typeof replyAssessmentSchema>;

// Catch common rewordings even when questionFields is missing or mislabeled.
const questionTopics: Array<[string[], RegExp]> = [
  [["profile.firstName"], /\byour first name\b|שם פרטי|שמך הפרטי/iu],
  [["profile.lastName"], /\byour last name\b|שם (?:המשפחה|משפחה)/iu],
  [
    ["profile.firstName", "profile.lastName"],
    /\b(?:your (?:full )?name|name (?:should|can) (?:I|we) use)\b|שמ[ךכם](?! הפרטי)|שם מלא/iu,
  ],
  [["profile.email"], /\b(?:e-?mail|email address)\b|(?:כתובת )?(?:דוא[״"']?ל|אימייל)/iu],
  [["profile.phone", "contactInfo.phone"], /\b(?:phone|mobile|telephone)\b|טלפון|נייד/iu],
  [
    ["profile.age", "profile.dateOfBirth"],
    /\b(?:your age|how old|date of birth|birth ?date|birthday)\b|(?:גילך|גילכם|תאריך הלידה)/iu,
  ],
  [["profile.city"], /\b(?:city|where (?:do you|you) live)\b|באיזו עיר|איפה .*גר/iu],
  [
    ["profile.workplace"],
    /\b(?:employer|company|where (?:do you|you) work)\b|באיז[וה] (?:חברה|ארגון)|מקום העבודה/iu,
  ],
  [
    ["profile.profession", "profile.jobTitle"],
    /\b(?:profession|occupation|job title|what (?:do you|you) do)\b|מה המקצוע|במה .*עוסק/iu,
  ],
  [["customClub", "clubId"], /\b(?:Rotary club|which club)\b|מועדון הרוטרי|איזה מועדון/iu],
  [["joinYear", "rotaryJoinDate"], /\b(?:when did you join|joining year)\b|מתי הצטרפת/iu],
  [
    ["hasSpouse"],
    /\b(?:are you married|do you have a (?:spouse|partner))\b|האם יש לך בן או בת זוג|האם .*נשוי/iu,
  ],
  [["hasChildren"], /\bdo you have (?:any )?children\b|האם יש לך ילדים/iu],
];

export function replySentences(reply: string): string[] {
  return (
    reply
      .match(/(?:[^.!?\n]|\.(?!\s|$))+[.!?]?/gu)
      ?.map((part) => part.trim())
      .filter(Boolean) ?? []
  );
}

export function isSolicitation(sentence: string): boolean {
  return /\?|^(?:[-*•]\s*)?(?:please\s+)?(?:what|which|where|when|who|how|do you|are you|can you|could you|would you|tell me|share|provide|enter|send me|let me know)\b|(?:מה |האם |מתי |באיז[וה] |ספר[וי]? |נא להזין|שלח[וי]? |אפשר לקבל)/iu.test(
    sentence,
  );
}

export function assessReplyLocally(
  reply: string,
  fields: string[],
  state: ConversationState,
): ReplyAssessment {
  const blocked = (field: string) => {
    const key = canonicalizeInterviewPath(field);
    return (
      hasFact(state, key) ||
      state.skippedFields?.includes(key) ||
      state.memory?.deferredFields.includes(key)
    );
  };
  const repeatedFields = fields.filter(blocked);
  const repeatedQuestions: string[] = [];
  for (const sentence of replySentences(reply)) {
    if (!isSolicitation(sentence)) continue;
    // User profile facts must not suppress genuinely missing partner/child details.
    if (
      /\b(?:partner|spouse|wife|husband|child|children)\b|בן או בת הזוג|בן הזוג|בת הזוג|הילד/iu.test(
        sentence,
      ) &&
      !/\b(?:do you have|are you married)\b|האם יש לך/iu.test(sentence)
    )
      continue;
    for (const [paths, pattern] of questionTopics) {
      if (pattern.test(sentence) && paths.some(blocked)) {
        repeatedFields.push(...paths.filter(blocked));
        repeatedQuestions.push(sentence);
      }
    }
  }
  return {
    repeatedFields: [...new Set(repeatedFields)],
    repeatedQuestions: [...new Set(repeatedQuestions)],
    unansweredRequests: [],
  };
}

/** Last resort retains useful answers and removes solicitations, including ones without '?'. */
export function removeRepeatedQuestions(reply: string, assessment: ReplyAssessment): string {
  let cleaned = reply;
  for (const question of assessment.repeatedQuestions) cleaned = cleaned.split(question).join("");
  // Unknown wording must fail closed if the model could not identify an exact span.
  if (assessment.repeatedFields.length || assessment.repeatedQuestions.length) {
    cleaned = replySentences(cleaned)
      .filter((part) => !isSolicitation(part))
      .join("\n");
  }
  return cleaned.trim();
}
