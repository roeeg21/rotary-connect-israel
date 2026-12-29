import { describe, expect, it } from "vitest";

import { clubs } from "@/data/clubs";
import { familyMembers } from "@/data/family-members";
import { members } from "@/data/members";
import { smartSearch, suggestSpellingCorrection } from "./smart-search";

const ids = (q: string, options = {}) => smartSearch(q, options).map((r) => r.id);

describe("mock data", () => {
  it("has unique ids and valid references", () => {
    expect(members.length).toBeGreaterThan(0);
    const all = [...members, ...familyMembers].map((p) => p.id);
    expect(new Set(all).size).toBe(all.length);
    for (const m of members) expect(clubs.some((c) => c.id === m.club)).toBe(true);
    for (const f of familyMembers) {
      expect(members.some((m) => m.id === f.primaryMemberId)).toBe(true);
    }
  });

  it("only uses reserved example.com contact addresses", () => {
    for (const m of members) {
      expect(m.contactInfo?.email).toMatch(/@example\.com$/);
      expect(m.contactInfo?.phone ?? m.contactInfo?.whatsapp).toBeUndefined();
    }
  });
});

describe("smartSearch", () => {
  it.each(["עורך דין", "lawyer", "lawyers", "attorney", "עורך דין Lawyer עורך דין"])(
    "finds lawyers for %s",
    (q) => {
      expect(ids(q)).toEqual(expect.arrayContaining(["m1", "m35"]));
      for (const r of smartSearch(q)) {
        expect(`${r.profession?.en} ${r.jobTitle?.en}`).toMatch(/lawyer|attorney|legal/i);
      }
    },
  );

  it.each(["בריאות", "טכנולוגיה", "השקעות", "עסקים בינלאומיים", "סייבר"])(
    "returns results for the home page suggestion %s",
    (q) => expect(ids(q).length).toBeGreaterThan(0),
  );

  it("ranks an exact name first in both languages", () => {
    expect(ids("דני כהן")[0]).toBe("m1");
    expect(ids("Danny Cohen")[0]).toBe("m1");
  });

  it("applies a location filter given in Hebrew or English", () => {
    const he = ids("עורך דין", { locationFilter: "תל אביב" });
    expect(he).toContain("m1");
    expect(ids("עורך דין", { locationFilter: "Tel Aviv" })).toEqual(he);
  });

  it("finds every expertise, profession, industry and city listed on the network page", () => {
    for (const m of members) {
      for (const v of [...m.expertise, m.profession, m.industry, m.city]) {
        expect(ids(v.he, { limit: 200 }), v.he).toContain(m.id);
        expect(ids(v.en, { limit: 200 }), v.en).toContain(m.id);
      }
    }
  });

  it("distinguishes dentists from doctors", () => {
    for (const r of smartSearch("רופא שיניים")) {
      expect(`${r.profession?.en} ${r.jobTitle?.en}`).toMatch(/dent|orthodont/i);
    }
  });

  it("never returns minors and returns nothing for nonsense", () => {
    const minors = familyMembers.filter((f) => f.isMinor).map((f) => f.id);
    expect(ids("", { limit: 500 }).filter((id) => minors.includes(id))).toEqual([]);
    expect(ids("qqqzzzxxx")).toEqual([]);
  });

  it("does not flag correct words as typos", () => {
    expect(suggestSpellingCorrection("עורך")).toBeNull();
    expect(suggestSpellingCorrection("lawyr")).toBe("lawyer");
  });
});
