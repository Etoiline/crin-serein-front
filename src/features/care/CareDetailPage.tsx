/**
 * Consulter et gérer un soin précis depuis son adresse privée.
 * La lecture contrôle le cheval et le soin ; les pannes gardent le brouillon,
 * les refus masquent les caches, et la suppression attend la confirmation serveur.
 *
 * Les identifiants du cheval et du soin déterminent ensemble la lecture privée. Les
 * actions de modification et de retrait réutilisent les composants communs pour conserver
 * la même validation et les mêmes règles d'attente que depuis l'historique.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";

import { ApiError } from "../../lib/api/client";
import type { Horse } from "../horses/api";
import { useHorse } from "../horses/queries";
import { careDateLabel, carePriceLabel } from "./api";
import type { CareEvent, CareType } from "./api";
import { CareDeleteAction } from "./CareDeleteAction";
import { CareForm } from "./CareForm";
import { useCareEvent, useCareTypes } from "./queries";
import "./care.css";
import "./care-page.css";

/** Limiter le retour aux listes internes et aux soins du cheval de cette fiche. */
function returnPath(state: unknown, horseId: string): string {
  if (typeof state !== "object" || state === null || !("returnTo" in state)) return "/soins";
  if (typeof state.returnTo !== "string" || !state.returnTo.startsWith("/")) return "/soins";
  let url: URL;
  try {
    url = new URL(state.returnTo, window.location.origin);
  } catch {
    return "/soins";
  }
  if (
    url.origin !== window.location.origin ||
    !["/soins", `/soins/${horseId}`, `/mes-chevaux/${horseId}`].includes(url.pathname)
  )
    return "/soins";
  return url.pathname + url.search;
}

/** Un refus ne doit pas laisser visibles les informations d'une ancienne lecture. */
function inaccessible(error: Error | null): boolean {
  return error instanceof ApiError && [401, 403, 404, 422].includes(error.status ?? 0);
}

/** Charger le soin seulement après avoir obtenu la fiche cheval autorisée. */
export function CareDetailPage() {
  const { horseId = "", careId = "" } = useParams();
  const location = useLocation();
  const back = returnPath(location.state, horseId);
  const horse = useHorse(horseId);
  const types = useCareTypes();
  const care = useCareEvent(
    horseId,
    careId,
    horse.data !== undefined && !inaccessible(horse.error),
  );
  const errors = [
    { error: horse.error, retry: horse.refetch, label: "Réessayer la fiche du cheval" },
    { error: types.error, retry: types.refetch, label: "Réessayer le catalogue" },
    { error: care.error, retry: care.refetch, label: "Réessayer le soin" },
  ].filter((item) => item.error !== null);
  const denied = errors.some((item) => inaccessible(item.error));
  const ready =
    horse.data !== undefined && care.data !== undefined && types.data !== undefined
      ? { horse: horse.data, care: care.data, types: types.data }
      : undefined;

  return (
    <section className="care-page" aria-labelledby="care-detail-title">
      <Link className="care-detail-back" to={back}>
        ← Retour aux soins
      </Link>
      {(denied || ready === undefined) && (
        <h1 id="care-detail-title">{errors.length ? "Soin indisponible" : "Soin"}</h1>
      )}
      {errors.map(({ error, retry, label }) => (
        <div className="care-load-error" key={label}>
          <p className="form-message form-error" role="alert">
            {error?.message}
          </p>
          {!denied && (
            <button
              className="care-secondary-button"
              type="button"
              onClick={() => {
                void retry();
              }}
            >
              {label}
            </button>
          )}
        </div>
      ))}
      {!denied &&
        (ready !== undefined ? (
          <CareDetailContent
            key={`${horseId}-${careId}`}
            {...ready}
            back={back}
            reloadCare={async () => {
              const refreshed = await care.refetch();
              return refreshed.isSuccess ? refreshed.data : undefined;
            }}
          />
        ) : errors.length === 0 ? (
          <p className="page-status" role="status">
            Chargement du soin…
          </p>
        ) : null)}
      {!denied &&
        ready !== undefined &&
        (horse.isFetching || types.isFetching || care.isFetching) && (
          <p className="field-help" role="status">
            Actualisation du soin…
          </p>
        )}
    </section>
  );
}

