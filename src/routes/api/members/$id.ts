import { createFileRoute } from "@tanstack/react-router";

import { apiError, profileById } from "@/lib/member-api";

export const Route = createFileRoute("/api/members/$id")({
  server: {
    handlers: {
      GET: ({ params }) => {
        const profile = profileById(params.id);
        return profile ? Response.json(profile) : apiError("Member not found", 404);
      },
    },
  },
});
