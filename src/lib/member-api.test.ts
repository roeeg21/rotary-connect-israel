import { describe, expect, it } from "vitest";

import { familyMembers } from "@/data/family-members";
import { parseCount, profileById } from "./member-api";
import { smartSearch } from "./smart-search";

describe("profileById", () => {
  it("returns members and searchable relatives", () => {
    expect(profileById("m1")?.name.en).toBe("Danny Cohen");
    expect(profileById("f1")).toMatchObject({
      id: "f1",
      name: { en: "Sarah Cohen" },
      accountType: "family",
      familyOf: { en: "Danny Cohen" },
    });
  });

  it("never exposes hidden people", () => {
    const hidden = familyMembers.filter((f) => !f.searchable);
    expect(hidden.length).toBeGreaterThan(0);
    for (const f of hidden) expect(profileById(f.id)).toBeUndefined();
  });

  it("can open every search result", () => {
    for (const r of smartSearch("", { limit: 500 })) expect(profileById(r.id)?.id).toBe(r.id);
  });
});

describe("parseCount", () => {
  it.each([
    [null, 50],
    ["", 50],
    ["abc", 50],
    ["10", 10],
    ["-5", 1],
    ["9999", 100],
  ])("parses %s as %s", (value, expected) => {
    expect(parseCount(value, 50, 1, 100)).toBe(expected);
  });
});

describe("city in the query text", () => {
  it.each(["עורך דין בתל אביב", "lawyer in Tel Aviv"])("limits results for %s", (q) => {
    const results = smartSearch(q);
    expect(results.map((r) => r.id)).toContain("m1");
    for (const r of results) expect(r.location?.en).toBe("Tel Aviv");
  });
});
