import { createFileRoute } from "@tanstack/react-router";
import { handlePhotoView } from "@/lib/photo-api.server";

export const Route = createFileRoute("/api/photos/$id")({
  server: { handlers: { GET: ({ request, params }) => handlePhotoView(request, params.id) } },
});
