/** Fournir un cache de requêtes stable pendant toute la durée de vie de l'application. */
import { QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import type { PropsWithChildren } from "react";

import { createQueryClient } from "../lib/query-client";

export function AppProviders({ children }: PropsWithChildren) {
  // Créer le client une seule fois, sans partager de cache entre applications ou tests.
  const [client] = useState(createQueryClient);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
