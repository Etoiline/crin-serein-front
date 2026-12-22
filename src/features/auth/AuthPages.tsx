/**
 * Présenter les formulaires de compte et leurs états accessibles.
 * Les valeurs saisies vivent dans l'état local du formulaire. TanStack Query décrit
 * l'attente, le refus ou le succès du POST ; aucune confirmation n'est affichée avant
 * le serveur. Les liens email sont lus en mémoire et consommés seulement sur clic.
 * Les contrôles locaux aident la saisie, tandis que l'API applique toute la politique.
 *
 * La demande initiale d'inscription et le choix final du mot de passe sont deux
 * formulaires distincts. Les retours de validation permettent de corriger les champs
 * locaux sans transformer une réponse générique d'email en confirmation d'existence d'un
 * compte.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { FormEvent, PropsWithChildren } from "react";
import { Link, useLocation, useNavigate } from "react-router";

import { ApiError } from "../../lib/api/client";
import { getCurrentTerms, termsKeys } from "../terms/api";
import { logIn, REGISTRATION_STATUS_KEY, requestEmail, setPassword } from "./api";
import { useAuth } from "./context";
import { PasswordInput } from "./PasswordInput";
import { passwordError } from "./passwordValidation";
import { useEmailLink } from "./useEmailLink";
import { DEMO_EMAIL, DEMO_PASSWORD, isDemoMode } from "../demo/config";

// Garder la même confirmation pour une adresse connue, absente ou temporairement
// limitée évite que ces formulaires permettent de rechercher les comptes inscrits.
const EMAIL_ACCEPTED =
  "Si cette adresse peut recevoir ce message, un email vous sera envoyé. Consultez aussi les indésirables.";

/**
 * Afficher les seuls messages contrôlés par le client HTTP, avec annonce de l'erreur.
 * Une autre exception reçoit un texte générique. Retry-After reste une indication
 * du serveur, arrondie en minutes pour la lecture ; aucun nouvel essai n'est déclenché.
 */
export function ErrorMessage({ error }: { error: Error | null }) {
  if (error === null) return null;
  return (
    <p className="form-message form-error" role="alert">
      {error instanceof ApiError ? error.message : "La demande a échoué. Réessayez."}
      {error instanceof ApiError && error.retryAfter !== undefined && (
        <>
          {" "}
          Attendez jusqu’à {Math.ceil(error.retryAfter / 60)} minute(s) avant une nouvelle
          tentative.
        </>
      )}
    </p>
  );
}

/**
 * Partager la structure et les repères d'un parcours sans posséder son état.
 * Une seule page est montée par route, d'où l'identifiant commun auth-title.
 * La partie décorative peut être masquée sur petit écran sans retirer le formulaire.
 */
export function AuthPanel({
  title,
  description,
  children,
}: PropsWithChildren<{ title: string; description: string }>) {
  return (
    <section className="auth-layout" aria-labelledby="auth-title">
      <aside className="auth-introduction">
        <p className="eyebrow">Un espace pour prendre soin</p>
        <h2>Le soin de chaque cheval, au même endroit.</h2>
        <p>Votre compte vous accompagnera pour retrouver le carnet de soins de vos chevaux.</p>
        <div className="auth-mark" aria-hidden="true">
          ✦
        </div>
      </aside>
      <div className="auth-panel">
        <p className="eyebrow">Crin Serein</p>
        <h1 id="auth-title">{title}</h1>
        <p className="auth-description">{description}</p>
        {children}
      </div>
    </section>
  );
}

/**
 * Partager deux champs contrôlés pour créer ou remplacer un mot de passe.
 * autocomplete=new-password aide les gestionnaires de mots de passe ; aucun collage
 * n'est bloqué. La borne HTML de 256 unités UTF-16 laisse saisir 128 points de code
 * éventuellement représentés par deux unités, puis passwordError valide la longueur.
 * La confirmation reste locale et n'est jamais ajoutée au corps JSON envoyé.
 * PasswordInput ajoute un œil indépendant à chaque champ sans modifier sa valeur
 * contrôlée : rendre la saisie visible ne remplace pas la validation ou l'envoi.
 */
