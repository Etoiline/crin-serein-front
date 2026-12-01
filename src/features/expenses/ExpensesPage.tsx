/**
 * Afficher les dépenses privées avec des filtres combinés conservés dans l'adresse.
 * Les agrégats SQL portent sur tous les soins filtrés, indépendamment des pages
 * de l'historique ; chaque sélection possède sa lecture annulable et son cache privé.
 *
 * Les sélecteurs complets de chevaux ne dépendent pas de la page courante du carnet. Le
 * changement de filtre demande de nouveaux agrégats plutôt que de sommer les lignes déjà
 * chargées, et les refus d'accès doivent masquer les anciens résultats privés.
 */
import { useId } from "react";
import { Link, useSearchParams } from "react-router";

import { ApiError } from "../../lib/api/client";
import { useCareTypes } from "../care/queries";
import { AddHorseAction } from "../horses/AddHorseAction";
import { useHorses } from "../horses/queries";
import { ExpenseChart } from "./ExpenseChart";
import { expensePriceLabel, expenseYears, parseExpenseYear } from "./expenses";
import { useExpenses } from "./queries";
import "./expenses.css";

/** Masquer aussi les données connues lorsque le serveur refuse leur accès. */
function isInaccessible(error: Error | null): boolean {
  return error instanceof ApiError && [401, 403, 404, 422].includes(error.status ?? 0);
}

