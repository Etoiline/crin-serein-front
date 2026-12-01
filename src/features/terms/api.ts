/**
 * Valider les textes des CGU et les preuves avant de les afficher.
 * Les textes restent du texte brut : aucun balisage administratif n'est exécuté.
 *
 * La validation associe l'horodatage et le numéro de publication, et vérifie l'identité de
 * la version demandée. Les sauvegardes et publications transmettent la révision lue pour
 * laisser le serveur détecter une édition concurrente.
 */
import { ApiError, getApiJson, postApiJson, putApiJson } from "../../lib/api/client";
import { parseSession } from "../auth/api";

/** Décrire une version avec son texte exact et sa révision d'édition. */
export interface TermsDocument {
  id: string;
  version: string;
  content: string;
  change_summary: string;
  requires_acceptance: boolean;
  revision: number;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  publication_number: number | null;
}

/**
 * Transporter les métadonnées d'une version dans une liste sans son texte complet.
 * La révision et les informations de publication restent disponibles pour ouvrir le bon détail.
 */
export type TermsSummary = Omit<TermsDocument, "content">;
/**
 * Sélectionner les seuls champs éditables d'un texte avant sa publication.
 * Les identifiants, horodatages et compteurs de publication restent attribués par le serveur.
 */
export type TermsDraft = Pick<
  TermsDocument,
  "version" | "content" | "change_summary" | "requires_acceptance"
>;

/** Relier l'accord du seul compte courant à une version archivée. */
export interface TermsAcceptance {
  terms_version_id: string;
  version: string;
  accepted_at: string;
  channel: "web";
  context: "registration" | "account";
}

/**
 * Associer la publication courante aux obligations et preuves du compte connecté.
 * current=null signifie qu'aucun texte n'est publié, pas qu'une lecture en erreur doit être ignorée.
 */
export interface TermsStatus {
  current: TermsDocument | null;
  acceptance_required: boolean;
  acceptances: TermsAcceptance[];
}

/**
 * Partager la limite des listes administratives avec la vérification des pages reçues.
 * Le texte complet est chargé par sa route de détail plutôt que répété dans chaque ligne.
 */
export const TERMS_PAGE_SIZE = 25;
/**
 * Distinguer le texte public des preuves privées et des lectures administratives.
 * Les clés privées incluent le compte pour accompagner le nettoyage effectué par AuthProvider.
 */
export const termsKeys = {
  current: ["terms", "current"] as const,
  account: (owner: string) => ["terms", owner, "account"] as const,
  admin: (owner: string) => ["admin", owner, "terms"] as const,
};

/** Produire un refus homogène pour une réponse partielle ou incohérente. */
function unexpected(): never {
  throw new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) unexpected();
  return value as Record<string, unknown>;
}

function uuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

