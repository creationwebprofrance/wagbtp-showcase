import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { chargerPhotos, ouvrirEdition } from "@/lib/site-images.functions";

// Accessible par le bouton « CRM » du pied de page ; absente du menu et du sitemap.
export const Route = createFileRoute("/modifier-photos")({
  head: () => ({
    meta: [
      { title: "Modifier les photos | WAG Construction" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  beforeLoad: async () => {
    const { edition } = await chargerPhotos();
    if (edition) throw redirect({ to: "/" });
  },
  component: ModifierPhotos,
});

function ModifierPhotos() {
  const router = useRouter();
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  async function valider(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const motDePasse = String(new FormData(e.currentTarget).get("motDePasse") ?? "");
    setEnvoi(true);
    setErreur(null);
    try {
      const resultat = await ouvrirEdition({ data: { motDePasse } });
      if (!resultat.ok) {
        setErreur(resultat.raison);
        return;
      }
      await router.navigate({ to: "/" });
      await router.invalidate();
    } catch {
      setErreur("Connexion impossible. Merci de réessayer.");
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <section className="mx-auto max-w-md px-4 py-20 sm:py-28">
      <h1 className="text-3xl">Modifier les photos</h1>
      <p className="mt-3 text-muted-foreground">
        Entrez le mot de passe pour remplacer les images directement sur le site.
      </p>
      <form onSubmit={valider} className="mt-8 space-y-4">
        <div className="space-y-2">
          <Label htmlFor="motDePasse">Mot de passe</Label>
          <Input
            id="motDePasse"
            name="motDePasse"
            type="password"
            autoComplete="current-password"
            required
            autoFocus
            aria-invalid={erreur !== null}
            aria-describedby={erreur ? "erreur-connexion" : undefined}
          />
        </div>
        {erreur && (
          <p id="erreur-connexion" role="alert" className="text-sm text-destructive">
            {erreur}
          </p>
        )}
        <Button type="submit" size="xl" className="w-full" disabled={envoi}>
          {envoi && <Loader2 className="animate-spin" />}
          Entrer
        </Button>
      </form>
    </section>
  );
}
