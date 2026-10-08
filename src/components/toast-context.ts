/**
 * Donner aux pages une commande de notification sans les coupler à son affichage.
 * Le toast contient seulement un texte de réussite choisi par l'application ; les
 * réponses brutes du serveur, coordonnées et secrets ne passent pas dans ce contexte.
 * ToastProvider conserve cet état en mémoire au-dessus de la navigation des pages.
 */
import { createContext, useContext } from "react";

/** Déclencher une réussite déjà confirmée, sans donner accès à l'état interne du toast. */
interface ToastContextValue {
  success: (message: string) => void;
}

export const ToastContext = createContext<ToastContextValue | null>(null);

/** Refuser une composition incomplète en développement plutôt que perdre le message. */
export function useToast() {
  const value = useContext(ToastContext);
  if (value === null) throw new Error("Le fournisseur de notifications est absent.");
  return value;
}
