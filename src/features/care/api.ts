/**
 * Valider les réponses de soins et réutiliser le transport privé avec cookie et CSRF.
 * Les prix restent des chaînes décimales ; une réponse partielle ou associée à
 * un autre cheval ne peut pas entrer dans l'historique ni confirmer une écriture.
 *
 * La validation rapproche les identifiants, dates et montants du contexte demandé. Les
 * valeurs facultatives restent explicites : un prix absent ne devient pas zéro euro et une
 * date de fin ne doit pas être inventée pour les soins qui n'en ont pas.
 */
import { ApiError, deleteApiJson, getApiJson, postApiJson, putApiJson } from "../../lib/api/client";
import { isCalendarDate, textLength } from "../horses/api";

/** Décrire le catalogue reçu du serveur, sans dupliquer ses UUID dans le web. */
export interface CareType {
  id: string;
  code: string;
  label: string;
}

/** Remplacer les sept champs ; null efface une information facultative. */
export interface CareInput {
  care_type_id: string;
  care_date: string;
  end_date: string | null;
  professional: string | null;
  product: string | null;
  notes: string | null;
  price: string | null;
}

/** Conserver l'identité, les horodatages et la révision confirmés par le backend. */
export interface CareEvent extends CareInput {
  id: string;
  horse_id: string;
  created_at: string;
  updated_at: string;
  revision: string;
}

/** Garder le total filtré indépendant des seuls soins de la page chargée. */
export interface CarePage {
  items: CareEvent[];
  total: number;
  offset: number;
  limit: number;
}

/**
 * Partager la taille des pages entre les paramètres HTTP et le contrôle de réponse.
 * Les totaux et agrégats portent sur la sélection complète, pas sur ces seules lignes.
 */
export const CARE_PAGE_SIZE = 25;

const isUuid = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const unexpected = () => new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");

/** Borner les libellés et notes sans accepter une information facultative manquante. */
function isOptionalText(value: unknown, maximum: number): value is string | null {
  return value === null || (typeof value === "string" && textLength(value) <= maximum);
}

/** Contrôler les références et les libellés du catalogue commun. */
export function parseCareType(value: unknown): CareType {
  if (typeof value !== "object" || value === null) throw unexpected();
  const data = value as Record<string, unknown>;
  if (
    !isUuid(data.id) ||
    typeof data.code !== "string" ||
    !data.code.trim() ||
    textLength(data.code) > 32 ||
    typeof data.label !== "string" ||
    !data.label.trim() ||
    textLength(data.label) > 100
  )
    throw unexpected();
  return { id: data.id, code: data.code, label: data.label };
}

/** Refuser un soin incohérent et reconstruire seulement ses champs publics. */
export function parseCareEvent(value: unknown, horseId?: string): CareEvent {
  if (typeof value !== "object" || value === null) throw unexpected();
  const data = value as Record<string, unknown>;
  if (
    !isUuid(data.id) ||
    !isUuid(data.revision) ||
    !isUuid(data.horse_id) ||
    (horseId !== undefined && data.horse_id !== horseId) ||
    !isUuid(data.care_type_id) ||
    !isCalendarDate(data.care_date) ||
    !(
      data.end_date === null ||
      (isCalendarDate(data.end_date) && data.end_date >= data.care_date)
    ) ||
    !isOptionalText(data.professional, 100) ||
    !isOptionalText(data.product, 100) ||
    !isOptionalText(data.notes, 5000) ||
    !(
      data.price === null ||
      (typeof data.price === "string" && /^(?:0|[1-9]\d{0,7})\.\d{2}$/.test(data.price))
    ) ||
    typeof data.created_at !== "string" ||
    !Number.isFinite(Date.parse(data.created_at)) ||
    typeof data.updated_at !== "string" ||
    !Number.isFinite(Date.parse(data.updated_at)) ||
    Date.parse(data.updated_at) < Date.parse(data.created_at)
  )
    throw unexpected();
  return {
    id: data.id,
    horse_id: data.horse_id,
    care_type_id: data.care_type_id,
    care_date: data.care_date,
    end_date: data.end_date,
    professional: data.professional,
    product: data.product,
    notes: data.notes,
    price: data.price,
    created_at: data.created_at,
    updated_at: data.updated_at,
    revision: data.revision,
  };
}

/** Afficher une date calendaire sans décalage du jour selon le fuseau du navigateur. */
export function careDateLabel(value: string): string {
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "UTC" }).format(
    new Date(`${value}T00:00:00Z`),
  );
}

/** Grouper les euros tout en gardant les centimes exacts, y compris pour 0 €. */
export function carePriceLabel(value: string): string {
  const [euros = "0", cents = "00"] = value.split(".");
  return `${new Intl.NumberFormat("fr-FR").format(BigInt(euros))},${cents}\u00a0€`;
}

