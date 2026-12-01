/**
 * Exporter le carnet avant une fermeture et expliquer la suppression différée.
 * Les résultats tardifs ne téléchargent ni ne ferment la session d'un autre compte.
 * Les secrets sont locaux au formulaire et ne deviennent pas des variables de mutation.
 *
 * Le navigateur présente les conséquences et demande la confirmation avant de soumettre.
 * Le ZIP n'est déclenché qu'après validation de la réponse ; la fermeture retire
 * l'identité lorsque le serveur a effectivement enregistré la désactivation.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";

import type { AuthSession } from "./api";
import { AuthPanel, ErrorMessage } from "./AuthPages";
import { SESSION_QUERY_KEY, useAuth } from "./context";
import { exportAccountData, getAccountData, requestAccountDeletion } from "./data-api";
import type { DeletionReceipt } from "./data-api";
import { PasswordInput } from "./PasswordInput";
import "./account-data.css";

const deadlineFormat = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Paris",
  timeZoneName: "short",
});

/** Vérifier aussi le cache courant lorsqu'une mutation revient après une navigation ou connexion. */
function useCurrentAccount() {
  const { session } = useAuth();
  const client = useQueryClient();
  const owner = session?.user.id;
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, [owner]);
  return () =>
    alive.current &&
    owner !== undefined &&
    client.getQueryData<AuthSession | null>(SESSION_QUERY_KEY)?.user.id === owner;
}

/** Proposer un export complet protégé par le mot de passe actuel. */
export function AccountDataPage() {
  const { session } = useAuth();
  return <AccountExportForm key={session?.user.id} />;
}

/** Conserver l'archive seulement le temps du téléchargement demandé par le compte courant. */
function AccountExportForm() {
  const [password, setPassword] = useState("");
  const [downloaded, setDownloaded] = useState(false);
  const isCurrent = useCurrentAccount();
  const mutation = useMutation({
    mutationFn: () => exportAccountData(password),
    retry: false,
    onSuccess: (blob) => {
      if (!isCurrent()) return;
      setPassword("");
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "crin-serein-donnees.zip";
      document.body.append(link);
      link.click();
      link.remove();
      // Laisser au navigateur le temps de démarrer la copie avant de libérer l'URL.
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDownloaded(true);
      mutation.reset();
    },
  });
  return (
    <AuthPanel
      title="Mes données"
      description="Téléchargez une copie de votre compte et du carnet de vos chevaux."
    >
      <p>
        L’archive ZIP contient vos données en JSON et vos chevaux, soins, prix, rappels et
        acceptations des CGU en CSV. Les montants restent exacts. Aucun mot de passe ni secret de
        connexion n’est inclus.
      </p>
      <p>Conservez cette archive dans un endroit sûr : elle contient des données personnelles.</p>
      <form
        className="auth-form"
        aria-label="Exporter mes données"
        aria-busy={mutation.isPending}
        onSubmit={(event) => {
          event.preventDefault();
          if (!mutation.isPending) {
            setDownloaded(false);
            mutation.mutate();
          }
        }}
      >
        <fieldset disabled={mutation.isPending}>
          <div className="form-field">
            <label htmlFor="export-password">Mot de passe actuel</label>
            <PasswordInput
              id="export-password"
              visibilityLabel="le mot de passe actuel"
              autoComplete="current-password"
              required
              maxLength={256}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>
          <button className="primary-button" type="submit">
            {mutation.isPending ? "Préparation de l’archive…" : "Télécharger mes données"}
          </button>
        </fieldset>
        <ErrorMessage error={mutation.error} />
        {downloaded && (
          <p className="form-message" role="status">
            Le téléchargement de votre archive a démarré.
          </p>
        )}
      </form>
      <div className="auth-links">
        <Link to="/mon-compte">Retour à mon compte</Link>
        <Link to="/mon-compte/suppression">Supprimer mon compte</Link>
      </div>
    </AuthPanel>
  );
}

/** Charger le récapitulatif privé et confirmer la fermeture sur une page dédiée. */
export function AccountDeletionPage() {
  const { session } = useAuth();
  return <AccountDeletionForm key={session?.user.id} />;
}

