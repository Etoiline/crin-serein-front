/**
 * Isoler les rappels par compte, filtres, page, journée et mois affiché.
 * Une navigation ou déconnexion empêche une réponse tardive de repeupler le cache.
 *
 * Les clés de résumé mensuel, de page et d'aperçu n'ont pas la même granularité. Les
 * écritures invalident le préfixe des rappels du responsable pour actualiser les
 * dépendances, tout en vérifiant que le compte à l'origine de la mutation est encore actif
 * dans la vue.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { useToast } from "../../components/toast-context";
import { ApiError } from "../../lib/api/client";
import type { AuthSession } from "../auth/api";
import { SESSION_QUERY_KEY, useAuth } from "../auth/context";
import { horseKeys, horseOptionsQuery, refreshHorseAfterAddition } from "../horses/queries";
import {
  ALL_HORSES,
  deleteReminder,
  listReminders,
  listGeneralReminders,
  getReminderCalendar,
  previewReminder,
  previewAllReminders,
  saveAllReminders,
  saveReminder,
} from "./api";
import type {
  CareReminder,
  FrequencyUnit,
  HorseReminderSchedule,
  ReminderInput,
  ReminderReference,
  ReminderSchedule,
} from "./api";

/**
 * Séparer les caches de pages, mois, réglages généraux et aperçus d'un même compte.
 * Le préfixe du carnet autorise une invalidation commune après une écriture affectant les échéances.
 */
export const reminderKeys = {
  all: (ownerId: string) => [...horseKeys.all(ownerId), "reminders"] as const,
  list: (
    ownerId: string,
    horseId: string,
    typeId: string,
    offset = 0,
    dueDate = "",
    undated = false,
  ) =>
    [
      ...horseKeys.all(ownerId),
      "reminders",
      "list",
      horseId,
      typeId,
      offset,
      dueDate,
      undated,
    ] as const,
  calendar: (ownerId: string, horseId: string, typeId: string, month: string) =>
    [...horseKeys.all(ownerId), "reminders", "calendar", horseId, typeId, month] as const,
  general: (ownerId: string) => [...horseKeys.all(ownerId), "reminders", "general"] as const,
  preview: (
    ownerId: string,
    horseId: string,
    typeId: string,
    interval: number,
    unit: FrequencyUnit,
  ) =>
    [...horseKeys.all(ownerId), "reminders", "preview", horseId, typeId, interval, unit] as const,
};

/** Attendre un carnet et un catalogue autorisés avant d'interroger les échéances. */
export function useReminders(
  horseId: string,
  typeId: string,
  enabled: boolean,
  offset = 0,
  dueDate = "",
  undated = false,
) {
  const { session } = useAuth();
  return useQuery({
    queryKey: reminderKeys.list(session?.user.id ?? "", horseId, typeId, offset, dueDate, undated),
    queryFn: ({ signal }) => listReminders(horseId, typeId, signal, offset, dueDate, undated),
    enabled: session !== null && enabled,
    retry: false,
    staleTime: 0,
  });
}

/** Charger uniquement le résumé du mois affiché, avec les mêmes filtres privés. */
export function useReminderCalendar(
  horseId: string,
  typeId: string,
  month: string,
  enabled: boolean,
) {
  const { session } = useAuth();
  return useQuery({
    queryKey: reminderKeys.calendar(session?.user.id ?? "", horseId, typeId, month),
    queryFn: ({ signal }) => getReminderCalendar(horseId, typeId, month, signal),
    enabled: session !== null && enabled,
    retry: false,
    staleTime: 0,
  });
}

/** Une écriture peut déplacer toutes les pages et les dates du calendrier. */
function refreshReminderQueries(client: QueryClient, ownerId: string) {
  const isList = (key: readonly unknown[]) => key[3] === "list" || key[3] === "calendar";
  void client.resetQueries({
    queryKey: reminderKeys.all(ownerId),
    predicate: ({ queryKey }) => isList(queryKey),
  });
  void client.invalidateQueries({
    queryKey: reminderKeys.all(ownerId),
    predicate: ({ queryKey }) => !isList(queryKey),
  });
}

/** Garder les règles communes accessibles même si tous les chevaux ont une exception. */
export function useGeneralReminders(enabled: boolean) {
  const { session } = useAuth();
  return useQuery({
    queryKey: reminderKeys.general(session?.user.id ?? ""),
    queryFn: ({ signal }) => listGeneralReminders(signal),
    enabled: session !== null && enabled,
    retry: false,
    staleTime: 0,
  });
}

