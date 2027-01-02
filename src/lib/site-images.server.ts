import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseEnv } from "node:util";

// Server-only : stockage des photos remplacées et session d'édition.
//
// Hostinger remplace hbuilds/current à chaque déploiement : les photos sont donc
// enregistrées à côté, dans ~/domains/wagbtp.fr/photos-site, comme le fichier .env.

const DOSSIER_PHOTOS = "photos-site";
const MANIFESTE = "manifeste.json";
const NOM_FICHIER = /^[a-z0-9-]+\.(jpg|png|webp)$/;
const DUREE_SESSION_S = 12 * 60 * 60;

export const COOKIE_EDITION = "wag_edition";
export const TAILLE_MAX = 15 * 1024 * 1024;

const TYPES_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

/** Dossier du domaine (hors des versions déployées), ou undefined hors Hostinger. */
function dossierPersistant(): string | undefined {
  const cwd = process.cwd();
  const morceaux = cwd.split(path.sep);
  const indexBuilds = morceaux.lastIndexOf("hbuilds");
  if (indexBuilds > 0) return morceaux.slice(0, indexBuilds).join(path.sep);

  const home = process.env["HOME"];
  const user = process.env["USER"] || process.env["LOGNAME"];
  return [
    ...(home ? [path.join(home, "domains/wagbtp.fr")] : []),
    ...(user ? [path.join("/home", user, "domains/wagbtp.fr")] : []),
  ].find((dossier) => existsSync(dossier));
}

function stockage(): { dossier: string; persistant: boolean } {
  const choisi = process.env["PHOTOS_DIR"]?.trim();
  if (choisi) return { dossier: path.resolve(choisi), persistant: true };

  const persistant = dossierPersistant();
  return persistant
    ? { dossier: path.join(persistant, DOSSIER_PHOTOS), persistant: true }
    : { dossier: path.resolve(".data", DOSSIER_PHOTOS), persistant: false };
}

export const stockagePersistant = () => stockage().persistant;

/* ---------- Photos ---------- */

type Manifeste = Record<string, string>;

