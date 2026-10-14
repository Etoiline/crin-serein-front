/**
 * Isoler les historiques par compte, cheval, type et recherche et confirmer les écritures.
 * Les réponses tardives ne doivent pas recréer de cache après déconnexion ou
 * navigation ; une mutation n'est jamais rejouée automatiquement.
 * Les écritures rechargent aussi les rappels calculés depuis cet historique.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { useToast } from "../../components/toast-context";
import type { AuthSession } from "../auth/api";
import { SESSION_QUERY_KEY, useAuth } from "../auth/context";
import { horseKeys } from "../horses/queries";
import {
  createCareEvent,
  deleteCareEvent,
  getCareEvent,
  listCareEvents,
  listCareTypes,
  orderCareEvents,
  updateCareEvent,
} from "./api";
import type { CareEvent, CareInput } from "./api";
import { canonicalCareSearch, careMatchesSearch } from "./search";

/** La suppression du cheval peut retirer tous ses soins sous un seul préfixe. */
export const careKeys = {
  all: (ownerId: string) => [...horseKeys.all(ownerId), "care"] as const,
  types: (ownerId: string) => ["care-types", ownerId] as const,
  horse: horseKeys.care,
  detail: (ownerId: string, horseId: string, careId: string) =>
    [...horseKeys.care(ownerId, horseId), "detail", careId] as const,
  history: (ownerId: string, horseId: string, typeId = "", search = "") =>
    [
      ...horseKeys.care(ownerId, horseId || "all"),
      "list",
      typeId,
      canonicalCareSearch(search),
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
export function useCareEvents(horseId: string, typeId: string, search = "") {
  const { session } = useAuth();
  return useQuery({
    queryKey: careKeys.history(session?.user.id ?? "", horseId, typeId, search),
    queryFn: ({ signal }) => listCareEvents(horseId, typeId, signal, search),
    enabled: session !== null,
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
  careId: string | undefined,
  done: (care: CareEvent) => void,
) {
  const { client, ownerId, isCurrent } = useCurrentCareOwner();
  const toast = useToast();
  return useMutation({
    mutationFn: (input: CareInput) =>
      careId === undefined
        ? createCareEvent(horseId, input)
        : updateCareEvent(horseId, careId, input),
    retry: false,
    onSuccess: async (care) => {
      if (!isCurrent()) return;
      const affected = historiesForHorse(ownerId, horseId);
      const detailKey = careKeys.detail(ownerId, horseId, care.id);
      await Promise.all([
        client.cancelQueries(affected),
        client.cancelQueries({ queryKey: detailKey, exact: true }),
        client.cancelQueries({ queryKey: [...horseKeys.all(ownerId), "reminders"] }),
      ]);
      if (!isCurrent()) return;
      client.setQueryData(detailKey, care);
      // Une réponse de lecture lancée avant l'écriture ne doit plus remplacer
      // le soin confirmé. Le type et le texte recherché restent appliqués ensemble.
      for (const [key, previous] of client.getQueriesData<CareEvent[]>({
        queryKey: affected.queryKey,
        predicate: affected.predicate,
      })) {
        if (previous === undefined) continue;
        const typeId = key[5];
        const search = typeof key[6] === "string" ? key[6] : "";
        const events = previous.filter((item) => item.id !== care.id);
        if ((!typeId || typeId === care.care_type_id) && careMatchesSearch(care, search))
          events.push(care);
        client.setQueryData(key, orderCareEvents(events));
      }
      void client.invalidateQueries(affected);
      void client.invalidateQueries({ queryKey: detailKey, exact: true });
      void client.invalidateQueries({ queryKey: [...horseKeys.all(ownerId), "reminders"] });
      toast.success(careId === undefined ? "Le soin a été ajouté." : "Le soin a été modifié.");
      done(care);
    },
  });
}

/** Retirer seulement le soin après le 204 et garder le cheval et le catalogue. */
export function useDeleteCareEvent(horseId: string, careId: string, done?: () => void) {
  const { client, ownerId, isCurrent } = useCurrentCareOwner();
  const toast = useToast();
  return useMutation({
    mutationFn: () => deleteCareEvent(horseId, careId),
    retry: false,
    onSuccess: async () => {
      if (!isCurrent()) return;
      const affected = historiesForHorse(ownerId, horseId);
      const detailKey = careKeys.detail(ownerId, horseId, careId);
      await Promise.all([
        client.cancelQueries(affected),
        client.cancelQueries({ queryKey: detailKey, exact: true }),
        client.cancelQueries({ queryKey: [...horseKeys.all(ownerId), "reminders"] }),
      ]);
      if (!isCurrent()) return;
      client.removeQueries({ queryKey: detailKey, exact: true });
      client.setQueriesData<CareEvent[]>(affected, (previous) =>
        previous?.filter((care) => care.id !== careId),
      );
      void client.invalidateQueries(affected);
      void client.invalidateQueries({ queryKey: [...horseKeys.all(ownerId), "reminders"] });
      toast.success("Le soin a été supprimé.");
      done?.();
    },
  });
}
