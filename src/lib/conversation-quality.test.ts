import { afterEach, describe, expect, it, vi } from "vitest";
import { applyChatResponse, createInitialState, createMessage } from "./conversation";
import {
  applyInterviewUpdates,
  getInterviewQuestions,
  skipInterviewQuestions,
  toRegistrationInput,
} from "./registration-interview";
import {
  buildInterviewHistory,
  buildSystemPrompt,
  processRegistrationMessage,
  type InterviewTurn,
  type InterviewServices,
} from "./ai-registration-interviewer.server";
import { CONVERSATION_QUALITY_RULES } from "./conversation-quality";
import { rememberFacts } from "./conversation-memory";
import { processMessageInputSchema } from "./conversation-validation";
import { assessReplyLocally } from "./reply-quality";

const pass = { repeatedFields: [], repeatedQuestions: [], unansweredRequests: [] };
const turn = (response: string, changes: Partial<InterviewTurn> = {}): InterviewTurn => ({
  response,
  updates: [],
  facts: [],
  skippedFields: [],
  questionFields: [],
  ...changes,
});
const services = (
  updates: Array<{ path: string; value: string }> = [],
  facts = updates,
): InterviewServices => ({
  extract: vi.fn(async () => ({ updates, facts, skippedFields: [] })),
  assess: vi.fn(async () => pass),
});
function core() {
  return applyInterviewUpdates(createInitialState("quality-session", "en"), [
    { path: "profile.firstName", value: "Dana" },
    { path: "profile.lastName", value: "Cohen" },
    { path: "profile.email", value: "dana@example.com" },
    { path: "profile.age", value: "60" },
    { path: "customClub", value: "Haifa" },
    { path: "joinYear", value: "2015" },
    { path: "hasSpouse", value: "false" },
    { path: "hasChildren", value: "false" },
  ]);
}
afterEach(() => vi.restoreAllMocks());

