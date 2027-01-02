import { createServerFn } from "@tanstack/react-start";
import {
  deleteCookie,
  getCookie,
  getRequest,
  setCookie,
  setResponseHeader,
} from "@tanstack/react-start/server";
import { z } from "zod";

const slotSchema = z.string().regex(/^[a-z0-9-]{1,80}$/);

const serveur = () => import("@/lib/site-images.server");

async function exigerSession() {
  const { COOKIE_EDITION, sessionValide } = await serveur();
  if (!(await sessionValide(getCookie(COOKIE_EDITION)))) {
    throw new Error("Session expirée : reconnectez-vous pour modifier les photos.");
  }
}

export type EtatPhotos = {
  photos: Record<string, string>;
  edition: boolean;
  /** Faux hors Hostinger (aperçu Lovable…) : les photos ne survivent pas à un déploiement. */
  persistant: boolean;
};

export const chargerPhotos = createServerFn({ method: "GET" }).handler(
  async (): Promise<EtatPhotos> => {
    const { COOKIE_EDITION, listerPhotos, sessionValide, stockagePersistant } = await serveur();
    const edition = await sessionValide(getCookie(COOKIE_EDITION));
    if (edition) setResponseHeader("Cache-Control", "private, no-store");

    let photos: Record<string, string> = {};
    try {
      photos = await listerPhotos();
    } catch (error) {
      // Le site reste en ligne avec ses photos d'origine.
      console.error("Photos personnalisées illisibles", error);
    }
    return { photos, edition, persistant: stockagePersistant() };
  },
);

export const ouvrirEdition = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ motDePasse: z.string().max(200) }).parse(data))
  .handler(async ({ data }) => {
    const { COOKIE_EDITION, connecter } = await serveur();
    const resultat = await connecter(data.motDePasse);
    if (!resultat.ok) return resultat;

    const request = getRequest();
    const https =
      request.headers.get("x-forwarded-proto")?.startsWith("https") ||
      request.url.startsWith("https:");
    setCookie(COOKIE_EDITION, resultat.jeton, {
      httpOnly: true,
      sameSite: "lax",
      secure: Boolean(https),
      path: "/",
      maxAge: resultat.dureeS,
    });
    return { ok: true as const };
  });

export const fermerEdition = createServerFn({ method: "POST" }).handler(async () => {
  const { COOKIE_EDITION } = await serveur();
  deleteCookie(COOKIE_EDITION, { path: "/" });
});

export const remplacerPhoto = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => {
    if (!(data instanceof FormData)) throw new Error("Envoi invalide.");
    const fichier = data.get("fichier");
    if (!(fichier instanceof File)) throw new Error("Aucune image reçue.");
    return { slot: slotSchema.parse(data.get("slot")), fichier };
  })
  .handler(async ({ data }) => {
    await exigerSession();
    const { TAILLE_MAX, enregistrerPhoto } = await serveur();
    if (data.fichier.size > TAILLE_MAX) throw new Error("Image trop lourde (15 Mo maximum).");
    await enregistrerPhoto(data.slot, Buffer.from(await data.fichier.arrayBuffer()));
  });

export const retablirPhotoOrigine = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ slot: slotSchema }).parse(data))
  .handler(async ({ data }) => {
    await exigerSession();
    const { retablirPhoto } = await serveur();
    await retablirPhoto(data.slot);
  });
