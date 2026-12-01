/**
 * Charger une seule page de la journée choisie ou du panneau des rappels sans date.
 *
 * Le jour ou l'absence de date fait partie de la lecture demandée, avec le cheval et le
 * type choisis. Le total reçu alimente la pagination ; un refus masque les anciennes
 * lignes tandis qu'une panne de transport permet de réessayer la même sélection.
 */
import { useState } from "react";

import { ApiError } from "../../lib/api/client";
import type { CareType } from "../care/api";
import type { HorseOption } from "../horses/api";
import { REMINDERS_PAGE_SIZE } from "./api";
import type { CareReminder } from "./api";
import { useReminders } from "./queries";
import { ReminderList } from "./ReminderList";
import { ReminderPagination } from "./ReminderPagination";

/**
 * Charger le détail paginé d'un jour ou des rappels sans échéance.
 * Le parent doit identifier l'agenda par sa sélection pour réinitialiser sa page lors d'un changement.
 * Les refus d'accès masquent les données ; les pannes ordinaires conservent une possibilité de reprise.
 */
export function ReminderAgenda({
  horseId,
  typeId,
  dueDate = "",
  undated = false,
  horses,
  types,
  fixedHorse,
  disabled,
  onEdit,
}: {
  horseId: string;
  typeId: string;
  dueDate?: string;
  undated?: boolean;
  horses: HorseOption[];
  types: CareType[];
  fixedHorse: boolean;
  disabled: boolean;
  onEdit: (reminder: CareReminder, trigger: HTMLButtonElement) => void;
}) {
  const [page, setPage] = useState(0);
  const query = useReminders(horseId, typeId, true, page * REMINDERS_PAGE_SIZE, dueDate, undated);
  const denied =
    query.error instanceof ApiError && [401, 403, 404, 422].includes(query.error.status ?? 0);
  return (
    <>
      {query.isError && (
        <div className="reminder-load-error">
          <p className="form-message form-error" role="alert">
            {denied ? "Vous n’avez pas accès à ces rappels." : query.error.message}
          </p>
          {!denied && (
            <button
              className="reminder-secondary-button"
              type="button"
              onClick={() => {
                void query.refetch();
              }}
            >
              Réessayer cette liste
            </button>
          )}
        </div>
      )}
      {!denied &&
        (query.isPending ? (
          <p className="page-status" role="status">
            Chargement des rappels…
          </p>
        ) : (
          query.data && (
            <>
              <ReminderList
                records={query.data.items}
                horses={horses}
                types={types}
                disabled={disabled}
                fixedHorse={fixedHorse}
                onEdit={onEdit}
              />
              <ReminderPagination
                page={page}
                total={query.data.total}
                busy={query.isFetching || query.isError}
                disabled={disabled}
                label={
                  undated ? "Pagination des rappels sans date" : "Pagination des rappels du jour"
                }
                onChange={setPage}
              />
            </>
          )
        ))}
    </>
  );
}
