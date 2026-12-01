/**
 * Capturer un secret de lien dans la seule mémoire du parcours, puis nettoyer l'URL.
 * La clé de l'ouverture accompagne le secret : retirer le fragment ne remonte pas
 * le formulaire, tandis qu'une nouvelle ouverture remet son état à zéro. Le hook
 * ne consomme rien et ne transmet aucune demande au backend.
 *
 * replaceState retire la preuve de l'adresse sans créer une entrée supplémentaire
 * d'historique. La synchronisation du routeur conserve une identité d'ouverture distincte
 * du secret afin de réinitialiser les messages quand un autre lien est ouvert.
 */
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";

/** Partager le retrait du fragment entre confirmation publique et changement d'email privé. */
export function useEmailLink() {
  const location = useLocation();
  const navigate = useNavigate();
  const incoming = new URLSearchParams((location.hash || window.location.hash).slice(1)).get(
    "token",
  );
  const [link, setLink] = useState({ token: incoming || "", key: location.key });
  // Mémoriser une nouvelle ouverture avant ses effets, sans utiliser le secret
  // comme clé React et sans le persister dans l'historique ou le stockage navigateur.
  if (incoming !== null && (incoming !== link.token || location.key !== link.key)) {
    setLink({ token: incoming, key: location.key });
  }
  useEffect(() => {
    if (incoming === null) return;
    window.history.replaceState(
      window.history.state,
      "",
      window.location.pathname + window.location.search,
    );
    // Synchroniser également le routeur : ses prochaines navigations doivent
    // distinguer une réouverture du lien du nettoyage de l'adresse courante.
    void navigate(
      { pathname: location.pathname, search: location.search, hash: "" },
      { replace: true },
    );
  }, [incoming, location.pathname, location.search, navigate]);
  return { token: incoming ?? link.token, key: link.key };
}
