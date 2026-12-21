/**
 * Calculer les mois et les semaines du calendrier sans décaler les dates avec le fuseau.
 *
 * Les calculs structurels emploient UTC à midi comme support technique de dates civiles,
 * sans convertir une échéance en instant métier. Seul le repère du jour courant suit le
 * calendrier local du navigateur ; les semaines affichées commencent le lundi.
 */

// Les libellés accessibles des cases, du détail et de la modale utilisent la
// même langue et le même fuseau. Réutiliser les deux formateurs évite de
// reconstruire les règles de formatage pour chaque jour à chaque rendu.
const monthFormatter = new Intl.DateTimeFormat("fr-FR", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const dayFormatter = new Intl.DateTimeFormat("fr-FR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/** Le jour courant suit le calendrier local du navigateur de l'utilisateur. */
export function calendarToday(now = new Date()): string {
  return `${String(now.getFullYear()).padStart(4, "0")}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/**
 * Vérifier la forme AAAA-MM et exclure l'année zéro avant tout calcul.
 * Cette garde ne valide pas une date complète et ne convertit pas une valeur mal formée.
 */
export function isCalendarMonth(value: string): boolean {
  return /^[0-9]{4}-(0[1-9]|1[0-2])$/.test(value) && value.slice(0, 4) !== "0000";
}

/** Éviter la conversion implicite des années 1 à 99 en années 1901 à 1999. */
function firstDay(month: string): Date {
  if (!isCalendarMonth(month)) throw new Error("Mois invalide.");
  const result = new Date(0);
  result.setUTCFullYear(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 1);
  result.setUTCHours(12, 0, 0, 0);
  return result;
}

/**
 * Nommer en français un mois civil validé, en conservant les années 1 à 99.
 * Le support UTC évite qu'un fuseau décale l'étiquette vers le mois précédent.
 */
export function calendarMonthLabel(month: string): string {
  const label = monthFormatter.format(firstDay(month));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/**
 * Nommer une échéance civile AAAA-MM-JJ déjà validée par le contrat API.
 * Le midi UTC et le formatage UTC conservent le jour indépendamment du fuseau du navigateur.
 */
export function calendarDayLabel(day: string): string {
  return dayFormatter.format(new Date(`${day}T12:00:00Z`));
}

/** Borner les flèches aux mêmes années calendaires que les contrats des rappels. */
export function adjacentCalendarMonth(month: string, direction: -1 | 1): string | null {
  const current = firstDay(month);
  const index = (current.getUTCFullYear() - 1) * 12 + current.getUTCMonth() + direction;
  if (index < 0 || index >= 9999 * 12) return null;
  return `${String(Math.floor(index / 12) + 1).padStart(4, "0")}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** Commencer le lundi et compléter les semaines sans inventer des jours du mois voisin. */
export function calendarWeeks(month: string): (string | null)[][] {
  const first = firstDay(month);
  const offset = (first.getUTCDay() + 6) % 7;
  const last = new Date(first);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  const days = last.getUTCDate();
  return Array.from({ length: Math.ceil((offset + days) / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, column) => {
      const day = week * 7 + column - offset + 1;
      return day >= 1 && day <= days ? `${month}-${String(day).padStart(2, "0")}` : null;
    }),
  );
}
