/**
 * Partager la navigation et récupérer une dernière page devenue vide après une écriture.
 *
 * Les indices internes commencent à zéro, les libellés affichés à un. Le retour
 * automatique à la dernière page attend la fin de la lecture et des écritures ; le drapeau
 * replace évite de conserver une page invalide dans l'historique de navigation.
 */
import { useEffect } from "react";

import { REMINDERS_PAGE_SIZE } from "./api";

/**
 * Naviguer entre les indices de page fournis par le parent et le total serveur.
 * Une page devenue hors plage est corrigée après la lecture via onChange(last, true).
 * busy et disabled empêchent une correction ou une navigation pendant une opération en cours.
 */
export function ReminderPagination({
  page,
  total,
  busy,
  disabled = false,
  label = "Pagination des rappels",
  onChange,
}: {
  page: number;
  total: number;
  busy: boolean;
  disabled?: boolean;
  label?: string;
  onChange: (page: number, replace?: boolean) => void;
}) {
  const last = Math.max(0, Math.ceil(total / REMINDERS_PAGE_SIZE) - 1);
  useEffect(() => {
    if (page > last && !busy && !disabled) onChange(last, true);
  }, [page, last, busy, disabled, onChange]);
  if (total <= REMINDERS_PAGE_SIZE && page === 0) return null;
  return (
    <nav className="care-pagination" aria-label={label}>
      <button
        className="reminder-secondary-button"
        type="button"
        disabled={disabled || busy || page === 0}
        onClick={() => onChange(page - 1)}
      >
        Précédent
      </button>
      <span role="status">
        Page {page + 1} sur {last + 1} · {total} {total === 1 ? "rappel" : "rappels"}
      </span>
      <button
        className="reminder-secondary-button"
        type="button"
        disabled={disabled || busy || page >= last}
        onClick={() => onChange(page + 1)}
      >
        Suivant
      </button>
    </nav>
  );
}
