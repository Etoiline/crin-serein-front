/**
 * Afficher une notification de réussite commune aux pages, sans dépendance externe.
 * Le fournisseur reste monté pendant la navigation et garde au plus un message :
 * une nouvelle réussite remplace la précédente. Aucun message n'est persisté ou
 * partagé entre onglets. La fermeture automatique respecte lecture et interaction.
 *
 * Le temps de lecture tient compte du survol et du focus afin qu'une interaction ne fasse
 * pas disparaître prématurément le message. Les erreurs restent près de l'action
 * concernée ; les hooks de mutation déclenchent ce contexte après une écriture confirmée.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { PropsWithChildren } from "react";

import { ToastContext } from "./toast-context";

// Six secondes laissent le temps de lire les textes courts. Survol, focus clavier
// ou onglet masqué suspendent la fermeture ; le retour donne une nouvelle durée entière.
const DISPLAY_SECONDS = 6;

interface SuccessNotification {
  id: number;
  message: string;
}

/**
 * Présenter le message sans déplacer le focus ni interrompre un lecteur d'écran.
 * Seul le texte porte role=status ; le bouton de fermeture n'entre pas dans
 * l'annonce. Le démontage retire délai et écouteur, y compris sous StrictMode.
 */
function SuccessToast({
  notification,
  onDismiss,
}: {
  notification: SuccessNotification;
  onDismiss: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(document.visibilityState === "hidden");

  useEffect(() => {
    const updateVisibility = () => setHidden(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", updateVisibility);
    return () => document.removeEventListener("visibilitychange", updateVisibility);
  }, []);

  useEffect(() => {
    if (hovered || focused || hidden) return;
    const timeout = window.setTimeout(onDismiss, DISPLAY_SECONDS * 1_000);
    return () => window.clearTimeout(timeout);
  }, [hovered, focused, hidden, onDismiss]);

  return (
    <div
      className="success-toast"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(event) => {
        // Un déplacement entre éléments du toast conserve la pause clavier.
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      <svg
        className="toast-success-icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        aria-hidden="true"
        focusable="false"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="m8 12 3 3 5-6" />
      </svg>
      <p role="status" aria-label="Modification réussie" aria-live="polite" aria-atomic="true">
        {notification.message}
      </p>
      <button
        type="button"
        className="toast-close"
        aria-label="Fermer la notification de réussite"
        onClick={onDismiss}
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
          focusable="false"
        >
          <path d="m6 6 12 12M18 6 6 18" />
        </svg>
      </button>
    </div>
  );
}

/** Conserver l'annonce lors d'un retour au compte et remplacer proprement l'ancien délai. */
export function ToastProvider({ children }: PropsWithChildren) {
  const [notification, setNotification] = useState<SuccessNotification | null>(null);
  const nextId = useRef(0);
  const success = useCallback((message: string) => {
    nextId.current += 1;
    setNotification({ id: nextId.current, message });
  }, []);
  const dismiss = useCallback(() => setNotification(null), []);

  return (
    <ToastContext.Provider value={{ success }}>
      {children}
      <div className="toast-viewport">
        {notification !== null && (
          // La nouvelle clé démonte l'ancien message avec son délai : une fermeture
          // programmée pour une réussite passée ne doit jamais retirer la suivante.
          <SuccessToast key={notification.id} notification={notification} onDismiss={dismiss} />
        )}
      </div>
    </ToastContext.Provider>
  );
}
