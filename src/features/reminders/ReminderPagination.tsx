/** Partager la navigation et récupérer une dernière page devenue vide après une écriture. */
import { useEffect } from "react";

import { REMINDERS_PAGE_SIZE } from "./api";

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
