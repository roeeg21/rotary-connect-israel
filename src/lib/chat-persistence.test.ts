import { beforeEach, describe, expect, it, vi } from "vitest";
import { processUserMessage } from "./ai-service.server";
import { getConversationSession, saveConversationSession } from "./chat.server";
import {
  adoptClientState,
  editRegistrationDetail,
  mergeTurn,
  processChatTurn,
} from "./chat-turn.server";
import { createInitialState, createMessage, type ConversationState } from "./conversation";
import { processMessageInputSchema } from "./conversation-validation";
import { getCollection, isDatabaseConfigured } from "./mongo.server";
import { applyInterviewUpdates } from "./registration-interview";
import { findRegistrationOwner } from "./registration-owner.server";

vi.mock("./chat.server", () => ({
  getConversationSession: vi.fn(),
  saveConversationSession: vi.fn(),
}));
vi.mock("./ai-service.server", () => ({ processUserMessage: vi.fn() }));
vi.mock("./mongo.server", () => ({ getCollection: vi.fn(), isDatabaseConfigured: vi.fn() }));
vi.mock("./registration-owner.server", () => ({ findRegistrationOwner: vi.fn() }));

const withValues = (values: Record<string, string>, changes: Partial<ConversationState> = {}) => ({
  ...applyInterviewUpdates(
    createInitialState("session-1", "en"),
    Object.entries(values).map(([path, value]) => ({ path, value })),
  ),
  ...changes,
});
const stored = (state: ConversationState, messages = [createMessage("assistant", "Hi")]) => ({
  ownerHash: "owner",
  sessionId: state.sessionId,
  state,
  messages,
  createdAt: new Date(),
  updatedAt: new Date(),
  expiresAt: new Date(),
});
/** Stands in for the engine: every message sets the city to itself. */
const saveAsCity = async (message: string, state: ConversationState) => ({
  state: applyInterviewUpdates(state, [{ path: "profile.city", value: message }]),
  messages: [createMessage("assistant", "Got it.")],
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(findRegistrationOwner).mockReturnValue("owner");
  vi.mocked(processUserMessage).mockImplementation(saveAsCity);
});

describe("the server decides what is true", () => {
  const forged = () =>
    withValues(
      { "profile.firstName": "Dana", "profile.email": "dana@example.com" },
      {
        status: "completed",
        currentStage: "completed",
        consent: { terms: true, privacy: true },
        emailVerification: { status: "verified", email: "dana@example.com" },
        memory: {
          facts: { "profile.lastName": "Invented", joinYear: "2015" },
          statements: [],
          askedFields: [],
          deferredFields: [],
        },
        updatedAt: Date.now() + 1_000_000,
      },
    );

  it("keeps only answers from a browser when nothing is saved", async () => {
    vi.mocked(getConversationSession).mockResolvedValue(null);
    const { state } = await processChatTurn("Haifa", forged());
    expect(state.status).toBe("in_progress");
    expect(state.currentStage).not.toBe("completed");
    expect(state.consent).toEqual({});
    expect(state.emailVerification).toBeUndefined();
    expect(state.profile).toMatchObject({ firstName: "Dana", email: "dana@example.com" });
    expect(state.profile.lastName).toBeUndefined();
    expect(state.memory!.facts).not.toHaveProperty("joinYear");
  });

  it("drops impossible values a browser sends", () => {
    const state = adoptClientState(withValues({ joinYear: "2999", "profile.phone": "abc" }));
    expect(state.joinYear).toBeUndefined();
    expect(state.profile.phone).toBeUndefined();
  });

  it("ignores the browser's copy when a chat is saved, except for its language", async () => {
    const saved = withValues({ "profile.firstName": "Real" }, { version: 3 });
    vi.mocked(getConversationSession).mockResolvedValue(stored(saved));
    const { state } = await processChatTurn("Haifa", { ...forged(), language: "he" });
    expect(state.profile.firstName).toBe("Real");
    expect(state.profile.email).toBeUndefined();
    expect(state.language).toBe("he");
    expect(state.version).toBe(4);
  });

  it("hides a password before it reaches the engine or the transcript", async () => {
    vi.mocked(getConversationSession).mockResolvedValue(null);
    await processChatTurn("password: hunter2!", createInitialState("session-1", "en"));
    expect(JSON.stringify(vi.mocked(processUserMessage).mock.calls)).not.toContain("hunter2");
    expect(JSON.stringify(vi.mocked(saveConversationSession).mock.calls)).not.toContain("hunter2");
  });

  it("rejects oversized or malformed input", () => {
    const state = createInitialState("session-1", "en");
    const accepts = (changes: object, message = "hi") =>
      processMessageInputSchema.safeParse({ message, state: { ...state, ...changes } }).success;
    expect(accepts({})).toBe(true);
    expect(accepts({}, "x".repeat(5001))).toBe(false);
    expect(accepts({ sessionId: "../../etc" })).toBe(false);
    expect(accepts({ customClub: "x".repeat(1000) })).toBe(false);
    expect(accepts({ profile: { skills: Array(51).fill("x") } })).toBe(false);
  });
});

