/**
 * Gérer les brouillons et prévisualiser chaque version avant une publication immédiate.
 * Une publication reste consultable et peut servir de point de départ à un nouveau texte.
 * Les écrans réutilisent le conteneur admin pour conserver le même titre et son alignement.
 * Chaque création de version ouvre la modale commune au-dessus de la liste.
 *
 * La révision d'édition est conservée avec le brouillon pour détecter les modifications
 * concurrentes. Publier constitue une action distincte de l'enregistrement ; l'interface
 * attend sa réponse avant de présenter le texte comme figé et public.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { FormEvent } from "react";
import { Link, NavLink, useLocation, useNavigate, useParams } from "react-router";

import { useToast } from "../../components/toast-context";
import { FormDialog } from "../../components/FormDialog";
import { ApiError } from "../../lib/api/client";
import "../admin/admin.css";
import { ErrorMessage } from "../auth/AuthPages";
import { useAuth } from "../auth/context";
import { getTerms, listTerms, publishTerms, saveTerms, TERMS_PAGE_SIZE, termsKeys } from "./api";
import type { TermsDocument, TermsDraft } from "./api";
import { TermsLoadError, TermsText } from "./TermsPages";
import { termsDate, useTermsOwner } from "./state";
import "./terms.css";

/** Garder des entrées distinctes pour les comptes et les CGU dans l'administration. */
export function AdminNavigation() {
  return (
    <nav className="admin-section-navigation" aria-label="Sections de l’administration">
      <NavLink to="/admin" end>
        Utilisateurs
      </NavLink>
      <NavLink to="/admin/cgu">CGU</NavLink>
    </nav>
  );
}

/** Ne charger qu'une page de métadonnées, avec accès au texte complet sur demande. */
export function AdminTermsPage({ initialDraft }: { initialDraft?: Partial<TermsDraft> }) {
  const { session } = useAuth();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(initialDraft !== undefined);
  const owner = session?.user.id ?? "";
  const [page, setPage] = useState(0);
  const offset = page * TERMS_PAGE_SIZE;
  const query = useQuery({
    queryKey: [...termsKeys.admin(owner), "list", offset],
    queryFn: ({ signal }) => listTerms(offset, signal),
    retry: false,
    staleTime: 0,
  });
  return (
    <section className="admin-page" aria-labelledby="admin-terms-title">
      <h1 id="admin-terms-title">Administration</h1>
      <AdminNavigation />
      <p>
        Préparez un brouillon, vérifiez son contenu puis publiez-le. La publication prend effet
        immédiatement.
      </p>
      <button className="primary-button" type="button" onClick={() => setCreating(true)}>
        Créer une version
      </button>
      {creating && (
        <DraftForm
          initial={initialDraft ?? {}}
          onCancel={() => {
            if (initialDraft !== undefined) void navigate("/admin/cgu", { replace: true });
            else setCreating(false);
          }}
        />
      )}
      {query.isPending ? (
        <p role="status">Chargement des versions…</p>
      ) : query.isError ? (
        <TermsLoadError error={query.error} retry={() => void query.refetch()} />
      ) : (
        <>
          {/* Les CGU publiées conditionnent déjà la demande de lien. Éviter
              d'annoncer l'ouverture des inscriptions si l'email reste désactivé. */}
          {query.data.total === 0 ? (
            <p>
              Aucune version. Pour ouvrir les inscriptions, publiez les premières CGU et vérifiez
              que l’envoi des emails est activé.
            </p>
          ) : (
            <ul className="terms-versions">
              {query.data.items.map((item) => (
                <li key={item.id}>
                  <Link to={`/admin/cgu/${item.id}`}>Version {item.version}</Link>
                  <p>
                    {item.published_at
                      ? `Publiée le ${termsDate.format(new Date(item.published_at))}`
                      : "Brouillon"}
                  </p>
                  <p>
                    {item.requires_acceptance
                      ? "Modification importante · nouvelle acceptation"
                      : "Correction mineure · sans nouvelle acceptation"}
                  </p>
                  <p className="terms-plain-text">{item.change_summary}</p>
                </li>
              ))}
            </ul>
          )}
          <nav className="terms-actions" aria-label="Pagination des versions">
            <button
              type="button"
              className="text-button"
              disabled={page === 0}
              onClick={() => setPage(page - 1)}
            >
              Précédentes
            </button>
            <span>Page {page + 1}</span>
            <button
              type="button"
              className="text-button"
              disabled={offset + TERMS_PAGE_SIZE >= query.data.total}
              onClick={() => setPage(page + 1)}
            >
              Suivantes
            </button>
          </nav>
        </>
      )}
    </section>
  );
}

