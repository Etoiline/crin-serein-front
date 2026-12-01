/**
 * Présenter les pages d'une journée dans un dialogue natif et rendre le focus à son lien.
 *
 * Le dialogue reçoit le contenu paginé depuis son parent et ne duplique pas la lecture des
 * rappels. Au démontage, le lien d'ouverture est prioritaire pour le focus ; le bouton du
 * jour sert de repli si une actualisation a retiré ce lien.
 */
import { useEffect, useRef } from "react";
import type { ReactNode, RefObject } from "react";

import { calendarDayLabel } from "./calendar";

/**
 * Encadrer le contenu paginé d'une journée par un dialogue natif accessible.
 * opener retrouve le focus à la fermeture ; fallbackFocus sert si ce lien a disparu après actualisation.
 * Le parent fournit les enfants et conserve la responsabilité des lectures et de la fermeture.
 */
export function ReminderDayDialog({
  id,
  day,
  total,
  children,
  opener,
  fallbackFocus,
  onClose,
}: {
  id: string;
  day: string;
  total: number;
  children: ReactNode;
  opener: HTMLAnchorElement;
  fallbackFocus: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const element = dialog.current;
    const returnDay = fallbackFocus.current;
    element?.showModal();
    close.current?.focus();
    return () => {
      element?.close();
      // Une actualisation peut retirer le lien si la journée n'a plus d'autres rappels.
      if (opener.isConnected) opener.focus();
      else if (returnDay?.isConnected) returnDay.focus();
    };
  }, [opener, fallbackFocus]);

  return (
    <dialog
      ref={dialog}
      id={id}
      className="reminder-day-dialog"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-count`}
      tabIndex={-1}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const buttons =
          event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        if (
          event.shiftKey &&
          (document.activeElement === first || document.activeElement === dialog.current)
        ) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }}
    >
      <div className="reminder-day-dialog-heading">
        <div>
          <h2 id={`${id}-title`}>Rappels du {calendarDayLabel(day)}</h2>
          <p id={`${id}-count`}>
            {total} {total === 1 ? "rappel" : "rappels"}
          </p>
        </div>
        <button ref={close} type="button" className="reminder-secondary-button" onClick={onClose}>
          Fermer
        </button>
      </div>
      {children}
    </dialog>
  );
}
