/**
 * Centraliser le transport HTTP, les cookies et les refus publics de l'API.
 * Le navigateur utilise /api sur sa propre origine ; Vite ou le proxy de production
 * relaie ensuite les demandes vers FastAPI. Les résultats restent unknown jusqu'à
 * validation par chaque fonctionnalité, car TypeScript ne vérifie pas le JSON reçu.
 * Aucun mot de passe ou secret de session n'est conservé dans un stockage navigateur.
 *
 * Les lectures propagent l'annulation et les écritures préparent la protection CSRF
 * commune. Les événements de session expirée et d'accord CGU requis informent les
 * fournisseurs sans confondre ces refus avec une panne réseau ou une saturation
 * temporaire.
 */
const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL?.trim() || "/api").replace(/\/+$/, "");
/**
 * Borner une tentative réseau pour laisser l'interface proposer une reprise.
 * Ce délai client ne vaut ni durée de session ni garantie d'annulation d'une écriture déjà reçue par l'API.
 */
export const REQUEST_TIMEOUT_MS = 10_000;
// Le ZIP dispose de 20 s de préparation et de 60 s d'envoi côté API par défaut.
// Garder une marge sans prolonger les lectures et écritures JSON ordinaires.
export const EXPORT_REQUEST_TIMEOUT_MS = 90_000;

/** Résoudre aussi les images privées avec le même relais et la même origine que le JSON. */
export function apiResourceUrl(path: string): string {
  const url = `${apiBaseUrl}${path}`;
  if (new URL(url, window.location.href).origin !== window.location.origin) {
    throw new ApiError("La connexion au service Crin Serein est mal configurée.");
  }
  return url;
}

/**
 * Porter un message contrôlé et les seules métadonnées utiles à l'interface.
 * Le statut distingue un refus d'une panne ; le code choisit un parcours adapté
 * et retryAfter donne une attente indicative. Le corps brut du serveur est exclu.
 */
export class ApiError extends Error {
  readonly status: number | undefined;
  readonly code: string | undefined;
  readonly retryAfter: number | undefined;
  readonly fields: readonly string[];

  constructor(
    message: string,
    status?: number,
    code?: string,
    retryAfter?: number,
    fields: readonly string[] = [],
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
    this.fields = fields;
  }
}

/**
 * Traduire les codes connus avec des textes appartenant à l'application.
 * Un serveur, proxy ou middleware peut retourner du HTML ou une erreur interne :
 * son message brut n'est jamais affiché. Object.hasOwn exclut aussi les propriétés
 * héritées, qui ne font pas partie de ce contrat de messages publics.
 */
