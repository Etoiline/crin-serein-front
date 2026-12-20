/**
 * Contrôler les rappels reçus et les créer avec le transport privé et le CSRF communs.
 * Une échéance et une fréquence restent distinctes des soins effectivement réalisés.
 *
 * Les contrats distinguent une règle générale, une occurrence héritée et une règle propre
 * au cheval. Les aperçus portent aussi un état de dépassement calendaire ; une date nulle
 * peut signifier l'attente du premier soin et doit être interprétée avec cet état.
 */
import { ApiError, deleteApiJson, getApiJson, postApiJson, putApiJson } from "../../lib/api/client";
import { isCalendarDate } from "../horses/api";

/**
 * Relier les unités stables du contrat API à leurs formes françaises au pluriel.
 * frequencyUnitLabel traite séparément le singulier pour les durées d'une unité.
 */
export const FREQUENCY_UNITS = {
  days: "jours",
  weeks: "semaines",
  months: "mois",
  years: "ans",
} as const;
/**
 * Limiter les durées aux unités calendaires prises en charge par le serveur.
 * Un mois ou une année ne doit pas être ramené à un nombre fixe de jours.
 */
export type FrequencyUnit = keyof typeof FREQUENCY_UNITS;
/**
 * Identifier le choix de portée commune dans les formulaires et filtres.
 * Cette sentinelle d'interface n'est pas un UUID de cheval transmis comme identifiant métier.
 */
export const ALL_HORSES = "all";

/** Accorder les unités affichées avec la durée choisie. */
export function frequencyUnitLabel(unit: FrequencyUnit, count: number): string {
  const singular = { days: "jour", weeks: "semaine", months: "mois", years: "an" };
  return count === 1 ? singular[unit] : FREQUENCY_UNITS[unit];
}

/**
 * Décrire l'intention complète d'un rappel ponctuel ou automatique.
 * Une règle automatique fournit nombre et unité avec une date dérivée ; un rappel ponctuel porte une date choisie.
 * La validation d'exécution contrôle ces combinaisons au-delà de leur typage nullable.
 */
export interface ReminderInput {
  care_type_id: string;
  automatic: boolean;
  due_date: string | null;
  frequency_interval: number | null;
  frequency_unit: FrequencyUnit | null;
}

/**
 * Décrire une échéance effective après application des règles générales et spécifiques.
 * source détermine la portée à éditer ; last_care_date et calculation_error distinguent attente et dépassement.
 * Une occurrence héritée garde un lien vers sa règle générale plutôt qu'une ligne de réglage dupliquée.
 */
export interface CareReminder extends ReminderInput {
  id: string;
  horse_id: string;
  created_at: string;
  updated_at: string;
  revision: string;
  last_care_date: string | null;
  calculation_error: "date_out_of_range" | null;
  source: "general" | "specific" | "punctual";
  general_reminder_id: string | null;
}

/**
 * Fixer la limite commune aux listes globales, aux journées et aux rappels sans date.
 * Le calendrier emploie son propre contrat d'aperçus avec des compteurs complets.
 */
export const REMINDERS_PAGE_SIZE = 25;

/** Compter toute la sélection indépendamment de la page chargée. */
export interface ReminderPage {
  items: CareReminder[];
  total: number;
  offset: number;
  limit: number;
}

/** Un mois transporte au plus deux aperçus par jour, avec les vrais compteurs. */
export interface ReminderCalendarData {
  month: string;
  days: { day: string; total: number; items: CareReminder[] }[];
  undated_total: number;
}

/**
 * Porter une fréquence commune au compte pour un type de soin.
 * Le réglage s'hérite sur les chevaux actuels et futurs, sous réserve d'une exception spécifique.
 */
export interface GeneralReminder {
  id: string;
  care_type_id: string;
  frequency_interval: number;
  frequency_unit: FrequencyUnit;
  created_at: string;
  updated_at: string;
  revision: string;
}

/** Lier une modification au réglage et à la révision affichés à l'ouverture. */
export type ReminderReference = Pick<CareReminder, "id" | "revision">;

/**
 * Présenter un calcul sans le confondre avec un rappel déjà enregistré.
 * Sans dernier soin, aucune date n'est inventée ; calculation_error signale séparément une borne dépassée.
 */
export interface ReminderSchedule {
  last_care_date: string | null;
  due_date: string | null;
  calculation_error: "date_out_of_range" | null;
}

/**
 * Rattacher un aperçu au cheval et à la portée de la règle retenue.
 * Cette vue permet de présenter l'effet d'un réglage général sans fabriquer de nouveaux soins.
 */
