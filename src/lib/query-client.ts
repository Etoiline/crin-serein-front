/** Construire le cache TanStack Query du socle connecté, sans persistance hors connexion. */
import { QueryClient } from "@tanstack/react-query";

export function createQueryClient() {
  // Les durées de cache et les stratégies de reprise seront précisées par fonctionnalité.
  return new QueryClient();
}