export function PasswordFields({
  password,
  confirmation,
  setPasswordValue,
  setConfirmation,
  label = "Mot de passe",
  visibilityLabel = "le mot de passe",
}: {
  password: string;
  confirmation: string;
  setPasswordValue: (value: string) => void;
  setConfirmation: (value: string) => void;
  label?: string;
  visibilityLabel?: string;
}) {
  return (
    <>
      <div className="form-field">
        <label htmlFor="password">{label}</label>
        <PasswordInput
          id="password"
          visibilityLabel={visibilityLabel}
          autoComplete="new-password"
          required
          maxLength={256}
          value={password}
          onChange={(event) => setPasswordValue(event.target.value)}
          aria-describedby="password-help"
        />
        <p id="password-help" className="field-help">
          Une phrase de 15 à 128 caractères. Évitez les mots de passe courants et votre email.
        </p>
      </div>
      <div className="form-field">
        <label htmlFor="confirmation">Confirmer le mot de passe</label>
        <PasswordInput
          id="confirmation"
          visibilityLabel="la confirmation du mot de passe"
          autoComplete="new-password"
          required
          maxLength={256}
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
        />
      </div>
    </>
  );
}

/**
 * Connecter le compte et attendre le nettoyage de l'ancienne identité avant navigation.
 * « Rester connecté » est un choix explicite, désactivé au montage. La mutation n'est
 * pas rejouée ; gcTime=0 retire son résultat lorsqu'elle n'est plus observée. Le mot
 * de passe est vidé après succès, tandis qu'un refus laisse le formulaire corrigeable.
 * La connexion confirmée ouvre directement la liste Mes chevaux.
 */
export function LoginPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state: unknown = location.state;
  const emailLinkNeedsLogin =
    typeof state === "object" &&
    state !== null &&
    "notice" in state &&
    state.notice === "email-change-login";
  const [email, setEmail] = useState(isDemoMode() ? DEMO_EMAIL : "");
  const [password, setPasswordValue] = useState(isDemoMode() ? DEMO_PASSWORD : "");
  const [remember, setRemember] = useState(false);
  const mutation = useMutation({
    mutationFn: () => logIn(email.trim(), password, remember),
    retry: false,
    gcTime: 0,
    onSuccess: async (session) => {
      // acceptLogin annule les lectures et retire les données de l'ancien compte.
      // La navigation attend cette transition pour ne pas mélanger les deux espaces.
      await auth.acceptLogin(session);
      setPasswordValue("");
      navigate("/mes-chevaux", { replace: true });
    },
  });
  // preventDefault garde le formulaire dans React. La garde et le fieldset désactivé
  // évitent une nouvelle soumission pendant l'attente du même POST.
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!mutation.isPending) mutation.mutate();
  };
  return (
    <AuthPanel title="Bienvenue." description="Connectez-vous à votre espace Crin Serein.">
      {isDemoMode() && (
        <p className="form-message">
          Le compte de démonstration est prérempli. Cliquez sur « Se connecter » pour découvrir les
          chevaux, les soins, les dépenses et les rappels fictifs. Aucun email n’est envoyé.
        </p>
      )}
      {emailLinkNeedsLogin && (
        <p className="form-message" role="status">
          Connectez-vous au compte concerné, puis rouvrez le lien de changement d’email reçu.
        </p>
      )}
      <form onSubmit={submit} className="auth-form" aria-busy={mutation.isPending}>
        <fieldset disabled={mutation.isPending}>
          <div className="form-field">
            <label htmlFor="email">Adresse email</label>
            <input
              id="email"
              type="email"
              autoComplete="username"
              required
              maxLength={254}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </div>
          <div className="form-field">
            <label htmlFor="password">Mot de passe</label>
            <PasswordInput
              id="password"
              autoComplete="current-password"
              required
              maxLength={256}
              value={password}
              onChange={(event) => setPasswordValue(event.target.value)}
            />
          </div>
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={remember}
              onChange={(event) => setRemember(event.target.checked)}
            />{" "}
            Rester connecté
          </label>
          <p className="field-help">
            Sur votre appareil personnel, jusqu’à 30 jours, avec une limite de 7 jours d’inactivité.
          </p>
          <button className="primary-button" type="submit">
            {mutation.isPending ? "Connexion en cours…" : "Se connecter"}
          </button>
        </fieldset>
        <ErrorMessage error={mutation.error} />
      </form>
      {!isDemoMode() && (
        <div className="auth-links">
          <Link to="/mot-de-passe-oublie">Mot de passe oublié ?</Link>
          {/* Un compte en attente n'a pas encore de mot de passe permettant de prouver
            son existence. Le renvoi reste proposé à tous, sans dépendre d'un refus révélateur. */}
          <Link to="/renvoyer-verification">Renvoyer le lien de vérification</Link>
          <p>
            Première visite ? <Link to="/inscription">Créer un compte</Link>
          </p>
        </div>
      )}
    </AuthPanel>
  );
}

