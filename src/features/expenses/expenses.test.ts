/**
 * Vérifier le contrat agrégé des dépenses et conserver chaque centime des sommes serveur.
 *
 * Les valeurs de grande taille vérifient la conversion et le formatage des centimes.
 * Les scénarios distinguent les prix absents des soins gratuits et refusent les mois,
 * compteurs ou années incohérents ; les calculs SQL sont exercés côté backend.
 */
import { describe, expect, it, vi } from "vitest";

import { ApiError } from "../../lib/api/client";
import { getExpenses } from "./api";
import { expensePriceLabel, expenseYears, parseExpenseYear } from "./expenses";

/** Fournir douze mois complets sans faire intervenir le calcul SQL dans le double HTTP. */
function response() {
  return {
    year: 2026,
    years: [2026, 2024],
    months: Array.from({ length: 12 }, (_, index) => ({
      month: index + 1,
      total: "0.00",
      care_count: 0,
      priced_count: 0,
    })),
  };
}

describe("Agrégats des dépenses", () => {
  it("conserve les centimes et distingue les prix absents des soins gratuits", async () => {
    const data = response();
    data.months[0] = { month: 1, total: "0.30", care_count: 4, priced_count: 3 };
    const fetchMock = vi.fn().mockResolvedValue(Response.json(data));
    vi.stubGlobal("fetch", fetchMock);
    const { summary, years } = await getExpenses("cheval", "type", 2026);
    expect(summary.cents).toBe(30n);
    expect(expensePriceLabel(summary.cents)).toBe("0,30\u00a0€");
    expect(summary.careCount).toBe(4);
    expect(summary.pricedCount).toBe(3);
    expect(summary.missingPriceCount).toBe(1);
    expect(summary.months[0]).toEqual({ index: 0, cents: 30n, pricedCount: 3 });
    expect(summary.months).toHaveLength(12);
    expect(expenseYears(years, 2026, 2025)).toEqual([2026, 2025, 2024]);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/api/care-events/expenses?year=2026&horse_id=cheval&care_type_id=type",
    );
  });

  it("accepte une somme dépassant le plafond de prix d'un soin individuel", async () => {
    const data = response();
    data.months[0] = { month: 1, total: "199999999.98", care_count: 2, priced_count: 2 };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(data)));
    const { summary } = await getExpenses("", "", 2026);
    expect(summary.cents).toBe(19999999998n);
    expect(expensePriceLabel(summary.cents)).toBe("199\u202f999\u202f999,98\u00a0€");
  });

  it.each([
    { total: "0.001" },
    { total: "-1.00" },
    { total: "1.00" },
    { care_count: -1 },
    { care_count: 0.5 },
    { priced_count: 1 },
    { month: 2 },
  ])("refuse un mois incohérent : %o", async (change) => {
    const data = response();
    data.months[0] = { ...data.months[0]!, ...change };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(data)));
    await expect(getExpenses("", "", 2026)).rejects.toThrow(ApiError);
  });

  it.each([{ year: 2025 }, { years: [2026, 2026] }, { years: [10000] }, { months: [] }])(
    "refuse un agrégat incomplet ou associé à une autre année : %o",
    async (change) => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(Response.json({ ...response(), ...change })),
      );
      await expect(getExpenses("", "", 2026)).rejects.toThrow(ApiError);
    },
  );

  it("refuse les années mal formées sans choisir silencieusement une autre année", () => {
    for (const value of ["", "0", "0000", "2026.5", "2026x", "10000", "-2026", " 2026"])
      expect(parseExpenseYear(value)).toBeNull();
    expect(parseExpenseYear("2026")).toBe(2026);
    expect(parseExpenseYear("0001")).toBe(1);
  });
});
