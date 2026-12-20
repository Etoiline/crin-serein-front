/**
 * Partager la saisie d'ajout et de modification et garder le brouillon sur erreur.
 * La fin appartient seulement à une cure. Le prix français devient une chaîne
 * décimale exacte ; le formulaire et son annulation attendent toute écriture en cours.
 * L'ajout utilise la modale commune et la modification conserve son contexte de fiche.
 *
 * Le montant saisi ne passe pas par un flottant avant envoi, afin de préserver les
 * centimes. Les champs dépendants du type doivent être cohérents avec le catalogue
 * chargé ; l'API reste responsable des règles finales et de la propriété du cheval.
 */
import { useMutation } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";

import { FormDialog } from "../../components/FormDialog";
import { ApiError } from "../../lib/api/client";
import { isCalendarDate, textLength } from "../horses/api";
import type { HorseOption } from "../horses/api";
import type { CareEvent, CareInput, CareType } from "./api";
import { useSaveCareEvent } from "./queries";

type Field = keyof CareInput | "horse_id";
type Draft = Record<keyof CareInput, string>;
type FieldErrors = Partial<Record<Field, string | undefined>>;
const FIELD_NAMES: readonly string[] = [
  "horse_id",
  "care_type_id",
  "care_date",
  "end_date",
  "professional",
  "product",
  "notes",
  "price",
];

/** Préremplir une seule fois sans remplacer la saisie par une relecture en arrière-plan. */
function initialDraft(care?: CareEvent): Draft {
  return {
    care_type_id: care?.care_type_id ?? "",
    care_date: care?.care_date ?? new Date().toISOString().slice(0, 10),
    end_date: care?.end_date ?? "",
    professional: care?.professional ?? "",
    product: care?.product ?? "",
    notes: care?.notes ?? "",
    price: care?.price?.replace(".", ",") ?? "",
  };
}

/** Conserver le vide et les centimes, sans arrondir ni passer par un flottant. */
function normalizedPrice(value: string): string | null | undefined {
  const text = value.trim();
  if (!text) return null;
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(text)) return undefined;
  const [whole = "0", fraction = ""] = text.replace(",", ".").split(".");
  const euros = whole.replace(/^0+(?=\d)/, "");
  if (euros.length > 8) return undefined;
  return `${euros}.${fraction.padEnd(2, "0")}`;
}

/** Autoriser les paragraphes des notes et exclure les contrôles invisibles des libellés. */
function hasControl(value: string, multiline = false): boolean {
  return Array.from(value).some((character) => {
    const code = character.codePointAt(0) ?? 0;
    return code === 127 || (code < 32 && !(multiline && ["\n", "\t"].includes(character)));
  });
}

/** Signaler les erreurs locales ; le backend applique de nouveau ces règles. */
function validateDraft(draft: Draft, types: CareType[]): FieldErrors {
  const errors: FieldErrors = {};
  const type = types.find((item) => item.id === draft.care_type_id);
  if (!type) errors.care_type_id = "Choisissez un type de soin.";
  if (!isCalendarDate(draft.care_date)) errors.care_date = "Renseignez une date valide.";
  else if (draft.care_date > new Date().toISOString().slice(0, 10))
    errors.care_date = "La date du soin ne peut pas être future.";
  if (type?.code === "cure" && draft.end_date) {
    if (!isCalendarDate(draft.end_date)) errors.end_date = "Renseignez une date de fin valide.";
    else if (draft.end_date < draft.care_date)
      errors.end_date = "La fin de cure ne peut pas précéder son début.";
  }
  for (const field of ["professional", "product"] as const) {
    const value = draft[field].trim();
    if (textLength(value) > 100) errors[field] = "100 caractères maximum.";
    else if (hasControl(value)) errors[field] = "Ce texte contient un caractère non autorisé.";
  }
  const notes = draft.notes.replace(/\r\n/g, "\n").trim();
  if (textLength(notes) > 5000)
    errors.notes = "Les notes ne peuvent pas dépasser 5 000 caractères.";
  else if (hasControl(notes, true))
    errors.notes = "Les notes contiennent un caractère non autorisé.";
  if (normalizedPrice(draft.price) === undefined)
    errors.price =
      "Saisissez un prix positif ou nul, avec deux décimales maximum (jusqu’à 99 999 999,99 €).";
  return errors;
}

