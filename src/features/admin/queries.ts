/**
 * Isoler les listes administratives par compte, page et filtres dans TanStack Query.
 * AuthProvider annule et retire ces lectures au changement d'identité ou de rôle.
 *
 * Une modification invalide les listes concernées plutôt que de présenter un tri ou un
 * total calculé localement sur une seule page. Les effets d'une réponse attendue restent
 * conditionnés par l'identité et le droit admin encore présents à sa réception.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { useToast } from "../../components/toast-context";
import { ApiError } from "../../lib/api/client";
import type { AuthSession, UserRole } from "../auth/api";
import { SESSION_QUERY_KEY, useAuth } from "../auth/context";
import { cancelUserDeletion, listUsers, updateUser } from "./api";
import type { AdminUserInput } from "./api";

/** Partager le préfixe pour retirer toutes les pages d'un administrateur. */
export const adminKeys = {
  all: (userId: string) => ["admin", userId] as const,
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

/** Confirmer l'écriture avant de fermer l'éditeur et recharger toutes les pages filtrées. */
export function useSaveAdminUser(onSaved: () => void) {
  const { session } = useAuth();
  const ownerId = session?.user.id ?? "";
  const client = useQueryClient();
  const toast = useToast();
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const isCurrent = () => {
    const current = client.getQueryData<AuthSession | null>(SESSION_QUERY_KEY);
    return alive.current && current?.user.id === ownerId && current.user.role === "admin";
  };
  return useMutation({
    mutationFn: (
      change:
        | { id: string; input: AdminUserInput; cancelDeletion?: false }
        | { id: string; cancelDeletion: true },
    ) =>
      change.cancelDeletion ? cancelUserDeletion(change.id) : updateUser(change.id, change.input),
    retry: false,
    onSuccess: async (saved, change) => {
      if (!isCurrent()) return;
      await client.cancelQueries({ queryKey: adminKeys.all(ownerId) });
      if (!isCurrent()) return;
      onSaved();
      toast.success(
        change.cancelDeletion
          ? "La suppression du compte a été annulée."
          : "L’utilisateur a été modifié.",
      );
      if (saved.id === ownerId && (!saved.is_active || saved.role !== "admin")) {
        // /me publie la nouvelle identité et purge les données après une modification de soi.
        await client.invalidateQueries({ queryKey: SESSION_QUERY_KEY });
      } else {
        // Les totaux et la répartition entre pages peuvent changer avec le rôle.
        // Réinitialiser ces lectures retire aussi les anciens résultats inactifs du cache.
        await client.resetQueries({ queryKey: adminKeys.all(ownerId) });
      }
    },
    onError: (error) => {
      if (isCurrent() && error instanceof ApiError && error.code === "admin_required") {
        void client.invalidateQueries({ queryKey: SESSION_QUERY_KEY });
      }
    },
  });
}
