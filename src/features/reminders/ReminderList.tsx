/**
 * Réunir les échéances automatiques et ponctuelles dans les mêmes lignes que les soins.
 * Toute la ligne ouvre le bon formulaire ; le cheval disparaît seulement dans sa fiche.
 *
 * Le libellé d'action dépend de la source : personnaliser un héritage général, configurer
 * une règle spécifique ou modifier un rappel ponctuel. Le composant reste une présentation
 * de la sélection reçue et délègue le formulaire au parent.
 */
import { useId } from "react";

import { careDateLabel } from "../care/api";
import type { CareType } from "../care/api";
import type { HorseOption } from "../horses/api";
import { reminderDateStatus } from "./api";
import type { CareReminder } from "./api";

/**
 * Présenter une sélection déjà chargée et ouvrir l'édition de la règle correspondante.
 * fixedHorse retire la colonne répétée dans une fiche ; filtered précise le message d'une liste vide.
 * onEdit reçoit aussi le déclencheur pour restaurer le focus après la configuration.
 */
export function ReminderList({
  records,
  horses,
  types,
  disabled,
  filtered = false,
  fixedHorse = false,
  onEdit,
}: {
  records: CareReminder[];
  horses: HorseOption[];
  types: CareType[];
  disabled: boolean;
  filtered?: boolean;
  fixedHorse?: boolean;
  onEdit: (reminder: CareReminder, trigger: HTMLButtonElement) => void;
}) {
  const prefix = `reminder-list-${useId()}`;
  if (!records.length)
    return (
      <p className="reminder-group-empty">
        Aucun rappel{filtered ? " pour cette sélection." : " enregistré pour le moment."}
      </p>
    );

  return (
    <div className={`care-overview${fixedHorse ? " care-overview-single-horse" : ""}`}>
      <div className="care-overview-head" aria-hidden="true">
        <span>Type</span>
        {!fixedHorse && <span>Cheval</span>}
        <span>Échéance</span>
        <span>Rappel</span>
      </div>
      <ul className="care-overview-list" aria-label="Rappels">
        {records.map((reminder) => {
          const type = types.find((item) => item.id === reminder.care_type_id);
          const horse = horses.find((item) => item.id === reminder.horse_id);
          const status = reminder.due_date ? reminderDateStatus(reminder.due_date) : null;
          const action = reminder.automatic
            ? reminder.source === "general"
              ? "Personnaliser"
              : "Configurer"
            : "Modifier";
          return (
            <li key={reminder.id}>
              <button
                type="button"
                className="care-overview-row reminder-overview-row"
                disabled={disabled}
                aria-label={`${action} le rappel ${type?.label ?? "Soin"} de ${horse?.name ?? "Cheval"}`}
                aria-describedby={`${prefix}-${reminder.id}`}
                onClick={(event) => onEdit(reminder, event.currentTarget)}
              >
                <span
                  id={`${prefix}-${reminder.id}`}
                  className="care-overview-fields reminder-overview-fields"
                >
                  <span>
                    <span className="reminder-field-label">Type</span>
                    <span className="care-overview-type care-type-tone" data-care-type={type?.code}>
                      {type?.label ?? "Soin"}
                    </span>
                  </span>
                  {!fixedHorse && (
                    <span>
                      <span className="reminder-field-label">Cheval</span>
                      <span className="care-overview-horse">{horse?.name ?? "Cheval"}</span>
                    </span>
                  )}
                  <span>
                    <span className="reminder-field-label">Échéance</span>
                    {reminder.due_date && (
                      <time dateTime={reminder.due_date}>{careDateLabel(reminder.due_date)}</time>
                    )}
                    <span className="reminder-date-status" data-state={status?.code ?? "waiting"}>
                      {status?.label ??
                        (reminder.calculation_error
                          ? "Fréquence à réduire"
                          : "En attente du premier soin")}
                    </span>
                  </span>
                  <span className="reminder-mode">
                    <span className="reminder-field-label">Rappel</span>
                    <span>{reminder.automatic ? "Automatique" : "Ponctuel"}</span>
                  </span>
                </span>
                <svg
                  className="care-overview-arrow"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path d="m9 5 7 7-7 7" />
                </svg>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
