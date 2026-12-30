import { beforeEach, describe, expect, it, vi } from "vitest";
import { PublicError } from "./http.server";
import type { RegisteredCorpus } from "./search-corpus.server";
import { newUser, oldUser } from "./search-fixtures";
import { projectUser } from "./search-projection.server";
import type { NotFoundInfo } from "./search-service.server";
import { smartSearch } from "./smart-search";

const mocks = vi.hoisted(() => ({ people: vi.fn(), limit: vi.fn(), similar: vi.fn() }));
vi.mock("./search-corpus.server", () => ({
  visiblePeople: mocks.people,
  visiblePeopleOrNone: mocks.people,
}));
vi.mock("./search-index.server", () => ({ pokeSearchJobs: vi.fn() }));
vi.mock("./search-embeddings.server", () => ({ findSimilar: mocks.similar }));
vi.mock("./rate-limit.server", async (original) => ({
  ...(await original<object>()),
  enforceIpLimit: mocks.limit,
}));
const service = await import("./search-service.server");
const api = await import("./search-api.server");

const dana = projectUser(newUser(), "u_dana")!;
const gil = projectUser(oldUser(), "u_gil")!;
const corpus: RegisteredCorpus = {
  members: [{ ...dana.profile, isNew: true }, gil.profile],
  family: [...dana.family, ...gil.family],
  embeddings: new Map(),
};
const get = (path: string) => new Request(`http://localhost${path}`);
const post = (body: unknown) =>
  new Request("http://localhost/api", { method: "POST", body: JSON.stringify(body) });
const input = (query: string) => service.searchInputSchema.parse({ query });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.limit.mockResolvedValue(undefined);
  mocks.similar.mockResolvedValue([]);
  vi.stubEnv("OPENAI_API_KEY", "");
  vi.stubEnv("GEMINI_API_KEY", "");
});

// Every way to reach people, with a request that would show Dana, Gil or their relatives.
const doors: [string, () => Promise<unknown>][] = [
  ["aiSearch", () => service.searchWithAi(input("הידרולוגית"))],
  ["simpleSearch", () => service.searchWithoutAi(input("הידרולוגית"))],
  ["suggestions", () => service.suggestPeople("הידרולוגית")],
  ["saved people and members by id", () => service.findPeople(["u_dana", "m1"])],
  ["profile page", () => service.findPerson("u_dana")],
  ["family on the profile", () => service.findFamily("u_dana")],
  ["network page", () => service.loadNetworkGroups()],
];
const endpoints: [string, () => Promise<Response>][] = [
  ["/api/search", () => api.handleSearch(post({ query: "הידרולוגית" }))],
  ["/api/members", () => api.handleMemberList(get("/api/members?limit=100"))],
  ["/api/members by ids", () => api.handleMembersByIds(post({ ids: ["u_dana", "m1"] }))],
  ["/api/members/new", () => api.handleNewMembers(get("/api/members/new"))],
  ["/api/members/id", () => api.handleMember("u_dana")],
  ["/api/members/id of a relative", () => api.handleMember("u_dana-f1")],
  ["/api/members/id/family", () => api.handleFamily("u_dana")],
  ["/api/categories", () => api.handleCategories()],
];
const REGISTERED = /u_dana|u_gil|זוהרי|Tavori/;

describe("guests", () => {
  beforeEach(() => mocks.people.mockResolvedValue(undefined));

  it.each(doors)("see no registered people through %s", async (_, open) => {
    const answer = await open();
    expect(JSON.stringify(answer)).not.toMatch(REGISTERED);
    expect(answer).toMatchObject({ personal: false });
  });
  it.each(endpoints)("see no registered people through %s", async (_, open) => {
    const response = await open();
    expect(await response.text()).not.toMatch(REGISTERED);
    expect(response.headers.get("cache-control") ?? "").not.toContain("private");
  });
  it("get the same reply for a registered and an unknown person", async () => {
    const [real, unknown] = [await api.handleMember("u_dana"), await api.handleMember("u_nobody")];
    expect(real.status).toBe(404);
    expect([unknown.status, await unknown.text()]).toEqual([real.status, await real.text()]);
  });
  it("see the demo people exactly as before", async () => {
    const response = await api.handleSearch(post({ query: "עורך דין", limit: 100 }));
    const body = await response.json();
    expect(body.results.map((r: { id: string }) => r.id)).toEqual(
      smartSearch("עורך דין", { limit: 100 }).map((r) => r.id),
    );
    expect((await (await api.handleMember("m1")).json()).name.en).toBe("Danny Cohen");
  });
});

describe("signed-in people", () => {
  beforeEach(() => mocks.people.mockResolvedValue(corpus));

  it.each(doors)("reach registered people through %s", async (name, open) => {
    const answer = await open();
    expect(answer).toMatchObject({ personal: true });
    // Groups show the first three people of each, so check for a value only Dana has.
    expect(JSON.stringify(answer)).toMatch(name === "network page" ? /u_dana/ : REGISTERED);
  });
  it.each(endpoints)("reach registered people through %s, uncached", async (name, open) => {
    const response = await open();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    if (name !== "/api/categories") expect(await response.text()).toMatch(REGISTERED);
  });
  it("get contact details on the profile but not in search results", async () => {
    const found = await service.searchWithoutAi(input("Marine biologist"));
    expect(found.data[0]?.id).toBe("u_gil");
    expect(JSON.stringify(found)).not.toContain("gil.old@example.com");
    expect((await service.findPerson("u_gil")).data?.contactInfo?.email).toBe(
      "gil.old@example.com",
    );
  });
  it("add people of similar meaning without breaking the filters", async () => {
    mocks.similar.mockResolvedValue([
      { id: "u_dana", score: 0.9 },
      { id: "u_gone", score: 0.8 },
    ]);
    const query = "zzgeohydro";
    const found = await service.searchWithAi(input(query));
    expect(found.data.results.map((r) => r.id)).toEqual(["u_dana"]);
    const elsewhere = await service.searchWithAi({ ...input(query), locationFilter: "Eilat" });
    expect(elsewhere.data.results).toEqual([]);
    expect((elsewhere.data.notFound as NotFoundInfo).alternatives.length).toBeGreaterThan(0);
  });
});

describe("limits", () => {
  beforeEach(() => mocks.people.mockResolvedValue(undefined));

  it("rejects long, empty and malformed searches without details", async () => {
    for (const body of [{ query: "x".repeat(501) }, { query: " " }, { query: { $gt: "" } }, null]) {
      const response = await api.handleSearch(post(body));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: "A valid search query is required",
        message: "A valid search query is required",
      });
    }
    expect(() => service.parseInput(service.searchInputSchema, { query: 5 })).toThrow(
      "The request is not valid.",
    );
  });
  it.each([...doors, ...endpoints])("counts requests for %s", async (_, open) => {
    await open();
    expect(mocks.limit).toHaveBeenCalled();
  });
  it("answers 429 when the limit is reached and hides internal errors", async () => {
    mocks.limit.mockRejectedValue(new PublicError("rate_limited", "Too many attempts.", 429, 60));
    const limited = await api.handleSearch(post({ query: "doctor" }));
    expect([limited.status, limited.headers.get("retry-after")]).toEqual([429, "60"]);
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.limit.mockRejectedValue(new Error("mongodb://user:pass@host"));
    const broken = await api.handleSearch(post({ query: "doctor" }));
    expect(broken.status).toBe(500);
    expect(await broken.text()).not.toContain("mongodb");
  });
});
