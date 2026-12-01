/**
 * Vérifier les années révolues autour de l'anniversaire et la précision de l'affichage.
 * Les dates de référence sont explicites : aucun scénario ne dépend du jour d'exécution
 * ni d'une horloge globale simulée qui pourrait perturber les requêtes des autres tests.
 *
 * Les cas proches de l'anniversaire vérifient l'âge révolu plutôt qu'une simple différence
 * d'années. L'année seule reste une information moins précise et conserve un libellé
 * distinct de celui d'une date de naissance exacte.
 */
import { describe, expect, it } from "vitest";

import { horseAgeLabel } from "./age";

const TODAY = new Date(2026, 9, 10, 12);

describe("Âge des chevaux", () => {
  it.each([
    ["2015-10-11", "10 ans"],
    ["2015-10-10", "11 ans"],
    ["2015-10-09", "11 ans"],
    ["2015-11-01", "10 ans"],
    ["2015-09-30", "11 ans"],
    ["2025-10-10", "1 an"],
    ["2026-04-12", "moins d’un an"],
    ["2026-10-11", null],
  ] as const)("affiche l'âge pour la date exacte %s", (birth_date, label) => {
    expect(horseAgeLabel({ birth_date, birth_year: null }, TODAY)).toBe(label);
  });

  it.each([
    [2015, "environ 11 ans"],
    [2025, "environ 1 an"],
    [2026, "moins d’un an"],
    [2027, null],
    [null, null],
  ] as const)("respecte la précision d'une année seule ou absente : %s", (birth_year, label) => {
    expect(horseAgeLabel({ birth_date: null, birth_year }, TODAY)).toBe(label);
  });

  it("ne compte pas une année révolue lors du passage au 1er janvier", () => {
    expect(
      horseAgeLabel({ birth_date: "2025-12-31", birth_year: null }, new Date(2026, 0, 1, 12)),
    ).toBe("moins d’un an");
  });

  it("atteint l'anniversaire du 29 février au 1er mars d'une année ordinaire", () => {
    const birth = { birth_date: "2016-02-29", birth_year: null };
    expect(horseAgeLabel(birth, new Date(2027, 1, 28, 12))).toBe("10 ans");
    expect(horseAgeLabel(birth, new Date(2027, 2, 1, 12))).toBe("11 ans");
  });
});