/**
 * Un onglet peut avoir été ouvert avant la désactivation des inscriptions.
 * Répercuter un refus explicite dans la garde commune, sans conserver l'adresse
 * ni programmer un nouvel envoi lorsque le service redevient disponible.
 */
function useRegistrationRefusal() {
  const client = useQueryClient();
  return (error: Error) => {
    if (
      error instanceof ApiError &&
      (error.code === "terms_unavailable" || error.code === "email_unavailable")
    ) {
      client.setQueryData(REGISTRATION_STATUS_KEY, error.code);
    }
  };
}

/**
 * Demander l'inscription et afficher seulement son acceptation générique.
 * Le premier formulaire collecte seulement l'email et le nom facultatif, sans
 * mot de passe provisoire. Le détenteur du lien choisit la valeur finale à l'étape
 * suivante. Le succès n'établit aucune identité et ne révèle pas si le compte existait.
 */
export function RegistrationPage() {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const onRefusal = useRegistrationRefusal();
  const mutation = useMutation({
    mutationFn: () =>
      requestEmail("/auth/register", {
        email: email.trim(),
        display_name: name.trim() || null,
      }),
    onError: onRefusal,
    retry: false,
    gcTime: 0,
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!mutation.isPending) mutation.mutate();
  };
  return (
    <AuthPanel
      title="Votre compte."
      description="Commencez avec votre email. Vous choisirez votre mot de passe depuis le lien reçu."
    >
      {mutation.isSuccess ? (
        <div className="confirmation-card" role="status">
          <h2>Consultez votre boîte email.</h2>
          <p>{EMAIL_ACCEPTED}</p>
          <p>
            Ouvrez le lien pour choisir votre mot de passe et terminer la création de votre compte.
          </p>
          <Link to="/renvoyer-verification">Demander un nouveau lien</Link>
        </div>
      ) : (
        <form onSubmit={submit} className="auth-form" aria-busy={mutation.isPending}>
          <fieldset disabled={mutation.isPending}>
            <div className="form-field">
              <label htmlFor="email">Adresse email</label>
              <input
                id="email"
                type="email"
                autoComplete="username"
                required
                maxLength={254}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>
            <div className="form-field">
              <label htmlFor="display-name">
                Nom d’affichage <span>(facultatif)</span>
              </label>
              <input
                id="display-name"
                autoComplete="nickname"
                maxLength={80}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
            <button className="primary-button" type="submit">
              {mutation.isPending ? "Demande en cours…" : "Recevoir le lien"}
            </button>
          </fieldset>
          <ErrorMessage error={mutation.error} />
        </form>
      )}
      <div className="auth-links">
        <p>
          Déjà un compte ? <Link to="/connexion">Se connecter</Link>
        </p>
      </div>
    </AuthPanel>
  );
}

/**
 * Partager les demandes de renvoi de vérification et de récupération.
 * Le choix de route vient du composant monté par App, pas d'un paramètre d'URL libre.
 * Les deux parcours demandent seulement l'adresse et affichent le même texte après
 * acceptation, quel que soit l'état du compte correspondant côté serveur.
 */
