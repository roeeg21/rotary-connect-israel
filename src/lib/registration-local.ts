import type { ConversationState } from "./conversation";
import type { InterviewUpdate } from "./registration-interview";
import { isSolicitation } from "./reply-quality";

/** Rule-based reading of a message, for when the AI is unavailable. It misses details but never invents. */
export function extractLocalInterviewUpdates(
  userMessage: string,
  state: ConversationState,
): InterviewUpdate[] {
  const normalized = userMessage.trim();
  const updates: InterviewUpdate[] = [];
  const add = (path: string, value: string | number | boolean | undefined) => {
    if (value === undefined || value === null || value === "") return;
    const normalizedValue = String(value).trim();
    if (!normalizedValue) return;
    updates.push({ path, value: normalizedValue });
  };

  const emailMatch = normalized.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  if (emailMatch) add("profile.email", emailMatch[0]);

  const nameMatch = normalized.match(
    /(?:שמי\s+|my name is\s+|i(?: am|'m|’m)\s+|אני\s+)([A-Za-z\u05D0-\u05EA]+)(?:\s+([A-Za-z\u05D0-\u05EA]+))?/i,
  );
  if (
    nameMatch &&
    !/^(?:a|an|not|married|single|retired|engineer|doctor|lawyer|מהנדס|עורך|רופא|נשוי|רווק|בן|בת|לא|יש|אין)$/i.test(
      nameMatch[1]!,
    )
  ) {
    add("profile.firstName", nameMatch[1]);
    if (nameMatch[2]) add("profile.lastName", nameMatch[2]);
  }

  const ageMatch = normalized.match(
    /(?:בן\s*|בת\s*|age\s+|aged\s+|years old\s+|שנים\s*)(\d{1,3})/i,
  );
  if (ageMatch) add("profile.age", Number(ageMatch[1]));

  const professionMatch = normalized.match(
    /(?:מהנדס|עורך דין|רופא|מורה|אדריכל|כלכלן|איש מכירות|יועץ|מנהל|עובד|עצמאי|בעלים|מתכנת|מפתח|רואה חשבון|איש עסקים|מומחה|יועץ עסקי|משפטן)/i,
  );
  if (professionMatch) add("profile.profession", professionMatch[0]);

  const workplaceMatch = normalized.match(
    /(?:מהנדס|מנהל|עובד|עובדת|יועץ|רופא|עורך\s+דין|מפתח|מומחה|אדריכל|מורה|עיתונאי|איש\s+עסקים|אשת\s+עסקים|בעל|בעלת|פרילנסר|עצמאי|בעלים|student|engineer|developer|doctor|lawyer|manager|consultant)\s+(?:ב|at|for|של|בחברה|בעסק|בארגון|במקום|company|employer)\s*([A-Za-z\u05D0-\u05EA0-9&\-\s]{2,80})(?=(?:\s*(?:\.|,|$)))/i,
  );
  if (workplaceMatch) {
    const workplace = workplaceMatch[1]!.trim();
    if (!/^(?:what|who|where|which|what's|מה|מי|איפה|איזה)/i.test(workplace)) {
      add("profile.workplace", workplace);
    }
  }

  const militaryRankMatch = normalized.match(
    /(?:דרגת שחרור|rank|רס"ן|רב\s*סרן|רסן|סרן|סגן|אלוף|תת\s*אלוף|מ"ר)/i,
  );
  if (militaryRankMatch) add("profile.military.dischargeRank", militaryRankMatch[0]);

  const clubMatch = normalized.match(/(?:רוטרי|Rotary)\s+([A-Za-z\u05D0-\u05EA0-9\s-]{2,80})/i);
  if (clubMatch) {
    // The name ends where the sentence goes on to say when they joined.
    const [name = ""] = clubMatch[1]!.split(
      /\s+(?:in|since|from|and|joined|מאז|בשנת|משנת|הצטרפתי)(?=\s|$)|\s+[במ]?-?\d/i,
    );
    if (!/^(?:club|member|connect|מועדון|קונקט)?$/i.test(name.trim())) add("customClub", name);
  }

  const yearMatch = normalized.match(/\b(19\d{2}|20\d{2})\b/);
  if (
    yearMatch &&
    (/joined|joining|הצטרפ/i.test(normalized) || state.pendingQuestions?.includes("joinYear"))
  )
    add("joinYear", yearMatch[1]);

  if (
    /לא\s+נשו(?:י|אה)|לא\s+בעל\s+זוג|רווק|\bsingle\b|\bunmarried\b|אין\s+(?:לי\s+)?(?:בן|בת)\s+זוג|(?:\bnot|\bnever|n['’]t)\s+(?:been\s+|currently\s+)?married\b|(?:\bno|\bnot have an?|n['’]t have an?)\s+(?:spouse|partner|wife|husband)\b/i.test(
      normalized,
    )
  ) {
    add("hasSpouse", false);
  } else if (
    /(?:נשוי|נשואה|בעל\s+זוג|בת\s+זוג|\bmarried\b|\bspouse\b|\bpartner\b)/i.test(normalized)
  ) {
    add("hasSpouse", true);
  }

  if (
    /אין\s+(?:לי\s+)?ילד|\bno (?:eligible )?(?:children|kids)\b|(?:\bnot|n['’]t) have (?:any )?(?:children|kids)\b/i.test(
      normalized,
    )
  ) {
    add("hasChildren", false);
    add("hasEligibleChildren", false);
  } else if (/(?:יש\s+ילדים|\bhave children\b|\bchildren\b)/i.test(normalized)) {
    add("hasChildren", true);
  }

  const phone = normalized.match(
    /(?:phone|mobile|טלפון|נייד)\s*(?:is|שלי|:)?\s*(\+?[\d() -]{7,20})/i,
  );
  if (phone) add("profile.phone", phone[1]);
  if (/no higher education|אין (?:לי )?(?:השכלה אקדמית|תואר)/i.test(normalized))
    add("profile.hasHigherEducation", false);
  if (/did(?:n't| not) serve|never served|לא שירתתי/i.test(normalized))
    add("profile.military.framework", "none");
  const pending = state.pendingQuestions ?? [];
  if (
    pending.length === 1 &&
    !isSolicitation(normalized) &&
    !/^(?:skip|continue|review|finish|דלג|המשך)$/i.test(normalized)
  ) {
    const key = pending[0]!;
    if (!updates.some((update) => update.path === key)) {
      const boolean =
        /^(?:hasSpouse|hasChildren|hasEligibleChildren|profile.hasHigherEducation|profile.military.served)$/.test(
          key,
        );
      if (boolean && /^(?:no|לא|אין)(?:[.! ]|$)/i.test(normalized)) add(key, false);
      else if (boolean && /^(?:yes|כן)(?:[.! ]|$)/i.test(normalized)) add(key, true);
      else if (key === "profile.phone" && /^\+?[\d() -]{7,20}$/.test(normalized))
        add(key, normalized);
      else if (
        /^profile\.(?:firstName|lastName|city|country)$/.test(key) &&
        /^[\p{L}'’ -]{1,60}$/u.test(normalized) &&
        normalized.split(/\s+/).length <= 3
      )
        add(key, normalized);
      else if (/^profile\.(?:age|dateOfBirth)$|^joinYear$/.test(key) && /\d/.test(normalized))
        add(key, normalized);
      else if (/^profile\.(?:hobbies|expertise)$/.test(key)) add(key, normalized);
    }
  }
  return updates;
}
