/**
 * Séparer les règles automatiques et les dates ponctuelles dans deux sections lisibles.
 * Chaque section garde son ajout, son formulaire et son état vide avec les filtres communs.
 */
import type { ReactNode, Ref } from "react";
import { useId } from "react";

import { careDateLabel } from "../care/api";
import type { CareType } from "../care/api";
import type { Horse } from "../horses/api";
import { reminderDateStatus, reminderFrequencyLabel } from "./api";
import type { CareReminder } from "./api";

export function ReminderGroup({
  automatic,
  records,
  horses,
  types,
  disabled,
  filtered,
  addRef,
  onAdd,
  onEdit,
  children,
  fixedHorse = false,
}: {
  automatic: boolean;
  records: CareReminder[] | undefined;
  horses: Horse[];
  types: CareType[];
  disabled: boolean;
  filtered: boolean;
  addRef: Ref<HTMLButtonElement>;
  onAdd: () => void;
  onEdit: (reminder: CareReminder, trigger: HTMLButtonElement) => void;
  children?: ReactNode;
  fixedHorse?: boolean;
}) {
  const title = automatic ? "Rappels automatiques" : "Rappels ponctuels";
  const titleId = `reminder-group-${useId()}`;
  return (
    <section
      className="reminder-group"
      aria-labelledby={titleId}
      data-reminder-mode={automatic ? "automatic" : "punctual"}
      data-fixed-horse={fixedHorse}
    >
      <div className="reminder-group-heading">
        <div>
          <h2 id={titleId}>{title}</h2>
          <p>
            {automatic
              ? "Le réglage spécifique du cheval a priorité sur le réglage général. La date suit son dernier soin."
              : "Une date choisie pour un besoin précis, sans répétition automatique."}
          </p>
        </div>
        <button
          ref={addRef}
          className="primary-button"
          type="button"
          disabled={disabled}
          onClick={onAdd}
        >
          {automatic ? "Ajouter un rappel automatique" : "Ajouter un rappel ponctuel"}
        </button>
      </div>
      {children}
      {records !== undefined &&
        (records.length === 0 ? (
          <p className="reminder-group-empty">
            {automatic ? "Aucun rappel automatique" : "Aucun rappel ponctuel"}
            {filtered ? " pour cette sélection." : " enregistré pour le moment."}
          </p>
        ) : (
          <div className="reminder-overview">
            <div className="reminder-overview-head" aria-hidden="true">
              <span>Type</span>
              {!fixedHorse && <span>Cheval</span>}
              <span>{automatic ? "Prochain rappel" : "Date du rappel"}</span>
              <span>{automatic ? "Fréquence" : "Actions"}</span>
            </div>
            <ul className="reminder-list" aria-label={title}>
              {records.map((reminder) => {
                const type = types.find((item) => item.id === reminder.care_type_id);
                const horse = horses.find((item) => item.id === reminder.horse_id);
                const status = reminder.due_date ? reminderDateStatus(reminder.due_date) : null;
                const action = automatic
                  ? reminder.source === "general"
                    ? "Personnaliser"
                    : "Configurer"
                  : "Modifier";
                return (
                  <li key={reminder.id}>
                    <dl className="reminder-row">
                      <div>
                        <dt>Type</dt>
                        <dd>
                          <span
                            className="care-overview-type care-type-tone"
                            data-care-type={type?.code}
                          >
                            {type?.label ?? "Soin"}
                          </span>
                        </dd>
                      </div>
                      {!fixedHorse && (
                        <div>
                          <dt>Cheval</dt>
                          <dd className="reminder-horse">{horse?.name ?? "Cheval"}</dd>
                        </div>
                      )}
                      <div>
                        <dt>{automatic ? "Prochain rappel" : "Date du rappel"}</dt>
                        <dd>
                          {reminder.due_date && (
                            <time dateTime={reminder.due_date}>
                              {careDateLabel(reminder.due_date)}
                            </time>
                          )}
                          {status ? (
                            <span className="reminder-date-status" data-state={status.code}>
                              {status.label}
                            </span>
                          ) : (
                            <span className="reminder-date-status" data-state="waiting">
                              {reminder.calculation_error
                                ? "Fréquence à réduire"
                                : "En attente du premier soin"}
                            </span>
                          )}
                          {automatic && reminder.last_care_date && (
                            <span className="reminder-last-care">
                              Dernier soin : {careDateLabel(reminder.last_care_date)}
                            </span>
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt>{automatic ? "Fréquence" : "Actions"}</dt>
                        <dd>
                          {automatic && (
                            <>
                              <span className="reminder-source">
                                {reminder.source === "general"
                                  ? "Rappel général"
                                  : "Rappel spécifique"}
                              </span>
                              {reminderFrequencyLabel(reminder)}
                            </>
                          )}
                          <button
                            type="button"
                            className="reminder-configure-button"
                            disabled={disabled}
                            aria-label={`${action} le rappel ${type?.label ?? "Soin"} de ${horse?.name ?? "Cheval"}`}
                            onClick={(event) => onEdit(reminder, event.currentTarget)}
                          >
                            {action}
                          </button>
                        </dd>
                      </div>
                    </dl>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
    </section>
  );
}
