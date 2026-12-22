/**
 * Vérifier les prérequis communs aux deux demandes de lien d'inscription.
 *
 * La lecture intervient après la restauration de session, sur ces deux routes
 * uniquement. Elle évite de collecter l'adresse avant la première publication
 * des CGU. La connexion de l'administrateur, la récupération du mot de passe et
 * les liens déjà reçus conservent leurs propres règles d'accès.
 */
import { useQuery } from "@tanstack/react-query";
import { Link, Outlet } from "react-router";

import { AuthPanel, ErrorMessage } from "./AuthPages";
import { getRegistrationStatus, REGISTRATION_STATUS_KEY } from "./api";

/** Permettre une nouvelle vérification après la publication, sans rejouer un envoi. */
export function RegistrationGate() {
  const availability = useQuery({
    queryKey: REGISTRATION_STATUS_KEY,
    queryFn: ({ signal }) => getRegistrationStatus(signal),
    retry: false,
    staleTime: 0,
    gcTime: 0,
    // Revenir sur un onglet fermé aux inscriptions doit permettre son ouverture.
    // Un formulaire déjà en cours de saisie est contrôlé à nouveau par le POST.
    refetchOnWindowFocus: (query) => query.state.data !== "open",
  });

  if (availability.isPending) {
    return <p role="status">Vérification de la disponibilité des inscriptions…</p>;
  }
  if (availability.isSuccess && availability.data === "open") return <Outlet />;

  // Une panne de lecture n'établit pas l'absence de CGU. Ne présenter cette
  // explication que lorsque l'API confirme explicitement l'état de l'instance.
  const description = availability.isError
    ? "Nous n’avons pas pu vérifier si les inscriptions sont ouvertes."
    : availability.data === "terms_unavailable"
      ? "Les conditions générales d’utilisation (CGU) ne sont pas encore publiées. Vous pourrez demander un lien après leur publication."
      : "L’envoi des liens par email est indisponible. Réessayez plus tard.";
  return (
    <AuthPanel title="Inscriptions indisponibles" description={description}>
      <ErrorMessage error={availability.error} />
      <button
        type="button"
        className="primary-button"
        disabled={availability.isFetching}
        onClick={() => void availability.refetch()}
      >
        {availability.isFetching ? "Vérification en cours…" : "Réessayer"}
      </button>
      <div className="auth-links">
        <Link to="/connexion">Se connecter</Link>
      </div>
    </AuthPanel>
  );
}
