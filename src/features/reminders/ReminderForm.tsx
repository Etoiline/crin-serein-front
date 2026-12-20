/**
 * Choisir le mode d'un rappel dans une modale native, puis saisir sa date ou sa durée.
 * La validation guide le focus et garde le brouillon ; le serveur refuse les doublons automatiques.
 *
 * Les modes ponctuel et automatique conservent leurs saisies locales pendant le choix.
 * L'aperçu dépend du dernier soin et de la durée demandée ; il doit être distingué de la
 * réponse qui confirme réellement la création ou la modification du réglage.
 */
import { useMutation } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { createPortal } from "react-dom";

import { ApiError } from "../../lib/api/client";
import { careDateLabel } from "../care/api";
import type { CareType } from "../care/api";
import { isCalendarDate } from "../horses/api";
import type { HorseOption } from "../horses/api";
import { ALL_HORSES, FREQUENCY_UNITS, frequencyUnitLabel } from "./api";
import type { CareReminder, FrequencyUnit, GeneralReminder } from "./api";
import { useDeleteReminder, useReminderPreview, useSaveReminder } from "./queries";

type Field = "horse_id" | "care_type_id" | "due_date" | "frequency_interval" | "frequency_unit";
type Errors = Partial<Record<Field, string | undefined>>;
const FIELDS: Field[] = [
  "horse_id",
  "care_type_id",
  "due_date",
  "frequency_interval",
  "frequency_unit",
];

