import { createContext, useContext, type ComponentProps } from "react";

import type { EtatPhotos } from "@/lib/site-images.functions";

const PhotosContext = createContext<EtatPhotos>({ photos: {}, edition: false, persistant: true });

export const PhotosProvider = PhotosContext.Provider;
export const usePhotos = () => useContext(PhotosContext);

/**
 * Image remplaçable depuis le mode édition (/modifier-photos).
 * `slot` identifie l'emplacement : il doit être unique et ne plus changer ensuite.
 * `src` est l'image d'origine, affichée tant qu'aucune photo ne l'a remplacée.
 */
export function SiteImage({
  slot,
  src,
  alt,
  cote,
  ...props
}: Omit<ComponentProps<"img">, "slot" | "src" | "alt"> & {
  slot: string;
  src: string;
  alt: string;
  /** Moitié cliquable en mode édition quand deux images se superposent (avant / après). */
  cote?: "gauche" | "droite";
}) {
  const { photos } = usePhotos();
  return (
    <img
      {...props}
      src={photos[slot] ?? src}
      alt={alt}
      data-photo-slot={slot}
      data-photo-cote={cote}
    />
  );
}
