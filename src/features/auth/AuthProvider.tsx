/**
 * Piloter une seule source d'identité, issue du serveur et portée par TanStack Query.
 * Le cookie reste inaccessible à React. Toute transition de compte annule les lectures
 * puis retire les caches privés avant de publier la nouvelle identité. Les onglets se
 * signalent un changement sans échanger de compte ni de secret, puis relisent /me.
 *
 * Le nettoyage précède la publication de la nouvelle session pour éviter un rendu mêlant
 * deux comptes. Un événement interonglets est seulement une invitation à relire le
 * serveur ; il n'est pas lui-même une preuve de connexion ou de déconnexion.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";
import type { PropsWithChildren } from "react";

import { SESSION_EXPIRED_EVENT, TERMS_REQUIRED_EVENT } from "../../lib/api/client";
import { getSession, logOut } from "./api";
import type { AuthSession, UserRole } from "./api";
import { AuthContext, SESSION_QUERY_KEY } from "./context";

/** Fournir la restauration initiale, les transitions et la synchronisation des onglets. */
export function AuthProvider({ children }: PropsWithChildren) {
  const client = useQueryClient();
  // La ref mémorise l'identité dont les caches ont déjà été nettoyés, sans créer
  // une deuxième session React ni provoquer un rendu avant la fin de la transition.
  const identity = useRef<string | null>(null);
  const role = useRef<UserRole | null>(null);
  const termsRequired = useRef(false);
  const renderedOwner = useRef<string | null>(null);
  const renderedRole = useRef<UserRole | null>(null);
  const channel = useRef<BroadcastChannel | null>(null);

  /**
   * Annuler avant suppression évite qu'une réponse de l'ancien compte repeuple le cache.
   * Seule auth/me est conservée ; préserver tout le préfixe auth pourrait laisser des
   * préférences privées. Les résultats et variables des mutations sont aussi retirés.
   */
  const clearPrivateData = useCallback(async () => {
    const privateQuery = (query: { queryKey: readonly unknown[] }) =>
      !(query.queryKey.length === 2 && query.queryKey[0] === "auth" && query.queryKey[1] === "me");
    await client.cancelQueries({ predicate: privateQuery });
    client.removeQueries({ predicate: privateQuery });
    client.getMutationCache().clear();
  }, [client]);

  // Suspendre aussi la lecture /me en cours avant une connexion ou une déconnexion :
  // sa réponse tardive ne doit pas remplacer la nouvelle session par l'ancien compte.
  const replaceSession = useCallback(
    async (session: AuthSession | null) => {
      await client.cancelQueries({ queryKey: SESSION_QUERY_KEY });
      await clearPrivateData();
      identity.current = session?.user.id ?? null;
      role.current = session?.user.role ?? null;
      termsRequired.current = session?.terms_acceptance_required ?? false;
      client.setQueryData(SESSION_QUERY_KEY, session);
    },
    [client, clearPrivateData],
  );

  const query = useQuery({
    queryKey: SESSION_QUERY_KEY,
    queryFn: async ({ signal }) => {
      const session = await getSession(signal);
      // Recontrôler l'annulation après réception et avant les effets de cache protège
      // aussi des transports qui résolvent leur promesse malgré un signal abandonné.
      // Une ancienne lecture annulée ne doit pas purger les données du nouveau compte.
      signal.throwIfAborted();
      // Attendre la purge avant de retourner l'identité empêche React d'afficher le
      // nouveau compte avec des données encore associées au précédent.
      // Une rétrogradation du même compte retire aussi les listes réservées aux
      // administrateurs, avant que la nouvelle identité soit publiée à l'écran.
      if (
        identity.current !== (session?.user.id ?? null) ||
        role.current !== (session?.user.role ?? null) ||
        termsRequired.current !== (session?.terms_acceptance_required ?? false)
      ) {
        await clearPrivateData();
        identity.current = session?.user.id ?? null;
        role.current = session?.user.role ?? null;
        termsRequired.current = session?.terms_acceptance_required ?? false;
      }
      return session;
    },
    // La restauration est recontrôlée au retour sur l'onglet et au retour du réseau.
    // Un échec reste visible et relançable par l'utilisateur, sans boucle silencieuse.
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });

  useEffect(() => {
    const nextOwner = query.data?.user.id ?? null;
    const nextRole = query.data?.user.role ?? null;
    const previousOwner = renderedOwner.current;
    const previousRole = renderedRole.current;
    renderedOwner.current = nextOwner;
    renderedRole.current = nextRole;
    const demoted = previousOwner === nextOwner && previousRole === "admin" && nextRole !== "admin";
    if (previousOwner === null || (previousOwner === nextOwner && !demoted)) return;
    // La purge initiale peut notifier un composant encore monté, dont l'observateur
    // recrée alors sa clé. Après le changement rendu, les anciennes pages sont
    // démontées : retirer ces restes sans toucher au cache d'un nouveau compte.
    // Une rétrogradation cible seulement les restes administratifs du même compte.
    const previousQueries = {
      predicate: (item: { queryKey: readonly unknown[] }) =>
        item.queryKey.includes(previousOwner) && (!demoted || item.queryKey[0] === "admin"),
    };
    void client.cancelQueries(previousQueries).then(() => {
      if (identity.current !== previousOwner || (demoted && role.current !== "admin")) {
        client.removeQueries(previousQueries);
      }
    });
  }, [client, query.data?.user.id, query.data?.user.role]);

  useEffect(() => {
    const expired = () => {
      void replaceSession(null);
    };
    const changed = () => {
      // Les cookies sont partagés entre onglets. Un message « changed » n'indique
      // jamais qui est connecté : retirer l'ancien contexte puis relire le serveur
      // évite de faire confiance au contenu de ce canal pour établir une identité.
      void replaceSession(null).then(() =>
        client.invalidateQueries({ queryKey: SESSION_QUERY_KEY }),
      );
    };
    const requireTerms = () => {
      const current = client.getQueryData<AuthSession | null>(SESSION_QUERY_KEY);
      if (!current || current.terms_acceptance_required) return;
      // Suspendre les pages métier dès le refus, puis confirmer le statut par /me.
      void replaceSession({ ...current, terms_acceptance_required: true }).then(() =>
        client.invalidateQueries({ queryKey: SESSION_QUERY_KEY }),
      );
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, expired);
    window.addEventListener(TERMS_REQUIRED_EVENT, requireTerms);
    if (typeof BroadcastChannel !== "undefined") {
      channel.current = new BroadcastChannel("crin-auth");
      channel.current.onmessage = changed;
    }
    // Retirer écouteur et canal au démontage, y compris lors des cycles de vérification
    // de StrictMode, évite des notifications multiples ou des ressources conservées.
    return () => {
      window.removeEventListener(SESSION_EXPIRED_EVENT, expired);
      window.removeEventListener(TERMS_REQUIRED_EVENT, requireTerms);
      channel.current?.close();
      channel.current = null;
    };
  }, [client, replaceSession]);

  /** Accepter uniquement une session validée après le succès réel du POST de connexion. */
  const acceptLogin = async (session: AuthSession) => {
    await replaceSession(session);
    // Ne transmettre aucune identité ni aucun secret aux autres onglets.
    channel.current?.postMessage("changed");
  };

  /** Refléter une fermeture déjà confirmée et inviter les autres onglets à relire /me. */
  const forgetSession = async () => {
    await replaceSession(null);
    channel.current?.postMessage("changed");
  };

  // Si le serveur refuse la déconnexion ou que le réseau échoue, l'identité n'est
  // pas effacée et l'appelant affiche l'échec : le cookie pourrait encore fonctionner.
  const logout = async () => {
    await logOut();
    await forgetSession();
  };

  return (
    <AuthContext.Provider
      value={{
        session: query.data ?? null,
        status: query.isPending ? "loading" : query.isError ? "error" : "ready",
        refresh: () => {
          void query.refetch();
        },
        acceptLogin,
        logout,
        forgetSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
