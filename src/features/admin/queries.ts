/**
 * Isoler les listes administratives par compte, page et filtres dans TanStack Query.
 * AuthProvider annule et retire ces lectures au changement d'identité ou de rôle.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { ApiError } from "../../lib/api/client";
import type { UserRole } from "../auth/api";
import { SESSION_QUERY_KEY, useAuth } from "../auth/context";
import { listUsers } from "./api";

/** Partager le préfixe pour retirer toutes les pages d'un administrateur. */
export const adminKeys = {
  users: (userId: string, offset: number, role: UserRole | "" = "", search = "") =>
    ["admin", userId, "users", offset, role, search] as const,
};

/** Relire le rôle si le serveur refuse l'accès, sans rejouer automatiquement la liste. */
export function useAdminUsers(
  offset: number,
  role: UserRole | "",
  search: string,
  pending: boolean,
) {
  const { session } = useAuth();
  const client = useQueryClient();
  return useQuery({
    queryKey: adminKeys.users(session?.user.id ?? "", offset, role, search),
    queryFn: async ({ signal }) => {
      try {
        return await listUsers(offset, signal, role, search);
      } catch (error: unknown) {
        if (!signal.aborted && error instanceof ApiError && error.status === 403) {
          void client.invalidateQueries({ queryKey: SESSION_QUERY_KEY });
        }
        throw error;
      }
    },
    // Une recherche en cours de saisie ne recharge pas la première page de l'ancien texte.
    enabled: session?.user.role === "admin" && !pending,
    retry: false,
    staleTime: 0,
  });
}
