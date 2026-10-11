/**
 * Valider les contrats chevaux avant leur affichage ou leur entrée dans le cache.
 * Les types TypeScript ne contrôlent pas le JSON distant : chaque réponse est
 * reconstruite avec les champs autorisés. Le responsable vient du cookie côté
 * serveur et n'appartient jamais aux données envoyées par un formulaire.
 */
import { ApiError, deleteApiJson, getApiJson, postApiJson, putApiJson } from "../../lib/api/client";

export type HorseSex = "mare" | "gelding" | "stallion";

/** Représenter la fiche complète : null efface une information facultative. */
export interface HorseInput {
  name: string;
  birth_date: string | null;
  birth_year: number | null;
  sex: HorseSex | null;
  breed: string | null;
  notes: string | null;
}

/** Identifier les homonymes par UUID et conserver les dates confirmées par l'API. */
export interface Horse extends HorseInput {
  id: string;
  created_at: string;
  updated_at: string;
}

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

/** Ne pas considérer une réponse partielle comme une sauvegarde confirmée. */
export function parseHorse(value: unknown): Horse {
  const unexpected = () => new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
  if (typeof value !== "object" || value === null) throw unexpected();
  const data = value as Record<string, unknown>;
  if (
    typeof data.id !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.id) ||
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
    created_at: data.created_at,
    updated_at: data.updated_at,
  };
}

/** Relayer l'annulation avant de restituer une liste provenant du compte courant. */
export async function listHorses(signal?: AbortSignal): Promise<Horse[]> {
  const result = await getApiJson("/horses", signal);
  signal?.throwIfAborted();
  if (!Array.isArray(result))
    throw new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
  return result.map(parseHorse);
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

/** Vérifier que la réponse de remplacement correspond au cheval demandé. */
export async function updateHorse(id: string, input: HorseInput): Promise<Horse> {
  const horse = parseHorse(await putApiJson(`/horses/${encodeURIComponent(id)}`, input));
  if (horse.id !== id)
    throw new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
  return horse;
}

/** Attendre le 204 sans corps avant d'annoncer la suppression de la fiche. */
export async function deleteHorse(id: string): Promise<void> {
  const result = await deleteApiJson(`/horses/${encodeURIComponent(id)}`);
  if (result !== undefined)
    throw new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
}
