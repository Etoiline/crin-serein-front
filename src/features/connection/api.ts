/**
 * Vérifier le contrat du contrôle de disponibilité déjà exposé par le backend.
 *
 * La route appelée est /health/ready, qui vérifie aussi la base, plutôt que le simple
 * contrôle du processus. Les deux valeurs attendues sont reconstruites après validation :
 * un serveur renvoyant du HTML avec un statut 200 ne doit pas passer pour disponible.
 */
import { ApiError, getApiJson } from "../../lib/api/client";

/**
 * Représenter uniquement le contrat de disponibilité complet accepté par le web.
 * L'état ready implique ici la présence du résultat database=ok, pas seulement un processus HTTP vivant.
 */
export interface ApiReadiness {
  status: "ready";
  database: "ok";
}

/**
 * Interroger le contrôle de connexion SQL et vérifier ses deux indicateurs.
 * @param signal Annuler la lecture avec le composant ou la sélection qui l'a demandée.
 * @returns Une vue reconstruite après contrôle du JSON ; une réponse inattendue lève ApiError.
 */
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
