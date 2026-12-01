/**
 * Vérifier le calendrier civil, les années bissextiles et les bornes de navigation.
 *
 * Les mois et jours sont fournis explicitement pour tester les limites sans dépendre de la
 * date réelle. Les semaines commencent le lundi et les cases extérieures au mois restent
 * vides, y compris près des bornes d'année autorisées.
 */
import { describe, expect, it } from "vitest";
import {
  adjacentCalendarMonth,
  calendarDayLabel,
  calendarMonthLabel,
  calendarToday,
  calendarWeeks,
  isCalendarMonth,
} from "./calendar";

describe("Calendrier des rappels", () => {
  it("aligne le premier jour sur le lundi sans déplacer les dates du mois", () => {
    const weeks = calendarWeeks("2026-10");
    expect(weeks[0]).toEqual([
      null,
      null,
      null,
      "2026-10-01",
      "2026-10-02",
      "2026-10-03",
      "2026-10-04",
    ]);
    expect(weeks.at(-1)).toEqual([
      "2026-10-26",
      "2026-10-27",
      "2026-10-28",
      "2026-10-29",
      "2026-10-30",
      "2026-10-31",
      null,
    ]);
    expect(weeks.flat().filter(Boolean)).toHaveLength(31);
  });
  it.each([
    ["2024-02", 29],
    ["2025-02", 28],
    ["2100-02", 28],
    ["2000-02", 29],
    ["0004-02", 29],
  ] as const)("respecte le calendrier grégorien pour %s", (month, days) => {
    const dates = calendarWeeks(month).flat().filter(Boolean);
    expect(dates).toHaveLength(days);
    expect(dates[0]).toBe(`${month}-01`);
    expect(dates.at(-1)).toBe(`${month}-${days}`);
  });
  it("passe d'une année à l'autre et bloque les années hors contrat", () => {
    expect(adjacentCalendarMonth("2026-12", 1)).toBe("2027-01");
    expect(adjacentCalendarMonth("2027-01", -1)).toBe("2026-12");
    expect(adjacentCalendarMonth("0001-01", -1)).toBeNull();
    expect(adjacentCalendarMonth("9999-12", 1)).toBeNull();
    expect(calendarWeeks("0001-01")[0]![0]).toBe("0001-01-01");
    expect(calendarWeeks("9999-12").flat()).toContain("9999-12-31");
  });
  it.each(["0000-01", "2026-00", "2026-13", "2026-1", "2026-10-01", "inconnu"])(
    "refuse un mois non calendaire : %s",
    (month) => {
      expect(isCalendarMonth(month)).toBe(false);
      expect(() => calendarWeeks(month)).toThrow("Mois invalide");
    },
  );
  it("affiche des libellés français et garde le jour local du navigateur", () => {
    expect(calendarMonthLabel("2026-10")).toBe("Octobre 2026");
    expect(calendarDayLabel("2024-02-29")).toBe("jeudi 29 février 2024");
    expect(calendarToday(new Date(2026, 9, 15, 0, 30))).toBe("2026-10-15");
  });
});
