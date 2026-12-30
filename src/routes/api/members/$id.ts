import { createFileRoute } from "@tanstack/react-router";

import { handleMember } from "@/lib/search-api.server";

export const Route = createFileRoute("/api/members/$id")({
  server: {
    handlers: {
      GET: ({ params }) => handleMember(params.id),
    },
  },
});