/** Refuser les états de navigation arbitraires et ne dupliquer que le texte d'une version lue. */
function copyFromState(value: unknown): Partial<TermsDraft> {
  if (typeof value !== "object" || value === null) return {};
  const data = value as Record<string, unknown>;
  return typeof data.content === "string" ? { content: data.content } : {};
}

/** Charger une version avant de monter le formulaire, pour préserver ses valeurs locales. */
export function AdminTermsEditorPage({ create = false }: { create?: boolean }) {
  const location = useLocation();
  return create ? (
    <AdminTermsPage key={location.key} initialDraft={copyFromState(location.state)} />
  ) : (
    <ExistingTermsEditorPage />
  );
}

/** Une version enregistrée conserve sa page de modification et de publication. */
function ExistingTermsEditorPage() {
  const { termsId = "" } = useParams();
  const { session } = useAuth();
  const query = useQuery({
    queryKey: [...termsKeys.admin(session?.user.id ?? ""), "document", termsId],
    queryFn: ({ signal }) => getTerms(termsId, true, signal),
    retry: false,
    refetchOnWindowFocus: false,
  });
  return (
    <section className="admin-page" aria-labelledby="terms-editor-title">
      <h1 id="terms-editor-title">Administration</h1>
      <AdminNavigation />
      {query.isPending ? (
        <p role="status">Chargement du document…</p>
      ) : query.isError ? (
        <TermsLoadError error={query.error} retry={() => void query.refetch()} />
      ) : (
        <DraftForm
          key={`${query.data.id}:${query.data.revision}`}
          previous={query.data}
          initial={query.data}
        />
      )}
    </section>
  );
}

