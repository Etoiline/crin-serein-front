/**
 * Valider les modalités d'export et de suppression du compte courant.
 * Les mots de passe restent dans le corps des POST ; ni compte cible ni date
 * d'effacement ne sont choisis par le navigateur.
 *
 * La vérification du type de réponse précède tout téléchargement ou message de fermeture.
 * Les contrats JSON de compteur et d'échéance restent distincts de l'archive binaire, même
 * si tous utilisent le même transport authentifié.
 */
import { ApiError, getApiJson, postApiBlob, postApiJson } from "../../lib/api/client";

/** Décrire le récapitulatif privé affiché avant la fermeture de l'accès. */
export interface AccountDataSummary {
  horses: number;
  care_events: number;
  reminders: number;
  general_reminders: number;
  deletion_delay_days: 7;
  reminder_hours_before: 24;
  support_email: string;
}

/** Porter l'échéance confirmée sans conserver l'identité du compte fermé. */
export interface DeletionReceipt {
  requested_at: string;
  scheduled_at: string;
  support_email: string;
}

/** Rejeter un contrat partiel ou un contact inutilisable avant son affichage. */
function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null)
    throw new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
  return value as Record<string, unknown>;
}

/** Limiter le contact aux adresses sans espace, caractère de contrôle ni paramètre de lien. */
function contact(value: unknown): string {
  if (typeof value !== "string" || !/^[^@\s?&#]+@[^@\s?&#]+\.[^@\s?&#]+$/u.test(value))
    throw new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
  return value;
}

/** Charger les quantités sans accéder aux fonctions métier soumises aux nouvelles CGU. */
export async function getAccountData(signal?: AbortSignal): Promise<AccountDataSummary> {
  const data = record(await getApiJson("/auth/account-data", signal));
  const count = (name: string) => {
    const value = data[name];
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
      throw new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
    return value;
  };
  if (data.deletion_delay_days !== 7 || data.reminder_hours_before !== 24)
    throw new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
  return {
    horses: count("horses"),
    care_events: count("care_events"),
    reminders: count("reminders"),
    general_reminders: count("general_reminders"),
    deletion_delay_days: 7,
    reminder_hours_before: 24,
    support_email: contact(data.support_email),
  };
}

/** Recevoir le ZIP en mémoire, sans URL serveur publique ni stockage persistant du carnet. */
export function exportAccountData(currentPassword: string): Promise<Blob> {
  return postApiBlob("/auth/data-export", { current_password: currentPassword });
}

/** Contrôler les dates de la réponse avant d'annoncer la programmation et fermer l'interface. */
export async function requestAccountDeletion(currentPassword: string): Promise<DeletionReceipt> {
  const data = record(
    await postApiJson("/auth/account-deletion", {
      current_password: currentPassword,
      confirmed: true,
    }),
  );
  if (
    typeof data.requested_at !== "string" ||
    typeof data.scheduled_at !== "string" ||
    !Number.isFinite(Date.parse(data.requested_at)) ||
    Date.parse(data.scheduled_at) - Date.parse(data.requested_at) !== 7 * 24 * 60 * 60 * 1000
  )
    throw new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
  return {
    requested_at: data.requested_at,
    scheduled_at: data.scheduled_at,
    support_email: contact(data.support_email),
  };
}