/** Garder l'éditeur monté lors d'une relecture et revenir au déclencheur après fermeture. */
function CareDetailContent({
  horse,
  care,
  types,
  back,
  reloadCare,
}: {
  horse: Horse;
  care: CareEvent;
  types: CareType[];
  back: string;
  reloadCare: () => Promise<CareEvent | undefined>;
}) {
  // Les champs et la révision du formulaire viennent de la même lecture.
  const [editing, setEditing] = useState<CareEvent>();
  const [formVersion, setFormVersion] = useState(0);
  const isEditing = editing !== undefined;
  const modifyButton = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  const navigate = useNavigate();
  const type = types.find((item) => item.id === care.care_type_id);
  const label = type?.label ?? "Soin";
  const focusModify = useCallback(() => {
    modifyButton.current?.focus();
  }, []);
  useEffect(() => {
    if (!isEditing && wasEditing.current) focusModify();
    wasEditing.current = isEditing;
  }, [isEditing, focusModify]);

  return (
    <>
      <div className="page-heading">
        <h1 id="care-detail-title" className="care-detail-type-title">
          <span
            className="care-type-tone care-type-dot"
            data-care-type={type?.code}
            aria-hidden="true"
          />
          {label}
        </h1>
        <button
          ref={modifyButton}
          className="primary-button"
          type="button"
          disabled={isEditing || type === undefined}
          onClick={() => setEditing(care)}
        >
          Modifier le soin
        </button>
      </div>
      {editing ? (
        <CareForm
          key={formVersion}
          horseId={horse.id}
          horses={[horse]}
          fixedHorse
          care={editing}
          types={types}
          onCancel={() => setEditing(undefined)}
          onSaved={() => setEditing(undefined)}
          onReload={async () => {
            const current = await reloadCare();
            if (!current) return;
            setEditing(current);
            setFormVersion((previous) => previous + 1);
          }}
        />
      ) : (
        <section className="care-detail-card" aria-label="Informations du soin">
          <dl className="care-detail-facts">
            <div>
              <dt>Cheval</dt>
              <dd>
                <Link to={`/mes-chevaux/${horse.id}?onglet=soins`}>{horse.name}</Link>
              </dd>
            </div>
            <div>
              <dt>{type?.code === "cure" ? "Date de début" : "Date du soin"}</dt>
              <dd>
                <time dateTime={care.care_date}>{careDateLabel(care.care_date)}</time>
              </dd>
            </div>
            <div>
              <dt>Prix</dt>
              <dd>{care.price === null ? "Prix non renseigné" : carePriceLabel(care.price)}</dd>
            </div>
            {(type?.code === "cure" || care.end_date !== null) && (
              <div>
                <dt>Fin de cure</dt>
                <dd>
                  {care.end_date === null ? (
                    "Non renseignée"
                  ) : (
                    <time dateTime={care.end_date}>{careDateLabel(care.end_date)}</time>
                  )}
                </dd>
              </div>
            )}
            <div>
              <dt>Professionnel</dt>
              <dd>{care.professional ?? "Non renseigné"}</dd>
            </div>
            <div>
              <dt>Produit utilisé</dt>
              <dd>{care.product ?? "Non renseigné"}</dd>
            </div>
          </dl>
          <div className="care-detail-notes">
            <h2>Notes</h2>
            <p>{care.notes ?? "Aucune note pour ce soin."}</p>
          </div>
        </section>
      )}
      <div className="care-detail-delete">
        <CareDeleteAction
          care={care}
          label={label}
          horseName={horse.name}
          disabled={isEditing}
          fallbackFocus={focusModify}
          onReload={async () => (await reloadCare()) !== undefined}
          onDeleted={() => navigate(back, { replace: true })}
        />
      </div>
    </>
  );
}
