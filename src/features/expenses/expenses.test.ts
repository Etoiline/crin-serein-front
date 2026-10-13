/** Vérifier les centimes exacts, les filtres combinés et l'affectation calendaire des cures. */
import { describe, expect, it } from "vitest";

import type { CareEvent } from "../care/api";
import { expensePriceLabel, expenseYears, parseExpenseYear, summarizeExpenses } from "./expenses";

/** Fournir les champs d'un soin déjà contrôlé par le transport HTTP. */
function care(changes: Partial<CareEvent> = {}): CareEvent {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    horse_id: "00000000-0000-4000-8000-000000000002",
    care_type_id: "00000000-0000-4000-8000-000000000003",
    care_date: "2026-01-01",
    end_date: null,
    professional: null,
    product: null,
    notes: null,
    price: "0.10",
    created_at: "2026-01-01T10:00:00Z",
    updated_at: "2026-01-01T10:00:00Z",
    ...changes,
  };
}

describe("Calcul des dépenses", () => {
  it("additionne les centimes et distingue les prix absents des soins gratuits", () => {
    const summary = summarizeExpenses(
      [care(), care({ price: "0.20" }), care({ price: "0.00" }), care({ price: null })],
      { horseId: "", typeId: "", year: 2026 },
    );
    expect(summary.cents).toBe(30n);
    expect(expensePriceLabel(summary.cents)).toBe("0,30\u00a0€");
    expect(summary.careCount).toBe(4);
    expect(summary.pricedCount).toBe(3);
    expect(summary.missingPriceCount).toBe(1);
    expect(summary.months[0]).toEqual({ index: 0, cents: 30n, pricedCount: 3 });
    expect(summary.months).toHaveLength(12);
    expect(summary.months.slice(1).every((month) => month.cents === 0n)).toBe(true);
  });

  it("croise cheval, type et année et impute une cure au début sans répartir son prix", () => {
    const first = care({ care_date: "2025-12-31", end_date: "2026-02-01", price: "150.25" });
    const events = [
      first,
      care({ care_date: "2025-12-30", horse_id: "autre-cheval", price: "90.00" }),
      care({ care_date: "2025-12-29", care_type_id: "autre-type", price: "80.00" }),
      care({ price: "25.00" }),
    ];
    const summary = summarizeExpenses(events, {
      horseId: first.horse_id,
      typeId: first.care_type_id,
      year: 2025,
    });
    expect(summary.cents).toBe(15025n);
    expect(summary.pricedCount).toBe(1);
    expect(summary.months[11]?.cents).toBe(15025n);
    expect(summary.months[0]?.cents).toBe(0n);
    expect(
      summarizeExpenses(events, { horseId: first.horse_id, typeId: first.care_type_id, year: 2026 })
        .cents,
    ).toBe(2500n);
  });

  it("conserve les années disponibles et formate un total dépassant le prix maximal d'un soin", () => {
    expect(
      expenseYears(
        [care({ care_date: "2024-06-01" }), care({ care_date: "2024-08-01" }), care()],
        2026,
        2025,
      ),
    ).toEqual([2026, 2025, 2024]);
    const summary = summarizeExpenses(
      [care({ price: "99999999.99" }), care({ price: "99999999.99" })],
      { horseId: "", typeId: "", year: 2026 },
    );
    expect(summary.cents).toBe(19999999998n);
    expect(expensePriceLabel(summary.cents)).toBe("199\u202f999\u202f999,98\u00a0€");
  });

  it("refuse les années mal formées sans choisir silencieusement une autre année", () => {
    for (const value of ["", "0", "0000", "2026.5", "2026x", "10000", "-2026", " 2026"])
      expect(parseExpenseYear(value)).toBeNull();
    expect(parseExpenseYear("2026")).toBe(2026);
    expect(parseExpenseYear("0001")).toBe(1);
  });
});