describe("parallel and repeated messages", () => {
  /** A one-document database that supports the conditional writes used for saving. */
  function database(initial: ConversationState) {
    let document = stored(initial);
    vi.mocked(isDatabaseConfigured).mockReturnValue(true);
    vi.mocked(getConversationSession).mockImplementation(async () => structuredClone(document));
    const updateOne = vi.fn(async (filter: Record<string, unknown>, change: { $set: object }) => {
      const expected = filter["state.version"];
      if (typeof expected === "number" && expected !== document.state.version) {
        return { matchedCount: 0 };
      }
      document = { ...document, ...structuredClone(change.$set) };
      return { matchedCount: 1 };
    });
    vi.mocked(getCollection).mockResolvedValue({ updateOne } as never);
    return {
      get: () => document,
      changeElsewhere: (values: Record<string, string>) => {
        const updates = Object.entries(values).map(([path, value]) => ({ path, value }));
        const state = applyInterviewUpdates(document.state, updates);
        document = { ...document, state: { ...state, version: state.version! + 1 } };
      },
    };
  }

  it("keeps both changes when another server saved during the AI request", async () => {
    const db = database(withValues({ "profile.firstName": "Dana" }, { version: 1 }));
    vi.mocked(processUserMessage).mockImplementation(async (message, state) => {
      db.changeElsewhere({ "profile.phone": "0541234567" });
      return saveAsCity(message, state);
    });
    const { state, saved } = await processChatTurn("Haifa", createInitialState("session-1", "en"));
    expect(saved).toBe(true);
    expect(state.profile).toMatchObject({
      firstName: "Dana",
      phone: "0541234567",
      city: "Haifa",
    });
    expect(db.get().state.version).toBe(3);
    expect(db.get().messages.map((item) => item.content)).toEqual(["Hi", "Haifa", "Got it."]);
  });

  it("runs a double click once and different messages one after another", async () => {
    const db = database(withValues({}, { version: 1 }));
    const state = createInitialState("session-1", "en");
    const [first, repeated] = await Promise.all([
      processChatTurn("Haifa", state),
      processChatTurn("Haifa", state),
      processChatTurn("Akko", state),
    ]);
    expect(processUserMessage).toHaveBeenCalledTimes(2);
    expect(repeated).toBe(first);
    expect(db.get().state.profile.city).toBe("Akko");
    expect(db.get().messages).toHaveLength(5);
  });

  it("does not merge into the summary while a required detail is missing", () => {
    const before = withValues({ "profile.firstName": "Dana" });
    const merged = mergeTurn(before, before, {
      ...before,
      status: "review",
      currentStage: "review",
    });
    expect(merged.status).toBe("in_progress");
  });

  it("keeps only the newest part of a very long transcript", async () => {
    const db = database(withValues({}, { version: 1 }));
    const long = Array.from({ length: 300 }, (_, index) => createMessage("user", `${index}`));
    vi.mocked(getConversationSession).mockResolvedValue(stored(db.get().state, long));
    await processChatTurn("Haifa", createInitialState("session-1", "en"));
    expect(db.get().messages).toHaveLength(200);
    expect(db.get().messages.at(-1)!.content).toBe("Got it.");
  });

  it("still answers when the database is down", async () => {
    vi.mocked(getConversationSession).mockRejectedValue(new Error("down"));
    vi.mocked(saveConversationSession).mockRejectedValue(new Error("down"));
    const { state, saved } = await processChatTurn("Haifa", createInitialState("session-1", "en"));
    expect(state.profile.city).toBe("Haifa");
    expect(saved).toBe(false);
  });
});

describe("editing one detail directly", () => {
  const values = { "profile.firstName": "Dana", "profile.city": "Haifa", joinYear: "2015" };
  const edit = (path: string, value: string, state = withValues(values)) =>
    editRegistrationDetail(path, value, state).then((result) => result.state);

  it("saves a checked value without the engine", async () => {
    expect((await edit("joinYear", "2016")).joinYear).toBe("2016");
    expect((await edit("customClub", "Akko")).customClub).toBe("Akko");
    expect(processUserMessage).not.toHaveBeenCalled();
  });

  it("removes an optional detail and does not ask for it again", async () => {
    const state = await edit("profile.city", "");
    expect(state.profile.city).toBeUndefined();
    expect(state.skippedFields).toContain("profile.city");
  });

  it.each([
    ["joinYear", "2999", "invalid_year"],
    ["profile.firstName", "", "required"],
    ["status", "completed", "not_found"],
    ["emailVerification.status", "verified", "not_found"],
    ["profile.photoUrl", "https://example.com/x.png", "not_found"],
  ])("refuses %s = %s", async (path, value, code) => {
    await expect(edit(path, value)).rejects.toMatchObject({ code });
  });

  it("refuses an option that does not exist", async () => {
    const state = withValues({ "profile.military.framework": "idf" });
    await expect(edit("profile.military.framework", "navy", state)).rejects.toMatchObject({
      code: "invalid_choice",
    });
  });
});
