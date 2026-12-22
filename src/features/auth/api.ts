/**
 * Adapter les contrats HTTP d'authentification aux composants React.
 * Chaque identité reçue est validée à l'exécution puis reconstruite avec les seuls
 * champs publics. Les formulaires gardent les secrets le temps de la demande ;
 * cette couche ne les met ni dans le cache de lecture ni dans localStorage.
 *
 * Les dates et le rôle sont vérifiés avant de publier une identité dans AuthProvider. Une
 * erreur de transport ne doit pas être confondue avec l'absence normale de session, car
 * ces états conduisent à des écrans et possibilités de reprise différents.
 */
import { ApiError, getApiJson, postApiJson } from "../../lib/api/client";

/**
 * Décrire le niveau administratif reconnu par les contrats de session.
 * Ce rôle ne remplace pas le contrôle serveur du responsable de chaque cheval.
 */
export type UserRole = "admin" | "user";

/**
 * Porter l'identité publique d'un compte vérifié pour les composants connectés.
 * L'UUID reste stable si l'adresse change ; les secrets et états internes ne font pas partie de cette vue.
 */
export interface User {
  id: string;
  email: string;
  display_name: string | null;
  role: UserRole;
  email_verified_at: string;
  created_at: string;
}

/**
 * Associer l'identité confirmée aux informations nécessaires aux écritures privées.
 * Le jeton CSRF accompagne le cookie HttpOnly sans le remplacer. Les échéances sont informatives :
 * leur validité et le besoin d'accord aux CGU restent contrôlés par le serveur.
 */
export interface AuthSession {
  user: User;
  csrf_token: string;
  expires_at: string;
  idle_expires_at: string;
  terms_acceptance_required: boolean;
}

/**
 * Décrire la demande initiale d'inscription avant confirmation de la boîte email.
 * Le mot de passe est choisi dans le parcours du lien reçu, et non dans cette première demande.
 */
export interface Registration {
  email: string;
  // Le secret est choisi seulement depuis le lien reçu : la demande initiale ne
  // transmet aucune valeur qui serait remplacée lors de la vérification de l'email.
  display_name: string | null;
}

/** Garder la validation indépendante de TypeScript, qui ne contrôle pas un serveur distant. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

// Cet état public est commun à l'inscription et au renvoi du lien. Aucune
// adresse ni information sur un compte n'entre dans la clé ou la réponse.
export const REGISTRATION_STATUS_KEY = ["auth", "registration-status"] as const;
export type RegistrationStatus = "open" | "terms_unavailable" | "email_unavailable";

/** Une réponse incomplète ou inconnue ne doit jamais ouvrir le formulaire. */
export async function getRegistrationStatus(signal: AbortSignal): Promise<RegistrationStatus> {
  const data = await getApiJson("/auth/registration-status", signal);
  if (
    isRecord(data) &&
    (data.status === "open" ||
      data.status === "terms_unavailable" ||
      data.status === "email_unavailable")
  ) {
    return data.status;
  }
  throw new ApiError("Impossible de vérifier la disponibilité des inscriptions.");
}

/** Accepter uniquement une chaîne interprétable comme date avant de créer la vue de session. */
function isDate(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

/**
 * Refuser une identité partielle ou une réponse dont la structure a changé.
 * Le contrat unknown impose les contrôles avant tout accès aux propriétés. L'objet
 * retourné est reconstruit pour ne pas propager d'éventuels champs supplémentaires
 * du serveur dans le contexte React. Ce contrôle n'accorde aucun droit métier.
 */
export function parseSession(value: unknown): AuthSession {
  if (
    !isRecord(value) ||
    !isRecord(value.user) ||
    typeof value.user.id !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.user.id) ||
    typeof value.user.email !== "string" ||
    !(value.user.display_name === null || typeof value.user.display_name === "string") ||
    !(value.user.role === "admin" || value.user.role === "user") ||
    !isDate(value.user.email_verified_at) ||
    !isDate(value.user.created_at) ||
    typeof value.csrf_token !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/.test(value.csrf_token) ||
    !isDate(value.expires_at) ||
    !isDate(value.idle_expires_at) ||
    typeof value.terms_acceptance_required !== "boolean"
  ) {
    throw new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
  }
  return {
    user: {
      id: value.user.id,
      email: value.user.email,
      display_name: value.user.display_name,
      role: value.user.role,
      email_verified_at: value.user.email_verified_at,
      created_at: value.user.created_at,
    },
    csrf_token: value.csrf_token,
    expires_at: value.expires_at,
    idle_expires_at: value.idle_expires_at,
    terms_acceptance_required: value.terms_acceptance_required,
  };
}

/**
 * Restaurer l'identité depuis /me, sans supposer qu'un cookie existe ou reste valable.
 * Le seul refus 401 / unauthenticated devient null, état normal pour un visiteur.
 * Une panne ou un contrat inattendu reste une erreur pour afficher « Réessayer »
 * au lieu de présenter à tort l'utilisateur comme déconnecté.
 */
export async function getSession(signal?: AbortSignal): Promise<AuthSession | null> {
  try {
    return parseSession(await getApiJson("/auth/me", signal, false));
  } catch (error: unknown) {
    if (error instanceof ApiError && error.status === 401 && error.code === "unauthenticated") {
      return null;
    }
    throw error;
  }
}

/** Envoyer le choix de durée et valider la session avant de l'accepter dans le contexte. */
export async function logIn(
  email: string,
  password: string,
  rememberMe: boolean,
): Promise<AuthSession> {
  return parseSession(
    await postApiJson("/auth/login", { email, password, remember_me: rememberMe }),
  );
}

/** Attendre la révocation confirmée par le serveur avant de retirer l'identité locale. */
export async function logOut(): Promise<void> {
  await postApiJson("/auth/logout", {});
}

/**
 * Partager inscription, renvoi et récupération avec leur confirmation générique.
 * Le serveur confirme seulement l'acceptation, sans révéler si l'adresse existe.
 * L'interface utilise son texte fixe ; elle ne reproduit pas un message arbitraire
 * et ne prétend pas que le fournisseur a effectivement livré l'email.
 */
export async function requestEmail(
  path: string,
  body: Registration | { email: string },
): Promise<void> {
  const result = await postApiJson(path, body);
  if (!isRecord(result) || typeof result.message !== "string") {
    throw new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
  }
}

/**
 * Consommer un lien uniquement sur soumission explicite avec le mot de passe choisi.
 * Le secret passe dans le corps JSON et reste distinct d'une session de connexion.
 * La réussite confirme le parcours ; elle ne connecte pas automatiquement le compte.
 */
export async function setPassword(
  path: string,
  token: string,
  password: string,
  termsVersionId?: string,
): Promise<void> {
  const result = await postApiJson(path, {
    token,
    password,
    ...(termsVersionId ? { terms_version_id: termsVersionId, accepted: true } : {}),
  });
  if (!isRecord(result) || typeof result.message !== "string") {
    throw new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
  }
}
