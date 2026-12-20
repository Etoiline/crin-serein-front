/**
 * Confirmer une suppression définitive dans un dialogue natif.
 *
 * La page peut se rafraîchir pendant la confirmation. Le titre, la description et
 * la révision sont donc capturés ensemble au clic. L'identifiant reste celui du
 * composant, que la page remonte lorsqu'elle change de cheval ou de soin.
 */
import { useMutation } from "@tanstack/react-query";
import type { UseMutationResult } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";

import { ApiError } from "../lib/api/client";

type Confirmation = {
  title: string;
  description: string;
  revision: string;
};

type DeleteActionProps = {
  trigger: { label: string; className: string; ariaLabel?: string; disabled?: boolean };
  dialogClassName: string;
  actionsClassName: string;
  confirmation: Confirmation;
  mutation: Pick<
    UseMutationResult<void, Error, string>,
    "mutate" | "error" | "isPending" | "reset"
  >;
  conflictMessage: string;
  reloadLabel: string;
  onReload: () => Promise<boolean>;
  fallbackFocus?: () => void;
};

/** Laisser à chaque domaine les invalidations du cache et la navigation après le 204. */
export function DeleteAction({
  trigger,
  dialogClassName,
  actionsClassName,
  confirmation,
  mutation,
  conflictMessage,
  reloadLabel,
  onReload,
  fallbackFocus,
}: DeleteActionProps) {
  const [target, setTarget] = useState<Confirmation>();
  const prefix = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const confirm = useRef<HTMLButtonElement>(null);
  const error = mutation.error instanceof ApiError ? mutation.error : null;
  const conflict = error?.status === 409;
  const mustReload = conflict || error?.status === 404;

  // Après un conflit, une nouvelle lecture réussie ferme la confirmation périmée.
  // Une panne de lecture garde le dialogue ouvert. Aucun résultat de lecture ne
  // déclenche un deuxième DELETE, il faut rouvrir le dialogue et confirmer.
  const reload = useMutation({
    mutationFn: onReload,
    retry: false,
    onSuccess: (loaded) => {
      if (loaded) setTarget(undefined);
    },
  });
  const pending = mutation.isPending || reload.isPending;

  useEffect(() => {
    if (!target) return;
    const element = dialog.current;
    const returnFocus = button.current;
    element?.showModal();
    return () => {
      element?.close();
      if (returnFocus?.isConnected) returnFocus.focus();
      else fallbackFocus?.();
    };
  }, [target, fallbackFocus]);

  useEffect(() => {
    // Les boutons sont inactifs pendant une requête. À la fin, le focus
    // revient sur l'action sans danger, même si le second bouton a changé.
    if (!target) return;
    if (pending) dialog.current?.focus();
    else cancel.current?.focus();
  }, [target, pending]);

  return (
    <>
      <button
        ref={button}
        type="button"
        className={trigger.className}
        aria-label={trigger.ariaLabel}
        disabled={trigger.disabled || pending}
        onClick={() => {
          mutation.reset();
          reload.reset();
          setTarget(confirmation);
        }}
      >
        {trigger.label}
      </button>
      {target && (
        <dialog
          ref={dialog}
          className={dialogClassName}
          tabIndex={-1}
          aria-labelledby={`${prefix}-title`}
          aria-describedby={`${prefix}-description`}
          aria-busy={pending}
          onCancel={(event) => {
            // Échap ne peut pas annuler une suppression déjà transmise au serveur.
            event.preventDefault();
            if (!pending) setTarget(undefined);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Tab") return;
            if (pending) event.preventDefault();
            else if (
              event.shiftKey &&
              (document.activeElement === cancel.current ||
                document.activeElement === dialog.current)
            ) {
              event.preventDefault();
              confirm.current?.focus();
            } else if (!event.shiftKey && document.activeElement === confirm.current) {
              event.preventDefault();
              cancel.current?.focus();
            }
          }}
        >
          <h2 id={`${prefix}-title`}>{target.title}</h2>
          <p id={`${prefix}-description`}>{target.description}</p>
          {mutation.error && (
            <p className="form-message form-error" role="alert">
              {conflict
                ? conflictMessage
                : (error?.message ?? "La suppression n’a pas pu être confirmée. Réessayez.")}
            </p>
          )}
          {(reload.isError || reload.data === false) && (
            <p className="form-message form-error" role="alert">
              Le rechargement a échoué. Réessayez.
            </p>
          )}
          {pending && (
            <p className="field-help" role="status">
              {reload.isPending ? "Rechargement en cours…" : "Suppression en cours…"}
            </p>
          )}
          <div className={actionsClassName}>
            <button
              ref={cancel}
              type="button"
              className="primary-button"
              disabled={pending}
              onClick={() => setTarget(undefined)}
            >
              Annuler
            </button>
            <button
              ref={confirm}
              type="button"
              className={mustReload ? "primary-button" : "danger-button"}
              disabled={pending}
              onClick={() => {
                if (pending) return;
                if (mustReload) reload.mutate();
                else mutation.mutate(target.revision);
              }}
            >
              {mustReload
                ? reloadLabel
                : mutation.isPending
                  ? "Suppression en cours…"
                  : "Supprimer définitivement"}
            </button>
          </div>
        </dialog>
      )}
    </>
  );
}