function date(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

/** Reconstruire seulement les métadonnées publiques reconnues. */
function parseSummary(value: unknown): TermsSummary {
  const data = record(value);
  if (
    !uuid(data.id) ||
    typeof data.version !== "string" ||
    !data.version.trim() ||
    typeof data.change_summary !== "string" ||
    typeof data.requires_acceptance !== "boolean" ||
    typeof data.revision !== "number" ||
    !Number.isSafeInteger(data.revision) ||
    data.revision < 1 ||
    !date(data.created_at) ||
    !date(data.updated_at) ||
    !(data.published_at === null || date(data.published_at)) ||
    !(
      data.publication_number === null ||
      (typeof data.publication_number === "number" &&
        Number.isSafeInteger(data.publication_number) &&
        data.publication_number > 0)
    ) ||
    (data.published_at === null) !== (data.publication_number === null)
  )
    unexpected();
  return {
    id: data.id,
    version: data.version,
    change_summary: data.change_summary,
    requires_acceptance: data.requires_acceptance,
    revision: data.revision,
    created_at: data.created_at,
    updated_at: data.updated_at,
    published_at: data.published_at,
    publication_number: data.publication_number,
  };
}

/**
 * Valider un document complet puis reconstruire ses seuls champs publics.
 * Le texte doit être non vide et les métadonnées cohérentes avant affichage ou confirmation d'écriture.
 * @param value JSON distant encore inconnu, sans garantie issue du typage TypeScript.
 */
export function parseTerms(value: unknown): TermsDocument {
  const summary = parseSummary(value);
  const data = record(value);
  if (typeof data.content !== "string" || !data.content.trim()) unexpected();
  return { ...summary, content: data.content };
}

/** Charger une publication publique, sans transformer une panne en absence de CGU. */
export async function getCurrentTerms(signal?: AbortSignal): Promise<TermsDocument | null> {
  const data = await getApiJson("/terms/current", signal);
  signal?.throwIfAborted();
  if (data === null) return null;
  const document = parseTerms(data);
  if (document.published_at === null) unexpected();
  return document;
}

/**
 * Charger une version précise dans le contexte public ou administratif.
 * @param id UUID de la version attendue ; une réponse d'un autre document est refusée.
 * @param admin Choisir la route administrative, seule capable de consulter un brouillon.
 * @param signal Propager l'annulation de la lecture à la navigation ou au démontage.
 */
export async function getTerms(id: string, admin: boolean, signal?: AbortSignal) {
  const document = parseTerms(
    await getApiJson(`${admin ? "/admin" : ""}/terms/${encodeURIComponent(id)}`, signal),
  );
  signal?.throwIfAborted();
  if (document.id !== id || (!admin && document.published_at === null)) unexpected();
  return document;
}

/**
 * Lire une page de métadonnées administratives et vérifier limites, total et unicité.
 * @param offset Position de la première version dans la sélection serveur.
 * @param signal Annuler une lecture dont le contexte n'est plus affiché.
 */
export async function listTerms(offset: number, signal?: AbortSignal) {
  const data = record(
    await getApiJson(`/admin/terms?offset=${offset}&limit=${TERMS_PAGE_SIZE}`, signal),
  );
  signal?.throwIfAborted();
  if (
    !Array.isArray(data.items) ||
    data.offset !== offset ||
    data.limit !== TERMS_PAGE_SIZE ||
    typeof data.total !== "number" ||
    !Number.isSafeInteger(data.total) ||
    data.total < 0 ||
    data.items.length > TERMS_PAGE_SIZE ||
    data.items.length > Math.max(0, data.total - offset)
  )
    unexpected();
  const items = data.items.map(parseSummary);
  if (new Set(items.map((item) => item.id)).size !== items.length) unexpected();
  return { items, total: data.total };
}

/** Charger l'historique seulement dans le cache du compte authentifié. */
export async function getAccountTerms(signal?: AbortSignal): Promise<TermsStatus> {
  const data = record(await getApiJson("/auth/terms", signal));
  signal?.throwIfAborted();
  if (typeof data.acceptance_required !== "boolean" || !Array.isArray(data.acceptances))
    unexpected();
  const current = data.current === null ? null : parseTerms(data.current);
  if (current !== null && current.published_at === null) unexpected();
  const acceptances = data.acceptances.map((value): TermsAcceptance => {
    const item = record(value);
    if (
      !uuid(item.terms_version_id) ||
      typeof item.version !== "string" ||
      !date(item.accepted_at) ||
      item.channel !== "web" ||
      !(item.context === "registration" || item.context === "account")
    )
      unexpected();
    return {
      terms_version_id: item.terms_version_id,
      version: item.version,
      accepted_at: item.accepted_at,
      channel: item.channel,
      context: item.context,
    };
  });
  return { current, acceptance_required: data.acceptance_required, acceptances };
}

/** Un accord n'est effectif pour l'interface qu'après le succès confirmé du serveur. */
export async function acceptTerms(id: string) {
  return parseSession(
    await postApiJson("/auth/terms/accept", { terms_version_id: id, accepted: true }),
  );
}

/**
 * Créer un brouillon ou remplacer celui qui a été chargé, sans publier son texte.
 * @param input Champs éditables validés par le formulaire puis par le serveur.
 * @param previous Version lue ; sa révision permet de détecter une édition concurrente.
 * @returns Le brouillon confirmé, dont l'identité et l'état non publié ont été contrôlés.
 */
export async function saveTerms(input: TermsDraft, previous?: TermsDocument) {
  const data = previous
    ? await putApiJson(`/admin/terms/${encodeURIComponent(previous.id)}`, {
        ...input,
        revision: previous.revision,
      })
    : await postApiJson("/admin/terms", input);
  const saved = parseTerms(data);
  if (saved.published_at !== null || (previous && saved.id !== previous.id)) unexpected();
  return saved;
}

/**
 * Demander la publication de la révision relue puis contrôler le résultat confirmé.
 * La réponse doit conserver l'identité et le texte du brouillon, avec un état publié.
 * @param previous Brouillon présenté à l'administrateur avant sa confirmation.
 */
export async function publishTerms(previous: TermsDocument) {
  const saved = parseTerms(
    await postApiJson(`/admin/terms/${encodeURIComponent(previous.id)}/publish`, {
      revision: previous.revision,
    }),
  );
  if (saved.id !== previous.id || saved.published_at === null || saved.content !== previous.content)
    unexpected();
  return saved;
}
