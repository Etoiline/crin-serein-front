/**
 * Isoler les agrégats par compte et sélection, sous le préfixe privé du carnet.
 * Les écritures des soins et la suppression d'un cheval invalident aussi ces sommes.
 *
 * Le préfixe du carnet permet d'invalider le bilan avec les autres données du responsable.
 * L'année doit être valide avant activation de la lecture ; le cache ne doit pas proposer
 * les sommes d'un filtre précédent comme résultat de la nouvelle sélection.
 */
import { useQuery } from "@tanstack/react-query";

import { useAuth } from "../auth/context";
import { horseKeys } from "../horses/queries";
import { getExpenses } from "./api";

/**
 * Rattacher les agrégats au carnet du responsable puis aux filtres de consultation.
 * Le préfixe commun permet aux mutations de soins ou de chevaux d'invalider les bilans dépendants.
 */
export const expenseKeys = {
  all: (ownerId: string) => [...horseKeys.all(ownerId), "expenses"] as const,
  summary: (ownerId: string, horseId: string, typeId: string, year: number | null) =>
    [...expenseKeys.all(ownerId), horseId, typeId, year] as const,
};

/** Ne jamais présenter les sommes d'un ancien filtre pendant la nouvelle lecture. */
export function useExpenses(
  horseId: string,
  typeId: string,
  year: number | null,
  enabled: boolean,
) {
  const { session } = useAuth();
  return useQuery({
    queryKey: expenseKeys.summary(session?.user.id ?? "", horseId, typeId, year),
    queryFn: ({ signal }) => getExpenses(horseId, typeId, year!, signal),
    enabled: session !== null && year !== null && enabled,
    retry: false,
    staleTime: 0,
  });
}
