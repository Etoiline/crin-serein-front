/**
 * Définir le contrat React de l'identité et des transitions de session.
 * Ce fichier partage types, contexte et hook sans effectuer de requête. AuthProvider
 * possède le cache et les effets ; les pages utilisent ce contrat pour attendre les
 * transitions, sans gérer directement les cookies ou un second état d'identité.
 */
import { createContext, useContext } from "react";
import type { AuthSession } from "./api";

// Cette clé exacte est la seule lecture préservée lors d'une purge de données.
// Les autres clés, même commençant par « auth », peuvent contenir des données privées.
export const SESSION_QUERY_KEY = ["auth", "me"] as const;

/**
 * Distinguer une restauration en cours, une panne et un résultat connu de /me.
 * En état ready, session=null représente un visiteur. Les méthodes asynchrones
 * permettent d'attendre le nettoyage avant une navigation ou une confirmation UI.
 * forgetSession reflète une révocation déjà confirmée, notamment après récupération.
 */
export interface AuthContextValue {
  session: AuthSession | null;
  status: "loading" | "error" | "ready";
  refresh: () => void;
  acceptLogin: (session: AuthSession) => Promise<void>;
  logout: () => Promise<void>;
  forgetSession: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Lire l'identité partagée dans un composant situé sous AuthProvider.
 * L'erreur explicite révèle une mauvaise composition React pendant le développement.
 * La présence d'une session adapte l'affichage ; l'API contrôle chaque accès privé.
 */
export function useAuth() {
  const value = useContext(AuthContext);
  if (value === null) throw new Error("Le fournisseur de session est absent.");
  return value;
}
