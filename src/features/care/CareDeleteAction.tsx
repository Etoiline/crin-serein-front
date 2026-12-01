/**
 * Nommer le soin avant une suppression définitive et attendre le 204 du serveur.
 * Le dialogue garde le clavier, place d'abord le focus sur Annuler et conserve
 * le soin sur erreur. Une demande envoyée reste verrouillée jusqu'à sa réponse.
 *
 * Le parent reçoit la suppression seulement après confirmation de l'API, puis les hooks
 * actualisent historique et calculs dépendants. Les chemins d'annulation et d'échec
 * conservent le contexte de consultation pour permettre une nouvelle tentative.
 */
import { useEffect, useId, useRef, useState } from "react";

import { ApiError } from "../../lib/api/client";
import { careDateLabel } from "./api";
import type { CareEvent } from "./api";
import { useDeleteCareEvent } from "./queries";

/** Revenir au déclencheur, ou à l'ajout si la suppression vient de retirer la ligne. */
export function CareDeleteAction({
  care,
  label,
  horseName,
  disabled = false,
  fallbackFocus,
  onDeleted,
}: {
  care: CareEvent;
  label: string;
  horseName: string;
  disabled?: boolean;
  fallbackFocus: () => void;
  onDeleted?: (() => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const prefix = `care-delete-${useId()}`;
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const confirm = useRef<HTMLButtonElement>(null);
  const mutation = useDeleteCareEvent(care.horse_id, care.id, onDeleted);
  useEffect(() => {
    if (!open) return;
    const element = dialog.current;
    const returnFocus = trigger.current;
    element?.showModal();
    cancel.current?.focus();
    return () => {
      element?.close();
      if (returnFocus?.isConnected) returnFocus.focus();
      else fallbackFocus();
    };
  }, [open, fallbackFocus]);
  useEffect(() => {
    if (mutation.isPending) dialog.current?.focus();
  }, [mutation.isPending]);

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="care-secondary-button care-delete-button"
        disabled={disabled}
        aria-label={`Supprimer le soin ${label} du ${careDateLabel(care.care_date)}`}
        onClick={() => {
          mutation.reset();
          setOpen(true);
        }}
      >
        Supprimer
      </button>
      <dialog
        ref={dialog}
        className="care-delete-dialog"
        tabIndex={-1}
        aria-labelledby={`${prefix}-title`}
        aria-describedby={`${prefix}-description`}
        onCancel={(event) => {
          event.preventDefault();
          if (!mutation.isPending) setOpen(false);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Tab") return;
          if (mutation.isPending) event.preventDefault();
          else if (
            event.shiftKey &&
            (document.activeElement === cancel.current || document.activeElement === dialog.current)
          ) {
            event.preventDefault();
            confirm.current?.focus();
          } else if (!event.shiftKey && document.activeElement === confirm.current) {
            event.preventDefault();
            cancel.current?.focus();
          }
        }}
      >
        <h2 id={`${prefix}-title`}>Supprimer ce soin ?</h2>
        <p id={`${prefix}-description`}>
          Le soin {label} du {careDateLabel(care.care_date)} pour {horseName} sera supprimé. Cette
          action est définitive.
        </p>
        {mutation.isError && (
          <p className="form-message form-error" role="alert">
            {mutation.error instanceof ApiError
              ? mutation.error.message
              : "La suppression n’a pas pu être confirmée. Réessayez."}
          </p>
        )}
        {mutation.isPending && (
          <p className="field-help" role="status">
            Suppression en cours…
          </p>
        )}
        <div className="care-actions">
          <button
            ref={cancel}
            type="button"
            className="primary-button"
            disabled={mutation.isPending}
            onClick={() => setOpen(false)}
          >
            Annuler
          </button>
          <button
            ref={confirm}
            type="button"
            className="danger-button"
            disabled={mutation.isPending}
            onClick={() => {
              if (!mutation.isPending) mutation.mutate();
            }}
          >
            {mutation.isPending ? "Suppression en cours…" : "Supprimer définitivement"}
          </button>
        </div>
      </dialog>
    </>
  );
}