const publicMessages: Record<string, string> = {
  request_processing_busy: "Le service est occupé. Patientez un instant puis réessayez.",
  request_body_timeout:
    "L’envoi de la demande a pris trop de temps. Vérifiez votre connexion puis réessayez.",
  account_busy: "Une opération est en cours sur votre compte. Patientez un instant puis réessayez.",
  password_processing_busy:
    "La vérification des mots de passe est occupée. Patientez un instant puis réessayez.",
  request_too_large:
    "La demande est trop volumineuse. Réduisez la taille des fichiers puis réessayez.",
  photo_processing_busy:
    "Le traitement des photos est occupé. Patientez un instant puis réessayez.",
  demo_restricted:
    "Cette action est indisponible dans la démonstration. Utilisez le carnet fictif.",
  demo_unavailable: "La démonstration est momentanément indisponible. Réessayez plus tard.",
  demo_horse_limit:
    "La limite de chevaux du carnet partagé est atteinte. Supprimez une fiche ou réessayez après la remise à zéro quotidienne.",
  demo_care_limit:
    "La limite de soins du carnet partagé est atteinte. Supprimez un soin ou réessayez après la remise à zéro quotidienne.",
  demo_reminder_limit:
    "La limite de rappels du carnet partagé est atteinte. Supprimez un rappel ou réessayez après la remise à zéro quotidienne.",
  demo_photo_limit:
    "Le stockage des photos de la démonstration est plein. Retirez une photo ou réessayez après la remise à zéro quotidienne.",
  demo_write_limited: "Trop de modifications dans la démonstration. Patientez avant de réessayer.",
  invalid_credentials: "Adresse email ou mot de passe incorrect.",
  unauthenticated: "Votre session a expiré. Connectez-vous à nouveau.",
  admin_required: "Cet espace est réservé aux administrateurs.",
  user_not_found: "Cet utilisateur est introuvable.",
  last_admin_required: "Conservez au moins un administrateur actif et vérifié.",
  deletion_pending: "Annulez d’abord la suppression programmée de ce compte.",
  deletion_not_pending: "Ce compte n’a plus de suppression programmée. Rechargez la liste.",
  deletion_confirmation_required: "Confirmez la suppression de votre compte.",
  deletion_unavailable: "La suppression est momentanément indisponible. Réessayez plus tard.",
  terms_unavailable: "Les CGU ne sont pas encore disponibles. Réessayez après leur publication.",
  terms_acceptance_required: "Acceptez les nouvelles CGU pour continuer.",
  terms_changed: "Les CGU ont changé. Consultez la nouvelle version puis acceptez-la.",
  terms_not_found: "Cette version des CGU est introuvable.",
  terms_published: "Une version publiée ne peut plus être modifiée. Créez une nouvelle version.",
  terms_version_exists: "Ce numéro de version des CGU existe déjà.",
  terms_draft_changed:
    "Ce brouillon a été modifié dans un autre onglet. Rechargez-le avant de continuer.",
  csrf_failed: "La demande a expiré. Réessayez ; si nécessaire, actualisez la page.",
  invalid_token: "Ce lien est invalide ou a expiré. Demandez un nouveau lien.",
  rate_limited: "Trop de tentatives. Patientez avant de réessayer.",
  weak_password: "Choisissez un mot de passe moins courant, sans votre adresse email.",
  current_password_incorrect: "Le mot de passe actuel est incorrect.",
  data_export_busy: "Un export est déjà en cours. Patientez un instant puis réessayez.",
  data_export_timed_out: "La préparation de l’export a pris trop de temps. Réessayez plus tard.",
  data_export_too_large:
    "Le volume dépasse la limite de cet export. Contactez le support pour obtenir vos données.",
  password_unchanged: "Choisissez un mot de passe différent du précédent.",
  email_unchanged: "Choisissez une adresse différente de l’adresse actuelle.",
  email_change_unavailable: "Le changement ne peut pas être appliqué. Demandez de nouveaux liens.",
  // Les étapes demandent des champs différents : le formulaire initial ne possède
  // pas de mot de passe. Le détail des règles reste associé aux champs affichés.
  validation_error: "Vérifiez les informations saisies dans le formulaire.",
  email_unavailable: "Le service email est momentanément indisponible. Réessayez plus tard.",
  horse_not_found: "Ce cheval est introuvable ou vous n’avez pas accès à sa fiche.",
  // La révision protège aussi les soins et rappels ajoutés après l'ouverture de la fiche.
  horse_revision_conflict: "Les données du cheval ont changé depuis l’ouverture du formulaire.",
  care_not_found: "Ce soin est introuvable ou vous n’avez pas accès à son historique.",
  care_revision_conflict: "Ce soin a été modifié ailleurs depuis l’ouverture du formulaire.",
  reminder_not_found: "Ce rappel est introuvable ou vous n’avez pas accès à ses informations.",
  reminder_revision_conflict: "Ce rappel a été modifié ailleurs depuis l’ouverture du formulaire.",
  reminder_already_configured:
    "Un rappel automatique existe déjà pour ce cheval et ce type de soin. Ouvrez-le dans la liste des rappels pour le modifier.",
  general_reminder_already_configured:
    "Un rappel automatique général existe déjà pour ce type de soin. Pour le modifier, ouvrez « Réglages généraux » dans la page Rappels.",
};

// Le transport signale une session refusée sans importer React ni son contexte.
// AuthProvider écoute cet événement pour retirer l'identité et les caches privés.
/**
 * Signaler au fournisseur qu'un refus confirme la perte de la session courante.
 * Une saturation temporaire ou une panne réseau ne doit pas déclencher cette transition d'identité.
 */
export const SESSION_EXPIRED_EVENT = "crin:session-expired";
// Une obligation contractuelle garde l'identité ; elle déclenche une relecture et une purge métier.
/**
 * Demander une relecture de l'obligation d'accord sans simuler une déconnexion.
 * Le serveur reste responsable du contrôle contractuel sur chaque route métier concernée.
 */
