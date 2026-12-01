/**
 * Lire les douze agrégats SQL sans télécharger les pages de soins.
 * Les sommes décimales deviennent des centimes BigInt, sans plafond individuel.
 *
 * Les chaînes décimales sont validées avant conversion en unités entières de centime. Les
 * compteurs de soins tarifés et sans prix accompagnent les sommes pour ne pas laisser
 * croire qu'un montant partiel représente nécessairement tout le coût du suivi.
 */
import { ApiError, getApiJson } from "../../lib/api/client";
import type { ExpenseSummary } from "./expenses";

/** Refuser un agrégat partiel ou incohérent avant d'afficher un montant. */
export async function getExpenses(
  horseId: string,
  typeId: string,
  year: number,
  signal?: AbortSignal,
): Promise<{ years: number[]; summary: ExpenseSummary }> {
  const params = new URLSearchParams({ year: String(year) });
  if (horseId) params.set("horse_id", horseId);
  if (typeId) params.set("care_type_id", typeId);
  const result = await getApiJson("/care-events/expenses?" + params.toString(), signal);
  signal?.throwIfAborted();
  const unexpected = () => new ApiError("Le service Crin Serein a renvoyé une réponse inattendue.");
  if (typeof result !== "object" || result === null) throw unexpected();
  const data = result as Record<string, unknown>;
  const isYear = (value: unknown): value is number =>
    typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 9999;
  if (
    data.year !== year ||
    !Array.isArray(data.years) ||
    !data.years.every(isYear) ||
    new Set(data.years).size !== data.years.length ||
    !Array.isArray(data.months) ||
    data.months.length !== 12
  )
    throw unexpected();
  const summary: ExpenseSummary = {
    months: [],
    cents: 0n,
    careCount: 0,
    pricedCount: 0,
    missingPriceCount: 0,
  };
  for (const [index, value] of data.months.entries()) {
    if (typeof value !== "object" || value === null) throw unexpected();
    const month = value as Record<string, unknown>;
    if (
      month.month !== index + 1 ||
      typeof month.total !== "string" ||
      !/^(?:0|[1-9]\d*)\.\d{2}$/.test(month.total) ||
      typeof month.care_count !== "number" ||
      !Number.isSafeInteger(month.care_count) ||
      month.care_count < 0 ||
      typeof month.priced_count !== "number" ||
      !Number.isSafeInteger(month.priced_count) ||
      month.priced_count < 0 ||
      month.priced_count > month.care_count
    )
      throw unexpected();
    const cents = BigInt(month.total.replace(".", ""));
    if (month.priced_count === 0 && cents !== 0n) throw unexpected();
    summary.months.push({ index, cents, pricedCount: month.priced_count });
    summary.cents += cents;
    summary.careCount += month.care_count;
    summary.pricedCount += month.priced_count;
  }
  summary.missingPriceCount = summary.careCount - summary.pricedCount;
  if (!Number.isSafeInteger(summary.careCount) || !Number.isSafeInteger(summary.pricedCount))
    throw unexpected();
  return { years: data.years, summary };
}
