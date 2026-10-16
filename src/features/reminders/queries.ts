/**
 * Isoler les rappels par compte et filtres et publier uniquement les créations confirmées.
 * Une navigation ou déconnexion empêche une réponse tardive de repeupler le cache.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { useToast } from "../../components/toast-context";
import type { AuthSession } from "../auth/api";
import { SESSION_QUERY_KEY, useAuth } from "../auth/context";
import { horseKeys } from "../horses/queries";
import {
  ALL_HORSES,
  deleteReminder,
  listReminders,
  listGeneralReminders,
  orderReminders,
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
  ReminderSchedule,
} from "./api";

export const reminderKeys = {
  all: (ownerId: string) => [...horseKeys.all(ownerId), "reminders"] as const,
  list: (ownerId: string, horseId: string, typeId: string) =>
    [...horseKeys.all(ownerId), "reminders", "list", horseId, typeId] as const,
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
export function useReminders(horseId: string, typeId: string, enabled: boolean) {
  const { session } = useAuth();
  return useQuery({
    queryKey: reminderKeys.list(session?.user.id ?? "", horseId, typeId),
    queryFn: ({ signal }) => listReminders(horseId, typeId, signal),
    enabled: session !== null && enabled,
    retry: false,
    staleTime: 0,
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
  reminderId: string | undefined,
  done: (saved: CareReminder[]) => void,
  expectedHorseIds: string[],
) {
  const { client, ownerId, isCurrent } = useCurrentReminderOwner();
  const toast = useToast();
  return useMutation({
    mutationFn: async (input: ReminderInput) =>
      horseId === ALL_HORSES
        ? saveAllReminders(input, expectedHorseIds, reminderId)
        : [await saveReminder(horseId, reminderId, input)],
    retry: false,
    onSuccess: async (saved) => {
      if (!isCurrent()) return;
      const affected = { queryKey: reminderKeys.all(ownerId) };
      await client.cancelQueries(affected);
      if (!isCurrent()) return;
      for (const [key, previous] of client.getQueriesData<CareReminder[]>(affected)) {
        if (previous === undefined || key[3] !== "list") continue;
        const records = previous.filter(
          (item) =>
            !saved.some(
              (reminder) =>
                reminder.id === item.id ||
                (item.automatic &&
                  reminder.automatic &&
                  reminder.horse_id === item.horse_id &&
                  reminder.care_type_id === item.care_type_id),
            ),
        );
        for (const reminder of saved) {
          if (
            (!key[4] || key[4] === reminder.horse_id) &&
            (!key[5] || key[5] === reminder.care_type_id)
          )
            records.push(reminder);
        }
        client.setQueryData(key, orderReminders(records));
      }
      void client.invalidateQueries(affected);
      toast.success(
        horseId === ALL_HORSES
          ? "Le rappel général a été enregistré. Les rappels spécifiques sont conservés."
          : reminderId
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
  reminderId: string | undefined,
  done: () => void,
) {
  const { client, ownerId, isCurrent } = useCurrentReminderOwner();
  const toast = useToast();
  return useMutation({
    mutationFn: () => {
      if (!reminderId) throw new Error("Ce rappel est indisponible.");
      return deleteReminder(horseId, reminderId);
    },
    retry: false,
    onSuccess: async () => {
      if (!isCurrent()) return;
      const affected = {
        queryKey: reminderKeys.all(ownerId),
      };
      await client.cancelQueries(affected);
      if (!isCurrent()) return;
      for (const [key, previous] of client.getQueriesData<CareReminder[]>(affected)) {
        if (key[3] !== "list" || !previous) continue;
        client.setQueryData(
          key,
          previous.filter(
            (item) =>
              item.id !== reminderId &&
              !(
                horseId === ALL_HORSES &&
                item.source === "general" &&
                item.general_reminder_id === reminderId
              ),
          ),
        );
      }
      void client.invalidateQueries(affected);
      toast.success(
        horseId === ALL_HORSES
          ? "Le rappel général a été désactivé."
          : "Le rappel a été désactivé.",
      );
      done();
    },
  });
}
