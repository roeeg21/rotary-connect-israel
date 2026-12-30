import { createFileRoute } from "@tanstack/react-router";

import { handleFamily } from "@/lib/search-api.server";

export const Route = createFileRoute("/api/members/$id/family")({
  server: {
    handlers: {
      GET: ({ params }) => handleFamily(params.id),
    },
  },
});
