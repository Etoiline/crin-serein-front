/**
 * Partager les lectures et enregistrer dans le cache uniquement les réponses confirmées.
 * L'UUID du compte sépare les clés privées. AuthProvider conserve la responsabilité
 * du nettoyage général ; une mutation tardive contrôle aussi la page et l'identité
 * avant ses effets pour ne pas recréer des données après ce nettoyage.
 *
 * Les listes, détails et options partagent des préfixes d'invalidation mais gardent des
 * clés adaptées à leur sélection. Après une suppression, les dépendances de soins,
 * dépenses et rappels doivent être rafraîchies avec le carnet concerné.
 */
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router";

import { useToast } from "../../components/toast-context";
import type { AuthSession } from "../auth/api";
import { SESSION_QUERY_KEY, useAuth } from "../auth/context";
import {
  createHorse,
  deleteHorse,
  getHorse,
  listHorseOptions,
  listHorses,
  updateHorse,
} from "./api";
import type { Horse, HorseInput } from "./api";
import { canonicalHorseSearch } from "./search";
import type { HorseSexFilter } from "./search";
import { horseListReturn } from "./navigation";

/** Garder toutes les données d'un carnet sous un préfixe annulable commun. */
export const horseKeys = {
  all: (ownerId: string) => ["horses", ownerId] as const,
  list: (ownerId: string) => ["horses", ownerId, "list"] as const,
  page: (ownerId: string, search = "", sex: HorseSexFilter = "", offset = 0) =>
    ["horses", ownerId, "list", canonicalHorseSearch(search), sex, offset] as const,
  options: (ownerId: string) => ["horses", ownerId, "options"] as const,
  detail: (ownerId: string, id: string) => ["horses", ownerId, "detail", id] as const,
  care: (ownerId: string, id: string) => ["horses", ownerId, "care", id] as const,
};

/**
 * Un nouvel élément soumis à la suppression en cascade change la révision du cheval.
 * La relire depuis le serveur évite de confondre son UUID avec celui du soin ou du
 * rappel. Les sélecteurs ne contiennent que l'identifiant et le nom, tous deux stables.
 */
export function refreshHorseAfterAddition(client: QueryClient, ownerId: string, horseId: string) {
  void client.invalidateQueries({ queryKey: horseKeys.detail(ownerId, horseId), exact: true });
  void client.invalidateQueries({ queryKey: horseKeys.list(ownerId) });
}

/** Partager la même lecture privée entre les sélecteurs et la vérification d'un rappel général. */
export function horseOptionsQuery(ownerId: string) {
  return queryOptions({
    queryKey: horseKeys.options(ownerId),
    queryFn: ({ signal }) => listHorseOptions(signal),
    retry: false,
    staleTime: 0,
  });
}

/** Relire à la navigation, au retour réseau et au focus sans masquer un refus par des reprises. */
export function useHorses() {
  const { session } = useAuth();
  return useQuery({ ...horseOptionsQuery(session?.user.id ?? ""), enabled: session !== null });
}

/** L'historique paginé de la liste est indépendant du répertoire des sélecteurs. */
export function useHorsePage(search: string, sex: HorseSexFilter, offset: number) {
  const { session } = useAuth();
  return useQuery({
    queryKey: horseKeys.page(session?.user.id ?? "", search, sex, offset),
    queryFn: ({ signal }) => listHorses(signal, search, sex, offset),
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
export function useSaveHorse(reference?: Pick<Horse, "id" | "revision">) {
  const id = reference?.id;
  const { session } = useAuth();
  const client = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo = id === undefined ? "/mes-chevaux" : horseListReturn(location.state);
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
      reference === undefined
        ? createHorse(input)
        : updateHorse(reference.id, input, reference.revision),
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
      // Un nom ou un sexe modifié peut déplacer toutes les pages et leurs totaux.
      void client.resetQueries({ queryKey: horseKeys.list(ownerId) });
      void client.resetQueries({ queryKey: horseKeys.options(ownerId) });
      toast.success(
        id === undefined
          ? "Votre cheval a été ajouté avec succès."
          : "La fiche de votre cheval a été modifiée avec succès.",
      );
      navigate(`/mes-chevaux/${horse.id}`, { replace: true, state: { returnTo } });
    },
  });
}

/** Retirer les données après le 204, puis revenir au carnet du même compte. */
export function useDeleteHorse(id: string) {
  const { session } = useAuth();
  const client = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo = horseListReturn(location.state);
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
    // La clé de la fiche reste stable, la révision provient de la confirmation ouverte.
    mutationFn: (revision: string) => deleteHorse(id, revision),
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
      void client.resetQueries({ queryKey: horseKeys.list(ownerId) });
      void client.resetQueries({ queryKey: horseKeys.options(ownerId) });
      toast.success("Votre cheval a été supprimé.");
      navigate(returnTo, { replace: true });
    },
  });
}
