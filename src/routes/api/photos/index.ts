import { createFileRoute } from "@tanstack/react-router";
import { handlePhotoUpload } from "@/lib/photo-api.server";

export const Route = createFileRoute("/api/photos/")({
  server: { handlers: { POST: ({ request }) => handlePhotoUpload(request) } },
});
