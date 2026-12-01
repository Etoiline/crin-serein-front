/**
 * Espacer les lectures pendant la saisie et masquer les résultats d'un ancien texte.
 * L'API applique la recherche avant le comptage et la pagination des soins.
 *
 * Le texte en cours de saisie et celui réellement demandé peuvent différer pendant le
 * délai de regroupement. La vue doit identifier cette transition pour ne pas afficher les
 * résultats d'une recherche précédente comme s'ils répondaient au nouveau texte.
 */
import { useEffect, useState } from "react";

/** Conserver les mots saisis tout en supprimant les espaces superflus des requêtes. */
export function canonicalCareSearch(value: string): string {
  return value.trim().replace(/\s+/gu, " ");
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
