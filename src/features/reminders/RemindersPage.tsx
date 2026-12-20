/**
 * Consulter les rappels en liste ou calendrier avec des filtres privés communs.
 * L'ajout accompagne le titre de la page ; le choix de vue précède les filtres.
 * Un ajout unique ouvre le choix du mode en modale ; les refus masquent cache et brouillon.
 *
 * Les deux vues consomment les mêmes filtres mais des contrats adaptés : une page de
 * lignes ou un résumé de mois. Les règles générales restent consultables séparément des
 * occurrences héritées, afin d'ouvrir la bonne portée de modification.
 */
import { useEffect, useId, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router";

import { ApiError } from "../../lib/api/client";
import { useCareTypes } from "../care/queries";
import { AddHorseAction } from "../horses/AddHorseAction";
import { useHorses } from "../horses/queries";
import type { Horse } from "../horses/api";
import { getReminder, REMINDERS_PAGE_SIZE } from "./api";
import type { CareReminder, GeneralReminder } from "./api";
import { GeneralReminderSettings } from "./GeneralReminderSettings";
import { ReminderForm } from "./ReminderForm";
import { ReminderList } from "./ReminderList";
import { ReminderCalendar } from "./ReminderCalendar";
import { calendarToday, isCalendarMonth } from "./calendar";
import { useReminders, useGeneralReminders, useReminderCalendar } from "./queries";
import { ReminderPagination } from "./ReminderPagination";
import "../care/care.css";
import "./reminders.css";

const isInaccessible = (error: Error | null) =>
  error instanceof ApiError && [401, 403, 404, 422].includes(error.status ?? 0);

/** Garder la consultation filtrée et le contexte des formulaires en modale. */
export function RemindersPage({ horse }: { horse?: Horse }) {
  const [search, setSearch] = useSearchParams();
  const location = useLocation();
  const horseId = horse?.id ?? search.get("cheval") ?? "",
    typeId = search.get(horse ? "rappel_type" : "type") ?? "";
  const viewKey = horse ? "rappel_vue" : "vue";
  const monthKey = horse ? "rappel_mois" : "mois";
  const calendarView = search.get(viewKey) === "calendrier";
  const pageKey = horse ? "rappel_page" : "page";
  const pageValue = search.get(pageKey) ?? "1";
  const pageNumber = Number(pageValue);
  const page =
    /^[1-9]\d*$/.test(pageValue) &&
    Number.isSafeInteger(pageNumber) &&
    (pageNumber - 1) * REMINDERS_PAGE_SIZE <= 2_147_483_647
      ? pageNumber - 1
      : 0;
  const monthValue = search.get(monthKey) ?? "";
  const month = isCalendarMonth(monthValue) ? monthValue : calendarToday().slice(0, 7);
  const prefix = `reminder-filters-${useId()}`;
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<CareReminder | undefined>();
  const [generalEditing, setGeneralEditing] = useState<GeneralReminder | undefined>();
  const [formVersion, setFormVersion] = useState(0);
  const addButton = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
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
  const history = useReminders(
    horseId,
    typeId,
    eligible && !calendarView,
    page * REMINDERS_PAGE_SIZE,
  );
  const calendar = useReminderCalendar(horseId, typeId, month, eligible && calendarView);
  const active = calendarView ? calendar : history;
  const general = useGeneralReminders(eligible && !horse);
  const denied = parentDenied || isInaccessible(active.error) || isInaccessible(general.error);
  const errors = [
    ...new Set(
      [horses, types, active, general]
        .filter((query) => query.isError)
        .map((query) => query.error!.message),
    ),
  ];

  function changeFilters(nextHorse: string, nextType: string) {
    if (horse) {
      setSearch(
        (previous) => {
          const params = new URLSearchParams(previous);
          params.delete(pageKey);
          if (nextType) params.set("rappel_type", nextType);
          else params.delete("rappel_type");
          return params;
        },
        { state: location.state },
      );
      return;
    }
    const params = new URLSearchParams(search);
    params.delete(pageKey);
    if (nextHorse) params.set("cheval", nextHorse);
    else params.delete("cheval");
    if (nextType) params.set("type", nextType);
    else params.delete("type");
    setSearch(params, { state: location.state });
  }
  function changePage(nextPage: number, replace = false) {
    setSearch(
      (previous) => {
        const params = new URLSearchParams(previous);
        if (nextPage > 0) params.set(pageKey, String(nextPage + 1));
        else params.delete(pageKey);
        return params;
      },
      { replace, state: location.state },
    );
  }
  function changeCalendar(nextView: boolean, nextMonth = month) {
    setSearch(
      (previous) => {
        const params = new URLSearchParams(previous);
        if (nextView) params.set(viewKey, "calendrier");
        else params.delete(viewKey);
        params.set(monthKey, nextMonth);
        return params;
      },
      { state: location.state },
    );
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
  const addAction = !denied && (
    <button
      ref={addButton}
      type="button"
      className="primary-button"
      disabled={adding || !eligible || !knownTypes.length}
      onClick={() => openForm()}
    >
      Ajouter un rappel
    </button>
  );
  function openForm(reminder?: CareReminder, source?: HTMLElement) {
    trigger.current = source ?? addButton.current;
    setEditing(reminder);
    setGeneralEditing(undefined);
    setAdding(true);
  }
  useEffect(() => {
    if (!adding && wasAdding.current) {
      // Une ligne supprimée ou sortie du filtre laisse le focus sur l'ajout unique.
      const target = trigger.current?.isConnected ? trigger.current : addButton.current;
      target?.focus();
    }
    wasAdding.current = adding;
  }, [adding]);

  /** Repartir du réglage courant même si son échéance a quitté la page affichée. */
  async function reloadDraft() {
    if (generalEditing) {
      const { data } = await general.refetch({ throwOnError: true });
      const current = data?.find((rule) => rule.id === generalEditing.id);
      if (!current) throw new ApiError("Ce rappel est introuvable.", 404, "reminder_not_found");
      setGeneralEditing(current);
    } else if (editing && editing.source !== "general") {
      setEditing(await getReminder(editing.horse_id, editing.id));
    } else {
      return;
    }
    setFormVersion((previous) => previous + 1);
    void active.refetch();
  }

  function reminderForm() {
    if (!adding || !eligible) return undefined;
    return (
      <ReminderForm
        key={formVersion}
        initialAutomatic={!!generalEditing || editing?.automatic === true}
        horseId={horseId}
        typeId={typeId}
        horses={knownHorses}
        types={knownTypes}
        reminder={editing}
        generalReminder={generalEditing}
        fixedHorse={!!horse}
        onReload={reloadDraft}
        onDeleted={() => {
          setAdding(false);
          setEditing(undefined);
          setGeneralEditing(undefined);
        }}
        onCancel={() => setAdding(false)}
        onSaved={(saved) => {
          setAdding(false);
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
          {addAction}
        </div>
      )}
      <div className="reminder-actions">
        {horse && addAction}
        {viewSwitch}
      </div>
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
                if (eligible) void active.refetch();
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
              <AddHorseAction />
            </div>
          )}
          {eligible && active.isPending && (
            <p className="page-status" role="status">
              Chargement des rappels…
            </p>
          )}
          {reminderForm()}
          {eligible &&
            (calendarView ? (
              <ReminderCalendar
                key={`${horseId}:${typeId}`}
                data={calendar.data}
                horseId={horseId}
                typeId={typeId}
                horses={knownHorses}
                types={knownTypes}
                fixedHorse={!!horse}
                month={month}
                disabled={adding}
                onMonthChange={(nextMonth) => changeCalendar(true, nextMonth)}
                onEdit={openForm}
              />
            ) : (
              history.data && (
                <>
                  <ReminderList
                    fixedHorse={!!horse}
                    records={history.data.items}
                    horses={knownHorses}
                    types={knownTypes}
                    disabled={adding || !eligible || knownTypes.length === 0}
                    filtered={!!horseId || !!typeId}
                    onEdit={openForm}
                  />
                  <ReminderPagination
                    page={page}
                    total={history.data.total}
                    busy={history.isFetching || history.isError}
                    disabled={adding}
                    onChange={changePage}
                  />
                </>
              )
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
                    openForm(undefined, source);
                    setGeneralEditing(rule);
                  }}
                />
              </details>
            )}
          {eligible && active.isFetching && !active.isPending && (
            <p className="field-help" role="status">
              Actualisation des rappels…
            </p>
          )}
        </>
      )}
    </section>
  );
}
