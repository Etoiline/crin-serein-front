/** Afficher les échéances par mois et ouvrir la journée complète depuis le lien des autres rappels. */
import { useId, useRef, useState } from "react";

import type { CareType } from "../care/api";
import type { Horse } from "../horses/api";
import type { CareReminder } from "./api";
import {
  adjacentCalendarMonth,
  calendarDayLabel,
  calendarMonthLabel,
  calendarToday,
  calendarWeeks,
} from "./calendar";
import { ReminderList } from "./ReminderList";
import { ReminderDayDialog } from "./ReminderDayDialog";
import "./calendar.css";

const WEEKDAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];

export function ReminderCalendar({
  records,
  horses,
  types,
  month,
  onMonthChange,
  onEdit,
  disabled,
  fixedHorse = false,
}: {
  records: CareReminder[];
  horses: Horse[];
  types: CareType[];
  month: string;
  onMonthChange: (month: string) => void;
  onEdit: (reminder: CareReminder, trigger: HTMLElement) => void;
  disabled: boolean;
  fixedHorse?: boolean;
}) {
  const today = calendarToday();
  const [selection, setSelection] = useState(today);
  const [modal, setModal] = useState<{ day: string; trigger: HTMLAnchorElement } | null>(null);
  const selectedButton = useRef<HTMLButtonElement>(null);
  const selectedDay = selection.startsWith(`${month}-`)
    ? selection
    : today.startsWith(`${month}-`)
      ? today
      : `${month}-01`;
  const prefix = `reminder-calendar-${useId()}`;
  const byDate = new Map<string, CareReminder[]>();
  const undated = records.filter((record) => record.due_date === null);
  for (const record of records) {
    if (record.due_date !== null) {
      const group = byDate.get(record.due_date) ?? [];
      group.push(record);
      byDate.set(record.due_date, group);
    }
  }
  const monthRecords = records.filter((record) => record.due_date?.startsWith(`${month}-`));
  const selectedRecords = byDate.get(selectedDay) ?? [];
  const previous = adjacentCalendarMonth(month, -1);
  const next = adjacentCalendarMonth(month, 1);
  const monthLabel = calendarMonthLabel(month);

  function dayList(values: CareReminder[]) {
    return (
      <ReminderList
        records={values}
        horses={horses}
        types={types}
        disabled={disabled}
        fixedHorse={fixedHorse}
        onEdit={onEdit}
      />
    );
  }

  return (
    <div className="reminder-calendar-view">
      <section className="reminder-calendar" aria-labelledby={`${prefix}-month`}>
        <div className="reminder-calendar-toolbar">
          <div aria-live="polite" aria-atomic="true">
            <h2 id={`${prefix}-month`}>{monthLabel}</h2>
            <p>
              {monthRecords.length}{" "}
              {monthRecords.length === 1 ? "rappel ce mois-ci" : "rappels ce mois-ci"}
            </p>
          </div>
          <div
            className="reminder-calendar-navigation"
            role="group"
            aria-label="Navigation du calendrier"
          >
            <button
              className="reminder-secondary-button reminder-calendar-arrow"
              type="button"
              aria-label="Mois précédent"
              disabled={disabled || previous === null}
              onClick={() => previous && onMonthChange(previous)}
            >
              ‹
            </button>
            <button
              className="reminder-secondary-button"
              type="button"
              disabled={disabled}
              onClick={() => {
                setSelection(today);
                onMonthChange(today.slice(0, 7));
              }}
            >
              Aujourd’hui
            </button>
            <button
              className="reminder-secondary-button reminder-calendar-arrow"
              type="button"
              aria-label="Mois suivant"
              disabled={disabled || next === null}
              onClick={() => next && onMonthChange(next)}
            >
              ›
            </button>
          </div>
        </div>
        <p className="reminder-calendar-help" id={`${prefix}-help`}>
          Sélectionnez un jour pour consulter ses rappels.
        </p>
        <div className="reminder-calendar-legend" aria-label="Légende du calendrier">
          <span>
            <span className="reminder-calendar-marker" aria-hidden="true">
              A
            </span>{" "}
            Automatique
          </span>
          <span>
            <span className="reminder-calendar-marker" data-mode="punctual" aria-hidden="true">
              P
            </span>{" "}
            Ponctuel
          </span>
        </div>
        <table
          className="reminder-month-grid"
          aria-label={`Calendrier des rappels — ${monthLabel}`}
          aria-describedby={`${prefix}-help`}
        >
          <thead>
            <tr>
              {WEEKDAYS.map((day) => (
                <th key={day} scope="col">
                  <abbr title={day}>{day.slice(0, 3)}</abbr>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {calendarWeeks(month).map((week, index) => (
              <tr key={index}>
                {week.map((day, column) => {
                  const values = day ? (byDate.get(day) ?? []) : [];
                  return (
                    <td
                      key={day ?? `empty-${column}`}
                      className={day ? undefined : "reminder-calendar-outside"}
                    >
                      {day && (
                        <div className="reminder-calendar-cell">
                          <button
                            ref={selectedDay === day ? selectedButton : undefined}
                            type="button"
                            className="reminder-calendar-day"
                            data-today={day === today}
                            data-overflow={values.length > 2}
                            aria-current={day === today ? "date" : undefined}
                            aria-pressed={selectedDay === day}
                            aria-controls={`${prefix}-agenda`}
                            aria-label={`Voir les rappels du ${calendarDayLabel(day)} : ${values.length} ${values.length === 1 ? "rappel" : "rappels"}`}
                            disabled={disabled}
                            onClick={() => setSelection(day)}
                          >
                            <span className="reminder-calendar-day-header">
                              <time dateTime={day}>{Number(day.slice(-2))}</time>
                              {values.length > 0 && (
                                <span className="reminder-calendar-day-count">{values.length}</span>
                              )}
                            </span>
                            <span className="reminder-calendar-events" aria-hidden="true">
                              {values.slice(0, 2).map((reminder) => {
                                const type = types.find(
                                  (type) => type.id === reminder.care_type_id,
                                );
                                const horse = horses.find(
                                  (horse) => horse.id === reminder.horse_id,
                                );
                                return (
                                  <span
                                    key={reminder.id}
                                    className="reminder-calendar-event care-type-tone"
                                    data-care-type={type?.code}
                                  >
                                    <span className="reminder-calendar-event-type">
                                      <span
                                        className="reminder-calendar-marker"
                                        data-mode={reminder.automatic ? "automatic" : "punctual"}
                                      >
                                        {reminder.automatic ? "A" : "P"}
                                      </span>
                                      {type?.label ?? "Soin"}
                                    </span>
                                    {!fixedHorse && (
                                      <span className="reminder-calendar-event-horse">
                                        {horse?.name ?? "Cheval"}
                                      </span>
                                    )}
                                  </span>
                                );
                              })}
                            </span>
                          </button>
                          {values.length > 2 && (
                            <a
                              className="reminder-calendar-more"
                              href={`#${prefix}-dialog`}
                              aria-haspopup="dialog"
                              aria-controls={`${prefix}-dialog`}
                              aria-label={`+ ${values.length - 2} ${values.length === 3 ? "autre" : "autres"} : tous les rappels du ${calendarDayLabel(day)}`}
                              aria-disabled={disabled || undefined}
                              tabIndex={disabled ? -1 : undefined}
                              onClick={(event) => {
                                event.preventDefault();
                                if (disabled) return;
                                setSelection(day);
                                setModal({ day, trigger: event.currentTarget });
                              }}
                            >
                              + {values.length - 2}
                              <span className="reminder-calendar-more-label">
                                {" "}
                                {values.length === 3 ? "autre" : "autres"}
                              </span>
                            </a>
                          )}
                        </div>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {monthRecords.length === 0 && (
          <p className="reminder-calendar-empty" role="status">
            Aucun rappel pour ce mois avec les filtres actuels.
          </p>
        )}
      </section>
      <section
        className="reminder-calendar-agenda"
        id={`${prefix}-agenda`}
        aria-labelledby={`${prefix}-day`}
      >
        <div className="reminder-calendar-agenda-heading" aria-live="polite" aria-atomic="true">
          <h2 id={`${prefix}-day`}>Rappels du {calendarDayLabel(selectedDay)}</h2>
          <p>
            {selectedRecords.length} {selectedRecords.length === 1 ? "rappel" : "rappels"}
          </p>
        </div>
        {selectedRecords.length ? (
          dayList(selectedRecords)
        ) : (
          <p className="reminder-group-empty">Aucun rappel pour cette journée.</p>
        )}
      </section>
      {undated.length > 0 && (
        <details className="reminder-calendar-undated">
          <summary>
            {undated.length} {undated.length === 1 ? "rappel sans date" : "rappels sans date"}
          </summary>
          <p>Ces rappels attendent un premier soin ou un ajustement de fréquence.</p>
          {dayList(undated)}
        </details>
      )}
      {modal && !disabled && modal.day.startsWith(`${month}-`) && (
        <ReminderDayDialog
          id={`${prefix}-dialog`}
          day={modal.day}
          records={byDate.get(modal.day) ?? []}
          horses={horses}
          types={types}
          fixedHorse={fixedHorse}
          opener={modal.trigger}
          fallbackFocus={selectedButton}
          onClose={() => setModal(null)}
          onEdit={(reminder) => {
            // Le formulaire existant est hors de la modale : libérer la page avant de l'ouvrir.
            setModal(null);
            onEdit(reminder, modal.trigger);
          }}
        />
      )}
    </div>
  );
}
