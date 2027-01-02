const COTE_MAX = 2400;
const QUALITE = 0.85;

/**
 * Réduit la photo dans le navigateur avant l'envoi : une photo de téléphone de 8 Mo
 * ralentirait le site. Retire aussi au passage la position GPS contenue dans le fichier.
 */
export async function preparerPhoto(fichier: File): Promise<File> {
  const url = URL.createObjectURL(fichier);
  try {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => {
      throw new Error("Ce fichier n'est pas une image lisible. Essayez en JPG ou PNG.");
    });

    const echelle = Math.min(1, COTE_MAX / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * echelle));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * echelle));
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

    const exporter = (type: string) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, QUALITE));

    let blob = await exporter("image/webp");
    // Safari ne sait pas produire de WebP et renvoie un PNG, trop lourd pour une photo.
    if (blob?.type !== "image/webp" && !aDeLaTransparence(canvas))
      blob = await exporter("image/jpeg");
    if (!blob) throw new Error("Cette image n'a pas pu être préparée.");
    return new File([blob], "photo", { type: blob.type });
  } finally {
    URL.revokeObjectURL(url);
  }
}

function aDeLaTransparence(source: HTMLCanvasElement): boolean {
  const mini = document.createElement("canvas");
  mini.width = mini.height = 64;
  const ctx = mini.getContext("2d")!;
  ctx.drawImage(source, 0, 0, 64, 64);
  const { data } = ctx.getImageData(0, 0, 64, 64);
  for (let i = 3; i < data.length; i += 4) if (data[i]! < 250) return true;
  return false;
}
