import { createFileRoute } from "@tanstack/react-router";

/** Sert les photos remplacées depuis le mode édition. */
export const Route = createFileRoute("/photos-site/$fichier")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const { lirePhoto } = await import("@/lib/site-images.server");
        const photo = await lirePhoto(params.fichier);
        if (!photo) return new Response("Photo introuvable", { status: 404 });
        return new Response(new Uint8Array(photo.octets), {
          headers: {
            "Content-Type": photo.type,
            "Cache-Control": "public, max-age=31536000, immutable",
            "X-Content-Type-Options": "nosniff",
          },
        });
      },
    },
  },
});
