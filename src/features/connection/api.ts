/** Vérifier le contrat du contrôle de disponibilité déjà exposé par le backend. */
import { ApiError, getApiJson } from "../../lib/api/client";

export interface ApiReadiness {
  status: "ready";
  database: "ok";
}

export async function getApiReadiness(signal?: AbortSignal): Promise<ApiReadiness> {
  const data = await getApiJson("/health/ready", signal);
  // Un simple statut HTTP 200 ne suffit pas : une réponse inconnue ne doit pas afficher « disponible ».
  if (
    typeof data !== "object" ||
    data === null ||
    !("status" in data) ||
    data.status !== "ready" ||
    !("database" in data) ||
    data.database !== "ok"
  ) {
    throw new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
  }
  return { status: "ready", database: "ok" };
}
