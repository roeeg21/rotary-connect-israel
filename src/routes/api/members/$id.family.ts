import { createFileRoute } from "@tanstack/react-router";

import { getFamilyMembers } from "@/data/family-members";

export const Route = createFileRoute("/api/members/$id/family")({
  server: {
    handlers: {
      // getFamilyMembers leaves out anyone marked as not searchable, such as minors
      GET: ({ params }) => Response.json(getFamilyMembers(params.id)),
    },
  },
});
