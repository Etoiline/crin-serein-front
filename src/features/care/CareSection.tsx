/**
 * Partager l'historique entre la page des soins et l'onglet d'un cheval.
 * Un filtre possède sa propre lecture. Les pannes conservent le brouillon,
 * tandis qu'un refus d'accès masque aussi les anciennes réponses en cache.
 */
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation } from "react-router";

import { ApiError } from "../../lib/api/client";
import type { Horse } from "../horses/api";
import { careDateLabel, carePriceLabel } from "./api";
import { CareForm } from "./CareForm";
import { CareOverviewList } from "./CareOverviewList";
import { useCareEvents, useCareTypes } from "./queries";
import "./care.css";

/** Distinguer un refus privé d'une panne temporaire relançable. */
function isInaccessible(error: Error | null): boolean {
  return error instanceof ApiError && [401, 403, 404, 422].includes(error.status ?? 0);
}

/** Afficher les soins réels et un seul formulaire pour le cheval autorisé. */
export function CareSection({
  horseId,
  horses,
  typeId: filter,
  onFiltersChange,
  fixedHorse = false,
  heading,
  compact = false,
  addActionContainer,
}: {
  horseId: string;
  horses: Horse[];
  typeId: string;
  onFiltersChange: (horseId: string, typeId: string) => void;
  fixedHorse?: boolean;
  heading?: ReactNode;
  compact?: boolean;
  addActionContainer?: HTMLElement | null;
}) {
  const location = useLocation();
  const [adding, setAdding] = useState(false);
  const types = useCareTypes();
  const history = useCareEvents(horseId, filter);
  const prefix = `care-section-${useId()}`;
  const addButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLButtonElement | null>(null);
  const wasAdding = useRef(false);
  const focusAdd = useCallback(() => {
    addButton.current?.focus();
  }, []);
  useEffect(() => {
    if (!adding && wasAdding.current) {
      if (returnFocus.current?.isConnected) returnFocus.current.focus();
      else focusAdd();
    }
    wasAdding.current = adding;
  }, [adding, focusAdd]);
  const denied = isInaccessible(types.error) || isInaccessible(history.error);
  const readyTypes = types.data ?? [];
  const records = history.data ?? [];
  // Une cible fournie place le déclencheur dans l'en-tête du cheval ; null le
  // retire lorsque l'onglet est masqué. L'absence de cible garde l'affichage local.
  const externalAddAction = addActionContainer !== undefined;
  // Le même déclencheur garde ses protections et son focus dans l'en-tête de la
  // page générale ou de la fiche cheval.
  const addAction = !denied && (
    <button
      ref={addButton}
      className="primary-button"
      type="button"
      disabled={adding || readyTypes.length === 0}
      onClick={(event) => {
        returnFocus.current = event.currentTarget;
        setAdding(true);
      }}
    >
      Ajouter un soin
    </button>
  );

  return (
    <section
      className={`care-section${heading ? " care-section-with-heading" : ""}`}
      aria-label="Soins"
    >
      {heading && (
        <div className="page-heading care-page-heading">
          {heading}
          {!externalAddAction && addAction}
        </div>
      )}
      <div className={`care-filter-toolbar${fixedHorse ? " care-filter-fixed-horse" : ""}`}>
        {!fixedHorse && (
          <div className="form-field">
            <label htmlFor={prefix + "-horse-filter"}>Filtrer les soins par cheval</label>
            <select
              id={prefix + "-horse-filter"}
              value={horseId}
              disabled={adding && !denied}
              onChange={(event) => onFiltersChange(event.target.value, filter)}
            >
              <option value="">Tous les chevaux</option>
              {horses.map((horse) => (
                <option key={horse.id} value={horse.id}>
                  {horse.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="form-field">
          <label htmlFor={prefix + "-filter"}>Filtrer les soins par type</label>
          <select
            id={prefix + "-filter"}
            value={filter}
            disabled={(adding && !denied) || readyTypes.length === 0}
            onChange={(event) => onFiltersChange(horseId, event.target.value)}
          >
            <option value="">Tous les types</option>
            {readyTypes.map((type) => (
              <option key={type.id} value={type.id}>
                {type.label}
              </option>
            ))}
          </select>
        </div>
        <button
          className="care-secondary-button"
          type="button"
          disabled={(adding && !denied) || (fixedHorse ? !filter : !horseId && !filter)}
          onClick={() => onFiltersChange(fixedHorse ? horseId : "", "")}
        >
          {fixedHorse ? "Réinitialiser le filtre" : "Réinitialiser les filtres"}
        </button>
      </div>
      {externalAddAction && addActionContainer && createPortal(addAction, addActionContainer)}
      {!heading && !externalAddAction && <div className="care-add-action">{addAction}</div>}
      {types.isError && (
        <div className="care-load-error">
          <p className="form-message form-error" role="alert">
            {types.error.message}
          </p>
          {!denied && (
            <button
              className="care-secondary-button"
              type="button"
              onClick={() => {
                void types.refetch();
              }}
            >
              Réessayer le catalogue
            </button>
          )}
        </div>
      )}
      {history.isError && (
        <div className="care-load-error">
          <p className="form-message form-error" role="alert">
            {history.error.message}
          </p>
          {!denied && (
            <button
              className="care-secondary-button"
              type="button"
              onClick={() => {
                void history.refetch();
              }}
            >
              Réessayer l’historique
            </button>
          )}
        </div>
      )}
      {!denied && (
        <>
          {adding && readyTypes.length > 0 && (
            <CareForm
              horseId={horseId}
              horses={horses}
              fixedHorse={fixedHorse}
              types={readyTypes}
              onCancel={() => setAdding(false)}
              onSaved={(saved) => {
                setAdding(false);
                onFiltersChange(horseId ? saved.horse_id : "", "");
              }}
            />
          )}
          {types.isPending || history.isPending ? (
            <p className="page-status" role="status">
              Chargement des soins…
            </p>
          ) : (
            types.data !== undefined &&
            history.data !== undefined &&
            (records.length === 0 ? (
              <div className="care-empty">
                <p>
                  {filter
                    ? "Aucun soin pour ce type."
                    : horseId
                      ? "Aucun soin enregistré pour ce cheval."
                      : "Aucun soin enregistré pour le moment."}
                </p>
              </div>
            ) : compact ? (
              <CareOverviewList
                records={records}
                types={readyTypes}
                horses={horses}
                returnTo={location.pathname + location.search}
              />
            ) : (
              <ul className="care-list" aria-label="Historique des soins">
                {records.map((care) => {
                  const type = readyTypes.find((item) => item.id === care.care_type_id);
                  const label = type?.label ?? "Soin";
                  const horseName =
                    horses.find((horse) => horse.id === care.horse_id)?.name ?? "Cheval";
                  return (
                    <li className="care-card" key={care.id}>
                      <div className="care-card-heading">
                        <div>
                          <h3>
                            <Link
                              className="care-detail-link care-type-tone"
                              data-care-type={type?.code}
                              to={`/soins/${care.horse_id}/${care.id}`}
                              state={{ returnTo: location.pathname + location.search }}
                              aria-label={`Voir le soin ${label} du ${careDateLabel(care.care_date)} pour ${horseName}`}
                            >
                              {label}
                            </Link>
                          </h3>
                          {!fixedHorse && (
                            <p className="care-horse-name">
                              <Link to={"/mes-chevaux/" + care.horse_id}>{horseName}</Link>
                            </p>
                          )}
                          <p className="care-date">
                            {!compact && type?.code === "cure" && "Début : "}
                            <time dateTime={care.care_date}>{careDateLabel(care.care_date)}</time>
                          </p>
                        </div>
                        <p className={care.price === null ? "care-price-missing" : "care-price"}>
                          {care.price === null ? "Prix non renseigné" : carePriceLabel(care.price)}
                        </p>
                      </div>
                      {!compact &&
                        (care.end_date !== null ||
                          care.professional !== null ||
                          care.product !== null) && (
                          <dl className="care-details">
                            {care.end_date !== null && (
                              <div>
                                <dt>Fin de cure</dt>
                                <dd>
                                  <time dateTime={care.end_date}>
                                    {careDateLabel(care.end_date)}
                                  </time>
                                </dd>
                              </div>
                            )}
                            {!compact && care.professional !== null && (
                              <div>
                                <dt>Professionnel</dt>
                                <dd>{care.professional}</dd>
                              </div>
                            )}
                            {!compact && care.product !== null && (
                              <div>
                                <dt>Produit utilisé</dt>
                                <dd>{care.product}</dd>
                              </div>
                            )}
                          </dl>
                        )}
                      {!compact && care.notes !== null && (
                        <p className="care-notes">{care.notes}</p>
                      )}
                    </li>
                  );
                })}
              </ul>
            ))
          )}
          {(history.isFetching || types.isFetching) && !history.isPending && !types.isPending && (
            <p className="field-help" role="status">
              Actualisation des soins…
            </p>
          )}
        </>
      )}
    </section>
  );
}
