/**
 * Assembler la navigation et les parcours selon l'identité confirmée par le serveur.
 * La restauration initiale bloque le rendu des routes jusqu'à un résultat connu.
 * Une panne de /me dispose de son propre écran de reprise ; une absence normale de
 * session permet les pages publiques. La garde de route adapte l'interface, tandis
 * que FastAPI vérifie indépendamment tous les futurs accès aux données privées.
 *
 * Les parcours publics, privés et administratifs partagent cette arborescence. L'accès aux
 * CGU et aux actions de sortie du compte possède ses propres règles pour qu'une nouvelle
 * obligation d'accord ne bloque pas la lecture du texte ou la fermeture du compte.
 */
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation } from "react-router";

import { ToastProvider } from "../components/ToastProvider";
import { AdminUsersPage } from "../features/admin/AdminUsersPage";
import {
  AccountDataPage,
  AccountDeletionPage,
  AccountDeletionReceiptPage,
} from "../features/auth/AccountDataPages";
import { AdminTermsEditorPage, AdminTermsPage } from "../features/terms/AdminTermsPages";
import { TermsAcceptancePage, TermsHistoryPage, TermsPage } from "../features/terms/TermsPages";
import {
  AccountPage,
  EmailRequestPage,
  LoginPage,
  PasswordLinkPage,
  RegistrationPage,
} from "../features/auth/AuthPages";
import { RegistrationGate } from "../features/auth/RegistrationGate";
import { useAuth } from "../features/auth/context";
import { isDemoMode } from "../features/demo/config";
import { DemoNotice } from "../features/demo/DemoNotice";
import { WelcomePage } from "../features/welcome/WelcomePage";
import { CarePage } from "../features/care/CarePage";
import { CareDetailPage } from "../features/care/CareDetailPage";
import { ExpensesPage } from "../features/expenses/ExpensesPage";
import { RemindersPage } from "../features/reminders/RemindersPage";
import {
  HorseCreatePage,
  HorseDetailPage,
  HorseEditPage,
  HorseListPage,
} from "../features/horses/HorsePages";
import {
  EmailChangeConfirmationPage,
  EmailChangePage,
  PasswordChangePage,
} from "../features/auth/AccountSecurityPages";

/**
 * Déplacer le focus sur le contenu lorsque le chemin de page change.
 * Une navigation React ne recharge pas le document : ce déplacement donne un repère
 * aux utilisateurs du clavier et des lecteurs d'écran. Une simple actualisation
 * d'état ou suppression de fragment conserve le chemin et ne vole pas le focus.
 */
function RouteFocus() {
  const { pathname } = useLocation();
  const previous = useRef(pathname);
  useEffect(() => {
    if (previous.current !== pathname) document.getElementById("main-content")?.focus();
    previous.current = pathname;
  }, [pathname]);
  return null;
}

/**
 * Réserver toutes les pages publiques au visiteur sans session confirmée.
 * App attend d'abord le résultat de /me : les formulaires ne sont donc pas montés
 * pendant la restauration. Une session connue redirige vers Mes chevaux avant Outlet,
 * y compris pour une URL saisie directement ou un lien email avec fragment.
 * replace retire cette adresse de l'entrée courante de l'historique. Une page de
 * lien ainsi refusée n'exécute aucun formulaire et ne consomme aucun secret.
 * Cette garde organise le web ; les droits sur les données restent contrôlés par l'API.
 */
function VisitorPages() {
  const { session } = useAuth();
  return session === null ? <Outlet /> : <Navigate to="/mes-chevaux" replace />;
}

/**
 * Réserver le carnet, les coordonnées et leur confirmation au compte identifié.
 * Si le lien arrive sans session, la connexion explique de le rouvrir ensuite :
 * aucun secret n'est placé dans l'état de navigation ou dans un stockage persistant.
 * Le backend vérifiera également que la preuve appartient à ce même compte.
 */
function AccountPages() {
  const { session } = useAuth();
  const { pathname } = useLocation();
  if (session !== null) return <Outlet />;
  return (
    <Navigate
      to="/connexion"
      replace
      state={
        pathname === "/mon-compte/confirmer-email" ? { notice: "email-change-login" } : undefined
      }
    />
  );
}