/** Monter un seul éditeur par fiche et revenir à son déclencheur après annulation ou succès. */
export function CareForm({
  horseId,
  horses,
  types,
  care,
  onCancel,
  onSaved,
  onReload,
  fixedHorse = false,
}: {
  horseId: string;
  horses: HorseOption[];
  types: CareType[];
  care?: CareEvent | undefined;
  onCancel: () => void;
  onSaved: (care: CareEvent) => void;
  onReload?: () => Promise<void>;
  fixedHorse?: boolean;
}) {
  const [draft, setDraft] = useState(() => initialDraft(care));
  const [selectedHorseId, setSelectedHorseId] = useState(
    care?.horse_id ?? (horseId || (horses.length === 1 ? (horses[0]?.id ?? "") : "")),
  );
  const [validation, setValidation] = useState<FieldErrors>({});
  const prefix = `care-${useId()}`;
  const typeInput = useRef<HTMLSelectElement>(null);
  const horseInput = useRef<HTMLSelectElement>(null);
  const errorAlert = useRef<HTMLParagraphElement>(null);
  const mutation = useSaveCareEvent(selectedHorseId, care, onSaved);
  const reload = useMutation({ mutationFn: async () => onReload?.(), retry: false });
  const serverError = mutation.error instanceof ApiError ? mutation.error : null;
  const conflict = serverError?.status === 409 && serverError.code === "care_revision_conflict";
  // Si le cheval a disparu pendant l'ajout, conserver la saisie et laisser le
  // responsable choisir lui-même une autre fiche quand le sélecteur le permet.
  const missingHorse = serverError?.status === 404 && serverError.code === "horse_not_found";
  const blocked = conflict || missingHorse;
  const pending = mutation.isPending || reload.isPending;
  const isCure = types.find((type) => type.id === draft.care_type_id)?.code === "cure";
  const fieldError = (field: Field) =>
    validation[field] ??
    (serverError?.fields.includes(field) ? "Vérifiez cette information." : undefined);
  const description = (field: Field, help?: string) =>
    [help, fieldError(field) ? `${prefix}-${field}-error` : undefined].filter(Boolean).join(" ") ||
    undefined;
  const errorText = (field: Field) =>
    fieldError(field) ? (
      <p className="field-error" id={`${prefix}-${field}-error`}>
        {fieldError(field)}
      </p>
    ) : null;
  const update = (field: keyof CareInput, value: string) => {
    setDraft((previous) => ({
      ...previous,
      [field]: value,
      ...(field === "care_type_id" && types.find((type) => type.id === value)?.code !== "cure"
        ? { end_date: "" }
        : {}),
    }));
    setValidation((previous) => ({ ...previous, [field]: undefined }));
    if (!blocked) mutation.reset();
  };

  useEffect(() => {
    if (!horseInput.current?.value) horseInput.current?.focus();
    else typeInput.current?.focus();
  }, []);
  useEffect(() => {
    if (mutation.error instanceof ApiError) {
      const first = mutation.error.fields.find((field) => FIELD_NAMES.includes(field));
      if (first) document.getElementById(`${prefix}-${first}`)?.focus();
      else if (blocked) errorAlert.current?.focus();
    }
  }, [blocked, mutation.error, prefix]);

  /** Ne soumettre ni une saisie invalide ni une seconde demande pendant l'attente. */
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || blocked) return;
    const errors = validateDraft(draft, types);
    if (!horses.some((horse) => horse.id === selectedHorseId))
      errors.horse_id = "Choisissez le cheval concerné.";
    setValidation(errors);
    mutation.reset();
    const first = errors.horse_id ? "horse_id" : Object.keys(errors)[0];
    if (first) {
      document.getElementById(`${prefix}-${first}`)?.focus();
      return;
    }
    mutation.mutate({
      care_type_id: draft.care_type_id,
      care_date: draft.care_date,
      end_date: isCure ? draft.end_date || null : null,
      professional: draft.professional.trim() || null,
      product: draft.product.trim() || null,
      notes: draft.notes.replace(/\r\n/g, "\n").trim() || null,
      price: normalizedPrice(draft.price) ?? null,
    });
  }

  const form = (
    <form
      className="care-form"
      aria-labelledby={`${prefix}-title`}
      noValidate
      onSubmit={submit}
      aria-busy={pending}
    >
      {care && <h3 id={`${prefix}-title`}>Modifier le soin</h3>}
      <fieldset disabled={pending}>
        <div className="form-field">
          <label htmlFor={prefix + "-horse_id"}>Cheval du soin</label>
          <select
            ref={horseInput}
            id={prefix + "-horse_id"}
            required
            disabled={care !== undefined || fixedHorse}
            value={selectedHorseId}
            aria-invalid={!!fieldError("horse_id")}
            aria-describedby={description("horse_id")}
            onChange={(event) => {
              setSelectedHorseId(event.target.value);
              setValidation((previous) => ({ ...previous, horse_id: undefined }));
              mutation.reset();
            }}
          >
            <option value="">Choisir un cheval</option>
            {horses.map((horse) => (
              <option key={horse.id} value={horse.id}>
                {horse.name}
              </option>
            ))}
          </select>
          {errorText("horse_id")}
        </div>
        <div className="care-form-columns">
          <div className="form-field">
            <label htmlFor={`${prefix}-care_type_id`}>Type de soin</label>
            <select
              ref={typeInput}
              id={`${prefix}-care_type_id`}
              required
              value={draft.care_type_id}
              onChange={(event) => update("care_type_id", event.target.value)}
              aria-invalid={!!fieldError("care_type_id")}
              aria-describedby={description("care_type_id")}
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
          <div className="form-field">
            <label htmlFor={`${prefix}-care_date`}>
              {isCure ? "Date de début" : "Date du soin"}
            </label>
            <input
              id={`${prefix}-care_date`}
              type="date"
              required
              min="0001-01-01"
              max={new Date().toISOString().slice(0, 10)}
              value={draft.care_date}
              onChange={(event) => update("care_date", event.target.value)}
              aria-invalid={!!fieldError("care_date")}
              aria-describedby={description("care_date")}
            />
            {errorText("care_date")}
          </div>
        </div>
        {isCure && (
          <div className="form-field">
            <label htmlFor={`${prefix}-end_date`}>
              Date de fin <span>(facultatif)</span>
            </label>
            <input
              id={`${prefix}-end_date`}
              type="date"
              min={draft.care_date || "0001-01-01"}
              value={draft.end_date}
              onChange={(event) => update("end_date", event.target.value)}
              aria-invalid={!!fieldError("end_date")}
              aria-describedby={description("end_date", `${prefix}-end-help`)}
            />
            <p className="field-help" id={`${prefix}-end-help`}>
              La fin peut être prévue dans le futur. Vous pouvez la laisser vide.
            </p>
            {errorText("end_date")}
          </div>
        )}
        <div className="care-form-columns">
          {(["professional", "product"] as const).map((field) => (
            <div className="form-field" key={field}>
              <label htmlFor={`${prefix}-${field}`}>
                {field === "professional" ? "Professionnel" : "Produit utilisé"}{" "}
                <span>(facultatif)</span>
              </label>
              <input
                id={`${prefix}-${field}`}
                value={draft[field]}
                onChange={(event) => update(field, event.target.value)}
                aria-invalid={!!fieldError(field)}
                aria-describedby={description(field, `${prefix}-${field}-help`)}
              />
              <p className="field-help" id={`${prefix}-${field}-help`}>
                100 caractères maximum.
              </p>
              {errorText(field)}
            </div>
          ))}
        </div>
        <div className="form-field">
          <label htmlFor={`${prefix}-price`}>
            Prix (€) <span>(facultatif)</span>
          </label>
          <input
            id={`${prefix}-price`}
            type="text"
            inputMode="decimal"
            placeholder="Ex. : 85,50"
            value={draft.price}
            onChange={(event) => update("price", event.target.value)}
            aria-invalid={!!fieldError("price")}
            aria-describedby={description("price", `${prefix}-price-help`)}
          />
          <p className="field-help" id={`${prefix}-price-help`}>
            Deux décimales maximum. Laissez vide si le prix est inconnu ; 0 € indique un soin
            gratuit.
          </p>
          {errorText("price")}
        </div>
        <div className="form-field">
          <label htmlFor={`${prefix}-notes`}>
            Notes <span>(facultatif)</span>
          </label>
          <textarea
            id={`${prefix}-notes`}
            rows={4}
            value={draft.notes}
            onChange={(event) => update("notes", event.target.value)}
            aria-invalid={!!fieldError("notes")}
            aria-describedby={description("notes", `${prefix}-notes-help`)}
          />
          <p className="field-help" id={`${prefix}-notes-help`}>
            {textLength(draft.notes.trim())} / 5 000 caractères
          </p>
          {errorText("notes")}
        </div>
        <div className="care-actions">
          <button className="primary-button" type="submit" disabled={blocked}>
            {mutation.isPending
              ? "Enregistrement en cours…"
              : care
                ? "Enregistrer les modifications"
                : "Enregistrer le soin"}
          </button>
          <button className="care-secondary-button" type="button" onClick={onCancel}>
            Annuler
          </button>
        </div>
      </fieldset>
      {Object.values(validation).some(Boolean) && (
        <p className="form-message form-error" role="alert">
          Vérifiez les champs indiqués avant d’enregistrer.
        </p>
      )}
      {mutation.isError && (
        <p ref={errorAlert} className="form-message form-error" role="alert" tabIndex={-1}>
          {serverError?.message ?? "L’enregistrement n’a pas pu être confirmé. Réessayez."} Votre
          saisie est conservée.
        </p>
      )}
      {conflict && onReload && (
        <div className="care-actions">
          <button
            className="care-secondary-button"
            type="button"
            disabled={pending}
            onClick={() => reload.mutate()}
          >
            {reload.isPending ? "Chargement du soin…" : "Recharger et remplacer ma saisie"}
          </button>
        </div>
      )}
      {mutation.isPending && (
        <p className="field-help" role="status">
          La sauvegarde attend la confirmation du service.
        </p>
      )}
    </form>
  );
  return care ? (
    form
  ) : (
    <FormDialog
      title="Ajouter un soin"
      titleId={`${prefix}-title`}
      pending={pending}
      onClose={onCancel}
    >
      {form}
    </FormDialog>
  );
}
