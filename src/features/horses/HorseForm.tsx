/**
 * Partager la saisie de création et de modification sans perdre un brouillon sur erreur.
 * Le préremplissage a lieu au montage ; une lecture en arrière-plan ne remplace
 * pas les champs que l'utilisateur est en train de corriger. La naissance garde
 * une précision explicite et seul le mode choisi est envoyé au serveur.
 */
import { useState } from "react";
import type { FormEvent } from "react";
import { Link, useLocation } from "react-router";

import { ApiError } from "../../lib/api/client";
import { isCalendarDate, SEX_LABELS, textLength } from "./api";
import type { Horse, HorseInput, HorseSex } from "./api";
import { useSaveHorse } from "./queries";
import { horseListReturn } from "./navigation";

type BirthPrecision = "unknown" | "year" | "date";
type FormField = "name" | "birth" | "sex" | "breed" | "notes";
type FieldErrors = Partial<Record<FormField, string>>;

/** Conserver des chaînes de saisie même lorsqu'un champ facultatif n'est pas encore valide. */
interface HorseDraft {
  name: string;
  birthPrecision: BirthPrecision;
  birthDate: string;
  birthYear: string;
  sex: HorseSex | "";
  breed: string;
  notes: string;
}

/** Reprendre la précision enregistrée sans fabriquer de jour pour une année seule. */
function initialDraft(horse?: Horse): HorseDraft {
  return {
    name: horse?.name ?? "",
    birthPrecision: horse?.birth_date ? "date" : horse?.birth_year ? "year" : "unknown",
    birthDate: horse?.birth_date ?? "",
    birthYear: horse?.birth_year?.toString() ?? "",
    sex: horse?.sex ?? "",
    breed: horse?.breed ?? "",
    notes: horse?.notes ?? "",
  };
}

/** Repérer les contrôles invisibles tout en autorisant les paragraphes dans les notes. */
function hasControl(value: string, multiline = false): boolean {
  return Array.from(value).some((character) => {
    const code = character.codePointAt(0) ?? 0;
    return (
      code === 127 || (code < 32 && !(multiline && (character === "\n" || character === "\t")))
    );
  });
}

/** Aider à corriger la saisie ; le backend applique de nouveau toutes les règles. */
function validateDraft(draft: HorseDraft): FieldErrors {
  const errors: FieldErrors = {};
  const name = draft.name.trim();
  const breed = draft.breed.trim();
  const notes = draft.notes.replace(/\r\n/g, "\n").trim();
  if (!name) errors.name = "Renseignez le nom de votre cheval.";
  else if (textLength(name) > 100) errors.name = "Le nom ne peut pas dépasser 100 caractères.";
  else if (hasControl(name)) errors.name = "Le nom contient un caractère non autorisé.";
  if (textLength(breed) > 100) errors.breed = "La race ne peut pas dépasser 100 caractères.";
  else if (hasControl(breed)) errors.breed = "La race contient un caractère non autorisé.";
  if (textLength(notes) > 5000)
    errors.notes = "Les notes ne peuvent pas dépasser 5 000 caractères.";
  else if (hasControl(notes, true))
    errors.notes = "Les notes contiennent un caractère non autorisé.";
  const today = new Date().toISOString().slice(0, 10);
  if (draft.birthPrecision === "date") {
    if (!isCalendarDate(draft.birthDate)) errors.birth = "Renseignez une date de naissance valide.";
    else if (draft.birthDate > today) errors.birth = "La naissance ne peut pas être future.";
  }
  if (draft.birthPrecision === "year") {
    if (!/^\d{1,4}$/.test(draft.birthYear) || Number(draft.birthYear) < 1)
      errors.birth = "Renseignez une année de naissance valide.";
    else if (Number(draft.birthYear) > Number(today.slice(0, 4)))
      errors.birth = "La naissance ne peut pas être future.";
  }
  return errors;
}

/** Envoyer tous les champs pour pouvoir aussi effacer une valeur déjà enregistrée. */
function toInput(draft: HorseDraft): HorseInput {
  return {
    name: draft.name.trim(),
    birth_date: draft.birthPrecision === "date" ? draft.birthDate : null,
    birth_year: draft.birthPrecision === "year" ? Number(draft.birthYear) : null,
    sex: draft.sex || null,
    breed: draft.breed.trim() || null,
    notes: draft.notes.replace(/\r\n/g, "\n").trim() || null,
  };
}

