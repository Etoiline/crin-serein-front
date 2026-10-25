/**
 * Présenter les agrégats mensuels avec des libellés français et des centimes exacts.
 * L'API calcule les sommes ; le navigateur ne convertit en nombre que leur échelle visuelle.
 */
import { carePriceLabel } from "../care/api";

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
export function expenseYears(years: number[], currentYear: number, selectedYear: number) {
  return [...new Set([currentYear, selectedYear, ...years])].sort((left, right) => right - left);
}

/** Afficher aussi les totaux dépassant le plafond de prix d'un soin individuel. */
export function expensePriceLabel(cents: bigint): string {
  return carePriceLabel(`${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`);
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
