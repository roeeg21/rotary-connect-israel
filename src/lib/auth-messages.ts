/** Plain-language messages for the codes the server returns. */
import { CODE_LENGTH, MIN_PASSWORD_LENGTH } from "./auth-shared";

const MESSAGES: Record<string, { he: string; en: string }> = {
  invalid_email: { he: "כתובת הדוא״ל אינה תקינה.", en: "This email address isn't valid." },
  email_unavailable: {
    he: "לא ניתן לשלוח כרגע דוא״ל. נסו שוב מאוחר יותר.",
    en: "We can't send email right now. Try again later.",
  },
  code_wrong: {
    he: `הקוד שגוי. בדקו את ${CODE_LENGTH} הספרות ונסו שוב.`,
    en: `That code is wrong. Check the ${CODE_LENGTH} digits and try again.`,
  },
  code_expired: { he: "תוקף הקוד פג. בקשו קוד חדש.", en: "This code expired. Request a new one." },
  code_attempts: {
    he: "יותר מדי ניסיונות. בקשו קוד חדש.",
    en: "Too many attempts. Request a new code.",
  },
  rate_limited: {
    he: "יותר מדי ניסיונות. המתינו כמה דקות ונסו שוב.",
    en: "Too many attempts. Wait a few minutes and try again.",
  },
  wrong_credentials: {
    he: "הדוא״ל או הסיסמה שגויים. אפשר להיכנס גם עם קוד חד־פעמי.",
    en: "Wrong email or password. You can also sign in with a one-time code.",
  },
  wrong_password: {
    he: "הסיסמה הנוכחית שגויה. שכחתם? צאו מהחשבון והיכנסו עם קוד חד־פעמי.",
    en: "The current password is wrong. Forgot it? Sign out, then sign in with a one-time code.",
  },
  password_too_short: {
    he: `הסיסמה צריכה לפחות ${MIN_PASSWORD_LENGTH} תווים.`,
    en: `The password needs at least ${MIN_PASSWORD_LENGTH} characters.`,
  },
  password_too_long: { he: "הסיסמה ארוכה מדי.", en: "The password is too long." },
  password_too_common: {
    he: "קל לנחש את הסיסמה הזו. בחרו אחרת.",
    en: "This password is easy to guess. Choose another one.",
  },
  password_mismatch: { he: "הסיסמאות אינן זהות.", en: "The passwords don't match." },
  password_required: { he: "בחרו סיסמה.", en: "Choose a password." },
  account_exists: {
    he: "כבר יש חשבון עם כתובת הדוא״ל הזו. היכנסו אליו כדי לעדכן את הפרטים.",
    en: "This email already has an account. Sign in to update its details.",
  },
  consent_required: {
    he: "אשרו את נכונות הפרטים ואת הודעת הפרטיות.",
    en: "Confirm that the details are correct and accept the privacy notice.",
  },
  family_consent_required: {
    he: "אשרו שבני המשפחה הסכימו למסירת הפרטים.",
    en: "Confirm that your family members agreed to share their details.",
  },
  email_unverified: { he: "אשרו קודם את כתובת הדוא״ל.", en: "Confirm your email address first." },
  incomplete: {
    he: "חסרים פרטי חובה, או שפרט מסוים אינו תקין. חזרו לפרטים ובדקו אותם.",
    en: "A required detail is missing or invalid. Go back and check your details.",
  },
  conflict: {
    he: "ההרשמה עודכנה בחלון אחר. רעננו את הדף כדי להמשיך.",
    en: "This registration was updated in another tab. Refresh the page to continue.",
  },
  signed_out: { he: "היכנסו לחשבון כדי להמשיך.", en: "Sign in to continue." },
  not_found: { he: "ההרשמה לא נמצאה.", en: "We couldn't find this registration." },
};
const FALLBACK = {
  he: "הפעולה לא הצליחה. בדקו את החיבור לאינטרנט ונסו שוב.",
  en: "That didn't work. Check your internet connection and try again.",
};

export function authMessage(code: string | undefined, lang: "he" | "en"): string {
  return (MESSAGES[code ?? ""] ?? FALLBACK)[lang];
}
