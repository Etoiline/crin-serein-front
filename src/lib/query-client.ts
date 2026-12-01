/**
 * Construire le cache TanStack Query du socle connecté, sans persistance hors connexion.
 *
 * La fabrique crée une instance distincte par montage d'application ou de test. Chaque
 * fonctionnalité précise ses clés, conditions d'activation et reprises ; l'isolation des
 * données de compte est coordonnée par AuthProvider au-dessus de ce cache.
 */
import { QueryClient } from "@tanstack/react-query";

/**
 * Créer un cache indépendant pour une instance d'application ou un montage de test.
 * Les fonctionnalités définissent leurs reprises et invalidations ; cette fabrique ne persiste aucune donnée.
 */
export function createQueryClient() {
  // Les durées de cache et les stratégies de reprise seront précisées par fonctionnalité.
  return new QueryClient();
}