/** Attendre la programmation serveur avant de retirer la session et les caches privés. */
function AccountDeletionForm() {
  const { session, forgetSession } = useAuth();
  const navigate = useNavigate();
  const isCurrent = useCurrentAccount();
  const [password, setPassword] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const summary = useQuery({
    queryKey: ["account-data", session?.user.id],
    queryFn: ({ signal }) => getAccountData(signal),
    retry: false,
  });
  const mutation = useMutation({
    mutationFn: () => requestAccountDeletion(password),
    retry: false,
    onSuccess: async (receipt) => {
      if (!isCurrent()) return;
      setPassword("");
      // La confirmation publique reste lisible après le démontage des pages privées.
      navigate("/compte-suppression-programmee", { replace: true, state: receipt });
      await forgetSession();
    },
  });
  const data = summary.isError ? undefined : summary.data;
  return (
    <AuthPanel
      title="Supprimer mon compte"
      description="Vos accès seront désactivés dès confirmation. Vos données seront supprimées sept jours plus tard."
    >
      {summary.isPending && <p role="status">Chargement du récapitulatif…</p>}
      {summary.isError && (
        <>
          <ErrorMessage error={summary.error} />
          <button className="text-button" type="button" onClick={() => void summary.refetch()}>
            Réessayer
          </button>
        </>
      )}
      {data && (
        <>
          <div className="account-deletion-summary">
            <p>La suppression concernera :</p>
            <ul>
              <li>
                {data.horses} {data.horses === 1 ? "cheval et sa fiche" : "chevaux et leurs fiches"}
              </li>
              <li>
                {data.care_events}{" "}
                {data.care_events === 1
                  ? "soin, avec ses notes et son prix"
                  : "soins, avec leurs notes et prix"}
              </li>
              <li>
                {data.reminders} {data.reminders === 1 ? "rappel" : "rappels"} et{" "}
                {data.general_reminders}{" "}
                {data.general_reminders === 1 ? "réglage général" : "réglages généraux"}
              </li>
              <li>Votre compte et votre historique personnel d’acceptation des CGU</li>
            </ul>
          </div>
          <p>
            Toutes vos sessions seront fermées. Vous recevrez un email de confirmation puis un
            rappel 24 h avant l’effacement.
          </p>
          <p>
            Pour revenir sur votre demande avant l’échéance, écrivez à{" "}
            <a href={`mailto:${data.support_email}`}>{data.support_email}</a> depuis l’adresse de
            votre compte. Une connexion ne l’annule pas. Si le rappel part en retard, l’effacement
            sera décalé pour vous laisser au moins 24 h.
          </p>
          <p>
            Après l’effacement, les données ne pourront plus être récupérées. Les copies de
            sauvegarde suivent leur rotation et les exceptions légales restent applicables.
          </p>
          <p>
            <Link to="/mon-compte/donnees">Télécharger mes données avant de partir</Link>
          </p>
          <form
            className="auth-form"
            aria-label="Demander la suppression de mon compte"
            aria-busy={mutation.isPending}
            onSubmit={(event) => {
              event.preventDefault();
              if (confirmed && !mutation.isPending) mutation.mutate();
            }}
          >
            <fieldset disabled={mutation.isPending}>
              <div className="form-field">
                <label htmlFor="deletion-password">Mot de passe actuel</label>
                <PasswordInput
                  id="deletion-password"
                  visibilityLabel="le mot de passe actuel"
                  autoComplete="current-password"
                  required
                  maxLength={256}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </div>
              <label className="checkbox-field">
                <input
                  type="checkbox"
                  required
                  checked={confirmed}
                  onChange={(event) => setConfirmed(event.target.checked)}
                />
                <span>
                  Je confirme la désactivation immédiate de mes accès et la suppression définitive
                  de mon compte et de son carnet après sept jours.
                </span>
              </label>
              <button
                className="primary-button account-delete-button"
                type="submit"
                disabled={!confirmed}
              >
                {mutation.isPending
                  ? "Programmation en cours…"
                  : "Confirmer la suppression de mon compte"}
              </button>
            </fieldset>
            <ErrorMessage error={mutation.error} />
          </form>
        </>
      )}
      <div className="auth-links">
        <Link to="/mon-compte">Retour à mon compte</Link>
      </div>
    </AuthPanel>
  );
}

/** Afficher l'accusé de programmation sans identité et sans exiger de session encore valide. */
export function AccountDeletionReceiptPage() {
  const location = useLocation();
  const value: unknown = location.state;
  const receipt =
    typeof value === "object" &&
    value !== null &&
    "scheduled_at" in value &&
    typeof value.scheduled_at === "string" &&
    Number.isFinite(Date.parse(value.scheduled_at)) &&
    "support_email" in value &&
    typeof value.support_email === "string" &&
    /^[^@\s?&#]+@[^@\s?&#]+\.[^@\s?&#]+$/u.test(value.support_email)
      ? (value as DeletionReceipt)
      : null;
  return (
    <AuthPanel
      title={receipt ? "Suppression programmée" : "Suppression du compte"}
      description={
        receipt
          ? "Vos accès sont désactivés et toutes vos sessions sont fermées."
          : "Retrouvez l’échéance et le contact d’annulation dans l’email de confirmation."
      }
    >
      {receipt && (
        <>
          <p>
            Votre compte et son carnet seront supprimés à partir du{" "}
            <strong>{deadlineFormat.format(new Date(receipt.scheduled_at))}</strong>.
          </p>
          <p>
            Pour annuler avant cette échéance, écrivez à{" "}
            <a href={`mailto:${receipt.support_email}`}>{receipt.support_email}</a> depuis l’adresse
            de votre compte.
          </p>
        </>
      )}
      <p>
        Un rappel est envoyé 24 h avant l’effacement. En cas de retard d’envoi, l’échéance est
        décalée pour laisser au moins 24 h. Après l’effacement, aucune récupération ne sera
        possible.
      </p>
      <Link to="/">Retour à l’accueil</Link>
    </AuthPanel>
  );
}
