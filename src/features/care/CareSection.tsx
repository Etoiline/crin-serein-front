/**
 * Relier l'historique et son éditeur à la fiche du cheval autorisé.
 * Un filtre possède sa propre lecture. Les pannes conservent le brouillon,
 * tandis qu'un refus d'accès masque aussi les anciennes réponses en cache.
 */
import { useCallback, useEffect, useId, useRef, useState } from "react";

import { ApiError } from "../../lib/api/client";
import { careDateLabel, carePriceLabel } from "./api";
import type { CareEvent } from "./api";
import { CareDeleteAction } from "./CareDeleteAction";
import { CareForm } from "./CareForm";
import { useCareEvents, useCareTypes } from "./queries";
import "./care.css";

/** Distinguer un refus privé d'une panne temporaire relançable. */
function isInaccessible(error: Error | null): boolean {
  return error instanceof ApiError && [401, 403, 404, 422].includes(error.status ?? 0);
}

type Editor = { care?: CareEvent } | null;

/** Afficher les soins réels et un seul formulaire, sans navigation hors de la fiche. */
export function CareSection({ horseId }: { horseId: string }) {
  const [filter, setFilter] = useState("");
  const [editor, setEditor] = useState<Editor>(null);
  const types = useCareTypes();
  const history = useCareEvents(horseId, filter);
  const prefix = `care-section-${useId()}`;
  const addButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLButtonElement | null>(null);
  const wasEditing = useRef(false);
  const focusAdd = useCallback(() => {
    addButton.current?.focus();
  }, []);
  useEffect(() => {
    if (editor === null && wasEditing.current) {
      if (returnFocus.current?.isConnected) returnFocus.current.focus();
      else focusAdd();
    }
    wasEditing.current = editor !== null;
  }, [editor, focusAdd]);
  const denied = isInaccessible(types.error) || isInaccessible(history.error);
  const readyTypes = types.data ?? [];
  const records = history.data ?? [];

  return (
    <section className="care-section" aria-labelledby={`${prefix}-title`}>
      <div className="care-heading">
        <h2 id={`${prefix}-title`}>Soins</h2>
        {!denied && (
          <button
            ref={addButton}
            className="primary-button"
            type="button"
            disabled={editor !== null || readyTypes.length === 0}
            onClick={(event) => {
              returnFocus.current = event.currentTarget;
              setEditor({});
            }}
          >
            Ajouter un soin
          </button>
        )}
      </div>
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
          {editor !== null && readyTypes.length > 0 && (
            <CareForm
              key={editor.care?.id ?? "create"}
              horseId={horseId}
              types={readyTypes}
              care={editor.care}
              onCancel={() => setEditor(null)}
              onSaved={() => {
                if (!editor.care) setFilter("");
                setEditor(null);
              }}
            />
          )}
          <div className="care-filter form-field">
            <label htmlFor={`${prefix}-filter`}>Filtrer les soins par type</label>
            <select
              id={`${prefix}-filter`}
              value={filter}
              disabled={editor !== null || readyTypes.length === 0}
              onChange={(event) => setFilter(event.target.value)}
            >
              <option value="">Tous les types</option>
              {readyTypes.map((type) => (
                <option key={type.id} value={type.id}>
                  {type.label}
                </option>
              ))}
            </select>
          </div>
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
                  {filter ? "Aucun soin pour ce type." : "Aucun soin enregistré pour ce cheval."}
                </p>
              </div>
            ) : (
              <ul className="care-list" aria-label="Historique des soins">
                {records.map((care) => {
                  const type = readyTypes.find((item) => item.id === care.care_type_id);
                  const label = type?.label ?? "Soin";
                  return (
                    <li className="care-card" key={care.id}>
                      <div className="care-card-heading">
                        <div>
                          <h3>{label}</h3>
                          <p className="care-date">
                            {type?.code === "cure" && "Début : "}
                            <time dateTime={care.care_date}>{careDateLabel(care.care_date)}</time>
                          </p>
                        </div>
                        <p className={care.price === null ? "care-price-missing" : "care-price"}>
                          {care.price === null ? "Prix non renseigné" : carePriceLabel(care.price)}
                        </p>
                      </div>
                      {(care.end_date !== null ||
                        care.professional !== null ||
                        care.product !== null) && (
                        <dl className="care-details">
                          {care.end_date !== null && (
                            <div>
                              <dt>Fin de cure</dt>
                              <dd>
                                <time dateTime={care.end_date}>{careDateLabel(care.end_date)}</time>
                              </dd>
                            </div>
                          )}
                          {care.professional !== null && (
                            <div>
                              <dt>Professionnel</dt>
                              <dd>{care.professional}</dd>
                            </div>
                          )}
                          {care.product !== null && (
                            <div>
                              <dt>Produit utilisé</dt>
                              <dd>{care.product}</dd>
                            </div>
                          )}
                        </dl>
                      )}
                      {care.notes !== null && <p className="care-notes">{care.notes}</p>}
                      <div className="care-actions">
                        <button
                          className="care-secondary-button"
                          type="button"
                          aria-label={`Modifier le soin ${label} du ${careDateLabel(care.care_date)}`}
                          disabled={editor !== null || type === undefined}
                          onClick={(event) => {
                            returnFocus.current = event.currentTarget;
                            setEditor({ care });
                          }}
                        >
                          Modifier
                        </button>
                        <CareDeleteAction
                          care={care}
                          label={label}
                          disabled={editor !== null}
                          fallbackFocus={focusAdd}
                        />
                      </div>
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
