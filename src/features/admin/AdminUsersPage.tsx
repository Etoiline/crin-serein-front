/**
 * Présenter les utilisateurs avec filtres de rôle et de texte, état et pagination.
 * Tout refus masque immédiatement les anciennes données, même encore en cache.
 *
 * La recherche et le rôle définissent la sélection avant navigation entre les pages. Le
 * panneau d'édition s'appuie sur le compte choisi ; une perte du droit admin doit retirer
 * cette consultation, même si les anciennes réponses restent disponibles en mémoire.
 */
import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router";

import { ApiError } from "../../lib/api/client";
import { AdminNavigation } from "../terms/AdminTermsPages";
import type { UserRole } from "../auth/api";
import { useAuth } from "../auth/context";
import { AdminUserEditDialog } from "./AdminUserEditDialog";
import { USERS_PAGE_SIZE } from "./api";
import type { AdminUser } from "./api";
import { useAdminUsers, useSaveAdminUser } from "./queries";
import "./admin.css";

const registrationDate = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Europe/Paris",
});

/** Donner priorité à la désactivation lorsqu'un compte attend aussi sa vérification. */
function accountStatus(user: AdminUser): string {
  if (user.deletion_scheduled_at != null) return "Suppression programmée";
  if (!user.is_active) return "Désactivé";
  return user.email_verified_at === null ? "Email à vérifier" : "Vérifié";
}

/** Espacer les recherches de 300 ms, avec effacement immédiat et mots normalisés. */
function useAdminSearch(value: string) {
  const canonical = value.trim().replace(/\s+/gu, " ");
  const [settled, setSettled] = useState(canonical);
  useEffect(() => {
    if (canonical === settled) return;
    const timer = window.setTimeout(() => setSettled(canonical), 300);
    return () => window.clearTimeout(timer);
  }, [canonical, settled]);
  const search = canonical ? settled : "";
  return { search, pending: canonical !== search };
}