/** Changer de cheval, type ou durée ne conserve jamais l'aperçu du réglage précédent. */
export function useReminderPreview(
  horseId: string,
  typeId: string,
  interval: number,
  unit: FrequencyUnit,
  enabled: boolean,
) {
  const { session } = useAuth();
  return useQuery<ReminderSchedule | HorseReminderSchedule[]>({
    queryKey: reminderKeys.preview(session?.user.id ?? "", horseId, typeId, interval, unit),
    queryFn: ({ signal }) =>
      horseId === ALL_HORSES
        ? previewAllReminders(typeId, interval, unit, signal)
        : previewReminder(horseId, typeId, interval, unit, signal),
    enabled: session !== null && enabled,
    retry: false,
    staleTime: 0,
  });
}

/** Recontrôler le compte et le montage après chaque attente d'une écriture privée. */
function useCurrentReminderOwner() {
  const { session } = useAuth();
  const ownerId = session?.user.id ?? "";
  const client = useQueryClient();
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

/** Distinguer ajout et modification explicite, puis actualiser seulement après confirmation. */
export function useSaveReminder(
  horseId: string,
  reference: ReminderReference | undefined,
  done: (saved: CareReminder[]) => void,
  expectedHorseIds: string[],
) {
  const { client, ownerId, isCurrent } = useCurrentReminderOwner();
  const toast = useToast();
  return useMutation({
    mutationFn: async (input: ReminderInput) =>
      horseId === ALL_HORSES
        ? saveAllReminders(input, expectedHorseIds, reference, async () => {
            // Une relecture exceptionnelle ne doit pas suivre un changement de compte.
            if (!isCurrent()) return [];
            const horses = await client.fetchQuery(horseOptionsQuery(ownerId));
            return horses.map((horse) => horse.id);
          })
        : [await saveReminder(horseId, reference, input)],
    retry: false,
    onSuccess: async (saved) => {
      if (!isCurrent()) return;
      const affected = { queryKey: reminderKeys.all(ownerId) };
      await client.cancelQueries(affected);
      if (!isCurrent()) return;
      refreshReminderQueries(client, ownerId);
      // Seul l'ajout d'un rappel propre au cheval change la révision de sa fiche.
      // Cela comprend la personnalisation d'une occurrence héritée.
      if (!reference && horseId !== ALL_HORSES) refreshHorseAfterAddition(client, ownerId, horseId);
      toast.success(
        horseId === ALL_HORSES
          ? "Le rappel général a été enregistré. Les rappels spécifiques sont conservés."
          : reference
            ? "Le rappel a été modifié."
            : "Le rappel a été ajouté.",
      );
      if (horseId === ALL_HORSES)
        void client.invalidateQueries({ queryKey: [...horseKeys.all(ownerId), "list"] });
      done(saved);
    },
  });
}

/** Désactiver seulement après confirmation, avec les mêmes gardes de compte et de navigation. */
export function useDeleteReminder(
  horseId: string,
  reference: ReminderReference | undefined,
  done: () => void,
) {
  const { client, ownerId, isCurrent } = useCurrentReminderOwner();
  const toast = useToast();
  return useMutation({
    mutationFn: () => {
      // Une occurrence héritée n'a pas de réglage individuel à supprimer.
      if (!reference) throw new Error("Ce rappel est indisponible.");
      return deleteReminder(horseId, reference);
    },
    retry: false,
    onError: (error) => {
      // Un autre onglet a pu retirer le réglage avant cette confirmation.
      // Relire la liste peut faire réapparaître un rappel général. Aucun succès
      // local ne doit être annoncé et le brouillon reste disponible dans la modale.
      if (error instanceof ApiError && error.status === 404 && isCurrent())
        void client.invalidateQueries({ queryKey: reminderKeys.all(ownerId) });
    },
    onSuccess: async () => {
      if (!isCurrent()) return;
      const affected = {
        queryKey: reminderKeys.all(ownerId),
      };
      await client.cancelQueries(affected);
      if (!isCurrent()) return;
      refreshReminderQueries(client, ownerId);
      toast.success(
        horseId === ALL_HORSES
          ? "Le rappel général a été désactivé."
          : "Le rappel a été désactivé.",
      );
      done();
    },
  });
}
