import { useRouter } from "@tanstack/react-router";
import { ImageUp, Loader2, LogOut, RotateCcw, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";

import { usePhotos } from "@/components/site-image";
import { Button } from "@/components/ui/button";
import { preparerPhoto } from "@/lib/preparer-photo";
import { fermerEdition, remplacerPhoto, retablirPhotoOrigine } from "@/lib/site-images.functions";

type Cible = { img: HTMLImageElement; slot: string };

const listerCibles = (): Cible[] =>
  [...document.querySelectorAll<HTMLImageElement>("img[data-photo-slot]")].map((img) => ({
    img,
    slot: img.dataset["photoSlot"]!,
  }));

/** Mode édition : rend chaque image du site cliquable pour la remplacer. */
export function PhotoEditor() {
  const router = useRouter();
  const { photos, persistant } = usePhotos();
  const [monte, setMonte] = useState(false);
  const [cibles, setCibles] = useState<Cible[]>([]);
  const [enCours, setEnCours] = useState<string | null>(null);
  const zones = useRef(new Map<HTMLImageElement, HTMLDivElement>());
  const champ = useRef<HTMLInputElement>(null);
  const slotChoisi = useRef<string | null>(null);

  // Suit les images présentes à l'écran (changement de page, menu, détails dépliés…)
  // et cale une zone cliquable sur chacune, sans toucher à la mise en page du site.
  useEffect(() => {
    setMonte(true);
    let connues: Cible[] = [];
    let frame = 0;
    const suivre = () => {
      const actuelles = listerCibles();
      if (
        actuelles.length !== connues.length ||
        actuelles.some((c, i) => c.img !== connues[i]?.img || c.slot !== connues[i]?.slot)
      ) {
        connues = actuelles;
        setCibles(actuelles);
      }
      for (const { img } of connues) {
        const zone = zones.current.get(img);
        if (!zone) continue;
        const rect = img.getBoundingClientRect();
        const cote = img.dataset["photoCote"];
        const largeur = cote ? rect.width / 2 : rect.width;
        const visible = rect.width > 0 && rect.height > 0 && (img.checkVisibility?.() ?? true);
        zone.style.display = visible ? "" : "none";
        zone.style.left = `${cote === "droite" ? rect.left + largeur : rect.left}px`;
        zone.style.top = `${rect.top}px`;
        zone.style.width = `${largeur}px`;
        zone.style.height = `${rect.height}px`;
      }
      frame = requestAnimationFrame(suivre);
    };
    suivre();
    return () => cancelAnimationFrame(frame);
  }, []);

  async function executer(slot: string, action: () => Promise<unknown>, succes: string) {
    setEnCours(slot);
    try {
      await action();
      await router.invalidate();
      toast.success(succes);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "L'opération a échoué.");
    } finally {
      setEnCours(null);
    }
  }

  function envoyer(fichier: File, slot: string) {
    return executer(
      slot,
      async () => {
        const data = new FormData();
        data.set("slot", slot);
        data.set("fichier", await preparerPhoto(fichier));
        await remplacerPhoto({ data });
      },
      "Photo remplacée. Elle est en ligne.",
    );
  }

  async function quitter() {
    await fermerEdition();
    await router.invalidate();
  }

  // Le portail n'existe que dans le navigateur, jamais dans le rendu serveur.
  if (!monte) return null;

  return createPortal(
    <>
      <input
        ref={champ}
        type="file"
        accept="image/*"
        className="hidden"
        data-testid="photo-input"
        onChange={(e) => {
          const fichier = e.target.files?.[0];
          e.target.value = "";
          if (fichier && slotChoisi.current) void envoyer(fichier, slotChoisi.current);
        }}
      />

      {cibles.map(({ img, slot }, i) => {
        const petit = slot === "logo";
        const occupe = enCours === slot;
        return (
          <div
            key={`${slot}-${i}`}
            ref={(el) => {
              if (el) zones.current.set(img, el);
              else zones.current.delete(img);
            }}
            // Le logo est dans l'en-tête collant (z-50), les autres images passent dessous.
            className={`fixed ${img.closest("header") ? "z-[60]" : "z-30"}`}
            style={{ display: "none" }}
          >
            <button
              type="button"
              disabled={enCours !== null}
              onFocus={(e) => {
                // Navigation au clavier : amène l'image à l'écran.
                if (e.currentTarget.matches(":focus-visible")) {
                  img.scrollIntoView({ block: "center" });
                }
              }}
              onClick={() => {
                slotChoisi.current = slot;
                champ.current?.click();
              }}
              aria-label={`Remplacer l'image : ${img.alt}`}
              title="Cliquer pour remplacer l'image"
              className="group flex size-full cursor-pointer items-center justify-center outline-2 -outline-offset-2 outline-dashed outline-gold transition-colors hover:bg-anthracite/40 focus-visible:bg-anthracite/40"
            >
              <span
                className={`inline-flex items-center gap-2 bg-gold font-display font-bold text-gold-foreground shadow-lg ${
                  petit
                    ? `p-1.5 ${occupe ? "" : "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"}`
                    : "px-4 py-2.5 text-sm"
                }`}
              >
                {occupe ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <ImageUp className="size-4" />
                )}
                {!petit && (occupe ? "Envoi…" : "Changer l'image")}
              </span>
            </button>
            {photos[slot] && !occupe && (
              <button
                type="button"
                disabled={enCours !== null}
                onClick={() => {
                  if (window.confirm("Remettre l'image d'origine à cet emplacement ?")) {
                    void executer(
                      slot,
                      () => retablirPhotoOrigine({ data: { slot } }),
                      "Image d'origine rétablie.",
                    );
                  }
                }}
                aria-label={`Remettre l'image d'origine : ${img.alt}`}
                title="Remettre l'image d'origine"
                className={`absolute inline-flex items-center gap-1.5 bg-anthracite text-xs font-semibold text-anthracite-foreground shadow-lg ${
                  petit ? "left-full top-0 p-1.5" : "right-2 top-2 px-2.5 py-1.5"
                }`}
              >
                <RotateCcw className="size-3.5" />
                {!petit && "Image d'origine"}
              </button>
            )}
          </div>
        );
      })}

      <div
        role="region"
        aria-label="Mode édition"
        className="fixed inset-x-3 bottom-24 z-[70] mx-auto flex max-w-xl flex-wrap items-center justify-between gap-3 bg-anthracite px-4 py-3 text-sm text-anthracite-foreground shadow-2xl lg:bottom-6"
      >
        <p>
          <strong className="text-gold">Mode édition</strong> — cliquez sur une image pour la
          remplacer.
        </p>
        <Button type="button" variant="gold" size="sm" onClick={() => void quitter()}>
          <LogOut />
          Quitter
        </Button>
        {!persistant && (
          <p className="flex basis-full items-start gap-2 text-xs text-gold">
            <TriangleAlert className="mt-px size-4 shrink-0" />
            Environnement de test : les photos ajoutées ici n'apparaîtront pas sur le site en ligne.
          </p>
        )}
      </div>
    </>,
    document.body,
  );
}