/** Garder les microsecondes du serveur lorsque deux ajouts partagent la même milliseconde. */
function creationInstant(value: string): bigint {
  const fraction = (value.match(/\.(\d+)/)?.[1] ?? "").padEnd(6, "0");
  return BigInt(Date.parse(value)) * 1000n + BigInt(fraction.slice(3, 6));
}

/** Reproduire l'ordre de l'API après une confirmation, avant sa relecture complète. */
export function orderCareEvents(events: CareEvent[]): CareEvent[] {
  return [...events].sort((left, right) => {
    if (left.care_date !== right.care_date) return left.care_date > right.care_date ? -1 : 1;
    const leftInstant = creationInstant(left.created_at);
    const rightInstant = creationInstant(right.created_at);
    if (leftInstant !== rightInstant) return leftInstant > rightInstant ? -1 : 1;
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });
}

/** Consulter le catalogue authentifié en relayant les lectures annulées. */
export async function listCareTypes(signal?: AbortSignal): Promise<CareType[]> {
  const result = await getApiJson("/care-types", signal);
  signal?.throwIfAborted();
  if (!Array.isArray(result)) throw unexpected();
  const types = result.map(parseCareType);
  if (new Set(types.map((type) => type.id)).size !== types.length) throw unexpected();
  return types;
}

const collectionPath = (horseId: string) => `/horses/${encodeURIComponent(horseId)}/care-events`;

/** Lire un soin précis et contrôler ses deux identifiants avant d'afficher sa fiche. */
export async function getCareEvent(
  horseId: string,
  careId: string,
  signal?: AbortSignal,
): Promise<CareEvent> {
  const result = await getApiJson(
    `${collectionPath(horseId)}/${encodeURIComponent(careId)}`,
    signal,
  );
  signal?.throwIfAborted();
  const care = parseCareEvent(result, horseId);
  if (care.id !== careId) throw unexpected();
  return care;
}

/** Lire les soins autorisés avec le type et la recherche textuelle facultatifs. */
export async function listCareEvents(
  horseId: string,
  typeId: string,
  signal?: AbortSignal,
  search = "",
  offset = 0,
  year?: number,
  month?: number,
): Promise<CarePage> {
  const params = new URLSearchParams({ offset: String(offset), limit: String(CARE_PAGE_SIZE) });
  if (typeId) params.set("care_type_id", typeId);
  if (search) params.set("q", search);
  if (year !== undefined) params.set("year", String(year));
  if (month !== undefined) params.set("month", String(month));
  const path = (horseId ? collectionPath(horseId) : "/care-events") + "?" + params.toString();
  const result = await getApiJson(path, signal);
  signal?.throwIfAborted();
  if (typeof result !== "object" || result === null) throw unexpected();
  const data = result as Record<string, unknown>;
  if (
    !Array.isArray(data.items) ||
    typeof data.total !== "number" ||
    !Number.isSafeInteger(data.total) ||
    data.total < 0 ||
    data.offset !== offset ||
    data.limit !== CARE_PAGE_SIZE ||
    data.items.length > CARE_PAGE_SIZE ||
    (data.items.length > 0 && offset + data.items.length > data.total)
  )
    throw unexpected();
  const events = data.items.map((value) => parseCareEvent(value, horseId || undefined));
  if (
    events.some((care) => typeId && care.care_type_id !== typeId) ||
    events.some(
      (care) =>
        (year !== undefined && Number(care.care_date.slice(0, 4)) !== year) ||
        (month !== undefined && Number(care.care_date.slice(5, 7)) !== month),
    ) ||
    new Set(events.map((care) => care.id)).size !== events.length
  )
    throw unexpected();
  return { items: orderCareEvents(events), total: data.total, offset, limit: CARE_PAGE_SIZE };
}

/** Accepter seulement le soin complet renvoyé après création par le serveur. */
export async function createCareEvent(horseId: string, input: CareInput): Promise<CareEvent> {
  return parseCareEvent(await postApiJson(collectionPath(horseId), input), horseId);
}

/** Remplacer la révision lue par le formulaire et vérifier l'identifiant confirmé. */
export async function updateCareEvent(
  horseId: string,
  careId: string,
  input: CareInput,
  revision: string,
): Promise<CareEvent> {
  const care = parseCareEvent(
    await putApiJson(`${collectionPath(horseId)}/${encodeURIComponent(careId)}`, {
      ...input,
      revision,
    }),
    horseId,
  );
  if (care.id !== careId) throw unexpected();
  return care;
}

/** Associer le soin à sa révision confirmée avant de le retirer de l'historique. */
export async function deleteCareEvent(
  horseId: string,
  careId: string,
  revision: string,
): Promise<void> {
  const path = `${collectionPath(horseId)}/${encodeURIComponent(careId)}`;
  if ((await deleteApiJson(path, revision)) !== undefined) throw unexpected();
}