export interface HorseReminderSchedule extends ReminderSchedule {
  horse_id: string;
  horse_name: string;
  source: "general" | "specific";
}

const isUuid = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const unexpected = () => new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
const validDate = (value: unknown): value is string =>
  isCalendarDate(value) && value >= "0001-01-01";

/** Refuser une date sans soin de départ ou confondant attente et dépassement calendaire. */
export function parseSchedule(value: unknown): ReminderSchedule {
  if (typeof value !== "object" || value === null) throw unexpected();
  const data = value as Record<string, unknown>;
  if (
    !(data.last_care_date === null || validDate(data.last_care_date)) ||
    !(data.due_date === null || validDate(data.due_date)) ||
    !(data.calculation_error === null || data.calculation_error === "date_out_of_range") ||
    (data.last_care_date === null && (data.due_date !== null || data.calculation_error !== null)) ||
    (data.last_care_date !== null &&
      data.calculation_error === null &&
      (data.due_date === null || data.due_date <= data.last_care_date)) ||
    (data.calculation_error !== null && (data.due_date !== null || data.last_care_date === null))
  )
    throw unexpected();
  return {
    last_care_date: data.last_care_date as string | null,
    due_date: data.due_date as string | null,
    calculation_error: data.calculation_error as ReminderSchedule["calculation_error"],
  };
}

/** Refuser une réponse partielle, un autre cheval ou une fréquence incomplète. */
export function parseReminder(value: unknown, horseId?: string): CareReminder {
  if (typeof value !== "object" || value === null) throw unexpected();
  const data = value as Record<string, unknown>;
  if (
    !isUuid(data.id) ||
    !isUuid(data.revision) ||
    !isUuid(data.horse_id) ||
    !isUuid(data.care_type_id) ||
    (horseId !== undefined && data.horse_id !== horseId) ||
    typeof data.automatic !== "boolean" ||
    !["general", "specific", "punctual"].includes(String(data.source)) ||
    !(data.general_reminder_id === null || isUuid(data.general_reminder_id)) ||
    (data.source === "general" && (!data.automatic || !isUuid(data.general_reminder_id))) ||
    (data.automatic === true && data.source === "punctual") ||
    (data.automatic === false &&
      (data.source !== "punctual" || data.general_reminder_id !== null)) ||
    !(
      (data.frequency_interval === null && data.frequency_unit === null) ||
      (typeof data.frequency_interval === "number" &&
        Number.isInteger(data.frequency_interval) &&
        data.frequency_interval >= 1 &&
        data.frequency_interval <= 999 &&
        typeof data.frequency_unit === "string" &&
        Object.hasOwn(FREQUENCY_UNITS, data.frequency_unit))
    ) ||
    typeof data.created_at !== "string" ||
    !Number.isFinite(Date.parse(data.created_at)) ||
    typeof data.updated_at !== "string" ||
    !Number.isFinite(Date.parse(data.updated_at)) ||
    Date.parse(data.updated_at) < Date.parse(data.created_at)
  )
    throw unexpected();
  if (data.automatic) {
    parseSchedule(data);
    if (data.frequency_interval === null || data.frequency_unit === null) throw unexpected();
  } else if (
    !validDate(data.due_date) ||
    data.last_care_date !== null ||
    data.calculation_error !== null
  )
    throw unexpected();
  return {
    id: data.id,
    horse_id: data.horse_id,
    care_type_id: data.care_type_id,
    automatic: data.automatic,
    due_date: data.due_date as string | null,
    last_care_date: data.last_care_date as string | null,
    calculation_error: data.calculation_error as CareReminder["calculation_error"],
    frequency_interval: data.frequency_interval as number | null,
    frequency_unit: data.frequency_unit as FrequencyUnit | null,
    created_at: data.created_at,
    updated_at: data.updated_at,
    revision: data.revision,
    source: data.source as CareReminder["source"],
    general_reminder_id: data.general_reminder_id as string | null,
  };
}

/** Garder les microsecondes lorsque deux échéances ont été ajoutées le même jour. */
function creationInstant(value: string): bigint {
  const fraction = (value.match(/\.(\d+)/)?.[1] ?? "").padEnd(6, "0");
  return BigInt(Date.parse(value)) * 1000n + BigInt(fraction.slice(3, 6));
}