/** Présélectionner le contexte sans imposer de date ou de fréquence médicale. */
export function ReminderForm({
  horseId,
  typeId,
  horses,
  types,
  onCancel,
  onSaved,
  onReload,
  reminder,
  onDeleted,
  initialAutomatic,
  generalReminder,
  fixedHorse = false,
}: {
  horseId: string;
  typeId: string;
  horses: HorseOption[];
  types: CareType[];
  onCancel: () => void;
  onSaved: (saved: CareReminder[]) => void;
  onReload: () => Promise<void>;
  reminder: CareReminder | undefined;
  onDeleted: () => void;
  initialAutomatic: boolean;
  generalReminder?: GeneralReminder | undefined;
  fixedHorse?: boolean;
}) {
  const initial = generalReminder ?? reminder;
  const creating = !reminder && !generalReminder;
  const [automatic, setAutomatic] = useState(initialAutomatic);
  const [selectedHorse, setSelectedHorse] = useState(
    generalReminder
      ? ALL_HORSES
      : reminder?.horse_id || horseId || (horses.length === 1 ? horses[0]!.id : ""),
  );
  const individualHorse = useRef(selectedHorse === ALL_HORSES ? horseId : selectedHorse);
  const [draft, setDraft] = useState({
    care_type_id: initial?.care_type_id ?? typeId,
    due_date: reminder?.due_date ?? "",
    interval: initial?.frequency_interval ? String(initial.frequency_interval) : "1",
    unit: initial?.frequency_unit ?? ("years" as FrequencyUnit),
  });
  const [validation, setValidation] = useState<Errors>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const prefix = `reminder-form-${useId()}`;
  const dialog = useRef<HTMLDialogElement>(null);
  const horseInput = useRef<HTMLSelectElement>(null);
  const modeInput = useRef<HTMLInputElement>(null);
  const typeInput = useRef<HTMLSelectElement>(null);
  const errorAlert = useRef<HTMLParagraphElement>(null);
  // Le parent fige le réglage à l'ouverture du formulaire. Une occurrence
  // héritée permet de créer une exception, jamais de supprimer la règle source.
  // Passer d'un cheval à « Tous les chevaux » crée une règle générale sans
  // réutiliser l'identifiant ni la révision du rappel spécifique.
  const reference =
    selectedHorse === ALL_HORSES
      ? generalReminder
      : reminder?.source === "general" || reminder?.horse_id !== selectedHorse
        ? undefined
        : reminder;
  const mutation = useSaveReminder(
    selectedHorse,
    reference,
    onSaved,
    horses.map((horse) => horse.id),
  );
  const removal = useDeleteReminder(selectedHorse, reference, onDeleted);
  const reload = useMutation({ mutationFn: onReload, retry: false });
  const saving = mutation.isPending || removal.isPending || reload.isPending;
  const interval = Number(draft.interval);
  const allHorses = automatic && selectedHorse === ALL_HORSES;
  const previewEnabled =
    automatic &&
    /^\d+$/.test(draft.interval) &&
    Number.isInteger(interval) &&
    interval >= 1 &&
    interval <= 999 &&
    (allHorses ? horses.length > 0 : horses.some((horse) => horse.id === selectedHorse)) &&
    types.some((type) => type.id === draft.care_type_id);
  const preview = useReminderPreview(
    selectedHorse,
    draft.care_type_id,
    interval,
    draft.unit,
    previewEnabled,
  );
  const writeError = mutation.error ?? removal.error;
  const serverError = writeError instanceof ApiError ? writeError : null;
  const conflict = serverError?.status === 409 && serverError.code === "reminder_revision_conflict";
  // L'ajout individuel cible un cheval précis. La règle générale cible le
  // compte et exige qu'il reste au moins un cheval au moment de la création.
  const missingHorse = serverError?.status === 404 && serverError.code === "horse_not_found";
  const emptyHerd =
    allHorses &&
    !reference &&
    serverError?.status === 422 &&
    serverError.fields.includes("horse_id");
  // Bloquer aussi les écritures sur un réglage déjà retiré par un autre onglet.
  const blocked =
    conflict || missingHorse || emptyHerd || (removal.isError && serverError?.status === 404);
  const writeMessage = emptyHerd
    ? "Il ne reste aucun cheval dans le carnet. Ajoutez un cheval avant de créer un rappel général."
    : (serverError?.message ??
      (removal.isError
        ? "La désactivation n’a pas pu être confirmée."
        : "L’enregistrement n’a pas pu être confirmé."));
  const fieldError = (field: Field) =>
    validation[field] ??
    (serverError?.fields.includes(field) ? "Vérifiez cette information." : undefined);
  const errorText = (field: Field) =>
    fieldError(field) ? (
      <p className="field-error" id={`${prefix}-${field}-error`}>
        {fieldError(field)}
      </p>
    ) : null;
  const description = (field: Field) =>
    fieldError(field) ? `${prefix}-${field}-error` : undefined;
  function edited() {
    setValidation({});
    // Retoucher la saisie ne renouvelle pas la révision. Après un conflit,
    // les deux écritures restent bloquées jusqu'à la relecture explicite.
    if (!blocked) {
      mutation.reset();
      removal.reset();
    }
    setConfirmDelete(false);
  }
  function updateDraft<K extends keyof typeof draft>(field: K, value: (typeof draft)[K]) {
    // Capturer la valeur pendant l'événement : un rendu différé peut restaurer
    // le champ natif avant l'exécution de la mise à jour fonctionnelle.
    setDraft((previous) => ({ ...previous, [field]: value }));
    edited();
  }
  function changeMode(next: boolean) {
    if (saving || !creating) return;
    setAutomatic(next);
    // Un rappel ponctuel exige un cheval : retrouver la sélection individuelle précédente.
    if (!next && selectedHorse === ALL_HORSES) setSelectedHorse(individualHorse.current);
    edited();
  }
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    if (modeInput.current) modeInput.current.focus();
    else if (!horseInput.current?.value) horseInput.current?.focus();
    else typeInput.current?.focus();
    return () => element?.close();
  }, []);
  useEffect(() => {
    // Les champs deviennent inactifs pendant la requête : garder le focus dans la modale.
    if (saving) dialog.current?.focus();
  }, [saving]);
  useEffect(() => {
    const first = serverError?.fields.find((field) => FIELDS.includes(field as Field));
    if (first) document.getElementById(`${prefix}-${first}`)?.focus();
    // Un conflit n'a pas de champ invalide : montrer son message, même en bas de la modale.
    else if (writeError) errorAlert.current?.focus();
  }, [serverError, writeError, prefix]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || blocked) return;
    const errors: Errors = {};
    if (!(allHorses ? horses.length > 0 : horses.some((horse) => horse.id === selectedHorse)))
      errors.horse_id = "Choisissez le cheval concerné.";
    if (!types.some((type) => type.id === draft.care_type_id))
      errors.care_type_id = "Choisissez un type de soin.";
    if (!automatic && (!isCalendarDate(draft.due_date) || draft.due_date < "0001-01-01"))
      errors.due_date = "Renseignez une date valide.";
    const interval = Number(draft.interval);
    if (
      automatic &&
      (!/^\d+$/.test(draft.interval) ||
        !Number.isInteger(interval) ||
        interval < 1 ||
        interval > 999)
    )
      errors.frequency_interval = "Saisissez un nombre entier entre 1 et 999.";
    setValidation(errors);
    mutation.reset();
    removal.reset();
    setConfirmDelete(false);
    const first = FIELDS.find((field) => errors[field]);
    if (first) {
      document.getElementById(`${prefix}-${first}`)?.focus();
      return;
    }
    mutation.mutate({
      care_type_id: draft.care_type_id,
      automatic,
      due_date: automatic ? null : draft.due_date,
      // Préserver une ancienne fréquence indicative, sans l'afficher comme une
      // répétition ni changer la date choisie d'un rappel ponctuel existant.
      frequency_interval: automatic ? interval : (reminder?.frequency_interval ?? null),
      frequency_unit: automatic ? draft.unit : (reminder?.frequency_unit ?? null),
    });
  }

  return createPortal(
    <dialog
      ref={dialog}
      className="reminder-form-dialog"
      aria-labelledby={`${prefix}-title`}
      tabIndex={-1}
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) onCancel();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const controls = event.currentTarget.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled):not([type="radio"]), input[type="radio"]:checked:not(:disabled), select:not(:disabled), textarea:not(:disabled)',
        );
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (!first) {
          event.preventDefault();
          dialog.current?.focus();
        } else if (
          event.shiftKey &&
          (document.activeElement === first || document.activeElement === dialog.current)
        ) {
          event.preventDefault();
          last?.focus();
        } else if (
          !event.shiftKey &&
          (document.activeElement === last ||
            document.activeElement === dialog.current ||
            (document.activeElement === errorAlert.current && !conflict))
        ) {
          event.preventDefault();
          first.focus();
        }
      }}
    >
      <form
        className="reminder-form"
        noValidate
        onSubmit={submit}
        aria-labelledby={`${prefix}-title`}
        aria-busy={saving}
      >
        <div className="reminder-form-heading">
          <h2 id={`${prefix}-title`}>
            {creating
              ? "Ajouter un rappel"
              : generalReminder
                ? "Configurer le rappel général"
                : reminder?.source === "general"
                  ? "Personnaliser le rappel de ce cheval"
                  : automatic
                    ? "Configurer le rappel automatique"
                    : "Modifier le rappel ponctuel"}
          </h2>
          <button
            type="button"
            className="reminder-secondary-button"
            disabled={saving}
            onClick={onCancel}
          >
            Fermer
          </button>
        </div>
        <fieldset disabled={saving}>
          {creating && (
            <fieldset className="reminder-mode-choice">
              <legend>Mode du rappel</legend>
              <div className="reminder-mode-options">
                <label className="reminder-mode-option" data-selected={!automatic}>
                  <input
                    ref={modeInput}
                    type="radio"
                    name={`${prefix}-mode`}
                    value="punctual"
                    checked={!automatic}
                    aria-labelledby={`${prefix}-punctual-label`}
                    aria-describedby={`${prefix}-punctual-help`}
                    onChange={() => changeMode(false)}
                  />
                  <span>
                    <strong id={`${prefix}-punctual-label`}>Ponctuel</strong>
                    <span id={`${prefix}-punctual-help`}>Une date précise, sans répétition.</span>
                  </span>
                </label>
                <label className="reminder-mode-option" data-selected={automatic}>
                  <input
                    type="radio"
                    name={`${prefix}-mode`}
                    value="automatic"
                    checked={automatic}
                    aria-labelledby={`${prefix}-automatic-label`}
                    aria-describedby={`${prefix}-automatic-help`}
                    onChange={() => changeMode(true)}
                  />
                  <span>
                    <strong id={`${prefix}-automatic-label`}>Automatique</strong>
                    <span id={`${prefix}-automatic-help`}>Calculé depuis le dernier soin.</span>
                  </span>
                </label>
              </div>
            </fieldset>
          )}
          <div className="form-field">
            <label htmlFor={`${prefix}-horse_id`}>Cheval concerné</label>
            <select
              id={`${prefix}-horse_id`}
              ref={horseInput}
              value={selectedHorse}
              required
              disabled={fixedHorse || !!generalReminder || (reminder !== undefined && !automatic)}
              aria-invalid={!!fieldError("horse_id")}
              aria-describedby={description("horse_id")}
              onChange={(event) => {
                setSelectedHorse(event.target.value);
                if (event.target.value !== ALL_HORSES) individualHorse.current = event.target.value;
                // Modifier la date ou la fréquence ne rend pas le cheval accessible.
                // Seule une nouvelle sélection explicite permet de reprendre cet ajout.
                if (missingHorse || emptyHerd) mutation.reset();
                edited();
              }}
            >
              <option value="">Choisir un cheval</option>
              {automatic && !fixedHorse && <option value={ALL_HORSES}>Tous les chevaux</option>}
              {horses
                .filter((horse) => !reminder || horse.id === reminder.horse_id)
                .map((horse) => (
                  <option key={horse.id} value={horse.id}>
                    {horse.name}
                  </option>
                ))}
            </select>
            {errorText("horse_id")}
            {allHorses && (
              <p className="field-help">
                Ce réglage général s’appliquera à tous les chevaux actuels et futurs du compte. Les
                rappels spécifiques à un cheval restent prioritaires.
              </p>
            )}
            {automatic && !allHorses && (
              <p className="field-help">
                Ce réglage est spécifique à ce cheval et remplace le rappel général de ce type. Le
                supprimer réactive le rappel général, s’il existe.
              </p>
            )}
          </div>
          <div className={`reminder-form-columns${automatic ? " reminder-type-only" : ""}`}>
            <div className="form-field">
              <label htmlFor={`${prefix}-care_type_id`}>Type de soin</label>
              <select
                id={`${prefix}-care_type_id`}
                ref={typeInput}
                value={draft.care_type_id}
                required
                disabled={!!generalReminder}
                aria-invalid={!!fieldError("care_type_id")}
                aria-describedby={description("care_type_id")}
                onChange={(event) => updateDraft("care_type_id", event.target.value)}
              >
                <option value="">Choisir un type</option>
                {types.map((type) => (
                  <option key={type.id} value={type.id}>
                    {type.label}
                  </option>
                ))}
              </select>
              {errorText("care_type_id")}
            </div>
            {!automatic && (
              <div className="form-field">
                <label htmlFor={`${prefix}-due_date`}>Date du prochain soin</label>
                <input
                  id={`${prefix}-due_date`}
                  type="date"
                  min="0001-01-01"
                  max="9999-12-31"
                  required
                  value={draft.due_date}
                  aria-invalid={!!fieldError("due_date")}
                  aria-describedby={description("due_date")}
                  onChange={(event) => updateDraft("due_date", event.target.value)}
                />
                {errorText("due_date")}
              </div>
            )}
          </div>
          {automatic && (
            <div className="reminder-form-columns">
              <div className="form-field">
                <label htmlFor={`${prefix}-frequency_interval`}>Rappel après</label>
                <input
                  id={`${prefix}-frequency_interval`}
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max="999"
                  step="1"
                  required
                  value={draft.interval}
                  aria-invalid={!!fieldError("frequency_interval")}
                  aria-describedby={description("frequency_interval")}
                  onChange={(event) => updateDraft("interval", event.target.value)}
                />
                {errorText("frequency_interval")}
              </div>
              <div className="form-field">
                <label htmlFor={`${prefix}-frequency_unit`}>Unité de fréquence</label>
                <select
                  id={`${prefix}-frequency_unit`}
                  value={draft.unit}
                  aria-invalid={!!fieldError("frequency_unit")}
                  aria-describedby={description("frequency_unit")}
                  onChange={(event) => updateDraft("unit", event.target.value as FrequencyUnit)}
                >
                  {Object.keys(FREQUENCY_UNITS).map((unit) => (
                    <option key={unit} value={unit}>
                      {frequencyUnitLabel(unit as FrequencyUnit, interval)}
                    </option>
                  ))}
                </select>
                {errorText("frequency_unit")}
              </div>
            </div>
          )}
          {previewEnabled && (
            <div className="reminder-schedule-preview" aria-live="polite">
              {preview.isPending && <p role="status">Calcul de la prochaine date…</p>}
              {preview.isError && (
                <>
                  <p className="form-error" role="alert">
                    {preview.error.message}
                  </p>
                  <button
                    type="button"
                    className="reminder-secondary-button"
                    onClick={() => void preview.refetch()}
                  >
                    Réessayer le calcul
                  </button>
                </>
              )}
              {!preview.isError && preview.data && !Array.isArray(preview.data) && (
                <>
                  {preview.data.last_care_date === null ? (
                    <p>
                      En attente du premier soin : le rappel se calculera dès qu’un soin de ce type
                      sera enregistré pour ce cheval.
                    </p>
                  ) : (
                    <>
                      <p>
                        Dernier soin :{" "}
                        <time dateTime={preview.data.last_care_date}>
                          {careDateLabel(preview.data.last_care_date)}
                        </time>
                      </p>
                      {preview.data.due_date ? (
                        <p className="reminder-next-date">
                          Prochain rappel :{" "}
                          <time dateTime={preview.data.due_date}>
                            {careDateLabel(preview.data.due_date)}
                          </time>
                        </p>
                      ) : (
                        <p className="form-error">
                          Cette fréquence dépasse le calendrier disponible. Choisissez une durée
                          plus courte.
                        </p>
                      )}
                    </>
                  )}
                </>
              )}
              {!preview.isError && preview.data && Array.isArray(preview.data) && (
                <div className="reminder-all-preview">
                  <p className="reminder-next-date">Prochain rappel pour chaque cheval</p>
                  {preview.data.length === 0 ? (
                    <p>Aucun cheval disponible. Actualisez votre carnet.</p>
                  ) : (
                    <ul aria-label="Aperçu des rappels de tous les chevaux">
                      {preview.data.map((schedule) => (
                        <li key={schedule.horse_id}>
                          <strong>{schedule.horse_name}</strong>
                          <span>
                            {schedule.source === "specific"
                              ? "Rappel spécifique conservé"
                              : "Rappel général"}
                          </span>
                          {schedule.last_care_date && (
                            <span>Dernier soin : {careDateLabel(schedule.last_care_date)}</span>
                          )}
                          <span>
                            {schedule.due_date
                              ? `Prochain rappel : ${careDateLabel(schedule.due_date)}`
                              : schedule.calculation_error
                                ? "Fréquence à réduire"
                                : "En attente du premier soin"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}
          <div className="reminder-form-actions">
            <button className="primary-button" type="submit" disabled={blocked}>
              {mutation.isPending ? "Enregistrement en cours…" : "Enregistrer le rappel"}
            </button>
            <button className="reminder-secondary-button" type="button" onClick={onCancel}>
              Annuler
            </button>
            {reference && (
              <button
                className="reminder-disable-button"
                type="button"
                disabled={blocked}
                onClick={() => {
                  mutation.reset();
                  setConfirmDelete(true);
                }}
              >
                {generalReminder ? "Désactiver le rappel général" : "Désactiver le rappel"}
              </button>
            )}
          </div>
          {confirmDelete && !blocked && (
            <div
              className="reminder-disable-confirmation"
              role="group"
              aria-label="Confirmation de désactivation"
            >
              <p>
                {generalReminder
                  ? "Le rappel général sera retiré. Les rappels spécifiques et ponctuels sont conservés."
                  : reminder?.automatic && reminder.general_reminder_id
                    ? "Le rappel spécifique sera retiré et le rappel général s’appliquera à nouveau à ce cheval. Les soins enregistrés sont conservés."
                    : "Ce rappel sera retiré. Les soins enregistrés sont conservés."}
              </p>
              <div className="reminder-form-actions">
                <button
                  type="button"
                  className="reminder-disable-button"
                  onClick={() => removal.mutate()}
                >
                  Confirmer la désactivation
                </button>
                <button
                  type="button"
                  className="reminder-secondary-button"
                  onClick={() => setConfirmDelete(false)}
                >
                  Garder le rappel
                </button>
              </div>
            </div>
          )}
        </fieldset>
        {writeError && (
          <p ref={errorAlert} className="form-message form-error" role="alert" tabIndex={-1}>
            {writeMessage} Votre saisie est conservée.
          </p>
        )}
        {conflict && (
          <div className="reminder-form-actions">
            <button
              className="reminder-secondary-button"
              type="button"
              disabled={saving}
              onClick={() => reload.mutate()}
            >
              {reload.isPending ? "Chargement du rappel…" : "Recharger et remplacer ma saisie"}
            </button>
          </div>
        )}
        {reload.isError && (
          <p className="form-message form-error" role="alert">
            {reload.error instanceof ApiError
              ? reload.error.message
              : "Le rappel n’a pas pu être rechargé."}
          </p>
        )}
        {mutation.isPending && (
          <p className="field-help" role="status">
            Enregistrement du rappel…
          </p>
        )}
        {removal.isPending && (
          <p className="field-help" role="status">
            Désactivation du rappel…
          </p>
        )}
      </form>
    </dialog>,
    document.body,
  );
}