/** Verrouiller la saisie pendant la sauvegarde et associer chaque erreur à son champ. */
export function HorseForm({ horse }: { horse?: Horse }) {
  const [draft, setDraft] = useState(() => initialDraft(horse));
  const [validation, setValidation] = useState<FieldErrors>({});
  const mutation = useSaveHorse(horse?.id);
  const returnTo = horseListReturn(useLocation().state);
  const serverError = mutation.error instanceof ApiError ? mutation.error : null;
  const fieldError = (field: FormField) =>
    validation[field] ??
    (serverError?.fields.some((item) =>
      field === "birth" ? item === "birth_date" || item === "birth_year" : item === field,
    )
      ? "Vérifiez cette information."
      : undefined);
  const update = <Key extends keyof HorseDraft>(key: Key, value: HorseDraft[Key]) => {
    setDraft((previous) => ({ ...previous, [key]: value }));
  };
  const errorText = (field: FormField) =>
    fieldError(field) ? (
      <p className="field-error" id={`horse-${field}-error`}>
        {fieldError(field)}
      </p>
    ) : null;
  const description = (field: FormField, help?: string) =>
    [help, fieldError(field) ? `horse-${field}-error` : undefined].filter(Boolean).join(" ") ||
    undefined;

  /** Ne lancer aucune mutation si la saisie locale est invalide ou déjà en cours. */
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mutation.isPending) return;
    const errors = validateDraft(draft);
    setValidation(errors);
    mutation.reset();
    const first = Object.keys(errors)[0];
    if (first) {
      document.getElementById(`horse-${first}`)?.focus();
      return;
    }
    mutation.mutate(toInput(draft));
  }

  return (
    <form className="horse-form" noValidate onSubmit={submit} aria-busy={mutation.isPending}>
      <fieldset disabled={mutation.isPending}>
        <div className="form-field">
          <label htmlFor="horse-name">Nom du cheval</label>
          <input
            id="horse-name"
            required
            autoComplete="off"
            value={draft.name}
            onChange={(event) => update("name", event.target.value)}
            aria-invalid={!!fieldError("name")}
            aria-describedby={description("name", "horse-name-help")}
          />
          <p className="field-help" id="horse-name-help">
            100 caractères maximum.
          </p>
          {errorText("name")}
        </div>
        <div className="form-field">
          <label htmlFor="horse-birth-precision">
            Précision de la naissance <span>(facultatif)</span>
          </label>
          <select
            id="horse-birth-precision"
            value={draft.birthPrecision}
            onChange={(event) => update("birthPrecision", event.target.value as BirthPrecision)}
          >
            <option value="unknown">Non renseignée</option>
            <option value="year">Année seule</option>
            <option value="date">Date exacte</option>
          </select>
        </div>
        {draft.birthPrecision !== "unknown" && (
          <div className="form-field">
            <label htmlFor="horse-birth">
              {draft.birthPrecision === "date" ? "Date de naissance" : "Année de naissance"}
            </label>
            {draft.birthPrecision === "date" ? (
              <input
                id="horse-birth"
                type="date"
                min="0001-01-01"
                max={new Date().toISOString().slice(0, 10)}
                value={draft.birthDate}
                onChange={(event) => update("birthDate", event.target.value)}
                aria-invalid={!!fieldError("birth")}
                aria-describedby={description("birth")}
              />
            ) : (
              <input
                id="horse-birth"
                type="text"
                inputMode="numeric"
                placeholder="Ex. : 2015"
                value={draft.birthYear}
                onChange={(event) => update("birthYear", event.target.value)}
                aria-invalid={!!fieldError("birth")}
                aria-describedby={description("birth")}
              />
            )}
            {errorText("birth")}
          </div>
        )}
        <div className="horse-form-columns">
          <div className="form-field">
            <label htmlFor="horse-sex">
              Sexe <span>(facultatif)</span>
            </label>
            <select
              id="horse-sex"
              value={draft.sex}
              onChange={(event) => update("sex", event.target.value as HorseSex | "")}
              aria-invalid={!!fieldError("sex")}
              aria-describedby={description("sex")}
            >
              <option value="">Non renseigné</option>
              {Object.entries(SEX_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            {errorText("sex")}
          </div>
          <div className="form-field">
            <label htmlFor="horse-breed">
              Race <span>(facultatif)</span>
            </label>
            <input
              id="horse-breed"
              value={draft.breed}
              onChange={(event) => update("breed", event.target.value)}
              aria-invalid={!!fieldError("breed")}
              aria-describedby={description("breed", "horse-breed-help")}
            />
            <p className="field-help" id="horse-breed-help">
              Texte libre, 100 caractères maximum.
            </p>
            {errorText("breed")}
          </div>
        </div>
        <div className="form-field">
          <label htmlFor="horse-notes">
            Notes <span>(facultatif)</span>
          </label>
          <textarea
            id="horse-notes"
            rows={5}
            value={draft.notes}
            onChange={(event) => update("notes", event.target.value)}
            aria-invalid={!!fieldError("notes")}
            aria-describedby={description("notes", "horse-notes-help")}
          />
          <p className="field-help" id="horse-notes-help">
            {textLength(draft.notes.trim())} / 5 000 caractères
          </p>
          {errorText("notes")}
        </div>
        <div className="horse-actions">
          <button type="submit" className="primary-button">
            {mutation.isPending
              ? "Enregistrement en cours…"
              : horse
                ? "Enregistrer les modifications"
                : "Ajouter ce cheval"}
          </button>
          {mutation.isPending ? (
            <span>Annuler</span>
          ) : (
            <Link to={horse ? `/mes-chevaux/${horse.id}` : "/mes-chevaux"} state={{ returnTo }}>
              Annuler
            </Link>
          )}
        </div>
      </fieldset>
      {Object.keys(validation).length > 0 && (
        <p className="form-message form-error" role="alert">
          Vérifiez les champs indiqués avant d’enregistrer.
        </p>
      )}
      {mutation.isError && (
        <p className="form-message form-error" role="alert">
          {serverError?.message ?? "L’enregistrement n’a pas pu être confirmé. Réessayez."} Votre
          saisie est conservée.
        </p>
      )}
      {mutation.isPending && (
        <p className="field-help" role="status">
          La sauvegarde attend la confirmation du service.
        </p>
      )}
    </form>
  );
}
