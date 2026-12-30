/** Everything the registration chat says that is not a question from registration-interview.ts. */
import type { ConversationState, QuickReply, ValueProblem } from "./conversation";
import type { InterviewQuestion } from "./registration-interview";
import { FIELD_LABELS } from "./registration-schema";

/** The only things the AI may say about the service. */
export const PRIVACY_FACTS =
  "Real profiles are visible only to signed-in people and only if the person allows it. Email, phone and family details each need a separate choice at the end. Date of birth, age and military details are never shown. Children under 28 are never saved. Required: first name, last name, email, age or birth date, Rotary club, year joined; everything else can be skipped. Any detail can be corrected in the chat or the details panel. A photo is optional. The account is created only after confirming the summary, the email code, a password and consent. Passwords and ID numbers are never needed in the chat. There is also a regular form.";

const knownName = (state: ConversationState) => state.profile.firstName;

/** Names every detail that replaced an earlier one, so a wrong correction is seen at once. */
function corrections(before: ConversationState, after: ConversationState, language: "he" | "en") {
  const old = before.memory?.facts ?? {};
  return Object.entries(after.memory?.facts ?? {}).flatMap(([path, value]) => {
    if (!old[path] || old[path] === value) return [];
    const label =
      path === "customClub"
        ? FIELD_LABELS["clubId"]
        : path.startsWith("profile.") && FIELD_LABELS[path.slice("profile.".length)];
    return label ? [`${label[language]}: ${value}`] : [];
  });
}

function acknowledge(before: ConversationState, after: ConversationState, language: "he" | "en") {
  const he = language === "he";
  if (!knownName(before) && knownName(after)) {
    return he ? `נעים להכיר, ${knownName(after)}.` : `Nice to meet you, ${knownName(after)}.`;
  }
  const changed = corrections(before, after, language);
  if (changed.length) return `${he ? "עדכנתי" : "Updated"}: ${changed.join(", ")}.`;
  return he ? "רשמתי." : "Got it.";
}

export const phrases = {
  he: {
    redacted:
      "הסתרתי פרט רגיש מההודעה. אין צורך לשלוח כאן סיסמאות, קודים, מספרי זהות או כרטיס אשראי.",
    skipped: "בסדר, ממשיכים.",
    saved: "עדכנתי.",
    notChanged: "בסדר, השארתי את הפרט הקודם.",
    savedPartly:
      "שמרתי את מה שזיהיתי. כרגע אני מבין רק תשובות פשוטות, אז כדאי לבדוק את הפרטים ולהשלים כאן או ברשימת הפרטים.",
    unavailable: "כרגע אני מבין רק תשובות פשוטות. אפשר לענות על שאלה אחת בכל פעם.",
    nothingFound: "לא מצאתי בהודעה פרט חדש לשמור.",
    tellMore: "אשמח לפרטים.",
    whatToCorrect: "מה לתקן? אפשר לכתוב כאן או לערוך את הפרט ברשימה.",
    stillRequired: "לפני הסיכום חסרים עוד הפרטים האלה, והם נחוצים לפתיחת החשבון:",
    checkSummary: "אלה הפרטים שאספנו. אפשר לתקן כל פרט, וכשהכול נכון לאשר.",
    confirmed: "הפרטים אושרו. נשאר לאמת את הדוא״ל ולבחור סיסמה.",
    acknowledge: (before: ConversationState, after: ConversationState) =>
      acknowledge(before, after, "he"),
  },
  en: {
    redacted:
      "I hid something sensitive in your message. There is no need to send passwords, codes, ID or card numbers here.",
    skipped: "All right, moving on.",
    saved: "Updated.",
    notChanged: "All right, I kept the earlier detail.",
    savedPartly:
      "I saved what I recognized. Right now I only understand simple answers, so please check your details and complete them here or in the details list.",
    unavailable:
      "Right now I only understand simple answers. Please answer one question at a time.",
    nothingFound: "I did not find a new detail to save in that message.",
    tellMore: "Please tell me more.",
    whatToCorrect: "What should I correct? Write it here or edit the detail in the list.",
    stillRequired: "Before the summary, these details are still needed to open your account:",
    checkSummary: "These are the details we collected. Correct anything you like, then confirm.",
    confirmed: "Your details are confirmed. Next, verify your email and choose a password.",
    acknowledge: (before: ConversationState, after: ConversationState) =>
      acknowledge(before, after, "en"),
  },
} as const;

