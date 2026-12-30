import { describe, expect, it } from "vitest";
import { newUser, oldUser, SECRETS } from "./search-fixtures";
import { projectUser } from "./search-projection.server";
import { smartSearch } from "./smart-search";

const project = (user = newUser()) => projectUser(user, "u_test")!;

/** Every key and value, however deep. */
function scan(value: unknown, keys: string[] = [], values: string[] = []) {
  if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      if (!Array.isArray(value)) keys.push(key);
      scan(item, keys, values);
    }
  } else values.push(String(value));
  return { keys, values };
}
const FORBIDDEN_KEYS =
  /birth|dob|^age$|password|consent|military|session|privacy|verified|_id|userId|social|volunteer|gender|whatsapp|address/i;

describe("what other members can see", () => {
  it.each([
    ["new", newUser()],
    ["old", oldUser()],
  ])("copies nothing private from a %s account", (_, user) => {
    const { keys, values } = scan(project(user));
    expect(keys.filter((key) => FORBIDDEN_KEYS.test(key))).toEqual([]);
    const text = values.join("\n");
    for (const secret of [...SECRETS, "1958", user._id.toHexString()]) {
      expect(text).not.toContain(secret);
    }
    expect(text).not.toMatch(/בת 65|בצבא/);
  });

  it("builds a full profile from the current shape", () => {
    const { profile, family } = project();
    expect(profile).toMatchObject({
      id: "u_test",
      name: { he: "דנה זוהרי" },
      profession: { he: "הידרולוגית" },
      company: "מכון המים",
      city: { he: "חיפה", en: "Haifa" },
      club: "haifa",
      clubName: { en: "Rotary Haifa" },
      memberSince: 2011,
      rotaryRole: { he: "נשיאה" },
      education: [{ field: "הנדסת מים", institution: "הטכניון" }],
      photo: "/api/photos/photo123",
      accountType: "member",
    });
    expect(profile.contactInfo).toBeUndefined();
    expect(profile.about.he).toBe("מומחית למים. נשואה לעומרי.");
    expect(family.map((f) => [f.relationship, f.firstName.he])).toEqual([
      ["spouse", "עומרי"],
      ["child", "נועם"],
    ]);
  });

  it("builds a profile from the older chat shape", () => {
    const { profile, family } = project(oldUser());
    expect(profile).toMatchObject({
      profession: { en: "Marine biologist" },
      company: "Reef Lab",
      city: { he: "אילת", en: "Eilat" },
      contactInfo: { email: "gil.old@example.com" },
      education: [{ field: "Oceanography" }],
    });
    expect(profile.interests?.map((i) => i.en)).toEqual(["Diving", "Chess"]);
    expect(family).toMatchObject([
      { relationship: "spouse", firstName: { en: "Orna" }, lastName: { en: "Tavori" } },
      { relationship: "child", firstName: { en: "Tal" }, lastName: { en: "Tavori" } },
    ]);
  });

  it("needs a finished account and consent to be found", () => {
    const privacy = { showEmail: true, showPhone: true, showFamilyInfo: true };
    expect(projectUser(newUser({ onboarded: false }), "u")).toBeNull();
    expect(projectUser(newUser({ privacy: { ...privacy, allowSearch: false } }), "u")).toBeNull();
    expect(projectUser(newUser({ privacy }), "u")).toBeNull();
    const { privacy: _, ...noChoice } = newUser();
    expect(projectUser(noChoice, "u")).toBeNull();
  });

  it("shows contact details one by one", () => {
    const choice = { allowSearch: true, showFamilyInfo: false };
    const contact = (showEmail: boolean, showPhone: boolean) =>
      project(newUser({ privacy: { ...choice, showEmail, showPhone } })).profile.contactInfo;
    expect(contact(true, false)).toEqual({ email: "dana.private@example.com" });
    expect(contact(false, true)).toEqual({ phone: "050-765-4321" });
  });

  it("needs both the choice and the consent to show family, also inside free text", () => {
    const choice = { allowSearch: true, showEmail: false, showPhone: false };
    for (const user of [
      newUser({ privacy: { ...choice, showFamilyInfo: false } }),
      newUser({ consent: { familyDataProcessing: false } }),
    ]) {
      const projection = project(user);
      expect(projection.family).toEqual([]);
      expect(JSON.stringify(projection)).not.toMatch(/עומרי|נועם/);
    }
  });

  it("uses only professional details for the embedding text", () => {
    const user = newUser({
      interests: { expertise: ["התפלה", "ייעוץ אצל דנה זוהרי", "050-765-4321"] },
    });
    const { text } = project(user);
    expect(text).toContain("התפלה");
    expect(text).not.toMatch(/דנה|זוהרי|עומרי|נועם|050|@|חיפה|מכון המים|מומחית/);
  });
});

describe("searching registered people", () => {
  const people = [project(), projectUser(oldUser(), "u_old")!];
  const corpus = { members: people.map((p) => p.profile), family: people.flatMap((p) => p.family) };
  const ids = (query: string, options = {}) =>
    smartSearch(query, { corpus, ...options }).map((r) => r.id);

  it.each(["הידרולוגית", "דנה זוהרי", "התפלה", "הטכניון", "שחייה", "נשיאה"])(
    "finds %s",
    (query) => {
      expect(ids(query)[0]).toBe("u_test");
    },
  );
  it.each([
    ["Haifa", "u_test"],
    ["חיפה", "u_test"],
    ["Rotary Haifa", "u_test"],
    ["רוטרי חיפה", "u_test"],
    ["Marine biologist in Eilat", "u_old"],
    ["Marine biologist באילת", "u_old"],
    ["Rotary Eilat", "u_old"],
    ["רוטרי אילת", "u_old"],
    ["French", "u_old"],
  ])("finds %s in either language", (query, id) => {
    expect(ids(query, { limit: 200 })).toContain(id);
  });
  it("translates known professions, so either language finds the person", () => {
    const user = newUser({ currentEmployment: { role: "עורכת דין" } });
    const lawyer = projectUser(user, "u_law")!;
    const found = smartSearch("lawyer in Haifa", {
      corpus: { members: [lawyer.profile], family: [] },
    });
    expect(found.map((r) => r.id)).toContain("u_law");
  });
  it("finds a spouse with the relation to the member", () => {
    expect(smartSearch("וטרינר", { corpus, relationshipFilter: "spouse" })[0]).toMatchObject({
      type: "family",
      relationship: "spouse",
      primaryMemberId: "u_test",
      primaryMemberName: { he: "דנה זוהרי" },
    });
  });
  it("lists each person once and changes nothing without the extra people", () => {
    const before = smartSearch("חיפה", { limit: 500 });
    const doubled = { members: [...corpus.members, ...corpus.members], family: corpus.family };
    const found = smartSearch("חיפה", { corpus: doubled, limit: 500 }).map((r) => r.id);
    expect(new Set(found).size).toBe(found.length);
    expect(smartSearch("חיפה", { limit: 500 })).toEqual(before);
  });
  it.each([".*", "(((", '{"$gt":""}', "$where: 1", "[a-z]+\\", "a{1,9999}", "\\u0000"])(
    "treats %s as plain text",
    (query) => {
      expect(() => ids(query)).not.toThrow();
      expect(ids(query, { limit: 500 }).length).toBeLessThan(50);
    },
  );
});