/** Charger uniquement la page demandée, sans précharger les autres comptes. */
export function AdminUsersPage() {
  const { session } = useAuth();
  const prefix = `admin-filter-${useId()}`;
  const searchInput = useRef<HTMLInputElement>(null);
  const [role, setRole] = useState<UserRole | "">("");
  const [text, setText] = useState("");
  const search = useAdminSearch(text);
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<AdminUser | null>(null);
  const save = useSaveAdminUser(() => {
    setEditing(null);
    setPage(0);
  });
  const offset = page * USERS_PAGE_SIZE;
  const users = useAdminUsers(offset, role, search.search, search.pending);
  const denied = users.error instanceof ApiError && [401, 403].includes(users.error.status ?? 0);
  // Les données connues ne sont jamais affichées avec une réponse d'erreur récente.
  const data = users.isError || search.pending ? undefined : users.data;
  const filtered = role !== "" || text.trim() !== "";

  return (
    <section className="admin-page" aria-labelledby="admin-page-title">
      <h1 id="admin-page-title">Administration</h1>
      <AdminNavigation />

      <div className="admin-filters" role="group" aria-label="Filtres des utilisateurs">
        <div className="form-field">
          <label htmlFor={prefix + "-search"}>Rechercher un utilisateur</label>
          <div className="admin-search-control">
            <input
              ref={searchInput}
              id={prefix + "-search"}
              type="search"
              placeholder="Pseudo ou email"
              autoComplete="off"
              maxLength={200}
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                setPage(0);
              }}
            />
            {text && (
              <button
                className="admin-search-clear"
                type="button"
                aria-label="Effacer la recherche"
                onClick={() => {
                  setText("");
                  setPage(0);
                  searchInput.current?.focus();
                }}
              >
                <span aria-hidden="true">×</span>
              </button>
            )}
          </div>
        </div>
        <div className="form-field">
          <label htmlFor={prefix + "-role"}>Filtrer par rôle</label>
          <select
            id={prefix + "-role"}
            value={role}
            onChange={(event) => {
              const value = event.target.value;
              if (value !== "" && value !== "admin" && value !== "user") return;
              setRole(value);
              setPage(0);
            }}
          >
            <option value="">Tous les rôles</option>
            <option value="admin">Admin</option>
            <option value="user">User</option>
          </select>
        </div>
        <button
          className="text-button"
          type="button"
          disabled={!role && !text}
          onClick={() => {
            setRole("");
            setText("");
            setPage(0);
          }}
        >
          Réinitialiser les filtres
        </button>
      </div>

      {(search.pending || users.isPending) && (
        <p role="status">
          {search.pending ? "Recherche des utilisateurs…" : "Chargement des utilisateurs…"}
        </p>
      )}
      {users.isError && !search.pending && (
        <div className="admin-load-error">
          <p className="form-message form-error" role="alert">
            {denied ? "Cet espace est réservé aux administrateurs." : users.error.message}
          </p>
          {denied ? (
            <Link to="/mes-chevaux">Retour à mes chevaux</Link>
          ) : (
            <button className="text-button" type="button" onClick={() => void users.refetch()}>
              Réessayer
            </button>
          )}
        </div>
      )}

      {data !== undefined && (
        <>
          {data.items.length === 0 ? (
            <p className="admin-empty">
              {data.total === 0
                ? filtered
                  ? "Aucun utilisateur ne correspond à ces filtres."
                  : "Aucun utilisateur inscrit."
                : "Aucun utilisateur sur cette page."}
            </p>
          ) : (
            <div className="admin-users">
              <div className="admin-users-header" aria-hidden="true">
                <span>Compte</span>
                <span>Rôle</span>
                <span>État</span>
                <span>Inscription</span>
                <span>Actions</span>
              </div>
              <ul className="admin-users-list" aria-label="Utilisateurs">
                {data.items.map((user) => (
                  <li className="admin-user-row" key={user.id}>
                    <div className="admin-user-identity">
                      <p className="admin-user-name">
                        {user.display_name || "Nom non renseigné"}
                        {user.id === session?.user.id && <span className="admin-self">Vous</span>}
                      </p>
                      <p className="admin-user-email">{user.email}</p>
                    </div>
                    <div>
                      <span className="admin-mobile-label">Rôle</span>
                      <span className="admin-role" data-role={user.role}>
                        {user.role === "admin" ? "Admin" : "User"}
                      </span>
                    </div>
                    <div>
                      <span className="admin-mobile-label">État</span>
                      <span className="admin-user-status" data-active={user.is_active}>
                        {accountStatus(user)}
                      </span>
                      {user.deletion_scheduled_at != null && (
                        <p className="field-help">
                          À partir du{" "}
                          {new Intl.DateTimeFormat("fr-FR", {
                            dateStyle: "short",
                            timeStyle: "short",
                            timeZone: "Europe/Paris",
                          }).format(new Date(user.deletion_scheduled_at))}
                          {user.deletion_reminder_sent_at != null && " · Rappel envoyé"}
                        </p>
                      )}
                    </div>
                    <div>
                      <span className="admin-mobile-label">Inscription</span>
                      <time dateTime={user.created_at}>
                        {registrationDate.format(new Date(user.created_at))}
                      </time>
                    </div>
                    <div className="admin-user-actions">
                      <button
                        className="admin-edit-button"
                        type="button"
                        disabled={save.isPending}
                        aria-label={`${user.deletion_scheduled_at != null ? "Annuler la suppression de" : "Modifier l’utilisateur"} ${user.display_name || user.email}`}
                        onClick={() => {
                          save.reset();
                          setEditing(user);
                        }}
                      >
                        {user.deletion_scheduled_at != null ? "Annuler la suppression" : "Modifier"}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {data.total > USERS_PAGE_SIZE || page > 0 ? (
            <nav className="admin-pagination" aria-label="Pagination des utilisateurs">
              <button
                className="admin-page-button"
                type="button"
                disabled={page === 0 || users.isFetching}
                onClick={() => setPage((current) => current - 1)}
              >
                Précédent
              </button>
              <span role="status">
                Page {page + 1} sur {Math.max(1, Math.ceil(data.total / USERS_PAGE_SIZE))}
              </span>
              <button
                className="admin-page-button"
                type="button"
                disabled={offset + USERS_PAGE_SIZE >= data.total || users.isFetching}
                onClick={() => setPage((current) => current + 1)}
              >
                Suivant
              </button>
            </nav>
          ) : null}
        </>
      )}
      {editing !== null && !denied && (
        <AdminUserEditDialog
          key={editing.id}
          user={editing}
          pending={save.isPending}
          error={save.error}
          onClose={() => setEditing(null)}
          onSave={(input) => save.mutate({ id: editing.id, input })}
          onCancelDeletion={() => save.mutate({ id: editing.id, cancelDeletion: true })}
        />
      )}
    </section>
  );
}