describe("conversation quality pipeline", () => {
  it("remembers volunteered facts before generating and rejects reworded questions with misleading metadata", async () => {
    const logger = vi.spyOn(console, "warn").mockImplementation(() => {});
    const sender = vi
      .fn()
      .mockResolvedValueOnce(
        turn("Which email address can we reach you at?", { questionFields: ["profile.city"] }),
      )
      .mockResolvedValueOnce(
        turn("Which city do you live in?", { questionFields: ["profile.city"] }),
      );
    const dependencies = services(
      [
        { path: "profile.email", value: "Dana@Example.com" },
        { path: "profile.phone", value: "+972 54 123 4567" },
      ],
      [{ path: "preferences.contactTime", value: "after 17:00" }],
    );
    const result = await processRegistrationMessage(
      "Email Dana@Example.com; phone +972 54 123 4567. Call after 17:00.",
      [],
      core(),
      sender,
      dependencies,
    );
    expect(sender).toHaveBeenCalledTimes(2);
    expect(sender.mock.calls[0]![1]).toContain('"preferences.contactTime":"after 17:00"');
    expect(sender.mock.calls[0]![1]).toContain('"profile.email":"dana@example.com"');
    expect(result.messages[0]!.content).not.toMatch(/which email/i);
    expect(result.state.memory!.facts["profile.phone"]).toBe("+972 54 123 4567");
    expect(logger).toHaveBeenCalledWith(
      "[ConversationQualityGuard] Reply rejected",
      expect.objectContaining({ attempt: 0 }),
    );
  });

  it("normalizes unexpected date, year, boolean and list formats without re-asking", async () => {
    const updates = [
      { path: "profile.dateOfBirth", value: "15/07/1980" },
      { path: "joinYear", value: "joined in 2015" },
      { path: "hasSpouse", value: "לא" },
      { path: "profile.hobbies", value: "tennis; reading" },
    ];
    const result = await processRegistrationMessage(
      "Born 15/07/1980, joined in 2015; no partner. Hobbies: tennis; reading.",
      [],
      core(),
      async () => turn("Thanks, those details are saved."),
      services(updates),
    );
    expect(result.state.profile!.dateOfBirth).toBe("1980-07-15");
    expect(result.state.profile!.hobbies).toEqual(["tennis", "reading"]);
    expect(result.state.hasSpouse).toBe(false);
    for (const key of ["profile.age", "joinYear", "hasSpouse", "profile.hobbies"]) {
      expect(
        getInterviewQuestions(result.state as ReturnType<typeof core>).map((q) => q.key),
      ).not.toContain(key);
    }
  });

  it("uses corrected canonical and arbitrary facts on the next turn and after JSON restoration", async () => {
    const initial = rememberFacts(
      applyInterviewUpdates(core(), [{ path: "profile.workplace", value: "Old Ltd" }]),
      [{ path: "preferences.contactTime", value: "morning" }],
    );
    const result = await processRegistrationMessage(
      "Correction: I work at New Ltd. Contact me in the evening.",
      [],
      initial,
      async () => turn("Updated to New Ltd and evening contact."),
      services(
        [{ path: "profile.company", value: "New Ltd" }],
        [{ path: "preferences.contactTime", value: "evening" }],
      ),
    );
    const restored = JSON.parse(JSON.stringify(applyChatResponse(initial, result)));
    expect(restored.memory.facts["profile.workplace"]).toBe("New Ltd");
    expect(restored.memory.facts["preferences.contactTime"]).toBe("evening");
    const sender = vi.fn<import("./ai-registration-interviewer.server").InterviewSender>(async () =>
      turn("Your employer is New Ltd; contact time is evening."),
    );
    await processRegistrationMessage(
      "What employer and contact time do you have?",
      [],
      restored,
      sender,
      services(),
    );
    expect(sender.mock.calls[0]![1]).toContain('"profile.workplace":"New Ltd"');
    expect(sender.mock.calls[0]![1]).toContain('"preferences.contactTime":"evening"');
  });

  it("does not ask skipped or ignored questions again and states a blank default", async () => {
    for (const message of ["skip", "Tell me about privacy instead."]) {
      const state = core();
      state.pendingQuestions = ["profile.phone"];
      const sender = vi
        .fn()
        .mockResolvedValueOnce(
          turn("Please share your phone number.", { questionFields: ["profile.phone"] }),
        )
        .mockResolvedValue(turn("You can leave optional details blank."));
      const result = await processRegistrationMessage(message, [], state, sender, services());
      expect(result.state.memory!.deferredFields).toContain("profile.phone");
      expect(result.messages[0]!.content).not.toMatch(/share your phone/i);
      expect(result.messages[0]!.content).toContain("blank for now");
      expect(
        getInterviewQuestions(result.state as ReturnType<typeof core>).some(
          (q) => q.key === "profile.phone",
        ),
      ).toBe(false);
    }
  });

  it("deferring required identity fields never permits registration with invented defaults", async () => {
    const state = core();
    delete state.profile.email;
    state.pendingQuestions = ["profile.email"];
    const result = await processRegistrationMessage(
      "skip",
      [],
      state,
      async () => turn("You can add account details when ready."),
      services(),
    );
    const updated = applyChatResponse(state, result);
    expect(updated.memory!.deferredFields).toContain("profile.email");
    expect(updated.profile.email).toBeUndefined();
    expect(result.nextStage).not.toBe("completed");
    expect(() => toRegistrationInput(updated)).toThrow(/Required registration details/);
  });

  it("audits every user request and keeps the complete multi-answer reply", async () => {
    const sender = vi
      .fn()
      .mockResolvedValueOnce(turn("Yes, phone is optional."))
      .mockResolvedValueOnce(
        turn("Yes, phone is optional. To correct your city, send the new city in this chat."),
      );
    const dependencies = services();
    dependencies.assess = vi
      .fn()
      .mockResolvedValueOnce({ ...pass, unansweredRequests: ["How can I correct my city?"] })
      .mockResolvedValue(pass);
    const result = await processRegistrationMessage(
      "Is phone optional? How can I correct my city?",
      [],
      core(),
      sender,
      dependencies,
    );
    expect(sender).toHaveBeenCalledTimes(2);
    expect(result.messages[0]!.content).toContain("phone is optional");
    expect(result.messages[0]!.content).toContain("send the new city");
    expect(sender.mock.calls[1]![1]).toContain("How can I correct my city?");
  });

  it("uses a semantic check for arbitrary facts outside the registration schema", async () => {
    const state = rememberFacts(core(), [{ path: "preferences.contactTime", value: "evening" }]);
    const dependencies = services();
    dependencies.assess = vi
      .fn()
      .mockResolvedValueOnce({
        ...pass,
        repeatedFields: ["preferences.contactTime"],
        repeatedQuestions: ["When may we call you?"],
      })
      .mockResolvedValue(pass);
    const sender = vi
      .fn()
      .mockResolvedValueOnce(turn("When may we call you?"))
      .mockResolvedValueOnce(turn("I'll use evening contact."));
    const result = await processRegistrationMessage("Continue", [], state, sender, dependencies);
    expect(result.messages[0]!.content).toBe("I'll use evening contact.");
  });

  it("limits regeneration to two retries and removes requests even without question marks", async () => {
    const state = applyInterviewUpdates(core(), [{ path: "profile.phone", value: "0541234567" }]);
    const sender = vi.fn(async () =>
      turn("Your details are saved. Please share your phone number.", {
        questionFields: ["profile.phone"],
      }),
    );
    const result = await processRegistrationMessage("Continue", [], state, sender, services());
    expect(sender).toHaveBeenCalledTimes(3);
    expect(result.messages[0]!.content).toContain("Your details are saved.");
    expect(result.messages[0]!.content).not.toMatch(/share your phone/i);
    expect(result.state.pendingQuestions).not.toContain("profile.phone");
  });

  it("checks deterministic fallback replies too and defers unanswered fields", async () => {
    const state = core();
    state.pendingQuestions = ["profile.city"];
    const result = await processRegistrationMessage("skip", [], state);
    expect(result.state.memory!.deferredFields).toContain("profile.city");
    expect(result.messages[0]!.content).not.toMatch(/which city/i);
    expect(result.state.memory!.statements.at(-1)!.content).toBe("skip");
  });

  it("retains unclassified user facts when extraction is unavailable", async () => {
    const dependencies = services();
    dependencies.extract = async () => {
      throw new Error("provider unavailable");
    };
    const result = await processRegistrationMessage(
      "My invitation ID is AB-123 and I cannot take calls on Fridays.",
      [],
      core(),
      async () => turn("Saved."),
      dependencies,
    );
    expect(result.state.memory!.statements.at(-1)!.content).toContain("AB-123");
    expect(buildSystemPrompt(result.state as ReturnType<typeof core>)).toContain(
      "cannot take calls on Fridays",
    );
  });
});

