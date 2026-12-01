/**
 * Calculer l'âge affiché à partir de la naissance, sans modifier les données du cheval.
 * La date exacte donne des années révolues selon le calendrier local du navigateur ;
 * une année seule donne une estimation sans inventer de jour d'anniversaire.
 *
 * Le calcul est une présentation dérivée, sans persistance d'un âge qui deviendrait
 * obsolète. La date de référence est injectable pour tester les limites du calendrier et
 * l'affichage sans dépendre de l'heure réelle d'exécution.
 */
import type { Horse } from "./api";

/** Garder une date injectable pour vérifier les anniversaires sans modifier l'horloge. */
export function horseAgeLabel(
  horse: Pick<Horse, "birth_date" | "birth_year">,
  today = new Date(),
): string | null {
  const birthYear =
    horse.birth_date === null ? horse.birth_year : Number(horse.birth_date.slice(0, 4));
  if (birthYear === null) return null;

  let age = today.getFullYear() - birthYear;
  if (horse.birth_date !== null) {
    // Lire les éléments calendaires évite de décaler la naissance avec un fuseau horaire.
    const month = Number(horse.birth_date.slice(5, 7));
    const day = Number(horse.birth_date.slice(8, 10));
    const currentMonth = today.getMonth() + 1;
    if (currentMonth < month || (currentMonth === month && today.getDate() < day)) age -= 1;
  }

  if (age < 0) return null;
  if (age === 0) return "moins d’un an";
  const label = `${age} ${age === 1 ? "an" : "ans"}`;
  return horse.birth_date === null ? `environ ${label}` : label;
}