/** Afficher les dates les plus proches d'abord et garder l'ordre confirmé à égalité. */
export function orderReminders(records: CareReminder[]): CareReminder[] {
  return [...records].sort((left, right) => {
    if (left.due_date !== right.due_date) {
      if (left.due_date === null) return 1;
      if (right.due_date === null) return -1;
      return left.due_date < right.due_date ? -1 : 1;
    }
    const first = creationInstant(left.created_at),
      second = creationInstant(right.created_at);
    if (first !== second) return first < second ? -1 : 1;
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });
}

/** Lire une page après les filtres SQL de cheval, type et date effective. */
export async function listReminders(
  horseId: string,
  typeId: string,
  signal?: AbortSignal,
  offset = 0,
  dueDate = "",
  undated = false,
): Promise<ReminderPage> {
  const params = new URLSearchParams({
    offset: String(offset),
    limit: String(REMINDERS_PAGE_SIZE),
  });
  if (horseId) params.set("horse_id", horseId);
  if (typeId) params.set("care_type_id", typeId);
  if (dueDate) params.set("due_date", dueDate);
  if (undated) params.set("undated", "true");
  const result = await getApiJson(
    "/care-reminders" + (params.size ? "?" + params.toString() : ""),
    signal,
  );
  signal?.throwIfAborted();
  if (typeof result !== "object" || result === null) throw unexpected();
  const data = result as Record<string, unknown>;
  if (
    !Array.isArray(data.items) ||
    typeof data.total !== "number" ||
    !Number.isSafeInteger(data.total) ||
    data.total < 0 ||
    data.offset !== offset ||
    data.limit !== REMINDERS_PAGE_SIZE ||
    data.items.length > REMINDERS_PAGE_SIZE ||
    (data.items.length > 0 && offset + data.items.length > data.total)
  )
    throw unexpected();
  const reminders = data.items.map((value) => parseReminder(value, horseId || undefined));
  if (
    new Set(reminders.map((item) => item.id)).size !== reminders.length ||
    reminders.some(
      (item) =>
        (typeId && item.care_type_id !== typeId) ||
        (dueDate && item.due_date !== dueDate) ||
        (undated && item.due_date !== null),
    )
  )
    throw unexpected();
  // Conserver l'ordre global choisi par le serveur, y compris entre deux pages.
  return { items: reminders, total: data.total, offset, limit: REMINDERS_PAGE_SIZE };
}

/** Contrôler les compteurs et les aperçus du mois sans charger ses listes complètes. */
export async function getReminderCalendar(
  horseId: string,
  typeId: string,
  month: string,
  signal?: AbortSignal,
): Promise<ReminderCalendarData> {
  const params = new URLSearchParams({ month });
  if (horseId) params.set("horse_id", horseId);
  if (typeId) params.set("care_type_id", typeId);
  const result = await getApiJson("/care-reminders/calendar?" + params.toString(), signal);
  signal?.throwIfAborted();
  if (typeof result !== "object" || result === null) throw unexpected();
  const data = result as Record<string, unknown>;
  if (
    data.month !== month ||
    !Array.isArray(data.days) ||
    data.days.length > 31 ||
    typeof data.undated_total !== "number" ||
    !Number.isSafeInteger(data.undated_total) ||
    data.undated_total < 0
  )
    throw unexpected();
  const identities = new Set<string>();
  const days = data.days.map((value: unknown) => {
    if (typeof value !== "object" || value === null) throw unexpected();
    const day = value as Record<string, unknown>;
    if (
      !validDate(day.day) ||
      !day.day.startsWith(month + "-") ||
      typeof day.total !== "number" ||
      !Number.isSafeInteger(day.total) ||
      day.total < 1 ||
      !Array.isArray(day.items) ||
      day.items.length !== Math.min(2, day.total)
    )
      throw unexpected();
    const items = day.items.map((item) => parseReminder(item, horseId || undefined));
    for (const item of items) {
      if (
        identities.has(item.id) ||
        item.due_date !== day.day ||
        (typeId && item.care_type_id !== typeId)
      )
        throw unexpected();
      identities.add(item.id);
    }
    return { day: day.day, total: day.total, items };
  });
  if (
    new Set(days.map((day) => day.day)).size !== days.length ||
    !Number.isSafeInteger(days.reduce((total, day) => total + day.total, 0))
  )
    throw unexpected();
  return { month, days, undated_total: data.undated_total };
}