describe("history, validation and prompt policy", () => {
  it("bundles every missing required field in one reply", async () => {
    const initial = createInitialState("new-session", "en");
    const required = getInterviewQuestions(initial).filter((question) => question.required);
    const result = await processRegistrationMessage(
      "I'd like to join.",
      [],
      initial,
      async () => turn("What is your first name?", { questionFields: ["profile.firstName"] }),
      services(),
    );
    expect(result.state.pendingQuestions).toEqual(
      expect.arrayContaining(required.map((question) => question.key)),
    );
    for (const question of required) expect(result.messages[0]!.content).toContain(question.en);
  });

  it("rehydrates a field present only in persisted facts before selecting follow-ups", async () => {
    const state = core();
    delete state.profile.email;
    state.memory!.facts["profile.email"] = "dana@example.com";
    state.memory!.askedFields = ["profile.phone"];
    const result = await processRegistrationMessage(
      "Continue",
      [],
      state,
      async () => turn("Saved."),
      services(),
    );
    expect(result.state.profile!.email).toBe("dana@example.com");
    expect(result.state.memory!.deferredFields).toContain("profile.phone");
    expect(result.messages[0]!.content).not.toMatch(/email address|phone number/i);
  });

  it("preserves all turns, including the greeting, beyond the previous 400-turn limit", () => {
    const history = Array.from({ length: 450 }, (_, index) =>
      createMessage(index % 2 ? "user" : "assistant", `Turn ${index}`),
    );
    const parsed = processMessageInputSchema.parse({
      message: "latest",
      state: core(),
      conversationHistory: history,
    });
    expect(parsed.conversationHistory).toHaveLength(450);
    const modelHistory = buildInterviewHistory("latest", history);
    expect(modelHistory).toHaveLength(451);
    expect(modelHistory[0]!.content).toBe("Turn 0");
    expect(modelHistory.at(-1)!.content).toBe("latest");
    expect(
      buildInterviewHistory("latest", [...history, createMessage("user", "latest")]),
    ).toHaveLength(451);
  });

  it("keeps session facts, refusals, Rotary roles and verification state through request validation", () => {
    const state = rememberFacts(core(), [{ path: "preferences.language", value: "English" }]);
    state.memory!.deferredFields = ["profile.phone"];
    state.previousClub = "Tel Aviv";
    state.rotaryPositions = [{ title: "President", level: "club" }];
    state.emailVerification = { status: "verified", email: "dana@example.com" };
    const parsed = processMessageInputSchema.parse({ message: "continue", state }).state;
    expect(parsed.memory).toEqual(state.memory);
    expect(parsed.previousClub).toBe("Tel Aviv");
    expect(parsed.rotaryPositions).toEqual(state.rotaryPositions);
    expect(parsed.emailVerification).toEqual(state.emailVerification);
  });

  it("places the full policy verbatim at the end without the old one-question constraint", () => {
    const prompt = buildSystemPrompt(core());
    expect(prompt.endsWith(CONVERSATION_QUALITY_RULES)).toBe(true);
    expect(prompt).not.toContain("EXACTLY ONE");
    expect(prompt).toContain("Information the user has ALREADY provided");
  });

  it("distinguishes missing last names and family details from known user facts", () => {
    const state = core();
    delete state.profile.lastName;
    expect(
      assessReplyLocally("What is your last name?", ["profile.lastName"], state).repeatedFields,
    ).toEqual([]);
    expect(
      assessReplyLocally("How old is your partner?", ["spouse.age"], state).repeatedFields,
    ).toEqual([]);
  });

  it("preserves corrections that clear older date and family values when applying replies", () => {
    const state = applyInterviewUpdates(core(), [
      { path: "profile.dateOfBirth", value: "1980-07-15" },
      { path: "rotaryJoinDate", value: "2015-03" },
      { path: "hasSpouse", value: "true" },
      { path: "spouse.firstName", value: "Alex" },
      { path: "hasChildren", value: "true" },
      { path: "children.0.age", value: "31" },
      { path: "children.0.name", value: "Adult child" },
    ]);
    const corrected = applyInterviewUpdates(state, [
      { path: "profile.age", value: "61" },
      { path: "joinYear", value: "2016" },
      { path: "hasSpouse", value: "false" },
      { path: "hasChildren", value: "false" },
    ]);
    const merged = applyChatResponse(state, { state: corrected, messages: [] });
    expect(merged.profile.age).toBe(61);
    expect(merged.profile.dateOfBirth).toBeUndefined();
    expect(merged.joinYear).toBe("2016");
    expect(merged.rotaryJoinDate).toBeUndefined();
    expect(merged.spouse).toBeUndefined();
    expect(merged.children).toEqual([]);
  });
});
