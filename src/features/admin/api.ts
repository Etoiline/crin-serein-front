/**
 * Valider la liste administrative avant son affichage et son entrée dans le cache.
 * Les comptes en attente sont acceptés ici, à la différence d'une session connectée.
 * Seuls les champs nécessaires à la consultation sont reconstruits.
 *
 * Les compteurs, limites et identifiants sont vérifiés avec les éléments de la page pour
 * rejeter un contrat incohérent. Le transport commun gère cookie, CSRF et erreurs
 * publiques ; ce module ajoute les contraintes propres aux données administratives.
 */
import { ApiError, getApiJson, postApiJson, putApiJson } from "../../lib/api/client";
import type { UserRole } from "../auth/api";

/** Décrire un compte consultable, sans secret ni information de session. */
export interface AdminUser {
  id: string;
  email: string;
  display_name: string | null;
  role: UserRole;
  is_active: boolean;
  email_verified_at: string | null;
  created_at: string;
  // Facultatif pendant une mise à jour progressive d'un ancien backend.
  deletion_requested_at?: string | null;
  deletion_scheduled_at?: string | null;
  deletion_reminder_sent_at?: string | null;
}

/** Porter la pagination confirmée par le serveur avec les comptes de la page. */
export interface UserList {
  items: AdminUser[];
  total: number;
  offset: number;
  limit: number;
}

/** Limiter l'édition administrative aux deux propriétés autorisées par le serveur. */
export interface AdminUserInput {
  role: UserRole;
  is_active: boolean;
}

/**
 * Fixer une limite commune à la lecture administrative et à sa validation.
 * Les compteurs reçus restent ceux de toute la sélection, indépendamment de cette taille.
 */
export const USERS_PAGE_SIZE = 25;

/** Refuser les propriétés manquantes et les rôles non reconnus. */
function parseUser(value: unknown): AdminUser {
  const unexpected = () => new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
  if (typeof value !== "object" || value === null) throw unexpected();
  const data = value as Record<string, unknown>;
  const deletionDate = (name: string) => {
    const value = data[name];
    if (value === undefined || value === null) return null;
    if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) throw unexpected();
    return value;
  };
  if (
    typeof data.id !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.id) ||
    typeof data.email !== "string" ||
    !(data.display_name === null || typeof data.display_name === "string") ||
    !(data.role === "admin" || data.role === "user") ||
    typeof data.is_active !== "boolean" ||
    !(
      data.email_verified_at === null ||
      (typeof data.email_verified_at === "string" &&
        Number.isFinite(Date.parse(data.email_verified_at)))
    ) ||
    typeof data.created_at !== "string" ||
    !Number.isFinite(Date.parse(data.created_at))
  )
    throw unexpected();
  return {
    id: data.id,
    email: data.email,
    display_name: data.display_name,
    role: data.role,
    is_active: data.is_active,
    email_verified_at: data.email_verified_at,
    created_at: data.created_at,
    deletion_requested_at: deletionDate("deletion_requested_at"),
    deletion_scheduled_at: deletionDate("deletion_scheduled_at"),
    deletion_reminder_sent_at: deletionDate("deletion_reminder_sent_at"),
  };
}

/** Charger une page bornée, propager l'annulation et vérifier son périmètre. */
export async function listUsers(
  offset: number,
  signal?: AbortSignal,
  role: UserRole | "" = "",
  search = "",
): Promise<UserList> {
  const params = new URLSearchParams({ offset: String(offset), limit: String(USERS_PAGE_SIZE) });
  if (role) params.set("role", role);
  if (search) params.set("q", search);
  const result = await getApiJson(`/admin/users?${params.toString()}`, signal);
  signal?.throwIfAborted();
  if (typeof result !== "object" || result === null)
    throw new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
  const data = result as Record<string, unknown>;
  if (
    !Array.isArray(data.items) ||
    typeof data.total !== "number" ||
    !Number.isSafeInteger(data.total) ||
    data.total < 0 ||
    data.offset !== offset ||
    data.limit !== USERS_PAGE_SIZE ||
    data.items.length > USERS_PAGE_SIZE ||
    data.items.length > Math.max(0, data.total - offset)
  )
    throw new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
  const items = data.items.map(parseUser);
  if (new Set(items.map((user) => user.id)).size !== items.length)
    throw new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
  return { items, total: data.total, offset, limit: USERS_PAGE_SIZE };
}

/** Accepter uniquement la fiche confirmée du compte effectivement modifié. */
export async function updateUser(id: string, input: AdminUserInput): Promise<AdminUser> {
  const saved = parseUser(await putApiJson(`/admin/users/${encodeURIComponent(id)}`, input));
  if (saved.id !== id || saved.role !== input.role || saved.is_active !== input.is_active)
    throw new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
  return saved;
}

/** Annuler une fermeture après vérification du message reçu par le support. */
export async function cancelUserDeletion(id: string): Promise<AdminUser> {
  const saved = parseUser(
    await postApiJson(`/admin/users/${encodeURIComponent(id)}/deletion/cancel`, {}),
  );
  if (
    saved.id !== id ||
    !saved.is_active ||
    saved.deletion_scheduled_at != null ||
    saved.deletion_requested_at != null
  )
    throw new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
  return saved;
}