async function lireManifeste(): Promise<Manifeste> {
  let contenu: string;
  try {
    contenu = await readFile(path.join(stockage().dossier, MANIFESTE), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
  return JSON.parse(contenu) as Manifeste;
}

/** Adresse publique de chaque photo remplacée, par emplacement. */
export async function listerPhotos(): Promise<Record<string, string>> {
  const manifeste = await lireManifeste();
  return Object.fromEntries(
    Object.entries(manifeste).map(([slot, fichier]) => [slot, `/photos-site/${fichier}`]),
  );
}

// Les écritures s'enchaînent pour que deux envois simultanés ne s'écrasent pas.
let fileEcriture: Promise<unknown> = Promise.resolve();

function modifierManifeste(modifier: (manifeste: Manifeste) => void): Promise<void> {
  const tache = fileEcriture.then(async () => {
    const manifeste = await lireManifeste();
    modifier(manifeste);
    const cible = path.join(stockage().dossier, MANIFESTE);
    const temporaire = `${cible}.${randomBytes(4).toString("hex")}.tmp`;
    await writeFile(temporaire, JSON.stringify(manifeste, null, 2));
    await rename(temporaire, cible);
  });
  fileEcriture = tache.catch(() => undefined);
  return tache;
}

/** Déduit le format du contenu réel du fichier, sans se fier au nom ni au type annoncé. */
function detecterExtension(octets: Buffer): string | undefined {
  if (octets.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "jpg";
  if (octets.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return "png";
  if (octets.toString("latin1", 0, 4) === "RIFF" && octets.toString("latin1", 8, 12) === "WEBP") {
    return "webp";
  }
  return undefined;
}

export async function enregistrerPhoto(slot: string, octets: Buffer): Promise<void> {
  const extension = detecterExtension(octets);
  if (!extension)
    throw new Error("Format non pris en charge : utilisez une image JPG, PNG ou WebP.");

  // Nom unique : le navigateur des visiteurs n'affiche jamais une ancienne version en cache.
  // Les anciens fichiers sont conservés sur le serveur.
  const fichier = `${slot}-${Date.now()}-${randomBytes(3).toString("hex")}.${extension}`;
  const { dossier } = stockage();
  await mkdir(dossier, { recursive: true });
  await writeFile(path.join(dossier, fichier), octets);
  await modifierManifeste((manifeste) => {
    manifeste[slot] = fichier;
  });
}

export async function retablirPhoto(slot: string): Promise<void> {
  await modifierManifeste((manifeste) => {
    delete manifeste[slot];
  });
}

export async function lirePhoto(fichier: string) {
  if (!NOM_FICHIER.test(fichier)) return undefined;
  try {
    const octets = await readFile(path.join(stockage().dossier, fichier));
    return { octets, type: TYPES_MIME[path.extname(fichier).slice(1)]! };
  } catch {
    return undefined;
  }
}

/* ---------- Mot de passe et session ---------- */

async function motDePasse(): Promise<string | undefined> {
  const direct = process.env["ADMIN_PASSWORD"]?.trim();
  if (direct) return direct;

  const dossier = dossierPersistant();
  if (!dossier) return undefined;
  try {
    const valeurs = parseEnv(await readFile(path.join(dossier, ".env"), "utf8"));
    return valeurs["ADMIN_PASSWORD"]?.trim() || undefined;
  } catch {
    return undefined;
  }
}

// La clé dérive du mot de passe : le changer déconnecte toutes les sessions ouvertes.
let cleEnCache: { secret: string; cle: Buffer } | undefined;

function cleDeSession(secret: string): Buffer {
  if (cleEnCache?.secret !== secret) {
    cleEnCache = { secret, cle: scryptSync(secret, "wag-edition-photos", 32) };
  }
  return cleEnCache.cle;
}

const signer = (valeur: string, secret: string) =>
  createHmac("sha256", cleDeSession(secret)).update(valeur).digest();

// Au plus 20 mots de passe erronés par quart d'heure, tous visiteurs confondus.
const FENETRE_MS = 15 * 60 * 1000;
const ECHECS_MAX = 20;
let echecs: number[] = [];

export type ResultatConnexion =
  { ok: true; jeton: string; dureeS: number } | { ok: false; raison: string };

export async function connecter(propose: string): Promise<ResultatConnexion> {
  const secret = await motDePasse();
  if (!secret) {
    return {
      ok: false,
      raison: "Aucun mot de passe n'est configuré sur le serveur (variable ADMIN_PASSWORD).",
    };
  }

  const maintenant = Date.now();
  echecs = echecs.filter((t) => maintenant - t < FENETRE_MS);
  if (echecs.length >= ECHECS_MAX) {
    return { ok: false, raison: "Trop d'essais. Merci de réessayer dans 15 minutes." };
  }

  // Comparer deux empreintes de même longueur ne révèle rien sur le mot de passe.
  if (!timingSafeEqual(signer(`mdp:${propose}`, secret), signer(`mdp:${secret}`, secret))) {
    echecs.push(maintenant);
    return { ok: false, raison: "Mot de passe incorrect." };
  }

  const expiration = String(maintenant + DUREE_SESSION_S * 1000);
  const jeton = `${expiration}.${signer(`session:${expiration}`, secret).toString("hex")}`;
  return { ok: true, jeton, dureeS: DUREE_SESSION_S };
}

export async function sessionValide(jeton: string | undefined): Promise<boolean> {
  const [, expiration, signature] = jeton?.match(/^(\d{1,16})\.([0-9a-f]{64})$/) ?? [];
  if (!expiration || !signature || Number(expiration) < Date.now()) return false;
  const secret = await motDePasse();
  if (!secret) return false;
  return timingSafeEqual(Buffer.from(signature, "hex"), signer(`session:${expiration}`, secret));
}
