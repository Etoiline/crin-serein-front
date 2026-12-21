/**
 * Présenter les quatre pages privées du premier carnet chevaux.
 * La garde commune attend la session ; chaque lecture dépend ensuite de l'API.
 * Un refus de lecture masque la fiche même si une ancienne réponse reste en
 * cache. Les champs non renseignés sont explicitement identifiés sans données fictives.
 * La liste combine recherche textuelle et sexe dans l'adresse, sur le carnet complet.
 *
 * La liste affiche les compteurs fournis par l'API après filtrage, distincts du nombre
 * total de fiches du compte. Les pages de détail et d'édition doivent traiter une URL
 * étrangère ou devenue invalide sans réafficher une réponse privée mémorisée.
 */
import { useEffect, useId, useRef } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router";

import { ApiError } from "../../lib/api/client";
import { horseAgeLabel } from "./age";
import { AddHorseAction } from "./AddHorseAction";
import { HORSE_PAGE_SIZE, SEX_LABELS } from "./api";
import type { Horse } from "./api";
import { HorseDeleteAction } from "./HorseDeleteAction";
import { HorseDetailTabs } from "./HorseDetailTabs";
import { HorseForm } from "./HorseForm";
import { HorsePhoto } from "./HorsePhoto";
import { useHorse, useHorsePage } from "./queries";
import { parseHorseSexFilter, useSettledHorseSearch } from "./search";
import type { HorseSexFilter } from "./search";
import { horseListReturn } from "./navigation";
import "./horses.css";

/** Afficher une date calendaire sans changement de jour lié au fuseau du navigateur. */
function birthLabel(horse: Horse): string {
  if (horse.birth_date !== null) {
    return new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "UTC" }).format(
      new Date(`${horse.birth_date}T00:00:00Z`),
    );
  }
  return horse.birth_year === null ? "Non renseignée" : `${horse.birth_year} (année seule)`;
}

/** Distinguer un refus définitif d'une panne relançable sans afficher le corps brut. */
function LoadError({ error, retry }: { error: Error; retry: () => void }) {
  const inaccessible = error instanceof ApiError && [403, 404, 422].includes(error.status ?? 0);
  return (
    <div className="horse-load-error">
      <p className="form-message form-error" role="alert">
        {inaccessible
          ? "Ce cheval est introuvable ou vous n’avez pas accès à sa fiche."
          : error.message}
      </p>
      {!inaccessible && (
        <button type="button" className="primary-button" onClick={retry}>
          Réessayer
        </button>
      )}
    </div>
  );
}

