/**
 * Espacer les lectures pendant la saisie et maintenir les caches de recherche.
 * L'API applique le filtre réel ; le même pliage des textes permet de retirer
 * ou d'ajouter un soin confirmé dans les recherches déjà présentes en cache.
 */
import { useEffect, useState } from "react";

import type { CareEvent } from "./api";

/** Conserver les mots saisis tout en supprimant les espaces superflus des requêtes. */
export function canonicalCareSearch(value: string): string {
  return value.trim().replace(/\s+/gu, " ");
}

/** Retrouver les accents latins et ligatures usuelles comme dans la recherche SQL. */
function foldedText(value: string): string {
  return value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/gu, "")
    .replace(/œ/gu, "oe")
    .replace(/æ/gu, "ae")
    .replace(/ß/gu, "ss");
}

/** Chaque mot doit figurer entièrement dans au moins un des trois champs du soin. */
export function careMatchesSearch(care: CareEvent, search: string): boolean {
  const words = canonicalCareSearch(foldedText(search)).split(" ").filter(Boolean);
  const fields = [care.notes, care.product, care.professional].map((text) =>
    foldedText(text ?? ""),
  );
  return words.every((word) => fields.some((field) => field.includes(word)));
}

/** Ouvrir immédiatement une recherche partagée par URL, puis attendre 300 ms de pause. */
export function useSettledCareSearch(value: string) {
  const canonical = canonicalCareSearch(value);
  const [settled, setSettled] = useState(canonical);
  useEffect(() => {
    if (canonical === settled) return;
    const timer = window.setTimeout(() => setSettled(canonical), 300);
    return () => window.clearTimeout(timer);
  }, [canonical, settled]);
  // Effacer le champ rétablit tout de suite la liste ; pendant la saisie,
  // les résultats d'un ancien texte ne sont pas présentés comme ceux du nouveau.
  const search = canonical ? settled : "";
  return { search, pending: canonical !== search };
}
