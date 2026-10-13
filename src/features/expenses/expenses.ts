/**
 * Répartir les prix confirmés des soins par mois, sans arrondir les centimes.
 * Les trois filtres se combinent ; un prix absent reste distinct d'un soin gratuit.
 */
import { carePriceLabel } from "../care/api";
import type { CareEvent } from "../care/api";

export const EXPENSE_MONTHS = [
  ["Janvier", "Jan", "J"],
  ["Février", "Fév", "F"],
  ["Mars", "Mar", "M"],
  ["Avril", "Avr", "A"],
  ["Mai", "Mai", "M"],
  ["Juin", "Juin", "J"],
  ["Juillet", "Juil", "J"],
  ["Août", "Août", "A"],
  ["Septembre", "Sep", "S"],
  ["Octobre", "Oct", "O"],
  ["Novembre", "Nov", "N"],
  ["Décembre", "Déc", "D"],
] as const;

export interface ExpenseMonth {
  index: number;
  cents: bigint;
  pricedCount: number;
}

export interface ExpenseSummary {
  months: ExpenseMonth[];
  cents: bigint;
  careCount: number;
  pricedCount: number;
  missingPriceCount: number;
}

/** Accepter une année calendaire dans l'adresse, sans transformer une faute en autre filtre. */
export function parseExpenseYear(value: string): number | null {
  return /^\d{1,4}$/.test(value) && Number(value) > 0 ? Number(value) : null;
}

/** Proposer les années de tous les soins, même lorsqu'un autre filtre est actif. */
export function expenseYears(events: CareEvent[], currentYear: number, selectedYear: number) {
  return [
    ...new Set([
      currentYear,
      selectedYear,
      ...events.map((care) => Number(care.care_date.slice(0, 4))),
    ]),
  ].sort((left, right) => right - left);
}

/** Afficher aussi les totaux dépassant le plafond de prix d'un soin individuel. */
export function expensePriceLabel(cents: bigint): string {
  return carePriceLabel(`${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`);
}

/** Affecter le prix entier au mois du soin, y compris pour une cure sur plusieurs mois. */
export function summarizeExpenses(
  events: CareEvent[],
  { horseId, typeId, year }: { horseId: string; typeId: string; year: number },
): ExpenseSummary {
  const result: ExpenseSummary = {
    months: EXPENSE_MONTHS.map((_, index) => ({ index, cents: 0n, pricedCount: 0 })),
    cents: 0n,
    careCount: 0,
    pricedCount: 0,
    missingPriceCount: 0,
  };
  for (const care of events) {
    if (
      (horseId && care.horse_id !== horseId) ||
      (typeId && care.care_type_id !== typeId) ||
      Number(care.care_date.slice(0, 4)) !== year
    )
      continue;
    result.careCount++;
    if (care.price === null) {
      result.missingPriceCount++;
      continue;
    }
    // Le transport a déjà contrôlé le format décimal à deux chiffres. BigInt
    // permet d'additionner exactement même une longue série de petits montants.
    const cents = BigInt(care.price.replace(".", ""));
    const month = result.months[Number(care.care_date.slice(5, 7)) - 1]!;
    month.cents += cents;
    month.pricedCount++;
    result.cents += cents;
    result.pricedCount++;
  }
  return result;
}

/** Arrondir seulement l'échelle décorative ; les montants affichés restent exacts. */
export function expenseChartCeiling(months: ExpenseMonth[]): bigint {
  const maximum = months.reduce(
    (largest, month) => (month.cents > largest ? month.cents : largest),
    0n,
  );
  if (maximum === 0n) return 10000n;
  const step = 10n ** BigInt(maximum.toString().length - 1);
  const ceiling = ((maximum + step - 1n) / step) * step;
  return ((ceiling + 3n) / 4n) * 4n;
}