/** Sauvegarder avant prévisualisation ; publier uniquement la dernière révision lue du serveur. */
function DraftForm({
  previous,
  initial,
  onCancel,
}: {
  previous?: TermsDocument;
  initial: Partial<TermsDraft>;
  onCancel?: () => void;
}) {
  const [input, setInput] = useState<TermsDraft>({
    version: initial.version ?? "",
    content: initial.content ?? "",
    change_summary: initial.change_summary ?? "",
    requires_acceptance: initial.requires_acceptance ?? true,
  });
  const [preview, setPreview] = useState(false);
  const [publishChecked, setPublishChecked] = useState(false);
  const { owner, isCurrent } = useTermsOwner(true);
  const client = useQueryClient();
  const auth = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const published = previous?.published_at !== null && previous?.published_at !== undefined;
  const dirty =
    !previous ||
    (Object.keys(input) as (keyof TermsDraft)[]).some((key) => input[key] !== previous[key]);
  const save = useMutation({
    mutationFn: () => saveTerms(input, previous),
    retry: false,
    onSuccess: (saved) => {
      if (!isCurrent()) return;
      client.setQueryData([...termsKeys.admin(owner), "document", saved.id], saved);
      toast.success("Le brouillon des CGU a été enregistré.");
      void navigate(`/admin/cgu/${saved.id}`, { replace: true });
      void client.invalidateQueries({ queryKey: [...termsKeys.admin(owner), "list"] });
    },
  });
  const publish = useMutation({
    mutationFn: () => publishTerms(previous!),
    retry: false,
    onSuccess: () => {
      if (!isCurrent()) return;
      auth.refresh();
      toast.success("La nouvelle version des CGU est publiée.");
      void navigate("/admin/cgu", { replace: true });
      void client.invalidateQueries({ queryKey: termsKeys.admin(owner) });
      void client.invalidateQueries({ queryKey: termsKeys.current });
    },
  });
  const pending = save.isPending || publish.isPending;
  const conflict =
    (save.error instanceof ApiError && save.error.code === "terms_draft_changed") ||
    (publish.error instanceof ApiError && publish.error.code === "terms_draft_changed");
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!pending && !published && dirty) save.mutate();
  };
  const editor = (
    <>
      {published ? (
        <>
          <p>Cette version publiée est archivée et ne peut plus être modifiée.</p>
          <TermsText document={previous!} />
          <Link
            className="primary-button"
            to="/admin/cgu/nouvelle"
            state={{ content: previous!.content }}
          >
            Préparer une nouvelle version
          </Link>
        </>
      ) : (
        <>
          <form
            className="terms-editor"
            onSubmit={submit}
            aria-label={previous ? "Modifier la version" : "Créer une version"}
          >
            <fieldset disabled={pending}>
              <div className="form-field">
                <label htmlFor="terms-version">Numéro de version</label>
                <input
                  id="terms-version"
                  required
                  maxLength={40}
                  value={input.version}
                  onChange={(event) => setInput({ ...input, version: event.target.value })}
                />
              </div>
              <div className="form-field">
                <label htmlFor="terms-summary">Résumé des changements</label>
                <textarea
                  id="terms-summary"
                  required
                  maxLength={3000}
                  value={input.change_summary}
                  onChange={(event) => setInput({ ...input, change_summary: event.target.value })}
                />
              </div>
              <div className="form-field">
                <label htmlFor="terms-content">Texte des CGU</label>
                <textarea
                  id="terms-content"
                  name="content"
                  required
                  maxLength={100000}
                  value={input.content}
                  onChange={(event) => setInput({ ...input, content: event.target.value })}
                />
              </div>
              <label className="checkbox-field">
                <input
                  type="checkbox"
                  checked={input.requires_acceptance}
                  onChange={(event) =>
                    setInput({ ...input, requires_acceptance: event.target.checked })
                  }
                />
                <span>Modification importante : demander une nouvelle acceptation</span>
              </label>
              <p className="field-help">
                Décochez uniquement pour une correction sans changement des droits ou obligations.
                La première publication exige toujours une acceptation.
              </p>
              <div className="terms-actions">
                <button className="primary-button" disabled={!dirty || pending}>
                  {save.isPending ? "Enregistrement…" : "Enregistrer le brouillon"}
                </button>
                <button type="button" className="text-button" onClick={() => setPreview(!preview)}>
                  {preview ? "Masquer la prévisualisation" : "Prévisualiser"}
                </button>
              </div>
            </fieldset>
            <ErrorMessage error={save.error} />
          </form>
          {preview && (
            <div>
              <h2>Prévisualisation</h2>
              <div className="terms-document terms-plain-text">
                {input.content || "Le texte est vide."}
              </div>
            </div>
          )}
          {previous && (
            <div className="terms-publication">
              <h2>Publier cette version</h2>
              {dirty ? (
                <p>Enregistrez vos changements avant de publier.</p>
              ) : (
                <>
                  <p>
                    La version {previous.version} sera applicable immédiatement. Son texte sera
                    figé.
                  </p>
                  <p>
                    {previous.requires_acceptance
                      ? "Les utilisateurs devront accepter cette version pour accéder à leur carnet."
                      : "Les utilisateurs ayant déjà accepté les obligations applicables garderont leur accès."}
                  </p>
                  <details>
                    <summary>Relire le texte qui sera publié</summary>
                    <TermsText document={previous} />
                  </details>
                  <label className="checkbox-field">
                    <input
                      type="checkbox"
                      checked={publishChecked}
                      disabled={pending}
                      onChange={(event) => setPublishChecked(event.target.checked)}
                    />
                    <span>J’ai vérifié le texte et je confirme sa publication.</span>
                  </label>
                  <button
                    type="button"
                    className="primary-button"
                    disabled={!publishChecked || pending}
                    onClick={() => publish.mutate()}
                  >
                    {publish.isPending ? "Publication…" : "Publier les CGU"}
                  </button>
                </>
              )}
              <ErrorMessage error={publish.error} />
            </div>
          )}
          {conflict && (
            <button
              type="button"
              className="text-button"
              onClick={() =>
                void client.invalidateQueries({
                  queryKey: [...termsKeys.admin(owner), "document", previous?.id],
                })
              }
            >
              Recharger le brouillon
            </button>
          )}
        </>
      )}
      <p>
        {onCancel ? (
          <button className="text-button" type="button" disabled={pending} onClick={onCancel}>
            Annuler
          </button>
        ) : (
          <Link to="/admin/cgu">Retour aux versions</Link>
        )}
      </p>
    </>
  );
  return onCancel ? (
    <FormDialog title="Créer une version" pending={pending} onClose={onCancel}>
      {editor}
    </FormDialog>
  ) : (
    editor
  );
}
