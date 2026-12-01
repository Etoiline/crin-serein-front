/**
 * Présenter la disponibilité réelle du service et permettre une nouvelle tentative.
 *
 * Une lecture en cours ou suspendue prend le pas sur un succès mémorisé. Le bouton permet
 * une reprise explicite et les messages distinguent l'absence de réseau d'une erreur du
 * service, sans annoncer que le carnet fonctionnerait hors connexion.
 */
import { useQuery } from "@tanstack/react-query";

import { getApiReadiness } from "./api";

/**
 * Afficher l'état de la dernière vérification utilisable de l'API et de PostgreSQL.
 * Un chargement ou une suspension masque le succès en cache ; la reprise est déclenchée par le bouton.
 */
export function ApiStatus() {
  const query = useQuery({
    queryKey: ["api", "readiness"],
    queryFn: ({ signal }) => getApiReadiness(signal),
    // Afficher rapidement l'erreur et laisser l'utilisateur demander une nouvelle vérification.
    retry: false,
    staleTime: 0,
  });
  const paused = query.fetchStatus === "paused";
  const checking = !paused && (query.isPending || query.isFetching);
  const ready = query.isSuccess && !checking && !paused;
  const state = paused ? "offline" : checking ? "pending" : ready ? "ready" : "error";
  const descriptions = {
    offline: "Une connexion Internet est nécessaire pour utiliser Crin Serein.",
    pending: "Vérification de la connexion en cours…",
    ready: "Le service est disponible.",
    error: "Le service est momentanément indisponible. Vous pouvez réessayer.",
  };

  return (
    <section className="connection" aria-labelledby="connection-title" data-state={state}>
      <div>
        <p className="eyebrow" id="connection-title">
          Connexion au service
        </p>
        <p className="connection-message" role={state === "error" ? "alert" : "status"}>
          <span className="status-dot" aria-hidden="true" />
          {descriptions[state]}
        </p>
      </div>
      <button type="button" disabled={checking || paused} onClick={() => void query.refetch()}>
        {state === "error" || paused ? "Réessayer" : "Actualiser"}
      </button>
    </section>
  );
}
