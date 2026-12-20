/**
 * Valider les contrats chevaux avant leur affichage ou leur entrée dans le cache.
 * Les types TypeScript ne contrôlent pas le JSON distant : chaque réponse est
 * reconstruite avec les champs autorisés. Le responsable vient du cookie côté
 * serveur et n'appartient jamais aux données envoyées par un formulaire.
 *
 * Le total filtré, le total du carnet et les options de sélecteur correspondent à des
 * contrats différents. La version d'une photo permet de construire sa lecture privée ; les
 * octets d'image ne sont pas propagés dans toutes les réponses de liste.
 */
import { ApiError, deleteApiJson, getApiJson, postApiJson, putApiJson } from "../../lib/api/client";
import { filterHorses } from "./search";
import type { HorseSexFilter } from "./search";

/**
 * Décrire les codes renseignés dans une fiche, indépendamment de leur libellé français.
 * L'absence de valeur est représentée par null dans Horse, pas par un quatrième code métier.
 */
export type HorseSex = "mare" | "gelding" | "stallion";

/** Représenter la fiche complète : null efface une information facultative. */
export interface HorseInput {
  name: string;
  birth_date: string | null;
  birth_year: number | null;
  sex: HorseSex | null;
  breed: string | null;
  notes: string | null;
  /** Omettre conserve la photo ; null la retire ; une URL de données la remplace. */
  photo?: string | null;
}

/** Conserver l'identité, les dates et la révision confirmées par l'API. */
export interface Horse extends Omit<HorseInput, "photo"> {
  id: string;
  photo_url: string | null;
  created_at: string;
  updated_at: string;
  revision: string;
}

/** Les sélecteurs n'ont besoin que du nom et de l'identité de tous les chevaux. */
export type HorseOption = Pick<Horse, "id" | "name">;

/** Garder les deux compteurs complets indépendants des seules fiches affichées. */
export interface HorsePage {
  items: Horse[];
  total: number;
  all_total: number;
  offset: number;
  limit: number;
}

/**
 * Aligner les demandes paginées et la validation du nombre maximal de fiches reçues.
 * Les sélecteurs complets utilisent leur propre contrat d'options sans cette limite de page.
 */
export const HORSE_PAGE_SIZE = 25;

/**
 * Associer les codes API aux libellés de saisie et de consultation du carnet.
 * Les fiches sans sexe sont traitées séparément : elles n'ajoutent pas de code à cette table.
 */
export const SEX_LABELS: Record<HorseSex, string> = {
  mare: "Jument",
  gelding: "Hongre",
  stallion: "Entier",
};

/** Borner les textes Unicode sans compter deux fois un caractère hors du plan de base. */
export function textLength(value: string): number {
  return Array.from(value).length;
}

/** Vérifier aussi le calendrier : Date.parse seul normalise parfois une date impossible. */
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Lire une fiche complète avec la révision nécessaire à une future modification. */
export function parseHorse(value: unknown): Horse {
  const unexpected = () => new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
  if (typeof value !== "object" || value === null) throw unexpected();
  const data = value as Record<string, unknown>;
  if (
    typeof data.id !== "string" ||
    !UUID_PATTERN.test(data.id) ||
    typeof data.revision !== "string" ||
    !UUID_PATTERN.test(data.revision) ||
    typeof data.name !== "string" ||
    data.name.trim() === "" ||
    textLength(data.name) > 100 ||
    !(data.birth_date === null || isCalendarDate(data.birth_date)) ||
    !(
      data.birth_year === null ||
      (typeof data.birth_year === "number" &&
        Number.isInteger(data.birth_year) &&
        data.birth_year >= 1 &&
        data.birth_year <= 9999)
    ) ||
    (data.birth_date !== null && data.birth_year !== null) ||
    !(
      data.sex === null ||
      data.sex === "mare" ||
      data.sex === "gelding" ||
      data.sex === "stallion"
    ) ||
    !(data.breed === null || (typeof data.breed === "string" && textLength(data.breed) <= 100)) ||
    !(data.notes === null || (typeof data.notes === "string" && textLength(data.notes) <= 5000)) ||
    !(
      data.photo_url === null ||
      (typeof data.photo_url === "string" &&
        new RegExp(
          `^/horses/${data.id}/photo\\?v=[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$`,
          "i",
        ).test(data.photo_url))
    ) ||
    typeof data.created_at !== "string" ||
    !Number.isFinite(Date.parse(data.created_at)) ||
    typeof data.updated_at !== "string" ||
    !Number.isFinite(Date.parse(data.updated_at))
  )
    throw unexpected();
  return {
    id: data.id,
    name: data.name,
    birth_date: data.birth_date,
    birth_year: data.birth_year,
    sex: data.sex,
    breed: data.breed,
    notes: data.notes,
    photo_url: data.photo_url,
    created_at: data.created_at,
    updated_at: data.updated_at,
    revision: data.revision,
  };
}

