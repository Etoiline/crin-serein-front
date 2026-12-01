/**
 * Conserver uniquement un retour interne au carnet, avec ses filtres et sa page.
 *
 * L'état de navigation est une entrée inconnue, y compris lors d'un accès direct à une
 * fiche. La fonction reconstruit uniquement le chemin et la recherche d'une URL du carnet
 * sur la même origine ; toute autre destination revient au carnet par défaut.
 */
export function horseListReturn(state: unknown): string {
  if (
    typeof state !== "object" ||
    state === null ||
    !("returnTo" in state) ||
    typeof state.returnTo !== "string"
  )
    return "/mes-chevaux";
  try {
    const url = new URL(state.returnTo, window.location.origin);
    return url.origin === window.location.origin && url.pathname === "/mes-chevaux"
      ? url.pathname + url.search
      : "/mes-chevaux";
  } catch {
    return "/mes-chevaux";
  }
}
