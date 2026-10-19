/**
 * Filtrer le carnet complet en mémoire sans modifier le cache partagé des chevaux.
 * Chaque mot peut correspondre au nom, à la race ou aux notes, sans casse ni accents.
 */
import type { Horse, HorseSex } from "./api";

export type HorseSexFilter = HorseSex | "unknown" | "";

/** Ignorer un code inconnu dans l'adresse plutôt que masquer tout le carnet. */
export function parseHorseSexFilter(value: string | null): HorseSexFilter {
  return value === "mare" || value === "gelding" || value === "stallion" || value === "unknown"
    ? value
    : "";
}

/** Retrouver aussi les ligatures usuelles, comme dans la recherche des soins. */
function foldedText(value: string): string {
  return value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/gu, "")
    .replace(/œ/gu, "oe")
    .replace(/æ/gu, "ae")
    .replace(/ß/gu, "ss");
}

/** Combiner le sexe et tous les mots saisis en conservant l'ordre fourni par l'API. */
export function filterHorses(horses: Horse[], search: string, sex: HorseSexFilter): Horse[] {
  const words = foldedText(search).split(/\s+/u).filter(Boolean);
  return horses.filter((horse) => {
    if (sex && (sex === "unknown" ? horse.sex !== null : horse.sex !== sex)) return false;
    if (words.length === 0) return true;
    const fields = [horse.name, horse.breed, horse.notes].map((text) => foldedText(text ?? ""));
    return words.every((word) => fields.some((field) => field.includes(word)));
  });
}
