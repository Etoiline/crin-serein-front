/**
 * Modifier le rôle et l'état d'un compte dans un dialogue accessible.
 * Le brouillon reste local jusqu'à la confirmation serveur ; l'attente bloque
 * les changements et la fermeture, et le démontage libère toujours le défilement.
 *
 * La réponse est rapprochée du compte édité avant de confirmer l'action. Une modification
 * de son propre accès demande aussi de relire la session ; un brouillon local ne doit
 * jamais être interprété comme un changement de droits déjà appliqué.
 */
import { useEffect, useId, useRef, useState } from "react";

import type { AdminUser, AdminUserInput } from "./api";

/** Présenter les deux champs éditables et rendre le focus au déclencheur après fermeture. */
export function AdminUserEditDialog({
  user,
  pending,
  error,
  onSave,
  onCancelDeletion,
  onClose,
}: {
  user: AdminUser;
  pending: boolean;
  error: Error | null;
  onSave: (input: AdminUserInput) => void;
  onCancelDeletion: () => void;
  onClose: () => void;
}) {
  const prefix = `admin-edit-${useId()}`;
  const dialog = useRef<HTMLDialogElement>(null);
  const roleInput = useRef<HTMLSelectElement>(null);
  const cancellationInput = useRef<HTMLInputElement>(null);
  const pendingDeletion = user.deletion_scheduled_at != null;
  const [verifiedCancellation, setVerifiedCancellation] = useState(false);
  const [role, setRole] = useState(user.role);
  const [active, setActive] = useState(user.is_active);
  const dirty = pendingDeletion
    ? verifiedCancellation
    : role !== user.role || active !== user.is_active;

  useEffect(() => {
    const element = dialog.current;
    const trigger = document.activeElement;
    const rootOverflow = document.documentElement.style.overflow;
    const bodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    element?.showModal();
    roleInput.current?.focus();
    cancellationInput.current?.focus();
    return () => {
      element?.close();
      document.documentElement.style.overflow = rootOverflow;
      document.body.style.overflow = bodyOverflow;
      if (trigger instanceof HTMLElement && trigger.isConnected && !trigger.matches(":disabled"))
        trigger.focus();
      else document.getElementById("main-content")?.focus();
    };
  }, []);

  useEffect(() => {
    if (pending) dialog.current?.focus();
  }, [pending]);

  return (
    <dialog
      ref={dialog}
      className="admin-edit-dialog"
      aria-labelledby={prefix + "-title"}
      aria-describedby={prefix + "-identity"}
      tabIndex={-1}
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        if (pending) {
          event.preventDefault();
          return;
        }
        // Boucler sur les contrôles réellement disponibles, même si Enregistrer est désactivé.
        const controls = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>(
            "button:not(:disabled), select:not(:disabled), input:not(:disabled)",
          ),
        );
        const first = controls[0];
        const last = controls.at(-1);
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
      <h2 id={prefix + "-title"}>
        {pendingDeletion ? "Annuler la suppression" : "Modifier l’utilisateur"}
      </h2>
      <p className="admin-edit-identity" id={prefix + "-identity"}>
        {user.display_name && (
          <strong>
            {user.display_name}
            <br />
          </strong>
        )}
        {user.email}
      </p>
      <form
        aria-label={pendingDeletion ? "Annuler la suppression" : "Modifier l’utilisateur"}
        onSubmit={(event) => {
          event.preventDefault();
          if (!pending && dirty) {
            if (pendingDeletion) onCancelDeletion();
            else onSave({ role, is_active: active });
          }
        }}
      >
        <fieldset disabled={pending}>
          {pendingDeletion ? (
            <>
              <p>
                Cette action conserve le compte et son carnet, et réactive les accès. L’utilisateur
                devra se connecter à nouveau ; ses anciennes sessions restent fermées.
              </p>
              <label className="checkbox-field">
                <input
                  ref={cancellationInput}
                  type="checkbox"
                  required
                  checked={verifiedCancellation}
                  onChange={(event) => setVerifiedCancellation(event.target.checked)}
                />
                <span>J’ai vérifié la demande d’annulation reçue par email pour ce compte.</span>
              </label>
            </>
          ) : (
            <>
              <div className="form-field">
                <label htmlFor={prefix + "-role"}>Rôle</label>
                <select
                  ref={roleInput}
                  id={prefix + "-role"}
                  value={role}
                  onChange={(event) => {
                    const next: string = event.target.value;
                    if (next === "admin" || next === "user") setRole(next);
                  }}
                >
                  <option value="admin">Admin</option>
                  <option value="user">User</option>
                </select>
              </div>
              <label className="checkbox-field" htmlFor={prefix + "-active"}>
                <input
                  id={prefix + "-active"}
                  type="checkbox"
                  checked={active}
                  aria-describedby={prefix + "-active-help"}
                  onChange={(event) => setActive(event.target.checked)}
                />
                Compte actif
              </label>
              <p className="field-help" id={prefix + "-active-help"}>
                La désactivation ferme les sessions et conserve les données du compte. Une
                réactivation demande une nouvelle connexion.
              </p>
            </>
          )}
        </fieldset>
        {error && (
          <p className="form-message form-error" role="alert">
            {error.message}
          </p>
        )}
        {pending && (
          <p className="field-help" role="status">
            Enregistrement en cours…
          </p>
        )}
        <div className="admin-edit-actions">
          <button className="admin-page-button" type="button" disabled={pending} onClick={onClose}>
            {pendingDeletion ? "Fermer" : "Annuler"}
          </button>
          <button className="primary-button" type="submit" disabled={pending || !dirty}>
            {pending ? "Enregistrement…" : pendingDeletion ? "Conserver le compte" : "Enregistrer"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
