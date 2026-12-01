/**
 * Composer les fournisseurs dans l'ordre exigé par leurs dépendances.
 * AuthProvider utilise TanStack Query et les pages utilisent React Router : ils
 * partagent un client stable propre à cette application. Les tests peuvent monter
 * une autre arborescence sans hériter d'une identité ou de données d'une autre instance.
 *
 * L'ordre de composition fait partie du contrat : le contexte de session doit accéder au
 * cache et les pages à la navigation. Recréer ces fournisseurs à chaque changement de page
 * ferait perdre les états communs et pourrait déclencher des restaurations inutiles.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import type { PropsWithChildren } from "react";
import { BrowserRouter } from "react-router";

import { AuthProvider } from "../features/auth/AuthProvider";
import { createQueryClient } from "../lib/query-client";

/** Créer le client au premier montage puis conserver son cache lors des rendus suivants. */
export function AppProviders({ children }: PropsWithChildren) {
  // Créer le client une seule fois, sans partager de cache entre applications ou tests.
  const [client] = useState(createQueryClient);
  return (
    <QueryClientProvider client={client}>
      <BrowserRouter>
        <AuthProvider>{children}</AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
