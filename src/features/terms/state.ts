/**
 * Partager le format des dates et les gardes contre les réponses d'un ancien compte.
 *
 * Les dates de publication et de preuve sont affichées en Europe/Paris pour conserver un
 * repère commun. La garde de réponse vérifie à la fois le montage, l'identité courante du
 * cache et, pour l'administration, le rôle encore confirmé.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import type { AuthSession } from "../auth/api";
import { SESSION_QUERY_KEY, useAuth } from "../auth/context";

/**
 * Partager le repère français de lecture des horodatages de publication et d'accord.
 * Le fuseau Europe/Paris reste explicite, indépendamment du fuseau local du navigateur.
 */
export const termsDate = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "Europe/Paris",
});

/** Ne pas appliquer une réponse après déconnexion, changement de compte ou de rôle. */
export function useTermsOwner(admin = false) {
  const { session } = useAuth();
  const owner = session?.user.id ?? "";
  const client = useQueryClient();
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  return {
    owner,
    isCurrent: () => {
      const current = client.getQueryData<AuthSession | null>(SESSION_QUERY_KEY);
      return (
        alive.current && current?.user.id === owner && (!admin || current.user.role === "admin")
      );
    },
  };
}
