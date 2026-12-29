import { createFileRoute } from "@tanstack/react-router";

import { members } from "@/data/members";
import type { Bi } from "@/data/members";

// Helper to count occurrences and create category objects
function countByField(
  field: keyof Pick<typeof members[number], "industry" | "city" | "profession">,
  type: "industry" | "location" | "profession"
): { id: string; name: Bi; count: number; type: string }[] {
  const counts = new Map<string, { name: Bi; count: number }>();

  for (const member of members) {
    const value = member[field] as Bi;
    if (value?.he || value?.en) {
      const key = value.en.toLowerCase();
      const existing = counts.get(key);
      if (existing) {
        existing.count++;
      } else {
        counts.set(key, { name: value, count: 1 });
      }
    }
  }

  return Array.from(counts.entries())
    .map(([key, { name, count }]) => ({
      id: key.replace(/\s+/g, "-"),
      name,
      count,
      type,
    }))
    .sort((a, b) => b.count - a.count);
}

// Get unique expertise areas
function getExpertise(): { id: string; name: Bi; count: number; type: string }[] {
  const counts = new Map<string, { name: Bi; count: number }>();

  for (const member of members) {
    if (member.expertise) {
      for (const exp of member.expertise) {
        const key = exp.en.toLowerCase();
        const existing = counts.get(key);
        if (existing) {
          existing.count++;
        } else {
          counts.set(key, { name: exp, count: 1 });
        }
      }
    }
  }

  return Array.from(counts.entries())
    .map(([key, { name, count }]) => ({
      id: key.replace(/\s+/g, "-"),
      name,
      count,
      type: "expertise",
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 12); // Limit to top 12
}

export const Route = createFileRoute("/api/categories")({
  server: {
    handlers: {
      GET: () =>
        Response.json({
          industries: countByField("industry", "industry").slice(0, 10),
          locations: countByField("city", "location").slice(0, 10),
          professions: countByField("profession", "profession").slice(0, 10),
          expertise: getExpertise(),
        }),
    },
  },
});
