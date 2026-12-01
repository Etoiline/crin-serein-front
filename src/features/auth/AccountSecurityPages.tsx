/**
 * Présenter les actions privées de mot de passe et d'adresse dans l'espace du compte.
 * Les formulaires ne confirment leur réussite qu'après le serveur. Les secrets sont
 * locaux au composant et les mutations ne sont jamais rejouées automatiquement.
 * La nouvelle session validée retire les anciens caches avant de publier l'identité.
 *
 * Le changement d'adresse peut nécessiter deux ouvertures de lien et plusieurs visites.
 * L'interface distingue la demande enregistrée, une seule boîte confirmée et la
 * modification terminée, afin de conserver le bon message et la bonne identité à chaque
 * étape.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router";

import { useToast } from "../../components/toast-context";
import {
  cancelEmailChange,
  changePassword,
  confirmEmailChange,
  getEmailChange,
  requestEmailChange,
} from "./account-api";
import { AuthPanel, ErrorMessage, PasswordFields } from "./AuthPages";
import { useAuth } from "./context";
import { PasswordInput } from "./PasswordInput";
import { passwordError } from "./passwordValidation";
import { useEmailLink } from "./useEmailLink";

// Cette lecture contient une adresse privée : AuthProvider l'annule et la retire
// comme les autres données du compte lors d'une transition de session.
const EMAIL_CHANGE_QUERY_KEY = ["account", "email-change"] as const;

/**
 * Réauthentifier puis changer le mot de passe sans passer par une page publique.
 * La réponse remplace le cookie et conserve ce navigateur ; les autres sessions
 * et liens sont invalidés côté serveur. Les champs sont vidés seulement après succès.
 */
export function PasswordChangePage() {
  const auth = useAuth();
  const toast = useToast();
  const [currentPassword, setCurrentPassword] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [validation, setValidation] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: () => changePassword(currentPassword, password),
    retry: false,
    gcTime: 0,
    onSuccess: async (session) => {
      await auth.acceptLogin(session);
      setCurrentPassword("");
      setPassword("");
      setConfirmation("");
      // La session et ses caches sont déjà remplacés : annoncer seulement cette
      // réussite effective, jamais la soumission ou une erreur de réauthentification.
      toast.success("Votre mot de passe a été modifié avec succès.");
    },
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const problem = passwordError(password, confirmation);
    setValidation(problem);
    if (problem === null && !mutation.isPending) mutation.mutate();
  };
  return (
    <AuthPanel
      title="Votre mot de passe."
      description="Choisissez un nouveau mot de passe. Les autres connexions seront fermées."
    >
      {mutation.isSuccess ? (
        <div className="confirmation-card">
          <h2>Votre mot de passe est modifié.</h2>
          <p>Vous restez connecté sur ce navigateur. Les autres connexions ont été fermées.</p>
          <Link to="/mon-compte">Retour à mon compte</Link>
        </div>
      ) : (
        <form onSubmit={submit} className="auth-form" aria-busy={mutation.isPending}>
          <fieldset disabled={mutation.isPending}>
            <div className="form-field">
              <label htmlFor="current-password">Mot de passe actuel</label>
              <PasswordInput
                id="current-password"
                visibilityLabel="le mot de passe actuel"
                autoComplete="current-password"
                required
                maxLength={256}
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
              />
            </div>
            <PasswordFields
              password={password}
              confirmation={confirmation}
              setPasswordValue={setPassword}
              setConfirmation={setConfirmation}
              label="Nouveau mot de passe"
              visibilityLabel="le nouveau mot de passe"
            />
            <button className="primary-button" type="submit">
              {mutation.isPending ? "Modification en cours…" : "Modifier mon mot de passe"}
            </button>
          </fieldset>
          {validation !== null && (
            <p className="form-message form-error" role="alert">
              {validation}
            </p>
          )}
          <ErrorMessage error={mutation.error} />
        </form>
      )}
      <div className="auth-links">
        <Link to="/mon-compte">Mon compte</Link>
      </div>
    </AuthPanel>
  );
}

/**
 * Demander une adresse et suivre ses deux preuves sans changer l'identité en avance.
 * La lecture privée distingue chargement, panne et absence de demande. Un nouveau
 * formulaire autorisé remplace les anciens liens ; l'annulation attend son propre
 * succès serveur avant de retirer la demande affichée.
 */
