/**
 * Rendre les CGU accessibles avant et après connexion et recueillir un accord explicite.
 * Le texte est affiché par React avec ses paragraphes, sans interprétation HTML.
 *
 * Le texte et l'identifiant présentés doivent correspondre à la preuve envoyée lors de
 * l'accord. Les publications restent lisibles sans session ; le formulaire d'acceptation
 * et l'historique sont rattachés au compte courant et vérifient les réponses tardives.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, Navigate, useParams } from "react-router";

import { ApiError } from "../../lib/api/client";
import { ErrorMessage } from "../auth/AuthPages";
import { useAuth } from "../auth/context";
import { acceptTerms, getAccountTerms, getCurrentTerms, getTerms, termsKeys } from "./api";
import type { TermsDocument } from "./api";
import { termsDate, useTermsOwner } from "./state";
import "./terms.css";

/** Afficher un texte exact aussi bien en prévisualisation que dans le parcours d'accord. */
export function TermsText({ document }: { document: TermsDocument }) {
  return (
    <article className="terms-document" aria-label={`CGU version ${document.version}`}>
      <p className="terms-meta">
        Version {document.version}
        {document.published_at && (
          <> · En vigueur depuis le {termsDate.format(new Date(document.published_at))}</>
        )}
      </p>
      <div className="terms-plain-text">{document.content}</div>
    </article>
  );
}

/** Mutualiser les états de lecture sans masquer une erreur derrière un ancien texte. */
export function TermsLoadError({ error, retry }: { error: Error; retry: () => void }) {
  return (
    <div>
      <ErrorMessage error={error} />
      <button type="button" className="text-button" onClick={retry}>
        Réessayer
      </button>
    </div>
  );
}

/** Conserver les liens permanents vers les anciennes versions pour les deux publics. */
export function TermsPage() {
  const { termsId } = useParams();
  const query = useQuery({
    queryKey: termsId ? ["terms", "published", termsId] : termsKeys.current,
    queryFn: ({ signal }) => (termsId ? getTerms(termsId, false, signal) : getCurrentTerms(signal)),
    retry: false,
    staleTime: 0,
  });
  return (
    <section className="terms-page" aria-labelledby="terms-title">
      <h1 id="terms-title">Conditions générales d’utilisation</h1>
      {query.isPending ? (
        <p role="status">Chargement des CGU…</p>
      ) : query.isError ? (
        <TermsLoadError error={query.error} retry={() => void query.refetch()} />
      ) : query.data ? (
        <TermsText document={query.data} />
      ) : (
        <p>Les CGU ne sont pas encore publiées.</p>
      )}
      {termsId && (
        <p>
          <Link to="/cgu">Consulter la version actuelle</Link>
        </p>
      )}
    </section>
  );
}

/** Montrer le résumé et le texte avant l'action, puis attendre la confirmation serveur. */
function AcceptanceForm({ document }: { document: TermsDocument }) {
  const auth = useAuth();
  const client = useQueryClient();
  const { owner, isCurrent } = useTermsOwner();
  const [checked, setChecked] = useState(false);
  const mutation = useMutation({
    mutationFn: () => acceptTerms(document.id),
    retry: false,
    onSuccess: async (session) => {
      if (!isCurrent() || session.user.id !== owner) return;
      await auth.acceptLogin(session);
      // Le parent redirige après le rendu de la nouvelle session : naviguer ici
      // pourrait encore rencontrer l'ancienne garde et revenir sur ce formulaire.
    },
    onError: (error) => {
      if (isCurrent() && error instanceof ApiError && error.code === "terms_changed") {
        setChecked(false);
        void client.invalidateQueries({ queryKey: termsKeys.account(owner) });
      }
    },
  });
  return (
    <>
      <p>Pour continuer à utiliser votre carnet, acceptez les CGU applicables à votre compte.</p>
      <div className="terms-change-summary">
        <h2>Ce qui change</h2>
        <p>{document.change_summary}</p>
      </div>
      <TermsText document={document} />
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (checked && !mutation.isPending) mutation.mutate();
        }}
      >
        <label className="checkbox-field">
          <input
            type="checkbox"
            required
            checked={checked}
            disabled={mutation.isPending}
            onChange={(event) => setChecked(event.target.checked)}
          />
          <span>J’accepte les CGU version {document.version}.</span>
        </label>
        <div className="terms-actions">
          <button className="primary-button" disabled={!checked || mutation.isPending}>
            {mutation.isPending ? "Acceptation en cours…" : "Accepter les CGU"}
          </button>
          <Link to="/mon-compte">Revenir à mon compte</Link>
        </div>
        <ErrorMessage error={mutation.error} />
      </form>
      <p className="field-help">
        Vous pouvez consulter votre compte et vous déconnecter sans accepter.
      </p>
    </>
  );
}

/** Charger le statut du compte, sans fermer la session lorsqu'un accord manque. */
export function TermsAcceptancePage() {
  const { session } = useAuth();
  const query = useQuery({
    queryKey: termsKeys.account(session?.user.id ?? ""),
    queryFn: ({ signal }) => getAccountTerms(signal),
    retry: false,
    staleTime: 0,
    enabled: session?.terms_acceptance_required === true,
  });
  if (session && !session.terms_acceptance_required) return <Navigate to="/mes-chevaux" replace />;
  return (
    <section className="terms-page" aria-labelledby="accept-terms-title">
      <h1 id="accept-terms-title">Accepter les conditions d’utilisation</h1>
      {query.isPending ? (
        <p role="status">Chargement des CGU…</p>
      ) : query.isError ? (
        <TermsLoadError error={query.error} retry={() => void query.refetch()} />
      ) : query.data.current ? (
        <AcceptanceForm key={query.data.current.id} document={query.data.current} />
      ) : (
        <p>Les CGU ne sont pas encore publiées.</p>
      )}
    </section>
  );
}

/** Donner accès aux preuves et à leurs textes même lorsque le carnet attend un nouvel accord. */
export function TermsHistoryPage() {
  const { session } = useAuth();
  const query = useQuery({
    queryKey: termsKeys.account(session?.user.id ?? ""),
    queryFn: ({ signal }) => getAccountTerms(signal),
    retry: false,
    staleTime: 0,
  });
  return (
    <section className="terms-page" aria-labelledby="terms-history-title">
      <h1 id="terms-history-title">Mes acceptations des CGU</h1>
      <Link to="/cgu">Consulter les CGU actuelles</Link>
      {query.isPending ? (
        <p role="status">Chargement de l’historique…</p>
      ) : query.isError ? (
        <TermsLoadError error={query.error} retry={() => void query.refetch()} />
      ) : (
        <>
          {query.data.acceptance_required && (
            <p>
              <Link to="/accepter-cgu">Une nouvelle acceptation est nécessaire</Link>
            </p>
          )}
          {query.data.acceptances.length === 0 ? (
            <p>Aucune acceptation enregistrée.</p>
          ) : (
            <ul className="terms-history">
              {query.data.acceptances.map((item) => (
                <li key={item.terms_version_id}>
                  <Link to={`/cgu/${item.terms_version_id}`}>CGU version {item.version}</Link>
                  <span>Acceptées le {termsDate.format(new Date(item.accepted_at))}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
