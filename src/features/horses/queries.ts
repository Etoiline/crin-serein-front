/**
 * Partager les lectures et enregistrer dans le cache uniquement les réponses confirmées.
 * L'UUID du compte sépare les clés privées. AuthProvider conserve la responsabilité
 * du nettoyage général ; une mutation tardive contrôle aussi la page et l'identité
 * avant ses effets pour ne pas recréer des données après ce nettoyage.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useNavigate } from "react-router";

import { useToast } from "../../components/toast-context";
import type { AuthSession } from "../auth/api";
import { SESSION_QUERY_KEY, useAuth } from "../auth/context";
import { createHorse, deleteHorse, getHorse, listHorses, updateHorse } from "./api";
import type { Horse, HorseInput } from "./api";

/** Garder toutes les données d'un carnet sous un préfixe annulable commun. */
export const horseKeys = {
  all: (ownerId: string) => ["horses", ownerId] as const,
  list: (ownerId: string) => ["horses", ownerId, "list"] as const,
  detail: (ownerId: string, id: string) => ["horses", ownerId, "detail", id] as const,
  care: (ownerId: string, id: string) => ["horses", ownerId, "care", id] as const,
};

/** Relire à la navigation, au retour réseau et au focus sans masquer un refus par des reprises. */
export function useHorses() {
  const { session } = useAuth();
  return useQuery({
    queryKey: horseKeys.list(session?.user.id ?? ""),
    queryFn: ({ signal }) => listHorses(signal),
    enabled: session !== null,
    retry: false,
    staleTime: 0,
  });
}

/** Charger la fiche réelle pour consultation et préremplissage de la modification. */
export function useHorse(id: string) {
  const { session } = useAuth();
  return useQuery({
    queryKey: horseKeys.detail(session?.user.id ?? "", id),
    queryFn: ({ signal }) => getHorse(id, signal),
    enabled: session !== null,
    retry: false,
    staleTime: 0,
  });
}

/**
 * Publier les champs renvoyés par le serveur, puis ouvrir la fiche et notifier.
 * Une panne garde la saisie locale. Aucune mutation n'est rejouée automatiquement :
 * après un délai réseau, son effet sur le serveur peut être encore inconnu.
 */
export function useSaveHorse(id?: string) {
  const { session } = useAuth();
  const client = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const alive = useRef(false);
  const ownerId = session?.user.id ?? "";
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  return useMutation({
    mutationFn: (input: HorseInput) =>
      id === undefined ? createHorse(input) : updateHorse(id, input),
    retry: false,
    onSuccess: async (horse) => {
      const isCurrent = () =>
        alive.current &&
        client.getQueryData<AuthSession | null>(SESSION_QUERY_KEY)?.user.id === ownerId;
      if (!isCurrent()) return;
      // Une ancienne lecture, même lancée avant le PUT, ne doit pas écraser la
      // fiche qui vient d'être confirmée. Recontrôler après cette attente couvre logout.
      await client.cancelQueries({ queryKey: horseKeys.all(ownerId) });
      if (!isCurrent()) return;
      client.setQueryData(horseKeys.detail(ownerId, horse.id), horse);
      client.setQueryData<Horse[]>(horseKeys.list(ownerId), (previous) =>
        previous === undefined
          ? undefined
          : [...previous.filter((item) => item.id !== horse.id), horse],
      );
      // La liste déjà connue contient immédiatement la fiche confirmée. La marquer
      // périmée déclenche une lecture serveur au prochain accès pour retrouver aussi
      // son ordre et les éventuelles modifications d'un autre onglet.
      void client.invalidateQueries({ queryKey: horseKeys.list(ownerId), refetchType: "none" });
      toast.success(
        id === undefined
          ? "Votre cheval a été ajouté avec succès."
          : "La fiche de votre cheval a été modifiée avec succès.",
      );
      navigate(`/mes-chevaux/${horse.id}`, { replace: true });
    },
  });
}

/** Retirer les données après le 204, puis revenir au carnet du même compte. */
export function useDeleteHorse(id: string) {
  const { session } = useAuth();
  const client = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const alive = useRef(false);
  const ownerId = session?.user.id ?? "";
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  return useMutation({
    mutationFn: () => deleteHorse(id),
    retry: false,
    onSuccess: async () => {
      const isCurrent = () =>
        alive.current &&
        client.getQueryData<AuthSession | null>(SESSION_QUERY_KEY)?.user.id === ownerId;
      if (!isCurrent()) return;
      // Une lecture commencée avant la suppression ne doit pas réinsérer le cheval.
      // Recontrôler le compte après l'annulation couvre aussi une déconnexion simultanée.
      await client.cancelQueries({ queryKey: horseKeys.all(ownerId) });
      if (!isCurrent()) return;
      client.removeQueries({ queryKey: horseKeys.detail(ownerId, id), exact: true });
      client.removeQueries({ queryKey: horseKeys.care(ownerId, id) });
      // Les vues de tous les chevaux contiennent aussi ses soins supprimés en cascade.
      client.removeQueries({ queryKey: horseKeys.care(ownerId, "all") });
      // Les échéances du compte comprennent aussi les rappels retirés par cascade.
      client.removeQueries({ queryKey: [...horseKeys.all(ownerId), "reminders"] });
      // Les dépenses agrégées incluent aussi les soins supprimés avec ce cheval.
      client.removeQueries({ queryKey: [...horseKeys.all(ownerId), "expenses"] });
      client.setQueryData<Horse[]>(horseKeys.list(ownerId), (previous) =>
        previous?.filter((horse) => horse.id !== id),
      );
      void client.invalidateQueries({ queryKey: horseKeys.list(ownerId), refetchType: "none" });
      toast.success("Votre cheval a été supprimé.");
      navigate("/mes-chevaux", { replace: true });
    },
  });
}
