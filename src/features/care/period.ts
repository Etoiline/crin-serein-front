/**
 * Lire la période des dépenses depuis l'adresse avant toute requête d'historique.
 *
 * Les paramètres annee et mois sont validés ensemble : un mois isolé ou hors plage ne
 * devient pas silencieusement une autre sélection. Les libellés réutilisent un mois témoin
 * pour conserver les années 1 à 99 sans la conversion implicite du constructeur Date.
 */
export function carePeriod(params: URLSearchParams) {
  const yearValue = params.get("annee");
  const monthValue = params.get("mois");
  const year = yearValue !== null && /^\d{1,4}$/.test(yearValue) ? Number(yearValue) : undefined;
  const month =
    monthValue !== null && /^\d{1,2}$/.test(monthValue) ? Number(monthValue) : undefined;
  const valid =
    (yearValue === null || (year !== undefined && year >= 1 && year <= 9999)) &&
    (monthValue === null ||
      (year !== undefined && month !== undefined && month >= 1 && month <= 12));
  return { year, month, valid };
}

/** Nommer le mois sans le décalage des années 1 à 99 du constructeur Date. */
export function carePeriodLabel(year: number, month?: number): string {
  if (month === undefined) return `Année ${year}`;
  const name = new Intl.DateTimeFormat("fr-FR", { month: "long", timeZone: "UTC" }).format(
    new Date(`2000-${String(month).padStart(2, "0")}-01T12:00:00Z`),
  );
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${year}`;
}