/** Réserver les fonctions métier au compte ayant accepté les obligations applicables. */
function AcceptedPages() {
  const { session } = useAuth();
  return session?.terms_acceptance_required ? <Navigate to="/accepter-cgu" replace /> : <Outlet />;
}

/** Fermer aussi les accès directs aux formulaires personnels dans le build de démo. */
function PersonalAccountPages() {
  return isDemoMode() ? <Navigate to="/mon-compte" replace /> : <Outlet />;
}

/** Masquer les pages administratives avant leur montage pour un rôle ordinaire.
 * L'API recontrôle séparément le rôle en base à chaque lecture de la liste.
 */
function AdminPages() {
  const { session } = useAuth();
  if (session?.user.role === "admin") return <Outlet />;
  return (
    <section className="page-status" aria-labelledby="admin-access-title">
      <h1 id="admin-access-title">Accès réservé</h1>
      <p>Cet espace est réservé aux administrateurs.</p>
      <Link to="/mes-chevaux">Retour à mes chevaux</Link>
    </section>
  );
}

/** Garder les notifications montées au-dessus des pages, y compris après une navigation. */
export default function App() {
  return (
    <ToastProvider>
      <AppContent />
    </ToastProvider>
  );
}

/** Afficher les états de restauration, la navigation et la confirmation de déconnexion. */
function AppContent() {
  const auth = useAuth();
  // AuthProvider attend la révocation serveur avant de retirer le compte. En cas
  // d'échec, cette mutation garde un message visible et permet une nouvelle tentative.
  const logout = useMutation({ mutationFn: auth.logout, retry: false });
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Aller au contenu
      </a>
      <header className="site-header">
        <Link className="brand" to="/" aria-label="Crin Serein, accueil">
          <img src="/favicon.svg" alt="" width="42" height="42" />
          <span>Crin Serein</span>
        </Link>
        <nav className="site-navigation" aria-label="Navigation principale">
          {auth.status === "ready" &&
            (auth.session !== null ? (
              <>
                <NavLink to="/mes-chevaux">Mes chevaux</NavLink>
                <NavLink to="/soins">Soins</NavLink>
                <NavLink to="/rappels">Rappels</NavLink>
                <NavLink to="/depenses">Dépenses</NavLink>
                {auth.session.user.role === "admin" && (
                  <NavLink to={auth.session.terms_acceptance_required ? "/admin/cgu" : "/admin"}>
                    Administration
                  </NavLink>
                )}
                <NavLink to="/mon-compte">Mon compte</NavLink>
                <button
                  type="button"
                  className="text-button"
                  disabled={logout.isPending}
                  onClick={() => logout.mutate()}
                >
                  {logout.isPending ? "Déconnexion…" : "Se déconnecter"}
                </button>
              </>
            ) : (
              <>
                <Link to="/connexion">Connexion</Link>
                {!isDemoMode() && (
                  <Link className="nav-signup" to="/inscription">
                    Créer un compte
                  </Link>
                )}
              </>
            ))}
        </nav>
      </header>
      <main id="main-content" tabIndex={-1}>
        <RouteFocus />
        <DemoNotice />
        {logout.isError && (
          <p role="alert" className="form-message form-error">
            La déconnexion n’a pas pu être confirmée. Réessayez.
          </p>
        )}
        {/* L'attente et la panne sont distinctes d'un visiteur confirmé : éviter une
            redirection prématurée ou un formulaire trompeur pendant la restauration. */}
        {auth.status === "loading" ? (
          <p className="page-status" role="status">
            Ouverture de votre espace…
          </p>
        ) : auth.status === "error" ? (
          <div className="page-status">
            <p role="alert">
              Votre session n’a pas pu être vérifiée. Réessayez lorsque le service est disponible.
            </p>
            <button className="primary-button" type="button" onClick={auth.refresh}>
              Réessayer
            </button>
          </div>
        ) : (
          <Routes>
            {/* Les documents légaux restent accessibles avec ou sans session. */}
            <Route path="/cgu" element={<TermsPage />} />
            <Route path="/cgu/:termsId" element={<TermsPage />} />
            {/* Un même parent protège les pages publiques, sans répéter le contrôle
                dans chaque formulaire. Outlet ne monte que la page autorisée. */}
            <Route path="/compte-suppression-programmee" element={<AccountDeletionReceiptPage />} />
            <Route element={<VisitorPages />}>
              <Route path="/" element={<WelcomePage demo={isDemoMode()} />} />
              <Route path="/connexion" element={<LoginPage />} />
              {/* Pendant l'installation, seules les demandes de lien d'inscription
                  dépendent des CGU et du transport email. La démo les exclut d'emblée. */}
              <Route
                element={isDemoMode() ? <Navigate to="/connexion" replace /> : <RegistrationGate />}
              >
                <Route path="/inscription" element={<RegistrationPage />} />
                <Route path="/renvoyer-verification" element={<EmailRequestPage verification />} />
              </Route>
              <Route
                path="/mot-de-passe-oublie"
                element={isDemoMode() ? <Navigate to="/connexion" replace /> : <EmailRequestPage />}
              />
              <Route
                path="/verifier-email"
                element={
                  isDemoMode() ? (
                    <Navigate to="/connexion" replace />
                  ) : (
                    <PasswordLinkPage key="verification" verification />
                  )
                }
              />
              <Route
                path="/reinitialiser-mot-de-passe"
                element={
                  isDemoMode() ? (
                    <Navigate to="/connexion" replace />
                  ) : (
                    <PasswordLinkPage key="reset" />
                  )
                }
              />
            </Route>
            {/* replace évite de laisser une page privée inaccessible dans l'historique
                après un refus de session. Le contenu utilise uniquement l'identité API. */}
            <Route element={<AccountPages />}>
              <Route
                path="/accepter-cgu"
                element={
                  isDemoMode() ? <Navigate to="/mes-chevaux" replace /> : <TermsAcceptancePage />
                }
              />
              <Route path="/mon-compte/cgu" element={<TermsHistoryPage />} />
              <Route element={<AdminPages />}>
                <Route path="/admin/cgu" element={<AdminTermsPage />} />
                <Route path="/admin/cgu/nouvelle" element={<AdminTermsEditorPage create />} />
                <Route path="/admin/cgu/:termsId" element={<AdminTermsEditorPage />} />
              </Route>
              <Route element={<AcceptedPages />}>
                <Route element={<AdminPages />}>
                  <Route path="/admin" element={<AdminUsersPage />} />
                </Route>
                <Route path="/rappels" element={<RemindersPage />} />
                <Route path="/depenses" element={<ExpensesPage />} />
                <Route path="/soins" element={<CarePage />} />
                <Route path="/soins/:horseId" element={<CarePage />} />
                <Route path="/soins/:horseId/:careId" element={<CareDetailPage />} />
                <Route path="/mes-chevaux" element={<HorseListPage />} />
                <Route path="/mes-chevaux/ajouter" element={<HorseCreatePage />} />
                <Route path="/mes-chevaux/:horseId" element={<HorseDetailPage />} />
                <Route path="/mes-chevaux/:horseId/modifier" element={<HorseEditPage />} />
              </Route>
              <Route path="/mon-compte" element={<AccountPage />} />
              <Route element={<PersonalAccountPages />}>
                <Route path="/mon-compte/donnees" element={<AccountDataPage />} />
                <Route path="/mon-compte/suppression" element={<AccountDeletionPage />} />
                <Route path="/mon-compte/mot-de-passe" element={<PasswordChangePage />} />
                <Route path="/mon-compte/email" element={<EmailChangePage />} />
                <Route
                  path="/mon-compte/confirmer-email"
                  element={<EmailChangeConfirmationPage />}
                />
              </Route>
            </Route>
            <Route
              path="*"
              element={
                <section className="page-status">
                  <h1>Page introuvable.</h1>
                  <Link to="/">Retour à l’accueil</Link>
                </section>
              }
            />
          </Routes>
        )}
      </main>
      <footer className="site-footer">
        Crin Serein · Le soin de chaque cheval. · <Link to="/cgu">Conditions d’utilisation</Link>
      </footer>
    </div>
  );
}
