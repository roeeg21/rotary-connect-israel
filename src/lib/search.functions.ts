/** Search and people lookups for the pages. Who is asking comes only from the session cookie. */
import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { safely } from "./safely.server";
import {
  findFamily,
  findPeople,
  findPerson,
  loadNetworkGroups,
  parseInput,
  personIdSchema,
  readIntent,
  searchInputSchema,
  searchWithAi,
  searchWithoutAi,
  suggestPeople,
  type Personal,
} from "./search-service.server";

export type { AISearchResponse, NotFoundInfo } from "./search-service.server";

/** Also covers the page itself when a loader calls this while rendering on the server. */
async function send<T>(work: Promise<Personal<T>>): Promise<T> {
  const { data, personal } = await work;
  if (personal) setResponseHeader("Cache-Control", "private, no-store");
  return data;
}

// Searches are sent in the request body, so what people look for stays out of access logs.
type SearchInput = z.input<typeof searchInputSchema>;

/** Understands everyday language, with AI only where the ordinary search does not. */
export const aiSearch = createServerFn({ method: "POST" })
  .validator((input: SearchInput) => input)
  .handler(({ data }) =>
    safely("ai-search", () => send(searchWithAi(parseInput(searchInputSchema, data)))),
  );

/** Search intent only (for UI hints) */
export const getSearchIntent = createServerFn({ method: "POST" })
  .validator((input: { query: string }) => input)
  .handler(({ data }) =>
    safely("search-intent", async () =>
      readIntent(parseInput(searchInputSchema.pick({ query: true }), data)),
    ),
  );

/** Search without AI */
export const simpleSearch = createServerFn({ method: "POST" })
  .validator((input: SearchInput) => input)
  .handler(({ data }) =>
    safely("simple-search", () => send(searchWithoutAi(parseInput(searchInputSchema, data)))),
  );

/** Matches while typing; null for guests. */
export const getSuggestions = createServerFn({ method: "POST" })
  .validator((input: { query: string }) => input)
  .handler(({ data }) =>
    safely("suggest", () =>
      send(suggestPeople(parseInput(searchInputSchema.pick({ query: true }), data).query)),
    ),
  );

/** A registered person's page, or null when they do not exist for this viewer. */
export const getRegisteredProfile = createServerFn({ method: "GET" })
  .validator((input: { id: string }) => input)
  .handler(({ data }) =>
    safely("profile", async () => {
      const id = personIdSchema.safeParse(data?.id);
      const member = id.success ? await send(findPerson(id.data)) : undefined;
      // Relatives have no page of their own.
      if (!member || member.accountType !== "member") return null;
      return { member, family: await send(findFamily(member.id)) };
    }),
  );

export const getSavedPeople = createServerFn({ method: "POST" })
  .validator((input: { ids: string[] }) => input)
  .handler(({ data }) =>
    safely("saved-people", () =>
      send(findPeople(parseInput(z.object({ ids: z.array(personIdSchema).max(200) }), data).ids)),
    ),
  );

/** Categories including registered people; null for guests. */
export const getNetworkGroups = createServerFn({ method: "GET" }).handler(() =>
  safely("network-groups", () => send(loadNetworkGroups())),
);