export const TERMS_REQUIRED_EVENT = "crin:terms-required";

/**
 * Exécuter une demande bornée et retourner uniquement un JSON encore non validé.
 * Le signal externe annule une lecture devenue inutile ; un contrôleur distinct
 * ajoute le délai maximal sans modifier le signal de TanStack Query. notifyExpired
 * permet à /me de traiter son absence de session sans déclencher une seconde purge.
 * Une erreur n'entraîne aucun nouvel essai automatique dans cette couche.
 */
export async function requestApiJson(
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
  signal?: AbortSignal,
  headers?: Record<string, string>,
  notifyExpired = true,
  responseType: "json" | "blob" = "json",
): Promise<unknown> {
  // Relayer l'annulation de TanStack Query et borner l'attente, y compris si le réseau se bloque.
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener("abort", cancel, { once: true });
  if (signal?.aborted) cancel();
  const timeout = setTimeout(
    cancel,
    responseType === "blob" ? EXPORT_REQUEST_TIMEOUT_MS : REQUEST_TIMEOUT_MS,
  );

  try {
    // Vérifier l'URL finale avant fetch empêche une configuration VITE_API_BASE_URL
    // externe d'envoyer un formulaire de connexion vers un autre hôte. Le même
    // domaine doit servir le web et son relais /api, y compris en production.
    const response = await fetch(apiResourceUrl(path), {
      method,
      headers: {
        Accept: "application/json",
        ...(method !== "GET" ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      // Le navigateur joint le cookie HttpOnly sans en révéler la valeur à React.
      // no-store évite de réutiliser une identité depuis le cache HTTP après logout.
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) {
      // Seules les enveloppes des fonctionnalités connues sont interprétées. Un corps illisible
      // conserve un refus générique ; aucune trace, saisie ou page HTML n'est rendue.
      const data: unknown =
        path.startsWith("/auth/") ||
        path === "/horses" ||
        path.startsWith("/horses?") ||
        path === "/care-types" ||
        path.startsWith("/care-events") ||
        path.startsWith("/admin/") ||
        path.startsWith("/terms/") ||
        path.startsWith("/care-reminders") ||
        path.startsWith("/horses/") ||
        response.status === 401
          ? await response.json().catch(() => undefined)
          : undefined;
      const error =
        typeof data === "object" && data !== null && "error" in data ? data.error : undefined;
      // Le proxy peut refuser la taille ou la durée d'envoi avant l'API, en texte.
      const apiCode =
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        typeof error.code === "string"
          ? error.code
          : undefined;
      const code =
        response.status === 413
          ? path === "/auth/data-export" && apiCode === "data_export_too_large"
            ? apiCode
            : "request_too_large"
          : response.status === 408
            ? "request_body_timeout"
            : apiCode;
      // Un mauvais mot de passe ne ferme pas une session déjà ouverte : seul le
      // code unauthenticated d'un accès privé indique que son cookie est refusé.
      if (response.status === 401 && code === "unauthenticated" && notifyExpired) {
        window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
      }
      if (response.status === 403 && code === "terms_acceptance_required" && !signal?.aborted) {
        window.dispatchEvent(new Event(TERMS_REQUIRED_EVENT));
      }
      const retryAfter = Number(response.headers.get("Retry-After"));
      // Les champs servent à guider la correction, jamais à reprendre une valeur
      // du serveur. Une liste inconnue ou un autre code d'erreur est ignoré.
      const fields =
        code === "validation_error" &&
        typeof error === "object" &&
        error !== null &&
        "fields" in error &&
        Array.isArray(error.fields)
          ? error.fields.filter(
              (field): field is string =>
                typeof field === "string" &&
                (path.startsWith("/care-reminders") || path.includes("/care-reminders")
                  ? [
                      "horse_id",
                      "care_type_id",
                      "automatic",
                      "due_date",
                      "frequency_interval",
                      "frequency_unit",
                    ]
                  : (path.startsWith("/horses/") && path.includes("/care-events")) ||
                      path.startsWith("/care-events")
                    ? [
                        "horse_id",
                        "care_type_id",
                        "care_date",
                        "end_date",
                        "professional",
                        "product",
                        "notes",
                        "price",
                      ]
                    : ["name", "birth_date", "birth_year", "sex", "breed", "notes", "photo"]
                ).includes(field),
            )
          : [];
      throw new ApiError(
        (code && Object.hasOwn(publicMessages, code) && publicMessages[code]) ||
          "Le service Crin Serein est indisponible.",
        response.status,
        code,
        Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined,
        fields,
      );
    }
    // La déconnexion retourne 204 sans corps ; tenter response.json créerait une
    // fausse erreur alors que le serveur vient de confirmer la fermeture.
    if (response.status === 204) return undefined;
    // Les exports utilisent le même traitement des refus et les mêmes protections
    // de session, mais leur corps ZIP ne doit pas être interprété comme du JSON.
    if (responseType === "blob") {
      if (response.headers.get("Content-Type")?.split(";", 1)[0] !== "application/zip")
        throw new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
      return await response.blob();
    }
    return (await response.json()) as unknown;
  } catch (error: unknown) {
    if (error instanceof ApiError) throw error;
    // Une annulation demandée par Query reste une annulation pour son cache.
    // Un délai dépassé ou une panne réseau reçoit un message public homogène.
    if (signal?.aborted) throw error;
    throw new ApiError("La connexion au service Crin Serein a échoué.");
  } finally {
    // Libérer ces ressources après succès, refus ou annulation évite qu'un ancien
    // délai et son écouteur interviennent après la fin de la requête.
    clearTimeout(timeout);
    signal?.removeEventListener("abort", cancel);
  }
}

/** Conserver le contrat de lecture du socle et permettre à /me de traiter son propre 401. */
export function getApiJson(
  path: string,
  signal?: AbortSignal,
  notifyExpired = true,
): Promise<unknown> {
  return requestApiJson("GET", path, undefined, signal, undefined, notifyExpired);
}

/**
 * /auth/csrf crée si besoin un contexte anonyme et renvoie son jeton synchronisé.
 * Le relire à chaque écriture tient compte d'une rotation de session entre onglets.
 * Cette lecture ne doit jamais changer la révision confirmée par le responsable.
 */
async function csrfHeaders(): Promise<Record<string, string>> {
  const csrf = await getApiJson("/auth/csrf");
  if (
    typeof csrf !== "object" ||
    csrf === null ||
    !("csrf_token" in csrf) ||
    typeof csrf.csrf_token !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/.test(csrf.csrf_token)
  ) {
    throw new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
  }
  return { "X-CSRF-Token": csrf.csrf_token };
}

/** Ne jamais rejouer une écriture dont l'effet est inconnu après une panne réseau. */
async function writeApiJson(
  method: "POST" | "PUT",
  path: string,
  body: unknown,
  responseType: "json" | "blob" = "json",
): Promise<unknown> {
  return requestApiJson(method, path, body, undefined, await csrfHeaders(), true, responseType);
}

/** Télécharger une archive avec les mêmes contrôles CSRF, sans rejouer une demande en échec. */
export async function postApiBlob(path: string, body: unknown): Promise<Blob> {
  const result = await writeApiJson("POST", path, body, "blob");
  // Le corps vient de Response.blob ; le contrôle structurel fonctionne aussi
  // entre les contextes navigateur et les implémentations HTTP des tests.
  if (
    typeof result !== "object" ||
    result === null ||
    !("size" in result) ||
    typeof result.size !== "number" ||
    !("arrayBuffer" in result)
  )
    throw new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
  return result as Blob;
}

/** Conserver les POST existants avec leur préparation CSRF et sans reprise automatique. */
export function postApiJson(path: string, body: unknown): Promise<unknown> {
  return writeApiJson("POST", path, body);
}

/** Remplacer une fiche complète avec les mêmes protections que les POST existants. */
export function putApiJson(path: string, body: unknown): Promise<unknown> {
  return writeApiJson("PUT", path, body);
}

/**
 * Conserver un DELETE sans corps et transmettre la révision affichée à l'ouverture.
 * L'argument obligatoire évite une suppression inconditionnelle. Le serveur compare
 * cette valeur dans le DELETE SQL, même si la session a changé entre-temps.
 */
export async function deleteApiJson(path: string, revision: string): Promise<unknown> {
  return requestApiJson("DELETE", path, undefined, undefined, {
    ...(await csrfHeaders()),
    "X-Revision": revision,
  });
}
