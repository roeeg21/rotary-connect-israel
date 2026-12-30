/** Handlers of the people and search JSON API, used by the mobile app. */
import { z } from "zod";
import type { Bi, Member } from "@/data/members";
import { errorResponse, readJson } from "./http.server";
import { apiError, parseCount } from "./member-api";
import {
  findFamily,
  findPeople,
  findPerson,
  listMembers,
  listNewMembers,
  searchInputSchema,
  searchWithoutAi,
  type Personal,
} from "./search-service.server";

function send<T>(body: T, { personal }: Pick<Personal<unknown>, "personal">): Response {
  return Response.json(
    body,
    personal ? { headers: { "Cache-Control": "private, no-store" } } : undefined,
  );
}

async function answer(context: string, work: () => Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (error) {
    return errorResponse(error, context);
  }
}

const readInput = (request: Request) => readJson(request, 32_000).catch(() => null);

// The mobile app uses plural filter names; the search itself uses singular ones.
const FILTERS = {
  all: "all",
  member: "member",
  members: "member",
  spouse: "spouse",
  spouses: "spouse",
  child: "child",
  children: "child",
  family: "family",
} as const;

const searchSchema = z.object({
  query: searchInputSchema.shape.query,
  limit: z.unknown().optional(),
  relationshipFilter: z
    .enum(Object.keys(FILTERS) as [keyof typeof FILTERS, ...(keyof typeof FILTERS)[]])
    .default("all"),
  locationFilter: z.string().max(100).nullish(),
});

export const handleSearch = (request: Request) =>
  answer("api-search", async () => {
    const parsed = searchSchema.safeParse(await readInput(request));
    if (!parsed.success) return apiError("A valid search query is required", 400);
    const { query, limit, relationshipFilter, locationFilter } = parsed.data;
    const found = await searchWithoutAi({
      query,
      limit: parseCount(limit, 20, 1, 100),
      relationshipFilter: FILTERS[relationshipFilter],
      ...(locationFilter && { locationFilter }),
    });
    return send(
      {
        results: found.data.map((r) => ({
          id: r.id,
          type: r.type,
          name: r.name,
          profession: r.profession,
          workplace: r.workplace,
          location: r.location,
          industry: r.industry,
          relationship: r.relationship,
          primaryMemberId: r.primaryMemberId,
          score: r.score,
          reasons: r.reasons,
          photo: r.member?.photo ?? r.familyMember?.profileImage,
        })),
        query,
        totalResults: found.data.length,
      },
      found,
    );
  });

/** All members, paginated */
export const handleMemberList = (request: Request) =>
  answer("api-members", async () => {
    const params = new URL(request.url).searchParams;
    const found = await listMembers();
    const total = found.data.length;
    const limit = parseCount(params.get("limit"), 50, 1, 100);
    const offset = parseCount(params.get("offset"), 0, 0, total);
    return send({ members: found.data.slice(offset, offset + limit), total }, found);
  });

const idsSchema = z.object({ ids: z.array(z.string().max(100)).max(200) });

/** Specific people by id, in the order requested */
export const handleMembersByIds = (request: Request) =>
  answer("api-members-by-id", async () => {
    const parsed = idsSchema.safeParse(await readInput(request));
    if (!parsed.success) return apiError("An ids array of up to 200 ids is required", 400);
    const found = await findPeople(parsed.data.ids);
    return send(found.data, found);
  });

export const handleNewMembers = (request: Request) =>
  answer("api-members-new", async () => {
    const limit = parseCount(new URL(request.url).searchParams.get("limit"), 5, 1, 50);
    const found = await listNewMembers(limit);
    return send(found.data, found);
  });

export const handleMember = (id: string) =>
  answer("api-member", async () => {
    const found = await findPerson(id);
    return found.data ? send(found.data, found) : apiError("Member not found", 404);
  });

export const handleFamily = (memberId: string) =>
  answer("api-family", async () => {
    const found = await findFamily(memberId);
    return send(found.data, found);
  });

type CategoryType = "industry" | "location" | "profession" | "expertise";

function countValues(people: Member[], get: (m: Member) => Bi[], type: CategoryType, max: number) {
  const counts = new Map<string, { name: Bi; count: number }>();
  for (const name of people.flatMap(get)) {
    const key = name.en.toLowerCase();
    if (!key) continue;
    const existing = counts.get(key);
    if (existing) existing.count++;
    else counts.set(key, { name, count: 1 });
  }
  return [...counts]
    .map(([key, { name, count }]) => ({ id: key.replace(/\s+/g, "-"), name, count, type }))
    .sort((a, b) => b.count - a.count)
    .slice(0, max);
}

export const handleCategories = () =>
  answer("api-categories", async () => {
    const found = await listMembers();
    return send(
      {
        industries: countValues(found.data, (m) => [m.industry], "industry", 10),
        locations: countValues(found.data, (m) => [m.city], "location", 10),
        professions: countValues(found.data, (m) => [m.profession], "profession", 10),
        expertise: countValues(found.data, (m) => m.expertise, "expertise", 12),
      },
      found,
    );
  });
