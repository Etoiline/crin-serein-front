/** Présenter toute une journée dans un dialogue natif et rendre le focus à son lien. */
import { useEffect, useRef } from "react";
import type { RefObject } from "react";

import type { CareType } from "../care/api";
import type { Horse } from "../horses/api";
import type { CareReminder } from "./api";
import { calendarDayLabel } from "./calendar";
import { ReminderList } from "./ReminderList";

export function ReminderDayDialog({
  id,
  day,
  records,
  horses,
  types,
  fixedHorse,
  opener,
  fallbackFocus,
  onClose,
  onEdit,
}: {
  id: string;
  day: string;
  records: CareReminder[];
  horses: Horse[];
  types: CareType[];
  fixedHorse: boolean;
  opener: HTMLAnchorElement;
  fallbackFocus: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onEdit: (reminder: CareReminder) => void;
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
            {records.length} {records.length === 1 ? "rappel" : "rappels"}
          </p>
        </div>
        <button ref={close} type="button" className="reminder-secondary-button" onClick={onClose}>
          Fermer
        </button>
      </div>
      <ReminderList
        records={records}
        horses={horses}
        types={types}
        fixedHorse={fixedHorse}
        disabled={false}
        onEdit={(reminder) => onEdit(reminder)}
      />
    </dialog>
  );
}
