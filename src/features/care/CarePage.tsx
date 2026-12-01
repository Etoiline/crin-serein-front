/**
 * Regrouper les soins avec les filtres de cheval et de type et une recherche textuelle.
 * Les filtres figurent dans l'adresse ; une panne conserve le brouillon, tandis
 * qu'un refus du carnet masque ses données. Les écritures gardent leur cheval réel.
 *
 * L'adresse constitue le contexte partageable de consultation, y compris quand on revient
 * d'un bilan de dépenses. Les formulaires de création restent locaux à leur ouverture et
 * ne doivent pas changer de cheval sous l'effet d'un filtre modifié en arrière-plan.
 */
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { ApiError } from "../../lib/api/client";
import { AddHorseAction } from "../horses/AddHorseAction";
import { useHorses } from "../horses/queries";
import { CareSection } from "./CareSection";
import "./care-page.css";

/** Afficher tous les chevaux par défaut et préserver les deux filtres à la navigation. */
export function CarePage() {
  const { horseId = "" } = useParams();
  const [search] = useSearchParams();
  const typeId = search.get("type") ?? "";
  const text = search.get("q") ?? "";
  const navigate = useNavigate();
  const query = useHorses();
  const denied =
    query.error instanceof ApiError && [401, 403, 404, 422].includes(query.error.status ?? 0);
  const missingHorse = horseId && !query.data?.some((horse) => horse.id === horseId);
  const hasCareSection =
    !query.isPending &&
    !denied &&
    query.data !== undefined &&
    query.data.length > 0 &&
    !missingHorse;
  function changeFilters(
    nextHorse: string,
    nextType: string,
    nextSearch: string,
    options?: { replace?: boolean; clearPeriod?: boolean },
  ) {
    const params = new URLSearchParams(search);
    params.delete("page");
    if (options?.clearPeriod) {
      params.delete("annee");
      params.delete("mois");
    }
    if (nextType) params.set("type", nextType);
    else params.delete("type");
    if (nextSearch) params.set("q", nextSearch);
    else params.delete("q");
    navigate(
      "/soins" +
        (nextHorse ? "/" + encodeURIComponent(nextHorse) : "") +
        (params.size ? "?" + params.toString() : ""),
      { replace: options?.replace ?? false },
    );
  }
  return (
    <section className="care-page" aria-labelledby="care-page-title">
      {!hasCareSection && <h1 id="care-page-title">Soins</h1>}
      {query.isError && (
        <div className="care-load-error">
          <p className="form-message form-error" role="alert">
            {denied ? "Vous n’avez pas accès à ce carnet." : query.error.message}
          </p>
          {!denied && (
            <button
              className="primary-button"
              type="button"
              onClick={() => {
                void query.refetch();
              }}
            >
              Réessayer les chevaux
            </button>
          )}
        </div>
      )}
      {query.isPending ? (
        <p className="page-status" role="status">
          Chargement de vos chevaux…
        </p>
      ) : denied || query.data === undefined ? null : query.data.length === 0 ? (
        <div className="care-page-empty">
          <h2>Ajoutez un cheval pour commencer.</h2>
          <p>Ses soins et leur historique seront réunis ici.</p>
          <AddHorseAction />
        </div>
      ) : missingHorse ? (
        <div className="care-load-error">
          <p className="form-message form-error" role="alert">
            Ce cheval est introuvable ou vous n’avez pas accès à ses soins.
          </p>
          <Link to="/soins">Voir tous les soins</Link>
        </div>
      ) : (
        <CareSection
          key={horseId}
          horseId={horseId}
          horses={query.data}
          typeId={typeId}
          search={text}
          onFiltersChange={changeFilters}
          heading={<h1 id="care-page-title">Soins</h1>}
        />
      )}
      {query.isFetching && !query.isPending && !query.isError && (
        <p className="field-help" role="status">
          Actualisation de vos chevaux…
        </p>
      )}
    </section>
  );
}
