/** Calculer les mois et les semaines du calendrier sans décaler les dates avec le fuseau. */

/** Le jour courant suit le calendrier local du navigateur de l'utilisateur. */
export function calendarToday(now = new Date()): string {
  return `${String(now.getFullYear()).padStart(4, "0")}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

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

export function calendarMonthLabel(month: string): string {
  const label = new Intl.DateTimeFormat("fr-FR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(firstDay(month));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function calendarDayLabel(day: string): string {
  return new Intl.DateTimeFormat("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${day}T12:00:00Z`));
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
