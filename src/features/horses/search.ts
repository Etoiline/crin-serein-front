/**
 * Préparer la recherche et vérifier la cohérence des pages reçues du serveur.
 * Chaque mot peut correspondre au nom, à la race ou aux notes, sans casse ni accents.
 *
 * La préparation locale sert à comparer le contexte demandé et reçu, pas à remplacer le
 * filtrage SQL du carnet complet. Le sexe inconnu est une sélection explicite, distincte
 * de l'absence de filtre.
 */
import type { Horse, HorseSex } from "./api";
import { useEffect, useState } from "react";

/**
 * Ajouter le choix explicite des fiches sans sexe aux codes de sexe renseignés.
 * Une valeur vide représente séparément l'absence de filtre dans les composants de liste.
 */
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

/** Canoniser les espaces sans modifier les mots conservés dans l'adresse. */
export function canonicalHorseSearch(value: string): string {
  return value.trim().replace(/\s+/gu, " ");
}

/** Lire immédiatement un lien partagé, puis attendre une pause de saisie de 300 ms. */
export function useSettledHorseSearch(value: string) {
  const canonical = canonicalHorseSearch(value);
  const [settled, setSettled] = useState(canonical);
  useEffect(() => {
    if (canonical === settled) return;
    const timer = window.setTimeout(() => setSettled(canonical), 300);
    return () => window.clearTimeout(timer);
  }, [canonical, settled]);
  const search = canonical ? settled : "";
  return { search, pending: canonical !== search };
}
