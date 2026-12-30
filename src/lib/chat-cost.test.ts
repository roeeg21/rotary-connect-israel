/** Compares what both engines send to the AI over the same conversation. Run with CHAT_COST=1 to print. */
import { expect, it, vi } from "vitest";
import {
  buildInterviewHistory,
  processRegistrationMessage,
  type InterviewSender,
} from "./ai-registration-interviewer.server";
import {
  applyChatResponse,
  createInitialState,
  createMessage,
  getRegistrationGreeting,
  type ChatMessage,
} from "./conversation";
import { processRegistrationTurn, type TurnSender } from "./registration-turn.server";

type Updates = Array<{ path: string; value: string }>;
const u = (values: Record<string, string>): Updates =>
  Object.entries(values).map(([path, value]) => ({ path, value }));

const SCRIPT: Array<{ message: string; updates: Updates }> = [
  {
    message: "שלום, שמי דנה כהן, בת 46, עורכת דין, חברה במועדון חיפה מאז 2015",
    updates: u({
      "profile.firstName": "דנה",
      "profile.lastName": "כהן",
      "profile.age": "46",
      "profile.profession": "עורכת דין",
      customClub: "חיפה",
      joinYear: "2015",
    }),
  },
  { message: "dana@example.com", updates: u({ "profile.email": "dana@example.com" }) },
  {
    message: "למדתי משפטים באוניברסיטת חיפה וסיימתי ב-2004",
    updates: u({
      "profile.educationHistory.0.fieldOfStudy": "משפטים",
      "profile.educationHistory.0.institution": "אוניברסיטת חיפה",
      "profile.educationHistory.0.graduationYear": "2004",
    }),
  },
  { message: "דלג", updates: [] },
  {
    message: "בעצם הצטרפתי לרוטרי ב-2016, ואני עובדת במשרד כהן ושות׳",
    updates: u({ joinYear: "2016", "profile.workplace": "משרד כהן ושות׳" }),
  },
  { message: "לסיכום", updates: [] },
];

type Cost = { calls: number; chars: number; tokens: number };
/** Rough: about 4 Latin or 2 Hebrew characters per token. */
const estimate = (text: string) => {
  const hebrew = text.match(/[\u0590-\u05FF]/g)?.length ?? 0;
  return hebrew / 2 + (text.length - hebrew) / 4;
};
const add = (cost: Cost, text: string) => {
  cost.calls++;
  cost.chars += text.length;
  cost.tokens += estimate(text);
};

/** The best case for the audited engine: every reply passes its first check. */
async function measureAudited(): Promise<Cost> {
  const cost: Cost = { calls: 0, chars: 0, tokens: 0 };
  let state = createInitialState("cost-session", "he");
  const history: ChatMessage[] = [createMessage("assistant", getRegistrationGreeting("he"))];
  for (const { message, updates } of SCRIPT) {
    history.push(createMessage("user", message));
    const count = (messages: ReturnType<typeof buildInterviewHistory>, prompt: string) =>
      add(cost, prompt + messages.map((item) => item.content).join(""));
    const sender: InterviewSender = async (messages, prompt) => {
      count(messages, prompt);
      return { response: "רשמתי.", updates: [], facts: [], skippedFields: [], questionFields: [] };
    };
    const response = await processRegistrationMessage(message, history, state, sender, {
      extract: async (messages, prompt) => {
        count(messages, prompt);
        return { updates, facts: updates, skippedFields: [] };
      },
      assess: async (messages, prompt) => {
        count(messages, prompt);
        return { repeatedFields: [], repeatedQuestions: [], unansweredRequests: [] };
      },
    });
    state = applyChatResponse(state, response);
    history.push(...response.messages);
  }
  return cost;
}

async function measureCompact(): Promise<Cost> {
  const cost: Cost = { calls: 0, chars: 0, tokens: 0 };
  let state = createInitialState("cost-session", "he");
  for (const { message, updates } of SCRIPT) {
    const sender: TurnSender = async ({ system, input }) => {
      add(cost, system + input);
      const usage = { provider: "test", model: "test", inputTokens: 0, outputTokens: 0 };
      return { text: JSON.stringify({ updates, skippedFields: [] }), usage };
    };
    state = applyChatResponse(state, await processRegistrationTurn(message, state, { sender }));
  }
  expect(state.missingRequired).toEqual([]);
  expect(state.joinYear).toBe("2016");
  return cost;
}

it("uses a small fraction of the audited engine's calls and input", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const audited = await measureAudited();
  const compact = await measureCompact();
  if (process.env["CHAT_COST"]) console.info(JSON.stringify({ audited, compact }));
  expect(compact.calls).toBe(3);
  expect(audited.calls).toBeGreaterThanOrEqual(SCRIPT.length * 2);
  expect(compact.tokens).toBeLessThan(audited.tokens / 10);
});
