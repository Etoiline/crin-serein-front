/**
 * Lire uniquement les formats photo acceptés, sans écrire avant la sauvegarde de la fiche.
 *
 * FileReader produit une Data URL destinée au brouillon et au prochain envoi de fiche. Le
 * type MIME et le poids sont des contrôles de confort côté navigateur ; le serveur doit
 * encore décoder, vérifier les dimensions et normaliser les pixels.
 */
export const MAX_HORSE_PHOTO_BYTES = 5 * 1024 * 1024;
const PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/** Préserver le fichier sélectionné dans le brouillon, avec une taille bornée. */
export function readHorsePhoto(file: File): Promise<string> {
  if (!PHOTO_TYPES.has(file.type))
    return Promise.reject(new Error("Choisissez une image JPEG, PNG ou WebP."));
  if (file.size === 0 || file.size > MAX_HORSE_PHOTO_BYTES)
    return Promise.reject(new Error("La photo doit peser 5 Mo maximum et ne pas être vide."));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Cette photo n’a pas pu être lue. Réessayez."));
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Cette photo n’a pas pu être lue. Réessayez."));
    };
    reader.readAsDataURL(file);
  });
}
