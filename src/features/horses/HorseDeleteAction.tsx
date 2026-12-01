/**
 * Confirmer la suppression définitive de la fiche, de ses soins et rappels, puis attendre le serveur.
 * Le dialogue natif rend le reste de la page inactif et garde le clavier dans la
 * confirmation. Annuler reçoit le focus initial ; l'attente bloque toute fermeture.
 *
 * La confirmation annonce les dépendances supprimées avec le cheval pour éclairer l'action
 * définitive. Les effets de navigation, de cache et de notification attendent le serveur
 * et restent associés au compte qui a lancé l'opération.
 */
import { useEffect, useRef, useState } from "react";

import { ApiError } from "../../lib/api/client";
import type { Horse } from "./api";
import { useDeleteHorse } from "./queries";

/** Conserver le cheval et le dialogue sur erreur, sans annoncer de suppression locale. */
export function HorseDeleteAction({ horse }: { horse: Horse }) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const mutation = useDeleteHorse(horse.id);

  useEffect(() => {
    if (!open) return;
    const element = dialog.current;
    const returnFocus = trigger.current;
    element?.showModal();
    cancelButton.current?.focus();
    return () => {
      element?.close();
      if (returnFocus?.isConnected) returnFocus.focus();
    };
  }, [open]);

  useEffect(() => {
    // Les boutons désactivés ne portent plus le focus : garder un repère dans le dialogue.
    if (mutation.isPending) dialog.current?.focus();
  }, [mutation.isPending]);

  const dismiss = () => {
    if (!mutation.isPending) setOpen(false);
  };

  return (
    <div className="horse-delete-action">
      <button
        ref={trigger}
        type="button"
        className="danger-button"
        disabled={mutation.isPending}
        onClick={() => {
          mutation.reset();
          setOpen(true);
        }}
      >
        Supprimer le cheval
      </button>
      <dialog
        ref={dialog}
        className="horse-delete-dialog"
        aria-labelledby="horse-delete-title"
        aria-describedby="horse-delete-description"
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key !== "Tab") return;
          // Boucler les deux actions empêche le focus de partir vers le navigateur.
          if (mutation.isPending) {
            event.preventDefault();
          } else if (
            event.shiftKey &&
            (document.activeElement === cancelButton.current ||
              document.activeElement === event.currentTarget)
          ) {
            event.preventDefault();
            confirmButton.current?.focus();
          } else if (!event.shiftKey && document.activeElement === confirmButton.current) {
            event.preventDefault();
            cancelButton.current?.focus();
          }
        }}
        onCancel={(event) => {
          // Échap annule la confirmation ; une demande déjà envoyée doit attendre sa réponse.
          event.preventDefault();
          dismiss();
        }}
      >
        <h2 id="horse-delete-title">Supprimer « {horse.name} » ?</h2>
        <p id="horse-delete-description">
          La fiche de {horse.name}, ses rappels et tout son historique de soins seront supprimés.
          Cette action est définitive.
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
        <div className="horse-delete-dialog-actions">
          <button
            ref={cancelButton}
            type="button"
            className="primary-button"
            disabled={mutation.isPending}
            onClick={dismiss}
          >
            Annuler
          </button>
          <button
            ref={confirmButton}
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
    </div>
  );
}
