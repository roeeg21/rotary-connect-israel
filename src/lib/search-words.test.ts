import { describe, expect, it } from "vitest";
import { applyCorrections, correctQuery, relationshipIn, smartSearch } from "./smart-search";

describe("reading family words", () => {
  it.each([
    ["בת הזוג של דני כהן", "spouse"],
    ["בת זוג של דני כהן", "spouse"],
    ["Danny Cohen's wife", "spouse"],
    ["ילדים של חברים שעובדים בהייטק", "child"],
    ["הבן של דני", "child"],
    ["בן כהן", undefined],
    ["עורך דין בתל אביב", undefined],
  ])("%s", (query, expected) => expect(relationshipIn(query)).toBe(expected));

  it.each(["בת הזוג של דני כהן", "בת זוג של דני כהן", "Danny Cohen's wife", "Danny Cohen wife"])(
    "finds the right partner first for %s",
    (query) => expect(smartSearch(query)[0]?.name.en).toBe("Sarah Cohen"),
  );

  it("does not guess again after the AI decided whom to look for", () => {
    const query = "psychologist kid anxiety";
    expect(smartSearch(query)).toEqual([]);
    const found = smartSearch(query, { guessRelationship: false });
    expect(found.some((person) => /psycholog/i.test(person.profession?.en ?? ""))).toBe(true);
  });
});

describe("spelling suggestions", () => {
  it.each(["my kid", "עורך דין של", "dentist in Kfar Saba", "את מי"])("leaves %s alone", (query) =>
    expect(correctQuery(query)).toBeNull(),
  );
  it.each(["lawyers", "doctors in Haifa", "רופאים", "teach music", "accounting firm"])(
    "does not call %s a mistake",
    (query) => expect(correctQuery(query)).toBeNull(),
  );
  it("uses every spelling correction from the AI, but no replacement by another word", () => {
    expect(
      applyCorrections("ערוך דין בתל אבבי", [
        { original: "ערוך", suggested: "עורך" },
        { original: "אבבי", suggested: "אביב" },
      ]),
    ).toBe("עורך דין בתל אביב");
    const other = [{ original: "anxiety", suggested: "חרדה" }];
    expect(applyCorrections("help with anxiety", other)).toBeNull();
  });
  it("keeps the rest of the query", () => {
    expect(correctQuery("arcitect in Haifa")).toBe("architect in Haifa");
  });
});