export function EmailChangePage() {
  const auth = useAuth();
  const client = useQueryClient();
  const [email, setEmail] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const query = useQuery({
    queryKey: EMAIL_CHANGE_QUERY_KEY,
    queryFn: ({ signal }) => getEmailChange(signal),
    retry: false,
    staleTime: 0,
  });
  const mutation = useMutation({
    mutationFn: () => requestEmailChange(email.trim(), currentPassword),
    retry: false,
    gcTime: 0,
    onSuccess: async () => {
      setCurrentPassword("");
      await client.invalidateQueries({ queryKey: EMAIL_CHANGE_QUERY_KEY });
    },
  });
  const cancellation = useMutation({
    mutationFn: cancelEmailChange,
    retry: false,
    onSuccess: async () => {
      mutation.reset();
      await client.invalidateQueries({ queryKey: EMAIL_CHANGE_QUERY_KEY });
    },
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!mutation.isPending && !cancellation.isPending) {
      // Le résultat de l'annulation précédente ne décrit plus cette nouvelle
      // demande : retirer son message avant d'annoncer le nouvel envoi.
      cancellation.reset();
      mutation.mutate();
    }
  };
  return (
    <AuthPanel
      title="Votre adresse email."
      description="Confirmez le changement depuis votre ancienne et votre nouvelle boîte email."
    >
      <p className="current-email">
        Adresse actuelle : <strong>{auth.session?.user.email}</strong>
      </p>
      {query.isPending ? (
        <p role="status">Lecture de votre demande…</p>
      ) : query.isError ? (
        <div className="form-message form-error">
          <p role="alert">Votre demande ne peut pas être vérifiée.</p>
          <button className="text-button" type="button" onClick={() => void query.refetch()}>
            Réessayer
          </button>
        </div>
      ) : query.data !== null ? (
        <div className="pending-email-card">
          <h2>Changement en attente</h2>
          <p>
            Nouvelle adresse : <strong>{query.data.new_email}</strong>
          </p>
          <ul className="email-confirmations">
            <li>Ancienne boîte : {query.data.old_email_confirmed ? "confirmée" : "à confirmer"}</li>
            <li>Nouvelle boîte : {query.data.new_email_confirmed ? "confirmée" : "à confirmer"}</li>
          </ul>
          <p>
            Liens valables jusqu’au{" "}
            {new Date(query.data.expires_at).toLocaleString("fr-FR", {
              dateStyle: "short",
              timeStyle: "short",
            })}
            .
          </p>
          <button
            type="button"
            className="text-button"
            disabled={mutation.isPending || cancellation.isPending}
            onClick={() => cancellation.mutate()}
          >
            {cancellation.isPending ? "Annulation en cours…" : "Annuler cette demande"}
          </button>
        </div>
      ) : null}
      {mutation.isSuccess && (
        <p className="form-message" role="status">
          Si la nouvelle adresse peut être utilisée, un lien y sera envoyé. Consultez vos deux
          boîtes email pour confirmer le changement.
        </p>
      )}
      {cancellation.isSuccess && (
        <p className="form-message" role="status">
          Votre demande est annulée.
        </p>
      )}
      <form onSubmit={submit} className="auth-form" aria-busy={mutation.isPending}>
        <fieldset disabled={mutation.isPending || cancellation.isPending}>
          <div className="form-field">
            <label htmlFor="new-email">Nouvelle adresse email</label>
            <input
              id="new-email"
              type="email"
              autoComplete="email"
              required
              maxLength={254}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </div>
          <div className="form-field">
            <label htmlFor="current-password">Mot de passe actuel</label>
            <PasswordInput
              id="current-password"
              visibilityLabel="le mot de passe actuel"
              autoComplete="current-password"
              required
              maxLength={256}
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
            />
          </div>
          <button type="submit" className="primary-button">
            {mutation.isPending ? "Demande en cours…" : "Envoyer les liens de confirmation"}
          </button>
        </fieldset>
        <ErrorMessage error={mutation.error} />
        <ErrorMessage error={cancellation.error} />
      </form>
      <p className="field-help">
        Une nouvelle demande remplace les liens précédents. Votre adresse actuelle reste active
        jusqu’aux deux confirmations.
      </p>
      <div className="auth-links">
        <Link to="/mon-compte">Mon compte</Link>
      </div>
    </AuthPanel>
  );
}

/** Capturer le lien privé seulement après identification, sans le consommer à l'ouverture. */
export function EmailChangeConfirmationPage() {
  const link = useEmailLink();
  return <EmailChangeConfirmationForm key={link.key} token={link.token} />;
}

/**
 * Consommer la preuve par un clic du compte concerné. La première confirmation
 * garde l'adresse actuelle ; la dernière publie seulement la session renvoyée par
 * le commit. Une nouvelle ouverture remet le résultat et le secret local à zéro.
 */
function EmailChangeConfirmationForm({ token }: { token: string }) {
  const auth = useAuth();
  const toast = useToast();
  const valid = /^[A-Za-z0-9_-]{43}$/.test(token);
  const mutation = useMutation({
    mutationFn: () => confirmEmailChange(token),
    retry: false,
    gcTime: 0,
    onSuccess: async (result) => {
      if (result.completed) {
        await auth.acceptLogin(result.session);
        // La première boîte ne suffit pas à modifier l'adresse. Ce message est
        // réservé au commit final, après les deux preuves et la session validée.
        toast.success("Votre adresse email a été modifiée avec succès.");
      }
    },
  });
  return (
    <AuthPanel
      title="Confirmez votre adresse."
      description="Ce lien confirme l’une des deux boîtes du compte auquel vous êtes connecté."
    >
      {mutation.isSuccess ? (
        <div className="confirmation-card" role={mutation.data.completed ? undefined : "status"}>
          <h2>
            {mutation.data.completed ? "Votre email est modifié." : "Cette boîte est confirmée."}
          </h2>
          <p>
            {mutation.data.completed
              ? "Votre nouvelle adresse est active. Vous restez connecté ici ; les autres connexions ont été fermées."
              : "Ouvrez aussi le lien reçu dans l’autre boîte pour terminer le changement."}
          </p>
          <Link to="/mon-compte/email">Voir mon adresse et la demande</Link>
        </div>
      ) : !valid ? (
        <p className="form-message form-error" role="alert">
          Le lien est absent ou invalide. Demandez de nouveaux liens depuis votre compte.
        </p>
      ) : (
        <div>
          <button
            type="button"
            className="primary-button"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending ? "Confirmation en cours…" : "Confirmer cette boîte email"}
          </button>
          <ErrorMessage error={mutation.error} />
        </div>
      )}
      <div className="auth-links">
        <Link to="/mon-compte/email">Mon changement d’email</Link>
      </div>
    </AuthPanel>
  );
}
