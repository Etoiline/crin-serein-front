/** Conserver uniquement un retour interne au carnet, avec ses filtres et sa page. */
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