/** Confirmer seulement une échéance complète correspondant au formulaire envoyé. */
export async function saveReminder(
  horseId: string,
  reference: ReminderReference | undefined,
  input: ReminderInput,
): Promise<CareReminder> {
  const path = `/horses/${encodeURIComponent(horseId)}/care-reminders`;
  const saved = parseReminder(
    reference
      ? await putApiJson(`${path}/${encodeURIComponent(reference.id)}`, {
          ...input,
          revision: reference.revision,
        })
      : await postApiJson(path, input),
    horseId,
  );
  if (
    saved.care_type_id !== input.care_type_id ||
    saved.automatic !== input.automatic ||
    (!input.automatic && saved.due_date !== input.due_date) ||
    (reference !== undefined && saved.id !== reference.id) ||
    saved.frequency_interval !== input.frequency_interval ||
    saved.frequency_unit !== input.frequency_unit
  )
    throw unexpected();
  return saved;
}

/** Relire le réglage individuel exact, même si sa prochaine date a changé de page. */
export async function getReminder(horseId: string, reminderId: string): Promise<CareReminder> {
  const path = `/horses/${encodeURIComponent(horseId)}/care-reminders/${encodeURIComponent(reminderId)}`;
  const reminder = parseReminder(await getApiJson(path), horseId);
  if (reminder.id !== reminderId || reminder.source === "general") throw unexpected();
  return reminder;
}

/** Prévisualiser le calendrier du serveur avec un cache propre à tous les paramètres. */
export async function previewReminder(
  horseId: string,
  typeId: string,
  interval: number,
  unit: FrequencyUnit,
  signal?: AbortSignal,
): Promise<ReminderSchedule> {
  const params = new URLSearchParams({
    care_type_id: typeId,
    frequency_interval: String(interval),
    frequency_unit: unit,
  });
  const value = await getApiJson(
    `/horses/${encodeURIComponent(horseId)}/care-reminders/preview?${params.toString()}`,
    signal,
  );
  signal?.throwIfAborted();
  return parseSchedule(value);
}

/** Contrôler tous les aperçus du compte avant d'afficher une date par cheval. */
export function parseAllSchedules(value: unknown): HorseReminderSchedule[] {
  if (!Array.isArray(value)) throw unexpected();
  const schedules = value.map((item) => {
    if (
      typeof item !== "object" ||
      item === null ||
      !isUuid(item.horse_id) ||
      typeof item.horse_name !== "string" ||
      !item.horse_name.trim() ||
      item.horse_name.length > 100 ||
      !["general", "specific"].includes(item.source)
    )
      throw unexpected();
    return {
      ...parseSchedule(item),
      horse_id: item.horse_id as string,
      horse_name: item.horse_name as string,
      source: item.source as HorseReminderSchedule["source"],
    };
  });
  if (new Set(schedules.map((item) => item.horse_id)).size !== schedules.length) throw unexpected();
  return schedules;
}

/** Prévisualiser les chevaux actuels, chacun à partir de son dernier soin correspondant. */
export async function previewAllReminders(
  typeId: string,
  interval: number,
  unit: FrequencyUnit,
  signal?: AbortSignal,
): Promise<HorseReminderSchedule[]> {
  const params = new URLSearchParams({
    care_type_id: typeId,
    frequency_interval: String(interval),
    frequency_unit: unit,
  });
  const value = await getApiJson(`/care-reminders/preview?${params.toString()}`, signal);
  signal?.throwIfAborted();
  return parseAllSchedules(value);
}

/** Créer une règle commune ou modifier une règle identifiée, sans remplacer lors d'un ajout. */
export async function saveAllReminders(
  input: ReminderInput,
  expectedHorseIds: string[],
  reference: ReminderReference | undefined,
  reloadHorseIds: () => Promise<string[]>,
): Promise<CareReminder[]> {
  if (!input.automatic || input.frequency_interval === null || input.frequency_unit === null)
    throw unexpected();
  const payload = {
    care_type_id: input.care_type_id,
    frequency_interval: input.frequency_interval,
    frequency_unit: input.frequency_unit,
  };
  const value = reference
    ? await putApiJson(`/care-reminders/general/${encodeURIComponent(reference.id)}`, {
        ...payload,
        revision: reference.revision,
      })
    : await postApiJson("/care-reminders/automatic", payload);
  if (typeof value !== "object" || value === null) throw unexpected();
  const result = value as Record<string, unknown>;
  const rule = parseGeneralReminder(result.rule);
  if (
    (reference !== undefined && rule.id !== reference.id) ||
    rule.care_type_id !== input.care_type_id ||
    rule.frequency_interval !== input.frequency_interval ||
    rule.frequency_unit !== input.frequency_unit
  )
    throw unexpected();
  if (!Array.isArray(result.reminders) || result.reminders.length === 0) throw unexpected();
  const reminders = result.reminders.map((item) => parseReminder(item));
  const covered = new Set(reminders.map((item) => item.horse_id));
  if (
    new Set(reminders.map((item) => item.id)).size !== reminders.length ||
    covered.size !== reminders.length ||
    reminders.some(
      (item) =>
        !item.automatic ||
        item.care_type_id !== input.care_type_id ||
        item.general_reminder_id !== rule.id ||
        (item.source === "general" &&
          (item.frequency_interval !== input.frequency_interval ||
            item.frequency_unit !== input.frequency_unit)),
    )
  )
    throw unexpected();
  // Entre l'ouverture et la création, un autre onglet peut avoir supprimé un
  // cheval. Vérifier ce cas par une seule lecture du carnet, sans rejouer le POST.
  // Un lot qui omet un cheval encore présent reste une réponse incomplète.
  if (expectedHorseIds.some((id) => !covered.has(id))) {
    const current = await reloadHorseIds();
    if (!current.length || current.some((id) => !covered.has(id))) throw unexpected();
  }
  return orderReminders(reminders);
}

