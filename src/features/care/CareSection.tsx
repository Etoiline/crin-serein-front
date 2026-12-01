/**
 * Partager l'historique et ses lignes entre la page des soins et l'onglet d'un cheval.
 * Un filtre possède sa propre lecture. Les pannes conservent le brouillon,
 * tandis qu'un refus d'accès masque aussi les anciennes réponses en cache.
 *
 * Les mêmes composants servent une sélection globale ou limitée au cheval de la fiche. La
 * recherche et les pages sont des lectures serveur ; une seule page reçue ne permet pas de
 * déduire le total du carnet ou de filtrer correctement tout l'historique.
 */
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLocation, useSearchParams } from "react-router";

import { ApiError } from "../../lib/api/client";
import type { HorseOption } from "../horses/api";
import { CARE_PAGE_SIZE } from "./api";
import { CareForm } from "./CareForm";
import { CareOverviewList } from "./CareOverviewList";
import { useCareEvents, useCareTypes } from "./queries";
import { useSettledCareSearch } from "./search";
import { carePeriod, carePeriodLabel } from "./period";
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
  search,
  onFiltersChange,
  fixedHorse = false,
  heading,
  addActionContainer,
}: {
  horseId: string;
  horses: HorseOption[];
  typeId: string;
  search: string;
  onFiltersChange: (
    horseId: string,
    typeId: string,
    search: string,
    options?: { replace?: boolean; clearPeriod?: boolean },
  ) => void;
  fixedHorse?: boolean;
  heading?: ReactNode;
  addActionContainer?: HTMLElement | null;
}) {
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const period = carePeriod(params);
  const pageValue = params.get("page") ?? "1";
  const pageNumber = Number(pageValue);
  // Borner aussi une adresse saisie à la main avant de calculer l'offset de l'API.
  const page =
    /^[1-9]\d*$/.test(pageValue) &&
    Number.isSafeInteger(pageNumber) &&
    (pageNumber - 1) * CARE_PAGE_SIZE <= 2_147_483_647
      ? pageNumber - 1
      : 0;
  // Les panneaux du cheval restent montés : une navigation doit retirer leur modale.
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  const adding = openedAt === location.key;
  const types = useCareTypes();
  const settledSearch = useSettledCareSearch(search);
  const history = useCareEvents(
    horseId,
    filter,
    settledSearch.search,
    page * CARE_PAGE_SIZE,
    period.year,
    period.month,
    period.valid,
  );
  const prefix = `care-section-${useId()}`;
  const addButton = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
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
  const records = history.data?.items ?? [];
  const total = history.data?.total ?? 0;
  const lastPage = Math.max(0, Math.ceil(total / CARE_PAGE_SIZE) - 1);
  // Après suppression du dernier soin d'une page, rejoindre la dernière page
  // existante sans laisser un historique vide ni ajouter d'entrée au retour.
  useEffect(() => {
    if (
      !period.valid ||
      denied ||
      settledSearch.pending ||
      history.isError ||
      !history.data ||
      page <= lastPage
    )
      return;
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (lastPage > 0) next.set("page", String(lastPage + 1));
        else next.delete("page");
        return next;
      },
      { replace: true, state: location.state },
    );
  }, [
    period.valid,
    denied,
    settledSearch.pending,
    history.isError,
    history.data,
    page,
    lastPage,
    setParams,
    location.state,
  ]);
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
      disabled={adding || readyTypes.length === 0 || settledSearch.pending || !period.valid}
      onClick={(event) => {
        returnFocus.current = event.currentTarget;
        setOpenedAt(location.key);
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
      {!denied && (period.year !== undefined || !period.valid) && (
        <div className="care-period" role="group" aria-label="Période des soins">
          {period.valid ? (
            <p>
              Période : <strong>{carePeriodLabel(period.year!, period.month)}</strong>
            </p>
          ) : (
            <p className="form-error" role="alert">
              Choisissez une période valide : une année de 1 à 9999 et, si nécessaire, un mois de 1
              à 12.
            </p>
          )}
          <button
            className="care-secondary-button"
            type="button"
            disabled={adding}
            onClick={() => {
              const next = new URLSearchParams(params);
              next.delete("annee");
              next.delete("mois");
              next.delete("page");
              setParams(next, { state: location.state });
            }}
          >
            Retirer le filtre de période
          </button>
        </div>
      )}
      <div className={`care-filter-toolbar${fixedHorse ? " care-filter-fixed-horse" : ""}`}>
        <div className="form-field care-search-field">
          <label htmlFor={prefix + "-search"}>Rechercher un soin</label>
          <div className="care-search-control">
            <input
              ref={searchInput}
              id={prefix + "-search"}
              type="search"
              value={search}
              maxLength={200}
              placeholder="Notes, produit ou professionnel"
              disabled={adding && !denied}
              onChange={(event) =>
                onFiltersChange(horseId, filter, event.target.value, { replace: true })
              }
            />
            {search && (
              <button
                className="care-search-clear"
                type="button"
                aria-label="Effacer la recherche"
                disabled={adding && !denied}
                onClick={() => {
                  onFiltersChange(horseId, filter, "", { replace: true });
                  searchInput.current?.focus();
                }}
              >
                <span aria-hidden="true">×</span>
              </button>
            )}
          </div>
        </div>
        {!fixedHorse && (
          <div className="form-field">
            <label htmlFor={prefix + "-horse-filter"}>Filtrer les soins par cheval</label>
            <select
              id={prefix + "-horse-filter"}
              value={horseId}
              disabled={adding && !denied}
              onChange={(event) => onFiltersChange(event.target.value, filter, search)}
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
            onChange={(event) => onFiltersChange(horseId, event.target.value, search)}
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
          disabled={
            (adding && !denied) ||
            (!params.has("annee") &&
              !params.has("mois") &&
              !search &&
              (fixedHorse ? !filter : !horseId && !filter))
          }
          onClick={() => onFiltersChange(fixedHorse ? horseId : "", "", "", { clearPeriod: true })}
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
      {!denied && period.valid && (
        <>
          {adding && readyTypes.length > 0 && (
            <CareForm
              horseId={horseId}
              horses={horses}
              fixedHorse={fixedHorse}
              types={readyTypes}
              onCancel={() => setOpenedAt(null)}
              onSaved={(saved) => {
                setOpenedAt(null);
                onFiltersChange(horseId ? saved.horse_id : "", "", "", { clearPeriod: true });
              }}
            />
          )}
          {settledSearch.pending || types.isPending || history.isPending ? (
            <p className="page-status" role="status">
              {settledSearch.pending ? "Recherche des soins…" : "Chargement des soins…"}
            </p>
          ) : (
            types.data !== undefined &&
            history.data !== undefined &&
            (records.length === 0 ? (
              <div className="care-empty">
                <p>
                  {period.year !== undefined
                    ? "Aucun soin pour cette période et ces filtres."
                    : settledSearch.search
                      ? "Aucun soin ne correspond à votre recherche."
                      : filter
                        ? "Aucun soin pour ce type."
                        : horseId
                          ? "Aucun soin enregistré pour ce cheval."
                          : "Aucun soin enregistré pour le moment."}
                </p>
              </div>
            ) : (
              <CareOverviewList
                records={records}
                types={readyTypes}
                horses={horses}
                returnTo={location.pathname + location.search}
                showHorse={!fixedHorse}
              />
            ))
          )}
          {!settledSearch.pending &&
            history.data !== undefined &&
            (total > CARE_PAGE_SIZE || page > 0) && (
              <nav className="care-pagination" aria-label="Pagination des soins">
                <button
                  className="care-secondary-button"
                  type="button"
                  disabled={page === 0 || history.isFetching || adding}
                  onClick={() => {
                    const next = new URLSearchParams(params);
                    if (page > 1) next.set("page", String(page));
                    else next.delete("page");
                    setParams(next, { state: location.state });
                  }}
                >
                  Précédent
                </button>
                <span role="status">
                  Page {page + 1} sur {lastPage + 1} · {total} soins
                </span>
                <button
                  className="care-secondary-button"
                  type="button"
                  disabled={page >= lastPage || history.isFetching || adding}
                  onClick={() => {
                    const next = new URLSearchParams(params);
                    next.set("page", String(page + 2));
                    setParams(next, { state: location.state });
                  }}
                >
                  Suivant
                </button>
              </nav>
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
