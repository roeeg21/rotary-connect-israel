/**
 * Removes things nobody should send in a registration chat: passwords, codes, card numbers and
 * Israeli ID numbers. Runs in the browser before sending and again on the server before the AI.
 */
export const REDACTED = "[•••]";

function passesLuhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let digit = Number(digits[digits.length - 1 - i]);
    if (i % 2) digit = digit * 2 > 9 ? digit * 2 - 9 : digit * 2;
    sum += digit;
  }
  return sum % 10 === 0;
}

const PASSWORD_WORD = "(?:password|passcode|passwd|pwd|ה?סיסמ[אה]|סיסמתי)";
const CODE_WORD =
  "(?:otp|pin|cvv|cvc|verification code|security code|one[- ]time code|קוד (?:ה?אימות|חד[- ]פעמי|סודי|אבטחה))";
const ID_WORD =
  "(?:id(?: number| no\\.?)?|identity (?:card|number)|ת[\"״']?ז|תעודת ה?זהות|מספר ה?זהות)";
const LINK = "(?:\\s*(?:is|are|my|שלי|היא|הוא|זה|[:=\\-–]))*\\s*";
/** A landline in one block looks like an ID number, unless the sentence is about a phone. */
const PHONE_CONTEXT = /phone|mobile|call|tel\b|טלפון|נייד|להתקשר/i;

/** Digits in an email address, such as dana123456782@example.com, are not a card or an ID. */
function isInEmail(match: string, offset: number, whole: string): boolean {
  return (
    !/\s/.test(match) &&
    (/^[\w.%+-]*@[\w-]+\.\w/.test(whole.slice(offset + match.length)) ||
      /[\w%+-]@[\w.-]*$/.test(whole.slice(0, offset)))
  );
}

export function redactSensitive(message: string): string {
  return message
    .replace(/\b(?:sk|pk|rk)[-_][A-Za-z0-9_-]{16,}/g, REDACTED)
    .replace(
      new RegExp(`(${PASSWORD_WORD}(?:\\s+(?:is|שלי|היא|זה))*\\s*[:=]\\s*)([^\\s,;]+)`, "gi"),
      `$1${REDACTED}`,
    )
    .replace(
      new RegExp(
        `(${PASSWORD_WORD}(?:\\s+(?:is|שלי|היא|זה))*\\s+)(?=[^\\s,;]*\\d)([^\\s,;]{4,})`,
        "gi",
      ),
      `$1${REDACTED}`,
    )
    .replace(new RegExp(`(${CODE_WORD}${LINK})\\d{3,8}(?!\\d)`, "gi"), `$1${REDACTED}`)
    .replace(
      new RegExp(`(^|[^\\p{L}])(${ID_WORD}${LINK})\\d[\\d -]{6,10}\\d(?!\\d)`, "giu"),
      `$1$2${REDACTED}`,
    )
    .replace(/(?<![\d+])\d(?:[ -]?\d){12,18}(?!\d)/g, (match, offset: number, whole: string) =>
      passesLuhn(match.replace(/\D/g, "")) && !isInEmail(match, offset, whole) ? REDACTED : match,
    )
    .replace(/(?<![\d+-])\d{9}(?![\d-])/g, (match, offset: number, whole: string) => {
      if (!passesLuhn(match) || isInEmail(match, offset, whole)) return match;
      const before = whole.slice(Math.max(0, offset - 40), offset);
      return /^0[2-489]/.test(match) && PHONE_CONTEXT.test(before) ? match : REDACTED;
    });
}