/** Contrôler le réglage commun même lorsqu'aucun cheval ne l'utilise actuellement. */
export function parseGeneralReminder(value: unknown): GeneralReminder {
  if (typeof value !== "object" || value === null) throw unexpected();
  const data = value as Record<string, unknown>;
  if (
    !isUuid(data.id) ||
    !isUuid(data.revision) ||
    !isUuid(data.care_type_id) ||
    typeof data.frequency_interval !== "number" ||
    !Number.isInteger(data.frequency_interval) ||
    data.frequency_interval < 1 ||
    data.frequency_interval > 999 ||
    typeof data.frequency_unit !== "string" ||
    !Object.hasOwn(FREQUENCY_UNITS, data.frequency_unit) ||
    typeof data.created_at !== "string" ||
    !Number.isFinite(Date.parse(data.created_at)) ||
    typeof data.updated_at !== "string" ||
    !Number.isFinite(Date.parse(data.updated_at)) ||
    Date.parse(data.updated_at) < Date.parse(data.created_at)
  )
    throw unexpected();
  return {
    id: data.id,
    care_type_id: data.care_type_id,
    frequency_interval: data.frequency_interval,
    frequency_unit: data.frequency_unit as FrequencyUnit,
    created_at: data.created_at,
    updated_at: data.updated_at,
    revision: data.revision,
  };
}

/** Lire seulement les réglages généraux du compte identifié. */
export async function listGeneralReminders(signal?: AbortSignal): Promise<GeneralReminder[]> {
  const value = await getApiJson("/care-reminders/general", signal);
  signal?.throwIfAborted();
  if (!Array.isArray(value)) throw unexpected();
  const rules = value.map(parseGeneralReminder);
  if (
    new Set(rules.map((rule) => rule.id)).size !== rules.length ||
    new Set(rules.map((rule) => rule.care_type_id)).size !== rules.length
  )
    throw unexpected();
  return rules;
}

/** Désactiver la révision du réglage affiché, même si son échéance a été recalculée. */
export async function deleteReminder(horseId: string, reference: ReminderReference): Promise<void> {
  const id = encodeURIComponent(reference.id);
  const path =
    horseId === ALL_HORSES
      ? `/care-reminders/general/${id}`
      : `/horses/${encodeURIComponent(horseId)}/care-reminders/${id}`;
  const result = await deleteApiJson(path, reference.revision);
  if (result !== undefined) throw unexpected();
}

/** Rendre une fréquence naturelle et distinguer l'absence de répétition. */
export function reminderFrequencyLabel(reminder: CareReminder): string {
  const { frequency_interval: count, frequency_unit: unit } = reminder;
  if (count === null || unit === null) return "Ponctuel";
  if (reminder.automatic) {
    return `${count} ${frequencyUnitLabel(unit, count)} après le dernier soin`;
  }
  if (count === 1)
    return {
      days: "Chaque jour",
      weeks: "Chaque semaine",
      months: "Chaque mois",
      years: "Chaque année",
    }[unit];
  return `${unit === "weeks" ? "Toutes les" : "Tous les"} ${count} ${FREQUENCY_UNITS[unit]}`;
}

/** Comparer les dates calendaires sans décalage du fuseau, comme les contrats serveur. */
export function reminderDateStatus(date: string, today = new Date().toISOString().slice(0, 10)) {
  return date < today
    ? { code: "late", label: "En retard" }
    : date === today
      ? { code: "today", label: "Aujourd’hui" }
      : { code: "upcoming", label: "À venir" };
}