/** Ouvrir l'année courante, tous chevaux et tous types confondus. */
export function ExpensesPage() {
  const [search, setSearch] = useSearchParams();
  const currentYear = new Date().getUTCFullYear();
  const horseId = search.get("cheval") ?? "";
  const typeId = search.get("type") ?? "";
  const yearValue = search.get("annee") ?? String(currentYear);
  const year = parseExpenseYear(yearValue);
  const prefix = `expense-filter-${useId()}`;
  const horses = useHorses();
  const types = useCareTypes();
  const readyHorses = horses.data ?? [];
  const readyTypes = types.data ?? [];
  const unknownHorse =
    !!horseId && horses.data !== undefined && !readyHorses.some((horse) => horse.id === horseId);
  const unknownType =
    !!typeId && types.data !== undefined && !readyTypes.some((type) => type.id === typeId);
  const invalidFilter = year === null || unknownHorse || unknownType;
  const expenses = useExpenses(
    horseId,
    typeId,
    year,
    !invalidFilter &&
      horses.data !== undefined &&
      types.data !== undefined &&
      !isInaccessible(horses.error) &&
      !isInaccessible(types.error),
  );
  const queries = [horses, types, expenses];
  const denied = queries.some((query) => isInaccessible(query.error));
  const errors = [
    ...new Set(queries.filter((query) => query.isError).map((query) => query.error!.message)),
  ];
  const summary = expenses.data?.summary;
  const ready =
    !denied && horses.data !== undefined && types.data !== undefined && summary !== undefined;
  const years = expenseYears(expenses.data?.years ?? [], currentYear, year ?? currentYear);
  const careSearch = new URLSearchParams();
  if (typeId) careSearch.set("type", typeId);
  if (year !== null) careSearch.set("annee", String(year));
  const careLink =
    "/soins" +
    (horseId ? "/" + encodeURIComponent(horseId) : "") +
    (careSearch.size ? "?" + careSearch.toString() : "");
  function changeFilter(name: string, value: string) {
    const params = new URLSearchParams(search);
    if (value) params.set(name, value);
    else params.delete(name);
    // Une année explicite garde la sélection lorsqu'on rouvre le lien plus tard.
    if (!params.has("annee")) params.set("annee", yearValue);
    setSearch(params);
  }

  return (
    <section className="expenses-page" aria-labelledby="expenses-page-title">
      <div className="page-heading expenses-page-heading">
        <h1 id="expenses-page-title">Dépenses</h1>
        {!denied && !invalidFilter && (
          <Link className="primary-button" to={careLink}>
            Voir les soins
          </Link>
        )}
      </div>
      {errors.length > 0 && (
        <div className="expenses-load-error">
          <p className="form-message form-error" role="alert">
            {denied ? "Vous n’avez pas accès à ces dépenses." : errors.join(" ")}
          </p>
          {!denied && (
            <button
              className="expenses-reset"
              type="button"
              onClick={() => {
                void horses.refetch();
                void types.refetch();
                if (!invalidFilter) void expenses.refetch();
              }}
            >
              Réessayer
            </button>
          )}
        </div>
      )}
      {!denied && (
        <>
          <div className="expenses-filters" role="group" aria-label="Filtres des dépenses">
            <div className="form-field">
              <label htmlFor={prefix + "-horse"}>Cheval</label>
              <select
                id={prefix + "-horse"}
                value={horseId}
                disabled={horses.data === undefined}
                onChange={(event) => changeFilter("cheval", event.target.value)}
              >
                <option value="">Tous les chevaux</option>
                {unknownHorse && <option value={horseId}>Cheval indisponible</option>}
                {readyHorses.map((horse) => (
                  <option key={horse.id} value={horse.id}>
                    {horse.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label htmlFor={prefix + "-type"}>Type de soin</label>
              <select
                id={prefix + "-type"}
                value={typeId}
                disabled={types.data === undefined}
                onChange={(event) => changeFilter("type", event.target.value)}
              >
                <option value="">Tous les types</option>
                {unknownType && <option value={typeId}>Type indisponible</option>}
                {readyTypes.map((type) => (
                  <option key={type.id} value={type.id}>
                    {type.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label htmlFor={prefix + "-year"}>Année</label>
              <select
                id={prefix + "-year"}
                value={year === null ? yearValue : String(year)}
                onChange={(event) => changeFilter("annee", event.target.value)}
              >
                {year === null && <option value={yearValue}>Année invalide</option>}
                {years.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </div>
            <button
              className="expenses-reset"
              type="button"
              disabled={!horseId && !typeId && year === currentYear}
              onClick={() => setSearch({})}
            >
              Réinitialiser les filtres
            </button>
          </div>
          {invalidFilter && (
            <p className="form-message form-error" role="alert">
              {year === null
                ? "Choisissez une année valide."
                : unknownHorse
                  ? "Ce cheval est introuvable ou vous n’avez pas accès à sa fiche."
                  : "Ce type de soin est indisponible."}
            </p>
          )}
          {!invalidFilter && queries.some((query) => query.isPending) && (
            <p className="page-status" role="status">
              Chargement des dépenses…
            </p>
          )}
          {ready &&
            !invalidFilter &&
            (readyHorses.length === 0 ? (
              <div className="expenses-empty">
                <p>Ajoutez un cheval pour suivre ses dépenses.</p>
                <AddHorseAction />
              </div>
            ) : (
              <section className="expenses-card" aria-labelledby="expenses-chart-title">
                <div className="expenses-card-heading">
                  <h2 id="expenses-chart-title">Dépenses par mois</h2>
                  <dl className="expenses-total">
                    <dt>Total en {year}</dt>
                    <dd>
                      <output aria-label="Total des dépenses" aria-live="polite">
                        {expensePriceLabel(summary.cents)}
                      </output>
                    </dd>
                    <dd className="expenses-count">
                      {summary.pricedCount}{" "}
                      {summary.pricedCount === 1 ? "soin avec un prix" : "soins avec un prix"}
                    </dd>
                  </dl>
                </div>
                {summary.pricedCount > 0 ? (
                  <ExpenseChart
                    key={`${horseId}:${typeId}:${year}`}
                    months={summary.months}
                    year={year!}
                    careLink={careLink}
                  />
                ) : (
                  <p className="expenses-no-data" role="status">
                    {summary.careCount === 0
                      ? `Aucun soin pour cette sélection en ${year}.`
                      : "Les soins de cette sélection n’ont pas encore de prix."}
                  </p>
                )}
                {summary.missingPriceCount > 0 && (
                  <p className="expenses-price-note">
                    {summary.missingPriceCount}{" "}
                    {summary.missingPriceCount === 1
                      ? "soin sans prix n’est pas inclus dans ce total."
                      : "soins sans prix ne sont pas inclus dans ce total."}
                  </p>
                )}
                {errors.length > 0 && (
                  <p className="field-help">
                    Les montants affichés proviennent de la dernière lecture réussie.
                  </p>
                )}
              </section>
            ))}
          {ready && queries.some((query) => query.isFetching) && (
            <p className="field-help" role="status">
              Actualisation des dépenses…
            </p>
          )}
        </>
      )}
    </section>
  );
}