/** Filtrer la liste réelle sans réduire le carnet utilisé par les soins et les rappels. */
export function HorseListPage() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const search = params.get("q") ?? "";
  const sex = parseHorseSexFilter(params.get("sexe"));
  const filtered = !!search || params.has("sexe");
  const prefix = `horse-filters-${useId()}`;
  const searchInput = useRef<HTMLInputElement>(null);
  const settledSearch = useSettledHorseSearch(search);
  const pageValue = params.get("page") ?? "1";
  const pageNumber = Number(pageValue);
  const page =
    /^[1-9]\d*$/.test(pageValue) &&
    Number.isSafeInteger(pageNumber) &&
    (pageNumber - 1) * HORSE_PAGE_SIZE <= 2_147_483_647
      ? pageNumber - 1
      : 0;
  const query = useHorsePage(settledSearch.search, sex, page * HORSE_PAGE_SIZE);
  const horses = query.data?.items ?? [];
  const total = query.data?.total ?? 0;
  const lastPage = Math.max(0, Math.ceil(total / HORSE_PAGE_SIZE) - 1);
  function changePage(nextPage: number, replace = false) {
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (nextPage > 0) next.set("page", String(nextPage + 1));
        else next.delete("page");
        return next;
      },
      { replace },
    );
  }
  // Revenir à la dernière page existante lorsqu'une suppression ou une URL dépasse le total.
  useEffect(() => {
    if (settledSearch.pending || query.isError || !query.data || page <= lastPage) return;
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (lastPage > 0) next.set("page", String(lastPage + 1));
        else next.delete("page");
        return next;
      },
      { replace: true },
    );
  }, [settledSearch.pending, query.isError, query.data, page, lastPage, setParams]);

  function changeFilters(nextSearch: string, nextSex: HorseSexFilter) {
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete("page");
        if (nextSearch) next.set("q", nextSearch);
        else next.delete("q");
        if (nextSex) next.set("sexe", nextSex);
        else next.delete("sexe");
        return next;
      },
      // La saisie ne doit pas créer une étape d'historique par caractère.
      { replace: true },
    );
  }

  return (
    <section className="horse-page" aria-labelledby="horses-title">
      <div className="page-heading">
        <div>
          <h1 id="horses-title">Mes chevaux</h1>
        </div>
        <AddHorseAction />
      </div>
      <div className="horse-filter-toolbar" role="group" aria-label="Filtres des chevaux">
        <div className="form-field">
          <label htmlFor={`${prefix}-search`}>Rechercher un cheval</label>
          <div className="horse-search-control">
            <input
              ref={searchInput}
              id={`${prefix}-search`}
              type="search"
              value={search}
              maxLength={200}
              placeholder="Nom, race ou notes"
              onChange={(event) => changeFilters(event.target.value, sex)}
            />
            {search && (
              <button
                className="horse-search-clear"
                type="button"
                aria-label="Effacer la recherche"
                onClick={() => {
                  changeFilters("", sex);
                  searchInput.current?.focus();
                }}
              >
                <span aria-hidden="true">×</span>
              </button>
            )}
          </div>
        </div>
        <div className="form-field">
          <label htmlFor={`${prefix}-sex`}>Filtrer par sexe</label>
          <select
            id={`${prefix}-sex`}
            value={sex}
            onChange={(event) => changeFilters(search, parseHorseSexFilter(event.target.value))}
          >
            <option value="">Tous les sexes</option>
            <option value="mare">Jument</option>
            <option value="gelding">Hongre</option>
            <option value="stallion">Entier</option>
            <option value="unknown">Non renseigné</option>
          </select>
        </div>
        <button
          className="horse-filter-reset"
          type="button"
          disabled={!filtered}
          onClick={() => changeFilters("", "")}
        >
          Réinitialiser les filtres
        </button>
      </div>
      {!settledSearch.pending && !query.isPending && !query.isError && query.data.all_total > 0 && (
        <p className="horse-result-count" role="status">
          {total} {total === 1 ? "cheval trouvé" : "chevaux trouvés"} sur {query.data.all_total}
        </p>
      )}
      {settledSearch.pending || query.isPending ? (
        <p className="page-status" role="status">
          {settledSearch.pending ? "Recherche des chevaux…" : "Chargement de vos chevaux…"}
        </p>
      ) : query.isError ? (
        <LoadError
          error={query.error}
          retry={() => {
            void query.refetch();
          }}
        />
      ) : query.data.all_total === 0 ? (
        <div className="horse-empty">
          <h2>Votre carnet attend son premier cheval.</h2>
          <p>Ajoutez son nom ; vous pourrez compléter sa fiche à votre rythme.</p>
        </div>
      ) : horses.length === 0 ? (
        <div className="horse-empty">
          <h2>Aucun cheval ne correspond à ces filtres.</h2>
          <p>Modifiez votre recherche ou le sexe sélectionné.</p>
        </div>
      ) : (
        <ul className="horse-list" aria-label="Chevaux">
          {horses.map((horse) => {
            const age = horseAgeLabel(horse);
            return (
              <li key={horse.id} className="horse-card">
                {/* Le navigateur peut attendre que la carte approche de la zone
                    visible avant de demander sa photo à l'API privée. */}
                <HorsePhoto horse={horse} loading="lazy" />
                <div className="horse-card-content">
                  <h2>
                    <Link
                      to={`/mes-chevaux/${horse.id}`}
                      state={{ returnTo: location.pathname + location.search }}
                    >
                      {horse.name}
                    </Link>
                  </h2>
                  <p>
                    {horse.sex ? SEX_LABELS[horse.sex] : "Sexe non renseigné"} ·{" "}
                    {horse.breed ?? "Race non renseignée"}
                  </p>
                  <p className="horse-birth">
                    Naissance : {birthLabel(horse)}
                    {age !== null && ` (${age})`}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {!settledSearch.pending &&
        !query.isError &&
        query.data &&
        (total > HORSE_PAGE_SIZE || page > 0) && (
          <nav className="horse-pagination" aria-label="Pagination des chevaux">
            <button
              className="horse-filter-reset"
              type="button"
              disabled={page === 0 || query.isFetching}
              onClick={() => changePage(page - 1)}
            >
              Précédent
            </button>
            <span role="status">
              Page {page + 1} sur {lastPage + 1} · {total} {total === 1 ? "cheval" : "chevaux"}
            </span>
            <button
              className="horse-filter-reset"
              type="button"
              disabled={page >= lastPage || query.isFetching}
              onClick={() => changePage(page + 1)}
            >
              Suivant
            </button>
          </nav>
        )}
      {query.isFetching && !query.isPending && (
        <p className="field-help" role="status">
          Actualisation du carnet…
        </p>
      )}
    </section>
  );
}

/** Conserver les liens directs d'ajout en ouvrant leur modale au-dessus du carnet. */
export function HorseCreatePage() {
  const navigate = useNavigate();
  return (
    <>
      <HorseListPage />
      <HorseForm onCancel={() => void navigate("/mes-chevaux", { replace: true })} />
    </>
  );
}

/** Consulter les informations et les soins du cheval autorisé dans leurs onglets. */
export function HorseDetailPage() {
  const { horseId = "" } = useParams();
  const query = useHorse(horseId);
  const back = horseListReturn(useLocation().state);
  // Une panne temporaire conserve les panneaux et leur brouillon ; un refus
  // d'accès masque toujours la fiche et les soins déjà présents en cache.
  const inaccessible =
    query.error instanceof ApiError && [401, 403, 404, 422].includes(query.error.status ?? 0);
  return (
    <section className="horse-page" aria-labelledby="horse-detail-title">
      <Link className="horse-back" to={back}>
        ← Mes chevaux
      </Link>
      {query.isPending ? (
        <p className="page-status" role="status">
          Chargement de la fiche…
        </p>
      ) : query.isError && (query.data === undefined || inaccessible) ? (
        <>
          <h1 id="horse-detail-title">Fiche indisponible</h1>
          <LoadError
            error={query.error}
            retry={() => {
              void query.refetch();
            }}
          />
        </>
      ) : (
        <>
          {query.isError && (
            <LoadError
              error={query.error}
              retry={() => {
                void query.refetch();
              }}
            />
          )}
          {query.data !== undefined && (
            <>
              <HorseDetailTabs key={query.data.id} horse={query.data} returnTo={back}>
                <dl className="horse-details">
                  <div>
                    <dt>Naissance</dt>
                    <dd>{birthLabel(query.data)}</dd>
                  </div>
                  <div>
                    <dt>Sexe</dt>
                    <dd>{query.data.sex ? SEX_LABELS[query.data.sex] : "Non renseigné"}</dd>
                  </div>
                  <div>
                    <dt>Race</dt>
                    <dd>{query.data.breed ?? "Non renseignée"}</dd>
                  </div>
                </dl>
                <div className="horse-notes">
                  <h2>Notes</h2>
                  <p>{query.data.notes ?? "Aucune note pour le moment."}</p>
                </div>
                <HorseDeleteAction
                  key={query.data.id}
                  horse={query.data}
                  onReload={async () => (await query.refetch()).isSuccess}
                />
              </HorseDetailTabs>
            </>
          )}
        </>
      )}
      {query.isFetching && !query.isPending && (
        <p className="field-help" role="status">
          Actualisation de la fiche…
        </p>
      )}
    </section>
  );
}

/** Attendre les données réelles avant de monter le brouillon, puis préserver sa saisie. */
export function HorseEditPage() {
  const { horseId = "" } = useParams();
  const query = useHorse(horseId);
  const returnTo = horseListReturn(useLocation().state);
  // Une panne de relecture ne doit pas démonter le brouillon déjà ouvert. Un refus
  // d'accès reste distinct : la fiche et son formulaire doivent alors disparaître.
  const inaccessible =
    query.error instanceof ApiError && [401, 403, 404, 422].includes(query.error.status ?? 0);
  return (
    <section className="horse-page horse-editor" aria-labelledby="horse-edit-title">
      <Link className="horse-back" to={`/mes-chevaux/${horseId}`} state={{ returnTo }}>
        ← Retour à la fiche
      </Link>
      <h1 id="horse-edit-title">Modifier la fiche</h1>
      {query.isPending ? (
        <p className="page-status" role="status">
          Chargement de la fiche…
        </p>
      ) : query.isError && (query.data === undefined || inaccessible) ? (
        <LoadError
          error={query.error}
          retry={() => {
            void query.refetch();
          }}
        />
      ) : (
        <>
          {query.isError && (
            <LoadError
              error={query.error}
              retry={() => {
                void query.refetch();
              }}
            />
          )}
          {query.data !== undefined && (
            <>
              <p className="horse-description">Mettez à jour la fiche de {query.data.name}.</p>
              <HorseForm
                key={horseId}
                horse={query.data}
                onReload={async () => {
                  const refreshed = await query.refetch();
                  return refreshed.isSuccess ? refreshed.data : undefined;
                }}
              />
            </>
          )}
        </>
      )}
    </section>
  );
}