/** Also used by the details panel when a direct edit is refused. */
export const PROBLEM_TEXT: Record<ValueProblem, { he: string; en: string }> = {
  invalid_email: {
    he: "כתובת הדוא״ל לא נראית תקינה.",
    en: "That email address does not look right.",
  },
  invalid_phone: { he: "מספר הטלפון לא נראה תקין.", en: "That phone number does not look right." },
  invalid_year: { he: "השנה הזאת לא אפשרית.", en: "That year is not possible." },
  invalid_date: { he: "לא הצלחתי לקרוא את התאריך.", en: "I could not read that date." },
  invalid_age: { he: "הגיל הזה לא אפשרי.", en: "That age is not possible." },
  under_18: {
    he: "ההרשמה מיועדת לבני 18 ומעלה.",
    en: "Registration is for people aged 18 or older.",
  },
  invalid_choice: { he: "הערך הזה לא מתאים כאן.", en: "That value does not fit here." },
};

const ASK_AGAIN: Record<string, { he: string; en: string }> = {
  "profile.email": { he: "מה הכתובת הנכונה?", en: "What is the correct address?" },
  "profile.phone": { he: "מה המספר הנכון?", en: "What is the correct number?" },
  "profile.age": { he: "מה גילך או תאריך הלידה?", en: "What is your age or date of birth?" },
  joinYear: { he: "באיזו שנה הצטרפת לרוטרי?", en: "In what year did you join Rotary?" },
};

/** Words the question about one path, explaining what was wrong with an earlier answer. */
export function issueQuestion(
  state: ConversationState,
  path: string,
  question?: InterviewQuestion,
): string {
  const language = state.language;
  const he = language === "he";
  const usual =
    ASK_AGAIN[path]?.[language] ??
    question?.[language] ??
    (he ? "מה הערך הנכון?" : "What is the correct value?");
  const problem = state.validationErrors?.find((item) => item.path === path);
  if (problem) return `${PROBLEM_TEXT[problem.code][language]} ${usual}`;
  const conflict = state.needsConfirmation?.find((item) => item.path === path);
  switch (conflict?.reason) {
    case "age_date":
      return he
        ? "הגיל ותאריך הלידה לא מתאימים זה לזה. מה מהם נכון?"
        : "The age and the date of birth do not match. Which one is right?";
    case "join_age":
      return he
        ? `לפי הגיל, הצטרפת לרוטרי בגיל צעיר מאוד. האם ${conflict.updates[0]?.value} היא השנה הנכונה?`
        : `Going by your age, you joined Rotary very young. Is ${conflict.updates[0]?.value} the right year?`;
    case "family":
      return he
        ? "קודם ציינת שאין בן או בת זוג, ועכשיו נמסרו פרטים. האם לשמור אותם?"
        : "Earlier you said you have no partner, and now there are partner details. Should I save them?";
    case "two_values":
      return he
        ? `בהודעה היו שתי תשובות שונות. ${question?.[language] ?? usual}`
        : `Your message had two different answers. ${question?.[language] ?? usual}`;
    case "unclear":
      return conflict.updates[0]
        ? he
          ? `הבנתי ${conflict.updates[0].value}. זה נכון?`
          : `I understood ${conflict.updates[0].value}. Is that right?`
        : he
          ? `לא הייתי בטוח שהבנתי. ${question?.[language] ?? usual}`
          : `I was not sure I understood. ${question?.[language] ?? usual}`;
    default:
      return question?.[language] ?? usual;
  }
}

const ANSWERS = {
  yes: { he: "כן", en: "Yes" },
  no: { he: "לא", en: "No" },
  skip: { he: "דילוג", en: "Skip" },
  later: { he: "אחר כך", en: "Later" },
  review: { he: "לסיכום", en: "Show summary" },
  finish: { he: "אישור הפרטים", en: "Confirm" },
} as const;

/** The value equals the label, so the conversation reads naturally when it is shown again. */
export const answersFor = (language: "he" | "en", ids: Array<keyof typeof ANSWERS>): QuickReply[] =>
  ids.map((id) => ({ id, label: ANSWERS[id][language], value: ANSWERS[id][language] }));
