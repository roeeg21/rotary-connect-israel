/** Real registration, privacy and deletion calls, seen through search. See accounts.integration.test.ts. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const uri = process.env["TEST_MONGODB_URI"];
if (uri && !/^mongodb:\/\/(?:[^@/]*@)?(?:127\.0\.0\.1|localhost)(?::\d+)?(?:\/|$)/.test(uri)) {
  throw new Error("TEST_MONGODB_URI must point to this computer");
}
let jar = new Map<string, string>();
let request = new Request("http://localhost/");
function newBrowser() {
  request = new Request("http://localhost/");
  return new Map<string, string>();
}
vi.mock("@tanstack/react-start/server", () => ({
  getRequest: () => request,
  getCookie: (name: string) => jar.get(name),
  setCookie: (name: string, value: string) => void jar.set(name, value),
  deleteCookie: (name: string) => void jar.delete(name),
  getRequestIP: () => "203.0.113.8",
  getRequestHeader: () => undefined,
  getRequestProtocol: () => "http",
  setResponseHeader: () => {},
}));

const consent = { dataAccuracy: true, privacyNotice: true, familyDataProcessing: true };
const hidden = { allowSearch: false, showEmail: false, showPhone: false, showFamilyInfo: false };
const PASSWORD = "Rimon-Kaful-71";

describe.skipIf(!uri)("finding registered people", () => {
  let accounts: typeof import("./accounts.server");
  let drafts: typeof import("./registration-service.server");
  let owners: typeof import("./registration-owner.server");
  let sessions: typeof import("./session.server");
  let mongo: typeof import("./mongo.server");
  let search: typeof import("./search-api.server");

  beforeAll(async () => {
    vi.stubEnv("MONGODB_URI", uri!);
    vi.stubEnv("MONGODB_DB_NAME", "rc_member_search_test");
    vi.stubEnv("MONGODB_USERS_COLLECTION", "users");
    vi.stubEnv("APP_SECRET", "test-secret-test-secret-test-secret");
    for (const key of ["OPENAI_API_KEY", "GEMINI_API_KEY", "ANTHROPIC_API_KEY"])
      vi.stubEnv(key, "");
    accounts = await import("./accounts.server");
    drafts = await import("./registration-service.server");
    owners = await import("./registration-owner.server");
    sessions = await import("./session.server");
    mongo = await import("./mongo.server");
    search = await import("./search-api.server");
  });
  beforeEach(async () => {
    jar = newBrowser();
    const db = await mongo.getDb();
    for (const { name } of await db.listCollections().toArray()) {
      await db.collection(name).deleteMany({});
    }
  });
  afterAll(async () => {
    await (await mongo.getDb()).dropDatabase();
    await (await mongo.getMongoClient()).close();
    vi.unstubAllEnvs();
  });

  async function register(name: string, privacy = hidden) {
    jar = newBrowser();
    const owner = owners.requireRegistrationOwner();
    const email = `${name.toLowerCase()}@example.com`;
    const draft = await drafts.createDraft(owner, "form", {
      firstName: name,
      lastName: "Example",
      email,
      phone: "050-7654321",
      dateOfBirth: "1971-02-03",
      city: "Haifa",
      clubId: "haifa",
      joinYear: "2015",
      currentEmployment: { role: "Glassblower", employer: "Kiln Works" },
      hasSpouse: true,
      spouse: { firstName: "Partnername", profession: "Beekeeper" },
    });
    await accounts.recordVerifiedEmail(owner, email);
    const source = { type: "form" as const, draftId: draft.id };
    await accounts.finishRegistration(owner, { source, privacy, consent, password: PASSWORD });
    return jar;
  }
  async function find(query: string): Promise<string> {
    const request = new Request("http://localhost/api/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query }),
    });
    return (await search.handleSearch(request)).text();
  }

  it("shows a person only to signed-in people, only as far as they chose", async () => {
    const dana = await register("Zzdana", { ...hidden, allowSearch: true });
    const viewer = await register("Zzviewer");

    const seen = await find("Glassblower");
    expect(seen).toContain("Zzdana");
    const id = /"id":"(u_\w+)"/.exec(seen)?.[1] ?? "";
    const profile = async () => (await search.handleMember(id)).text();
    const secret = /Zzviewer|7654321|zzdana@|1971|Partnername|scrypt/;
    expect(await profile()).toContain("Zzdana");
    expect(seen + (await profile())).not.toMatch(secret);

    jar = newBrowser();
    expect(await find("Glassblower")).not.toContain("Zzdana");
    expect((await search.handleMember(id)).status).toBe(404);

    jar = dana;
    await accounts.updatePrivacy(await sessions.requireSession(), {
      allowSearch: true,
      showEmail: true,
      showPhone: true,
      showFamilyInfo: true,
    });
    jar = viewer;
    expect(await profile()).toMatch(/7654321/);
    expect(await profile()).toMatch(/zzdana@/);
    expect(await profile()).not.toMatch(/1971|scrypt/);
    expect(await find("Beekeeper")).toContain("Partnername");
    const lists = [
      await search.handleMemberList(new Request("http://localhost/api/members?limit=100&offset=0")),
      await search.handleNewMembers(new Request("http://localhost/api/members/new?limit=50")),
    ];
    for (const list of lists) expect(await list.text()).not.toMatch(/7654321|zzdana@/);

    jar = dana;
    await accounts.updatePrivacy(await sessions.requireSession(), hidden);
    jar = viewer;
    expect(await find("Glassblower")).not.toContain("Zzdana");
    expect((await search.handleMember(id)).status).toBe(404);
  });

  it("forgets a deleted person at once", async () => {
    const dana = await register("Zzdana", { ...hidden, allowSearch: true });
    const viewer = await register("Zzviewer");
    expect(await find("Glassblower")).toContain("Zzdana");
    jar = dana;
    await accounts.deleteAccount(await sessions.requireSession(), PASSWORD);
    jar = viewer;
    expect(await find("Glassblower")).not.toContain("Zzdana");
    const index = await mongo.getCollection("searchIndex");
    expect(JSON.stringify(await index.find().toArray())).not.toContain("Zzdana");
  });
});