/** Relayer l'annulation avant de restituer une liste provenant du compte courant. */
export async function listHorses(
  signal?: AbortSignal,
  search = "",
  sex: HorseSexFilter = "",
  offset = 0,
): Promise<HorsePage> {
  const params = new URLSearchParams({ offset: String(offset), limit: String(HORSE_PAGE_SIZE) });
  if (search) params.set("q", search);
  if (sex) params.set("sex", sex);
  const result = await getApiJson("/horses?" + params.toString(), signal);
  signal?.throwIfAborted();
  const unexpected = () => new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
  if (typeof result !== "object" || result === null) throw unexpected();
  const data = result as Record<string, unknown>;
  if (
    !Array.isArray(data.items) ||
    !Number.isSafeInteger(data.total) ||
    typeof data.total !== "number" ||
    data.total < 0 ||
    typeof data.all_total !== "number" ||
    !Number.isSafeInteger(data.all_total) ||
    data.all_total < data.total ||
    data.offset !== offset ||
    data.limit !== HORSE_PAGE_SIZE ||
    data.items.length > HORSE_PAGE_SIZE ||
    (data.items.length > 0 && offset + data.items.length > data.total)
  )
    throw unexpected();
  const items = data.items.map(parseHorse);
  if (
    new Set(items.map((horse) => horse.id)).size !== items.length ||
    filterHorses(items, search, sex).length !== items.length
  )
    throw unexpected();
  return { items, total: data.total, all_total: data.all_total, offset, limit: HORSE_PAGE_SIZE };
}

/** Charger les choix complets sans télécharger dates, race ou notes des fiches. */
export async function listHorseOptions(signal?: AbortSignal): Promise<HorseOption[]> {
  const result = await getApiJson("/horses/options", signal);
  signal?.throwIfAborted();
  const unexpected = () => new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
  if (!Array.isArray(result)) throw unexpected();
  const options = result.map((value: unknown): HorseOption => {
    if (typeof value !== "object" || value === null) throw unexpected();
    const item = value as Record<string, unknown>;
    if (
      typeof item.id !== "string" ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(item.id) ||
      typeof item.name !== "string" ||
      !item.name.trim() ||
      textLength(item.name) > 100
    )
      throw unexpected();
    return { id: item.id, name: item.name };
  });
  if (new Set(options.map((item) => item.id)).size !== options.length) throw unexpected();
  return options;
}

/** Encoder l'identifiant de l'URL ; l'API vérifie indépendamment sa propriété. */
export async function getHorse(id: string, signal?: AbortSignal): Promise<Horse> {
  const result = await getApiJson(`/horses/${encodeURIComponent(id)}`, signal);
  signal?.throwIfAborted();
  const horse = parseHorse(result);
  if (horse.id !== id)
    throw new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
  return horse;
}

/** Annoncer l'ajout uniquement après réception d'une fiche complète confirmée. */
export async function createHorse(input: HorseInput): Promise<Horse> {
  return parseHorse(await postApiJson("/horses", input));
}

/** Demander le remplacement de la révision qui a servi de base au formulaire. */
export async function updateHorse(id: string, input: HorseInput, revision: string): Promise<Horse> {
  const horse = parseHorse(
    await putApiJson(`/horses/${encodeURIComponent(id)}`, { ...input, revision }),
  );
  if (horse.id !== id)
    throw new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
  return horse;
}

/** Confirmer la fiche vue dans le dialogue et attendre le 204 avant de la retirer. */
export async function deleteHorse(id: string, revision: string): Promise<void> {
  const result = await deleteApiJson(`/horses/${encodeURIComponent(id)}`, revision);
  if (result !== undefined)
    throw new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
}
