/**
 * Lire le résumé mensuel et ouvrir les pages de la journée ou des rappels sans date.
 *
 * Le résumé mensuel fournit des aperçus et des compteurs, puis ReminderAgenda charge le
 * détail choisi. Les rappels sans date gardent un panneau séparé afin de rester
 * accessibles sans leur inventer un emplacement dans le calendrier.
 */
import { useId, useRef, useState } from "react";

import type { CareType } from "../care/api";
import type { HorseOption } from "../horses/api";
import type { CareReminder, ReminderCalendarData } from "./api";
import {
  adjacentCalendarMonth,
  calendarDayLabel,
  calendarMonthLabel,
  calendarToday,
  calendarWeeks,
} from "./calendar";
import { ReminderAgenda } from "./ReminderAgenda";
import { ReminderDayDialog } from "./ReminderDayDialog";
import "./calendar.css";

const WEEKDAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];

/**
 * Composer le mois, la sélection d'un jour et l'accès aux listes détaillées.
 * data est un résumé avec aperçus limités ; ReminderAgenda demande séparément les pages complètes.
 * Les callbacks transmettent au parent la navigation mensuelle et l'ouverture du bon formulaire.
 */
export function ReminderCalendar({
  data,
  horseId,
  typeId,
  horses,
  types,
  month,
  onMonthChange,
  onEdit,
  disabled,
  fixedHorse = false,
}: {
  data: ReminderCalendarData | undefined;
  horseId: string;
  typeId: string;
  horses: HorseOption[];
  types: CareType[];
  month: string;
  onMonthChange: (month: string) => void;
  onEdit: (reminder: CareReminder, trigger: HTMLElement) => void;
  disabled: boolean;
  fixedHorse?: boolean;
}) {
  const today = calendarToday();
  const [selection, setSelection] = useState(today);
  const [undatedOpen, setUndatedOpen] = useState(false);
  const [modal, setModal] = useState<{ day: string; trigger: HTMLAnchorElement } | null>(null);
  const selectedButton = useRef<HTMLButtonElement>(null);
  const selectedDay = selection.startsWith(`${month}-`)
    ? selection
    : today.startsWith(`${month}-`)
      ? today
      : `${month}-01`;
  const prefix = `reminder-calendar-${useId()}`;
  const byDate = new Map((data?.days ?? []).map((day) => [day.day, day]));
  const undatedTotal = data?.undated_total ?? 0;
  const monthTotal = (data?.days ?? []).reduce((total, day) => total + day.total, 0);
  const selectedTotal = byDate.get(selectedDay)?.total ?? 0;
  const previous = adjacentCalendarMonth(month, -1);
  const next = adjacentCalendarMonth(month, 1);
  const monthLabel = calendarMonthLabel(month);

  function dayList(dueDate: string, undated = false) {
    return (
      <ReminderAgenda
        key={dueDate || "undated"}
        horseId={horseId}
        typeId={typeId}
        dueDate={dueDate}
        undated={undated}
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
            {data && (
              <p>
                {monthTotal} {monthTotal === 1 ? "rappel ce mois-ci" : "rappels ce mois-ci"}
              </p>
            )}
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
                  const summary = day ? byDate.get(day) : undefined;
                  const values = summary?.items ?? [];
                  const count = summary?.total ?? 0;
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
                            data-overflow={count > 2}
                            aria-current={day === today ? "date" : undefined}
                            aria-pressed={selectedDay === day}
                            aria-controls={`${prefix}-agenda`}
                            aria-label={`Voir les rappels du ${calendarDayLabel(day)} : ${count} ${count === 1 ? "rappel" : "rappels"}`}
                            disabled={disabled || !data}
                            onClick={() => setSelection(day)}
                          >
                            <span className="reminder-calendar-day-header">
                              <time dateTime={day}>{Number(day.slice(-2))}</time>
                              {count > 0 && (
                                <span className="reminder-calendar-day-count">{count}</span>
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
                          {count > 2 && (
                            <a
                              className="reminder-calendar-more"
                              href={`#${prefix}-dialog`}
                              aria-haspopup="dialog"
                              aria-controls={`${prefix}-dialog`}
                              aria-label={`+ ${count - 2} ${count === 3 ? "autre" : "autres"} : tous les rappels du ${calendarDayLabel(day)}`}
                              aria-disabled={disabled || undefined}
                              tabIndex={disabled ? -1 : undefined}
                              onClick={(event) => {
                                event.preventDefault();
                                if (disabled) return;
                                setSelection(day);
                                setModal({ day, trigger: event.currentTarget });
                              }}
                            >
                              + {count - 2}
                              <span className="reminder-calendar-more-label">
                                {" "}
                                {count === 3 ? "autre" : "autres"}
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
        {data && monthTotal === 0 && (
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
            {selectedTotal} {selectedTotal === 1 ? "rappel" : "rappels"}
          </p>
        </div>
        {!data ? null : selectedTotal ? (
          dayList(selectedDay)
        ) : (
          <p className="reminder-group-empty">Aucun rappel pour cette journée.</p>
        )}
      </section>
      {undatedTotal > 0 && (
        <details
          open={undatedOpen}
          className="reminder-calendar-undated"
          onToggle={(event) => setUndatedOpen(event.currentTarget.open)}
        >
          <summary>
            {undatedTotal} {undatedTotal === 1 ? "rappel sans date" : "rappels sans date"}
          </summary>
          <p>Ces rappels attendent un premier soin ou un ajustement de fréquence.</p>
          {undatedOpen && dayList("", true)}
        </details>
      )}
      {modal && data && !disabled && modal.day.startsWith(`${month}-`) && (
        <ReminderDayDialog
          id={`${prefix}-dialog`}
          day={modal.day}
          total={byDate.get(modal.day)?.total ?? 0}
          opener={modal.trigger}
          fallbackFocus={selectedButton}
          onClose={() => setModal(null)}
        >
          <ReminderAgenda
            horseId={horseId}
            typeId={typeId}
            dueDate={modal.day}
            horses={horses}
            types={types}
            fixedHorse={fixedHorse}
            disabled={false}
            onEdit={(reminder) => {
              setModal(null);
              onEdit(reminder, modal.trigger);
            }}
          />
        </ReminderDayDialog>
      )}
    </div>
  );
}
