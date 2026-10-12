/**
 * Isoler les historiques par compte, cheval et filtre et confirmer les écritures.
 * Les réponses tardives ne doivent pas recréer de cache après déconnexion ou
 * navigation ; une mutation n'est jamais rejouée automatiquement.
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
  listCareEvents,
  listCareTypes,
  orderCareEvents,
  updateCareEvent,
} from "./api";
import type { CareEvent, CareInput } from "./api";

/** La suppression du cheval peut retirer tous ses soins sous un seul préfixe. */
export const careKeys = {
  types: (ownerId: string) => ["care-types", ownerId] as const,
  horse: horseKeys.care,
  history: (ownerId: string, horseId: string, typeId = "") =>
    [...horseKeys.care(ownerId, horseId), "list", typeId] as const,
};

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
export function useCareEvents(horseId: string, typeId: string) {
  const { session } = useAuth();
  return useQuery({
    queryKey: careKeys.history(session?.user.id ?? "", horseId, typeId),
    queryFn: ({ signal }) => listCareEvents(horseId, typeId, signal),
    enabled: session !== null,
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
export function useSaveCareEvent(horseId: string, careId: string | undefined, done: () => void) {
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
      await client.cancelQueries({ queryKey: careKeys.horse(ownerId, horseId) });
      if (!isCurrent()) return;
      // Une réponse de lecture lancée avant l'écriture ne doit plus remplacer
      // le soin confirmé. Chaque filtre garde uniquement les types correspondants.
      for (const [key, previous] of client.getQueriesData<CareEvent[]>({
        queryKey: careKeys.horse(ownerId, horseId),
      })) {
        if (previous === undefined) continue;
        const typeId = key[key.length - 1];
        const events = previous.filter((item) => item.id !== care.id);
        if (!typeId || typeId === care.care_type_id) events.push(care);
        client.setQueryData(key, orderCareEvents(events));
      }
      void client.invalidateQueries({ queryKey: careKeys.horse(ownerId, horseId) });
      toast.success(careId === undefined ? "Le soin a été ajouté." : "Le soin a été modifié.");
      done();
    },
  });
}

/** Retirer seulement le soin après le 204 et garder le cheval et le catalogue. */
export function useDeleteCareEvent(horseId: string, careId: string) {
  const { client, ownerId, isCurrent } = useCurrentCareOwner();
  const toast = useToast();
  return useMutation({
    mutationFn: () => deleteCareEvent(horseId, careId),
    retry: false,
    onSuccess: async () => {
      if (!isCurrent()) return;
      await client.cancelQueries({ queryKey: careKeys.horse(ownerId, horseId) });
      if (!isCurrent()) return;
      client.setQueriesData<CareEvent[]>(
        { queryKey: careKeys.horse(ownerId, horseId) },
        (previous) => previous?.filter((care) => care.id !== careId),
      );
      void client.invalidateQueries({ queryKey: careKeys.horse(ownerId, horseId) });
      toast.success("Le soin a été supprimé.");
    },
  });
}
