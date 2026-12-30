import { describe, expect, it } from "vitest";

import {
  buildSystemPrompt,
  createLocalFallbackResponse,
} from "./ai-registration-interviewer.server";
import { createInitialState } from "./conversation";

const after = (message: string) =>
  createLocalFallbackResponse(message, createInitialState("s", "en")).state;

describe("rule-based fallback, used when the AI is unavailable", () => {
  it.each([
    ["I'm not married. Actually I'm 46, not 45.", false],
    ["I am not married", false],
    ["I’ve never been married", false],
    ["I don't have a partner", false],
    ["אני לא נשואה", false],
    ["אני לא נשוי", false],
    ["אין לי בן זוג", false],
    ["I'm married", true],
    ["אני נשואה", true],
    ["אני נשוי", true],
    ["I live in Haifa", undefined],
  ])("reads marital status from %s", (message, expected) => {
    expect(after(message)?.hasSpouse).toBe(expected);
  });

  it.each([
    ["I don't have children", false],
    ["I do not have any kids", false],
    ["no children", false],
    ["אין לי ילדים", false],
    ["I have children", true],
  ])("reads children from %s", (message, expected) => {
    expect(after(message)?.hasChildren).toBe(expected);
  });
});

it("shows the example reply in the conversation language", () => {
  expect(buildSystemPrompt(createInitialState("s", "en"))).toContain("Nice to meet you, David!");
  expect(buildSystemPrompt(createInitialState("s", "he"))).toContain("נעים להכיר דוד!");
});
