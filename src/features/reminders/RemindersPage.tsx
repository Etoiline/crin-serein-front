/**
 * Consulter les rappels en liste ou calendrier avec des filtres privés communs.
 * Les formulaires distinguent les deux modes ; les refus masquent cache et brouillon.
 */
import { useEffect, useId, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";

import { ApiError } from "../../lib/api/client";
import { useCareTypes } from "../care/queries";
import { useHorses } from "../horses/queries";
import type { Horse } from "../horses/api";
import type { CareReminder, GeneralReminder } from "./api";
import { GeneralReminderSettings } from "./GeneralReminderSettings";
import { ReminderForm } from "./ReminderForm";
import { ReminderList } from "./ReminderList";
import { ReminderCalendar } from "./ReminderCalendar";
import { calendarToday, isCalendarMonth } from "./calendar";
import { useReminders, useGeneralReminders } from "./queries";
import "../care/care.css";
import "./reminders.css";

const isInaccessible = (error: Error | null) =>
  error instanceof ApiError && [401, 403, 404, 422].includes(error.status ?? 0);

/** Garder les deux usages visibles et appliquer les filtres à chaque présentation. */
export function RemindersPage({ horse }: { horse?: Horse }) {
  const [search, setSearch] = useSearchParams();
  const horseId = horse?.id ?? search.get("cheval") ?? "",
    typeId = search.get(horse ? "rappel_type" : "type") ?? "";
  const viewKey = horse ? "rappel_vue" : "vue";
  const monthKey = horse ? "rappel_mois" : "mois";
  const calendarView = search.get(viewKey) === "calendrier";
  const monthValue = search.get(monthKey) ?? "";
  const month = isCalendarMonth(monthValue) ? monthValue : calendarToday().slice(0, 7);
  const prefix = `reminder-filters-${useId()}`;
  const [formMode, setFormMode] = useState<boolean | null>(null);
  const [editing, setEditing] = useState<CareReminder | undefined>();
  const [generalEditing, setGeneralEditing] = useState<GeneralReminder | undefined>();
  const adding = formMode !== null;
  const automaticButton = useRef<HTMLButtonElement>(null);
  const punctualButton = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const lastMode = useRef(false);
  const wasAdding = useRef(false);
  const horses = useHorses(),
    types = useCareTypes();
  const parentDenied = isInaccessible(horses.error) || isInaccessible(types.error);
  const knownHorses = parentDenied ? [] : horse ? [horse] : (horses.data ?? []);
  const knownTypes = parentDenied ? [] : (types.data ?? []);
  const dependenciesReady = horses.data !== undefined && types.data !== undefined;
  const invalidHorse =
    !!horseId && horses.data !== undefined && !knownHorses.some((horse) => horse.id === horseId);
  const invalidType =
    !!typeId && types.data !== undefined && !knownTypes.some((type) => type.id === typeId);
  const eligible =
    !parentDenied && dependenciesReady && knownHorses.length > 0 && !invalidHorse && !invalidType;
  const history = useReminders(horseId, typeId, eligible);
  const general = useGeneralReminders(eligible && !horse);
  const denied = parentDenied || isInaccessible(history.error) || isInaccessible(general.error);
  const errors = [
    ...new Set(
      [horses, types, history, general]
        .filter((query) => query.isError)
        .map((query) => query.error!.message),
    ),
  ];

  function changeFilters(nextHorse: string, nextType: string) {
    if (horse) {
      setSearch((previous) => {
        const params = new URLSearchParams(previous);
        if (nextType) params.set("rappel_type", nextType);
        else params.delete("rappel_type");
        return params;
      });
      return;
    }
    const params = new URLSearchParams(search);
    if (nextHorse) params.set("cheval", nextHorse);
    else params.delete("cheval");
    if (nextType) params.set("type", nextType);
    else params.delete("type");
    setSearch(params);
  }
  function changeCalendar(nextView: boolean, nextMonth = month) {
    setSearch((previous) => {
      const params = new URLSearchParams(previous);
      if (nextView) params.set(viewKey, "calendrier");
      else params.delete(viewKey);
      params.set(monthKey, nextMonth);
      return params;
    });
  }
  const viewSwitch = (
    <div className="reminders-view-switch" role="group" aria-label="Affichage des rappels">
      <button
        type="button"
        aria-pressed={!calendarView}
        disabled={adding}
        onClick={() => changeCalendar(false)}
      >
        Liste
      </button>
      <button
        type="button"
        aria-pressed={calendarView}
        disabled={adding}
        onClick={() => changeCalendar(true)}
      >
        Calendrier
      </button>
    </div>
  );
  function openForm(automatic: boolean, reminder?: CareReminder, source?: HTMLElement) {
    trigger.current = source ?? (automatic ? automaticButton : punctualButton).current;
    lastMode.current = automatic;
    setEditing(reminder);
    setGeneralEditing(undefined);
    setFormMode(automatic);
  }
  useEffect(() => {
    if (!adding && wasAdding.current) {
      // Une ligne supprimée ou sortie du filtre laisse le focus sur l'ajout du même groupe.
      const target = trigger.current?.isConnected
        ? trigger.current
        : (lastMode.current ? automaticButton : punctualButton).current;
      target?.focus();
    }
    wasAdding.current = adding;
  }, [adding]);

  function groupForm(automatic: boolean) {
    if (formMode !== automatic || !eligible) return undefined;
    return (
      <ReminderForm
        key={generalEditing?.id ?? editing?.id ?? String(automatic)}
        automatic={automatic}
        horseId={horseId}
        typeId={typeId}
        horses={knownHorses}
        types={knownTypes}
        reminder={editing}
        generalReminder={generalEditing}
        fixedHorse={!!horse}
        onDeleted={() => {
          setFormMode(null);
          setEditing(undefined);
          setGeneralEditing(undefined);
        }}
        onCancel={() => setFormMode(null)}
        onSaved={(saved) => {
          setFormMode(null);
          changeFilters(horseId && saved.length === 1 ? saved[0]!.horse_id : "", "");
        }}
      />
    );
  }

  return (
    <section
      className={horse ? "horse-reminders" : "reminders-page"}
      aria-labelledby={horse ? undefined : "reminders-title"}
      aria-label={horse ? `Rappels de ${horse.name}` : undefined}
    >
      {!horse && (
        <div className="page-heading reminders-heading">
          <h1 id="reminders-title">Rappels</h1>
          {viewSwitch}
        </div>
      )}
      {horse && <div className="horse-reminders-view-heading">{viewSwitch}</div>}
      {errors.length > 0 && (
        <div className="reminder-load-error">
          <p className="form-message form-error" role="alert">
            {denied ? "Vous n’avez pas accès à ces rappels." : errors.join(" ")}
          </p>
          {!denied && (
            <button
              className="reminder-secondary-button"
              type="button"
              onClick={() => {
                void horses.refetch();
                void types.refetch();
                if (eligible) void history.refetch();
                if (eligible && !horse) void general.refetch();
              }}
            >
              Réessayer
            </button>
          )}
        </div>
      )}
      {!denied && (
        <>
          <div className="reminder-filters" role="group" aria-label="Filtres des rappels">
            {!horse && (
              <div className="form-field">
                <label htmlFor={`${prefix}-horse`}>Filtrer les rappels par cheval</label>
                <select
                  id={`${prefix}-horse`}
                  disabled={adding || horses.data === undefined}
                  value={horseId}
                  onChange={(event) => changeFilters(event.target.value, typeId)}
                >
                  <option value="">Tous les chevaux</option>
                  {invalidHorse && <option value={horseId}>Cheval indisponible</option>}
                  {knownHorses.map((horse) => (
                    <option key={horse.id} value={horse.id}>
                      {horse.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="form-field">
              <label htmlFor={`${prefix}-type`}>Filtrer les rappels par type</label>
              <select
                id={`${prefix}-type`}
                disabled={adding || types.data === undefined}
                value={typeId}
                onChange={(event) => changeFilters(horseId, event.target.value)}
              >
                <option value="">Tous les types</option>
                {invalidType && <option value={typeId}>Type indisponible</option>}
                {knownTypes.map((type) => (
                  <option key={type.id} value={type.id}>
                    {type.label}
                  </option>
                ))}
              </select>
            </div>
            <button
              className="reminder-secondary-button"
              type="button"
              disabled={adding || (!typeId && (!!horse || !horseId))}
              onClick={() => changeFilters("", "")}
            >
              Réinitialiser les filtres
            </button>
          </div>
          {(invalidHorse || invalidType) && (
            <p className="form-message form-error" role="alert">
              {invalidHorse
                ? "Ce cheval est introuvable ou vous n’avez pas accès à sa fiche."
                : "Ce type de soin est indisponible."}
            </p>
          )}
          {(horses.isPending || types.isPending) && (
            <p className="page-status" role="status">
              Chargement du carnet…
            </p>
          )}
          {dependenciesReady && knownHorses.length === 0 && (
            <div className="reminder-empty">
              <p>Ajoutez un cheval pour créer ses rappels.</p>
              <Link className="primary-button" to="/mes-chevaux/ajouter">
                Ajouter un cheval
              </Link>
            </div>
          )}
          {eligible && history.isPending && (
            <p className="page-status" role="status">
              Chargement des rappels…
            </p>
          )}
          <div className="reminder-actions">
            <button
              ref={automaticButton}
              type="button"
              className="primary-button"
              disabled={adding || !eligible || !knownTypes.length}
              onClick={() => openForm(true)}
            >
              Ajouter un rappel automatique
            </button>
            <button
              ref={punctualButton}
              type="button"
              className="reminder-secondary-button"
              disabled={adding || !eligible || !knownTypes.length}
              onClick={() => openForm(false)}
            >
              Ajouter un rappel ponctuel
            </button>
          </div>
          {groupForm(true)}
          {groupForm(false)}
          {eligible &&
            history.data &&
            (calendarView ? (
              <ReminderCalendar
                records={history.data}
                horses={knownHorses}
                types={knownTypes}
                fixedHorse={!!horse}
                month={month}
                disabled={adding}
                onMonthChange={(nextMonth) => changeCalendar(true, nextMonth)}
                onEdit={(reminder, source) => openForm(reminder.automatic, reminder, source)}
              />
            ) : (
              <ReminderList
                fixedHorse={!!horse}
                records={history.data}
                horses={knownHorses}
                types={knownTypes}
                disabled={adding || !eligible || knownTypes.length === 0}
                filtered={!!horseId || !!typeId}
                onEdit={(reminder, source) => openForm(reminder.automatic, reminder, source)}
              />
            ))}
          {!horse &&
            eligible &&
            general.data?.some((rule) => !typeId || rule.care_type_id === typeId) && (
              <details className="reminder-settings">
                <summary>Réglages généraux</summary>
                <GeneralReminderSettings
                  rules={(general.data ?? []).filter(
                    (rule) => !typeId || rule.care_type_id === typeId,
                  )}
                  types={knownTypes}
                  disabled={adding}
                  onEdit={(rule, source) => {
                    openForm(true, undefined, source);
                    setGeneralEditing(rule);
                  }}
                />
              </details>
            )}
          {eligible && history.isFetching && !history.isPending && (
            <p className="field-help" role="status">
              Actualisation des rappels…
            </p>
          )}
        </>
      )}
    </section>
  );
}