export function EmailRequestPage({ verification = false }: { verification?: boolean }) {
  const [email, setEmail] = useState("");
  const onRefusal = useRegistrationRefusal();
  const mutation = useMutation({
    mutationFn: () =>
      requestEmail(
        verification ? "/auth/email-verification/request" : "/auth/password-reset/request",
        { email: email.trim() },
      ),
    onError: (error) => {
      if (verification) onRefusal(error);
    },
    gcTime: 0,
    retry: false,
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!mutation.isPending) mutation.mutate();
  };
  return (
    <AuthPanel
      title={verification ? "Vérifiez votre email." : "Un nouveau départ."}
      description={
        verification
          ? "Recevez un nouveau lien pour confirmer votre adresse."
          : "Recevez un lien pour choisir un nouveau mot de passe."
      }
    >
      {mutation.isSuccess ? (
        <div className="confirmation-card" role="status">
          <h2>Consultez votre boîte email.</h2>
          <p>{EMAIL_ACCEPTED}</p>
        </div>
      ) : (
        <form onSubmit={submit} className="auth-form" aria-busy={mutation.isPending}>
          <fieldset disabled={mutation.isPending}>
            <div className="form-field">
              <label htmlFor="email">Adresse email</label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                required
                maxLength={254}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>
            <button className="primary-button" type="submit">
              {mutation.isPending ? "Demande en cours…" : "Recevoir le lien"}
            </button>
          </fieldset>
          <ErrorMessage error={mutation.error} />
        </form>
      )}
      <div className="auth-links">
        <Link to="/connexion">Retour à la connexion</Link>
      </div>
    </AuthPanel>
  );
}

/**
 * Capturer le secret du fragment avant d'effacer l'adresse visible et celle du routeur.
 * Un fragment n'est pas envoyé lors du GET ouvrant la page. Après capture, seul l'état
 * en mémoire permet de soumettre le lien ; actualiser une URL déjà nettoyée oblige à
 * rouvrir l'email. L'ouverture ne lance aucun POST et ne consomme donc pas le secret.
 */
export function PasswordLinkPage({ verification = false }: { verification?: boolean }) {
  const link = useEmailLink();
  return <PasswordLinkForm key={link.key} token={link.token} verification={verification} />;
}

/**
 * Consommer le lien une seule fois par soumission explicite avec le mot de passe choisi.
 * La clé fournie par le parent réinitialise mot de passe, confirmation et résultat
 * pour une nouvelle ouverture, même si le secret est identique. Le format est contrôlé
 * localement ; la validité, l'usage et l'expiration restent vérifiés en base par l'API.
 */
