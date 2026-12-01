/**
 * Définir le contrat React de l'identité et des transitions de session.
 * Ce fichier partage types, contexte et hook sans effectuer de requête. AuthProvider
 * possède le cache et les effets ; les pages utilisent ce contrat pour attendre les
 * transitions, sans gérer directement les cookies ou un second état d'identité.
 *
 * SESSION_QUERY_KEY désigne l'unique lecture d'identité ; les pages ne doivent pas créer
 * une seconde copie autonome de session. Les transitions renvoient des promesses pour que
 * leurs appelants puissent attendre le retrait des anciennes données privées.
 */
import { createContext, useContext } from "react";
import type { AuthSession } from "./api";

/**
 * Identifier la lecture canonique de /auth/me dans le cache partagé.
 * La purge des données privées préserve cette clé exacte, sans préserver tout le préfixe auth.
 */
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

/**
 * Relier les consommateurs à l'unique fournisseur de session du montage React.
 * La valeur nulle permet au hook useAuth de détecter un fournisseur manquant.
 */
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
