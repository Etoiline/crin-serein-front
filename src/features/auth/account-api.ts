/**
 * Valider les réponses des actions privées avant de confirmer une modification.
 * Les mots de passe et secrets de liens passent seulement dans le corps JSON.
 * Les vues sont reconstruites avec les champs attendus ; aucune donnée interne
 * supplémentaire du serveur n'est propagée dans le contexte ou les caches.
 *
 * Le résultat du changement d'adresse est une union discriminée : une preuve partielle
 * conserve une demande, une preuve finale fournit une session. Cette distinction permet
 * aux pages d'éviter une annonce de réussite prématurée.
 */
import { ApiError, getApiJson, postApiJson } from "../../lib/api/client";
import { parseSession } from "./api";
import type { AuthSession } from "./api";

/**
 * Décrire une demande dont l'adresse courante n'a pas encore été remplacée.
 * Les deux confirmations sont indépendantes ; aucun secret de preuve n'est exposé ici.
 */
export interface PendingEmailChange {
  new_email: string;
  expires_at: string;
  old_email_confirmed: boolean;
  new_email_confirmed: boolean;
}

/**
 * Distinguer une preuve partielle de la modification finale de l'adresse.
 * Le discriminant completed détermine si la page conserve pending ou publie la session renouvelée.
 */
export type EmailChangeConfirmation =
  | { completed: false; pending: PendingEmailChange; session: null }
  | { completed: true; pending: null; session: AuthSession };

/** Refuser un contrat partiel sans afficher son contenu brut. */
function unexpected(): ApiError {
  return new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
}

/** Contrôler les propriétés avant leur lecture : les types TS ne valident pas le JSON reçu. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Sélectionner l'avancement de la demande sans aucune valeur de preuve. */
function parsePending(value: unknown): PendingEmailChange {
  if (
    !isRecord(value) ||
    typeof value.new_email !== "string" ||
    typeof value.expires_at !== "string" ||
    !Number.isFinite(Date.parse(value.expires_at)) ||
    typeof value.old_email_confirmed !== "boolean" ||
    typeof value.new_email_confirmed !== "boolean"
  )
    throw unexpected();
  return {
    new_email: value.new_email,
    expires_at: value.expires_at,
    old_email_confirmed: value.old_email_confirmed,
    new_email_confirmed: value.new_email_confirmed,
  };
}

/** Accepter la nouvelle session seulement après la modification confirmée côté serveur. */
export async function changePassword(
  currentPassword: string,
  password: string,
): Promise<AuthSession> {
  return parseSession(
    await postApiJson("/auth/password/change", { current_password: currentPassword, password }),
  );
}

/** Distinguer une absence normale de demande d'une panne de lecture privée. */
export async function getEmailChange(signal?: AbortSignal): Promise<PendingEmailChange | null> {
  const result = await getApiJson("/auth/email-change", signal);
  if (!isRecord(result) || !("pending" in result)) throw unexpected();
  return result.pending === null ? null : parsePending(result.pending);
}

/** Vérifier l'acceptation générique sans promettre la livraison effective des emails. */
export async function requestEmailChange(email: string, currentPassword: string): Promise<void> {
  const result = await postApiJson("/auth/email-change/request", {
    email,
    current_password: currentPassword,
  });
  if (!isRecord(result) || typeof result.message !== "string") throw unexpected();
}

/** Attendre le refus définitif des anciennes preuves avant de retirer la demande affichée. */
export async function cancelEmailChange(): Promise<void> {
  const result = await postApiJson("/auth/email-change/cancel", {});
  if (!isRecord(result) || typeof result.message !== "string") throw unexpected();
}

/**
 * Consommer une preuve sur clic explicite et contrôler les deux états possibles.
 * Une première preuve ne peut annoncer une nouvelle identité. Après les deux,
 * la session validée permet de publier l'adresse effective et de vider les caches.
 */
export async function confirmEmailChange(token: string): Promise<EmailChangeConfirmation> {
  const result = await postApiJson("/auth/email-change/confirm", { token });
  if (!isRecord(result)) throw unexpected();
  if (result.completed === true && result.pending === null) {
    return { completed: true, pending: null, session: parseSession(result.session) };
  }
  if (result.completed === false && result.session === null) {
    return { completed: false, pending: parsePending(result.pending), session: null };
  }
  throw unexpected();
}