function PasswordLinkForm({ token, verification }: { token: string; verification: boolean }) {
  const auth = useAuth();
  const client = useQueryClient();
  const [password, setPasswordValue] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [validation, setValidation] = useState<string | null>(null);
  const validToken = /^[A-Za-z0-9_-]{43}$/.test(token);
  const [acceptedVersion, setAcceptedVersion] = useState<string | null>(null);
  const terms = useQuery({
    queryKey: termsKeys.current,
    queryFn: ({ signal }) => getCurrentTerms(signal),
    enabled: verification && validToken,
    retry: false,
    staleTime: 0,
  });
  const document = terms.isError ? null : terms.data;
  const accepted = !!document && acceptedVersion === document.id;
  const mutation = useMutation({
    mutationFn: () =>
      setPassword(
        verification ? "/auth/email-verification/confirm" : "/auth/password-reset/confirm",
        token,
        password,
        verification ? document?.id : undefined,
      ),
    retry: false,
    gcTime: 0,
    onError: (error) => {
      if (verification && error instanceof ApiError && error.code === "terms_changed") {
        setAcceptedVersion(null);
        void client.invalidateQueries({ queryKey: termsKeys.current });
      }
    },
    onSuccess: async () => {
      setPasswordValue("");
      setConfirmation("");
      // La récupération a révoqué toutes les sessions au commit serveur. Retirer
      // aussi l'identité locale et prévenir les autres onglets reflète cette réussite.
      // Une vérification d'email mène elle aussi à une connexion explicite séparée.
      if (!verification) await auth.forgetSession();
    },
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const problem =
      passwordError(password, confirmation) ??
      (verification && !accepted ? "Acceptez les CGU pour confirmer votre compte." : null);
    setValidation(problem);
    if (problem === null && !mutation.isPending && validToken) mutation.mutate();
  };
  return (
    <AuthPanel
      title={verification ? "Confirmez votre compte." : "Votre nouveau mot de passe."}
      description={
        verification
          ? "Choisissez votre mot de passe pour terminer la création de votre compte."
          : "Vos sessions seront fermées après la modification."
      }
    >
      {mutation.isSuccess ? (
        <div className="confirmation-card" role="status">
          <h2>{verification ? "Votre email est vérifié." : "Votre mot de passe est modifié."}</h2>
          <p>Vous pouvez maintenant vous connecter avec votre mot de passe.</p>
          <Link className="primary-button" to="/connexion">
            Se connecter
          </Link>
        </div>
      ) : !validToken ? (
        <p className="form-message form-error" role="alert">
          Le lien est absent ou invalide. Demandez un nouveau lien.
        </p>
      ) : (
        <form onSubmit={submit} className="auth-form" aria-busy={mutation.isPending}>
          <fieldset disabled={mutation.isPending}>
            <PasswordFields
              password={password}
              confirmation={confirmation}
              setPasswordValue={setPasswordValue}
              setConfirmation={setConfirmation}
            />
            {verification && (
              <div className="registration-terms">
                {terms.isPending ? (
                  <p role="status">Chargement des CGU…</p>
                ) : terms.isError ? (
                  <>
                    <ErrorMessage error={terms.error} />
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => void terms.refetch()}
                    >
                      Recharger les CGU
                    </button>
                  </>
                ) : document ? (
                  <>
                    <p>
                      <Link to={`/cgu/${document.id}`} target="_blank" rel="noopener noreferrer">
                        Lire les CGU version {document.version} (nouvel onglet)
                      </Link>
                    </p>
                    <label className="checkbox-field">
                      <input
                        type="checkbox"
                        required
                        checked={accepted}
                        onChange={(event) =>
                          setAcceptedVersion(event.target.checked ? document.id : null)
                        }
                      />
                      <span>
                        J’accepte les conditions générales d’utilisation version {document.version}.
                      </span>
                    </label>
                  </>
                ) : (
                  <p role="alert">
                    Les CGU ne sont pas encore publiées. La confirmation de votre compte sera
                    disponible après leur publication.{" "}
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => void terms.refetch()}
                    >
                      Vérifier à nouveau
                    </button>
                  </p>
                )}
              </div>
            )}
            <button className="primary-button" type="submit" disabled={verification && !accepted}>
              {mutation.isPending
                ? "Confirmation en cours…"
                : verification
                  ? "Confirmer mon compte"
                  : "Modifier mon mot de passe"}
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
      {!mutation.isSuccess && (
        <div className="auth-links">
          <Link to={verification ? "/renvoyer-verification" : "/mot-de-passe-oublie"}>
            Demander un nouveau lien
          </Link>
        </div>
      )}
    </AuthPanel>
  );
}

/**
 * Présenter les seuls champs publics d'une session confirmée par /me ou /login.
 * App protège la route ; la garde locale couvre aussi une disparition de session
 * pendant un rendu. React échappe le nom et l'adresse affichés. Le carnet chevaux
 * possède son entrée privée ; ses données sont chargées sur les pages dédiées.
 * Les coordonnées se modifient dans des pages privées dédiées. La déconnexion
 * du menu reste nécessaire pour changer de compte ou ouvrir une récupération publique.
 */
export function AccountPage() {
  const { session } = useAuth();
  if (session === null) return null;
  return (
    <section className="account-page" aria-labelledby="account-title">
      <h1 id="account-title">
        Bonjour{session.user.display_name ? `, ${session.user.display_name}` : ""}.
      </h1>
      <div className="account-card">
        <div>
          <p className="eyebrow">Votre compte</p>
          <p className="account-email">{session.user.email}</p>
        </div>
        <span className="verified-badge">Email vérifié</span>
      </div>
      <div className="account-actions">
        {session.terms_acceptance_required && (
          <Link to="/accepter-cgu">Accepter les nouvelles CGU pour accéder à mon carnet</Link>
        )}
        <Link to="/mon-compte/cgu">CGU et historique de mes acceptations</Link>
        {isDemoMode() ? (
          <p>Les identifiants et la gestion du compte sont désactivés dans la démonstration.</p>
        ) : (
          <>
            <Link to="/mon-compte/mot-de-passe">Changer mon mot de passe</Link>
            <Link to="/mon-compte/email">Changer mon email</Link>
            <Link to="/mon-compte/donnees">Exporter mes données</Link>
            <Link to="/mon-compte/suppression">Supprimer mon compte</Link>
          </>
        )}
      </div>
    </section>
  );
}
