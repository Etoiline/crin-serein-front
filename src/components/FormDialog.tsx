/**
 * Présenter les ajouts dans une modale native, défilable et accessible au clavier.
 * Une écriture verrouille la fermeture ; le démontage libère le fond et rend le focus.
 *
 * Le parent reste responsable de la soumission et transmet l'état d'attente au cadre
 * commun. Les effets d'ouverture et de nettoyage doivent rester symétriques pour préserver
 * le focus et le défilement, y compris si une navigation démonte le formulaire.
 */
import { useEffect, useId, useRef } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

import "./form-dialog.css";

/** Garder le formulaire et ses erreurs dans le même dialogue pendant toute la saisie. */
export function FormDialog({
  title,
  titleId,
  pending,
  onClose,
  children,
}: {
  title: string;
  titleId?: string;
  pending: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const generatedId = useId();
  const headingId = titleId ?? `form-dialog-${generatedId}`;
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const trigger = document.activeElement;
    element.showModal();
    element
      .querySelector<HTMLElement>(
        "input:not(:disabled), select:not(:disabled), textarea:not(:disabled)",
      )
      ?.focus();
    return () => {
      if (element.open) element.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, []);
  useEffect(() => {
    if (pending) dialog.current?.focus();
  }, [pending]);

  return createPortal(
    <dialog
      ref={dialog}
      className="form-dialog"
      aria-labelledby={headingId}
      aria-busy={pending}
      tabIndex={-1}
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const controls = event.currentTarget.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled):not([type="radio"]), input[type="radio"]:checked:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]',
        );
        const first = controls[0];
        const last = controls[controls.length - 1];
        const active = document.activeElement;
        if (!first) {
          event.preventDefault();
          dialog.current?.focus();
        } else if (event.shiftKey && (active === first || active === dialog.current)) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && (active === last || active === dialog.current)) {
          event.preventDefault();
          first.focus();
        }
      }}
    >
      <div className="form-dialog-heading">
        <h2 id={headingId}>{title}</h2>
        <button className="form-dialog-close" type="button" disabled={pending} onClick={onClose}>
          Fermer
        </button>
      </div>
      <div className="form-dialog-content">{children}</div>
    </dialog>,
    document.body,
  );
}
