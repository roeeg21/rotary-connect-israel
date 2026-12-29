import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { apiError, parseCount } from "@/lib/member-api";
import { smartSearch } from "@/lib/smart-search";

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
  query: z.string().trim().min(1).max(500),
  limit: z.unknown(),
  relationshipFilter: z
    .enum(Object.keys(FILTERS) as [keyof typeof FILTERS, ...(keyof typeof FILTERS)[]])
    .default("all"),
  locationFilter: z.string().max(100).nullish(),
});

export const Route = createFileRoute("/api/search")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const parsed = searchSchema.safeParse(await request.json().catch(() => null));
        if (!parsed.success) return apiError("A valid search query is required", 400);
        const { query, limit, relationshipFilter, locationFilter } = parsed.data;

        const results = smartSearch(query, {
          limit: parseCount(limit, 20, 1, 100),
          relationshipFilter: FILTERS[relationshipFilter],
          ...(locationFilter && { locationFilter }),
        });

        return Response.json({
          results: results.map((r) => ({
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
          totalResults: results.length,
        });
      },
    },
  },
});
