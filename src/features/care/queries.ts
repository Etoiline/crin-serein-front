/**
 * Isoler les historiques par compte, cheval, type, recherche et période et confirmer les écritures.
 * Les réponses tardives ne doivent pas recréer de cache après déconnexion ou
 * navigation ; une mutation n'est jamais rejouée automatiquement.
 * Les écritures rechargent aussi les rappels calculés depuis cet historique.
 *
 * Les clés décrivent la sélection complète, et les effets d'une mutation vérifient encore
 * son propriétaire à la réception. L'invalidation des dépenses et des échéances traduit
 * les dépendances métier d'un soin sans recalculer ces résultats depuis une page
 * partielle.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { useToast } from "../../components/toast-context";
import type { AuthSession } from "../auth/api";
import { SESSION_QUERY_KEY, useAuth } from "../auth/context";
import { expenseKeys } from "../expenses/queries";
import { horseKeys, refreshHorseAfterAddition } from "../horses/queries";
import {
  createCareEvent,
  deleteCareEvent,
  getCareEvent,
  listCareEvents,
  listCareTypes,
  updateCareEvent,
} from "./api";
import type { CareEvent, CareInput } from "./api";
import { canonicalCareSearch } from "./search";

/** La suppression du cheval peut retirer tous ses soins sous un seul préfixe. */
export const careKeys = {
  all: (ownerId: string) => [...horseKeys.all(ownerId), "care"] as const,
  types: (ownerId: string) => ["care-types", ownerId] as const,
  horse: horseKeys.care,
  detail: (ownerId: string, horseId: string, careId: string) =>
    [...horseKeys.care(ownerId, horseId), "detail", careId] as const,
  history: (
    ownerId: string,
    horseId: string,
    typeId = "",
    search = "",
    offset = 0,
    year?: number,
    month?: number,
  ) =>
    [
      ...horseKeys.care(ownerId, horseId || "all"),
      "list",
      typeId,
      canonicalCareSearch(search),
      offset,
      year ?? null,
      month ?? null,
    ] as const,
};

/** Une écriture affecte ses historiques et toutes les vues regroupées de ce compte. */
function historiesForHorse(ownerId: string, horseId: string) {
  return {
    queryKey: careKeys.all(ownerId),
    predicate: ({ queryKey }: { queryKey: readonly unknown[] }) =>
      queryKey[4] === "list" && (queryKey[3] === "all" || queryKey[3] === horseId),
  };
}

/** Recharger le catalogue privé avec les mêmes garanties que le carnet. */
export function useCareTypes() {
  const { session } = useAuth();
  return useQuery({
    queryKey: careKeys.types(session?.user.id ?? ""),
    queryFn: ({ signal }) => listCareTypes(signal),
    enabled: session !== null,
    retry: false,
    staleTime: 0,
  });
}

/** Laisser l'API appliquer le filtre et distinguer son état vide d'un échec. */
export function useCareEvents(
  horseId: string,
  typeId: string,
  search = "",
  offset = 0,
  year?: number,
  month?: number,
  enabled = true,
) {
  const { session } = useAuth();
  return useQuery({
    queryKey: careKeys.history(
      session?.user.id ?? "",
      horseId,
      typeId,
      search,
      offset,
      year,
      month,
    ),
    queryFn: ({ signal }) => listCareEvents(horseId, typeId, signal, search, offset, year, month),
    enabled: session !== null && enabled,
    retry: false,
    staleTime: 0,
  });
}

/** Attendre la fiche cheval autorisée avant de charger le soin demandé par l'adresse. */
export function useCareEvent(horseId: string, careId: string, enabled: boolean) {
  const { session } = useAuth();
  return useQuery({
    queryKey: careKeys.detail(session?.user.id ?? "", horseId, careId),
    queryFn: ({ signal }) => getCareEvent(horseId, careId, signal),
    enabled: session !== null && enabled,
    retry: false,
    staleTime: 0,
  });
}

/** Recontrôler le montage et le compte après chaque attente de cache. */
function useCurrentCareOwner() {
  const { session } = useAuth();
  const client = useQueryClient();
  const ownerId = session?.user.id ?? "";
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  return {
    client,
    ownerId,
    isCurrent: () =>
      alive.current &&
      client.getQueryData<AuthSession | null>(SESSION_QUERY_KEY)?.user.id === ownerId,
  };
}

/** Actualiser les listes connues et notifier seulement la réponse confirmée. */
export function useSaveCareEvent(
  horseId: string,
  reference: Pick<CareEvent, "id" | "revision"> | undefined,
  done: (care: CareEvent) => void,
) {
  const { client, ownerId, isCurrent } = useCurrentCareOwner();
  const toast = useToast();
  return useMutation({
    mutationFn: (input: CareInput) =>
      reference === undefined
        ? createCareEvent(horseId, input)
        : updateCareEvent(horseId, reference.id, input, reference.revision),
    retry: false,
    onSuccess: async (care) => {
      if (!isCurrent()) return;
      const affected = historiesForHorse(ownerId, horseId);
      const detailKey = careKeys.detail(ownerId, horseId, care.id);
      await Promise.all([
        client.cancelQueries(affected),
        client.cancelQueries({ queryKey: detailKey, exact: true }),
        client.cancelQueries({ queryKey: [...horseKeys.all(ownerId), "reminders"] }),
        client.cancelQueries({ queryKey: expenseKeys.all(ownerId) }),
      ]);
      if (!isCurrent()) return;
      client.setQueryData(detailKey, care);
      // Une correction renouvelle seulement le soin. Un ajout renouvelle aussi
      // la fiche à utiliser pour une future confirmation de suppression.
      if (!reference) refreshHorseAfterAddition(client, ownerId, care.horse_id);
      // Une écriture peut déplacer toutes les pages. Les réinitialiser évite
      // d'inventer une position ou un total à partir d'un historique incomplet.
      void client.resetQueries(affected);
      void client.invalidateQueries({ queryKey: detailKey, exact: true });
      void client.invalidateQueries({ queryKey: [...horseKeys.all(ownerId), "reminders"] });
      void client.invalidateQueries({ queryKey: expenseKeys.all(ownerId) });
      toast.success(reference === undefined ? "Le soin a été ajouté." : "Le soin a été modifié.");
      done(care);
    },
  });
}

/** Retirer seulement le soin après le 204 et garder le cheval et le catalogue. */
export function useDeleteCareEvent(horseId: string, careId: string, done?: () => void) {
  const { client, ownerId, isCurrent } = useCurrentCareOwner();
  const toast = useToast();
  return useMutation({
    // Une actualisation du détail ne remplace jamais la révision encore affichée dans la modale.
    mutationFn: (revision: string) => deleteCareEvent(horseId, careId, revision),
    retry: false,
    onSuccess: async () => {
      if (!isCurrent()) return;
      const affected = historiesForHorse(ownerId, horseId);
      const detailKey = careKeys.detail(ownerId, horseId, careId);
      await Promise.all([
        client.cancelQueries(affected),
        client.cancelQueries({ queryKey: detailKey, exact: true }),
        client.cancelQueries({ queryKey: [...horseKeys.all(ownerId), "reminders"] }),
        client.cancelQueries({ queryKey: expenseKeys.all(ownerId) }),
      ]);
      if (!isCurrent()) return;
      client.removeQueries({ queryKey: detailKey, exact: true });
      void client.resetQueries(affected);
      void client.invalidateQueries({ queryKey: [...horseKeys.all(ownerId), "reminders"] });
      void client.invalidateQueries({ queryKey: expenseKeys.all(ownerId) });
      toast.success("Le soin a été supprimé.");
      done?.();
    },
  });
}
