/**
 * Vérifier les contrats des rappels et leurs libellés sans dépendre d'un serveur réel.
 *
 * Les fixtures couvrent les différentes sources de rappel, les fréquences et les échéances
 * absentes. Une réponse partielle ou contradictoire doit être refusée avant affichage, y
 * compris quand son statut HTTP indique un succès.
 */
import { describe, expect, it, vi } from "vitest";

import {
  orderReminders,
  parseReminder,
  parseSchedule,
  parseAllSchedules,
  reminderDateStatus,
  reminderFrequencyLabel,
  listReminders,
  getReminderCalendar,
} from "./api";
import type { CareReminder } from "./api";

const HORSE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
function reminder(changes: Partial<CareReminder> = {}): CareReminder {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    revision: "00000000-0000-4000-8000-000000000003",
    horse_id: HORSE,
    care_type_id: "00000000-0000-4000-8000-000000000002",
    due_date: "2099-12-31",
    automatic: false,
    last_care_date: null,
    calculation_error: null,
    frequency_interval: null,
    frequency_unit: null,
    created_at: "2020-01-01T10:00:00.000001Z",
    updated_at: "2020-01-01T10:00:00.000001Z",
    ...changes,
    source: changes.source ?? (changes.automatic ? "specific" : "punctual"),
    general_reminder_id: changes.general_reminder_id ?? null,
  };
}

describe("Contrat des rappels", () => {
  it("transmet la page et la journée sans réordonner un fragment de liste", async () => {
    const item = reminder();
    const fetchMock = vi
      .fn()
      .mockResolvedValue(Response.json({ items: [item], total: 26, offset: 25, limit: 25 }));
    vi.stubGlobal("fetch", fetchMock);
    const page = await listReminders(HORSE, item.care_type_id, undefined, 25, item.due_date!);
    expect(page.items).toEqual([item]);
    const url = new URL(String(fetchMock.mock.calls[0]?.[0]), "http://localhost");
    expect(url.searchParams.get("offset")).toBe("25");
    expect(url.searchParams.get("limit")).toBe("25");
    expect(url.searchParams.get("due_date")).toBe(item.due_date);
  });

  it.each([
    { total: -1 },
    { total: 0.5 },
    { offset: 25 },
    { limit: 100 },
    { items: [reminder(), reminder()] },
  ])("refuse une page incohérente ou des identifiants dupliqués : %o", async (change) => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json({ items: [reminder()], total: 1, offset: 0, limit: 25, ...change }),
        ),
    );
    await expect(listReminders(HORSE, "")).rejects.toThrow("réponse inattendue");
  });

  it("refuse les lignes d'une autre journée ou d'un autre panneau", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockImplementation(() =>
          Promise.resolve(Response.json({ items: [reminder()], total: 1, offset: 0, limit: 25 })),
        ),
    );
    await expect(listReminders(HORSE, "", undefined, 0, "2024-02-29")).rejects.toThrow();
    await expect(listReminders(HORSE, "", undefined, 0, "", true)).rejects.toThrow();
  });

  it("garde les compteurs du mois indépendants des deux aperçus", async () => {
    const first = reminder({ due_date: "2024-02-29" });
    const second = { ...first, id: HORSE };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({
          month: "2024-02",
          days: [{ day: "2024-02-29", total: 30, items: [first, second] }],
          undated_total: 31,
        }),
      ),
    );
    const calendar = await getReminderCalendar(HORSE, "", "2024-02");
    expect(calendar.days[0]?.total).toBe(30);
    expect(calendar.days[0]?.items).toHaveLength(2);
    expect(calendar.undated_total).toBe(31);
  });

  it.each([
    { month: "2024-03", days: [] },
    { undated_total: -1, days: [] },
    { days: [{ day: "2024-03-01", total: 1, items: [reminder({ due_date: "2024-03-01" })] }] },
    { days: [{ day: "2024-02-29", total: 30, items: [] }] },
  ])("refuse un résumé mensuel incomplet ou hors sélection : %o", async (change) => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(Response.json({ month: "2024-02", undated_total: 0, ...change })),
    );
    await expect(getReminderCalendar(HORSE, "", "2024-02")).rejects.toThrow("réponse inattendue");
  });

  it("contrôle les aperçus groupés sans exposer les propriétés internes", () => {
    const preview = {
      horse_id: HORSE,
      horse_name: "Serein",
      source: "general",
      last_care_date: "2024-02-29",
      due_date: "2025-02-28",
      calculation_error: null,
    };
    expect(parseAllSchedules([{ ...preview, owner_id: "privé" }])).toEqual([preview]);
    expect(() => parseAllSchedules([preview, preview])).toThrow();
  });
  it("refuse un aperçu groupé sans identité, nom ou calendrier cohérent", () => {
    expect(() => parseAllSchedules([{ horse_id: HORSE, horse_name: "" }])).toThrow();
    expect(() =>
      parseAllSchedules([
        {
          horse_id: "autre",
          horse_name: "Serein",
          last_care_date: null,
          due_date: null,
          calculation_error: null,
        },
      ]),
    ).toThrow();
    expect(() =>
      parseAllSchedules([
        {
          horse_id: HORSE,
          horse_name: "Serein",
          last_care_date: null,
          due_date: "2025-01-01",
          calculation_error: null,
        },
      ]),
    ).toThrow();
  });
  it("accepte une échéance ponctuelle ou une fréquence complète sans exposer les champs internes", () => {
    const input = reminder({ frequency_interval: 6, frequency_unit: "weeks" });
    expect(parseReminder({ ...input, owner_id: "privé" }, HORSE)).toEqual(input);
    expect(parseReminder(reminder()).frequency_interval).toBeNull();
  });
  it.each([
    { frequency_interval: 6, frequency_unit: null },
    { frequency_interval: null, frequency_unit: "weeks" },
    { frequency_interval: 0, frequency_unit: "days" },
    { frequency_interval: 1000, frequency_unit: "months" },
    { frequency_interval: 1.5, frequency_unit: "days" },
    { frequency_interval: "6", frequency_unit: "weeks" },
    { frequency_interval: 6, frequency_unit: "fortnights" },
    { automatic: "true" },
    { automatic: true, frequency_interval: null },
    { automatic: false, due_date: null },
    { due_date: "2026-02-30" },
    { due_date: "0000-01-01" },
    { due_date: "2026-01-01T10:00:00Z" },
    { updated_at: "2019-01-01T10:00:00Z" },
  ])("refuse un rappel incohérent : %j", (changes) => {
    expect(() => parseReminder({ ...reminder(), ...changes })).toThrow("réponse inattendue");
  });
  it("refuse une réponse partielle ou liée à un autre cheval", () => {
    expect(() => parseReminder({ id: reminder().id })).toThrow();
    expect(() => parseReminder(reminder(), "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb")).toThrow();
  });
  it("trie les dates les plus proches et conserve les microsecondes pour départager les ajouts", () => {
    const first = reminder({ due_date: "2020-01-01" });
    const second = reminder({
      id: HORSE,
      due_date: "2020-01-01",
      created_at: "2020-01-01T10:00:00.000002Z",
      updated_at: "2020-01-01T10:00:00.000002Z",
    });
    const later = reminder();
    expect(orderReminders([later, second, first])).toEqual([first, second, later]);
  });
  it("exprime les fréquences et les échéances avec du texte en plus de leur couleur", () => {
    expect(reminderFrequencyLabel(reminder())).toBe("Ponctuel");
    expect(
      reminderFrequencyLabel(reminder({ frequency_interval: 6, frequency_unit: "weeks" })),
    ).toBe("Toutes les 6 semaines");
    expect(
      reminderFrequencyLabel(reminder({ frequency_interval: 1, frequency_unit: "months" })),
    ).toBe("Chaque mois");
    expect(reminderDateStatus("2026-10-12", "2026-10-13").label).toBe("En retard");
    expect(reminderDateStatus("2026-10-13", "2026-10-13").label).toBe("Aujourd’hui");
    expect(reminderDateStatus("2026-10-14", "2026-10-13").label).toBe("À venir");
  });
  it("distingue les rappels automatiques datés, en attente ou hors calendrier", () => {
    const configured = reminder({
      automatic: true,
      due_date: "2025-02-28",
      last_care_date: "2024-02-29",
      frequency_interval: 1,
      frequency_unit: "years",
    });
    expect(parseReminder(configured)).toEqual(configured);
    expect(reminderFrequencyLabel(configured)).toBe("1 an après le dernier soin");
    const waiting = { ...configured, last_care_date: null, due_date: null };
    expect(parseReminder(waiting)).toEqual(waiting);
    expect(orderReminders([waiting, configured])).toEqual([configured, waiting]);
    expect(
      parseSchedule({
        last_care_date: "9999-12-31",
        due_date: null,
        calculation_error: "date_out_of_range",
      }),
    ).toEqual({
      last_care_date: "9999-12-31",
      due_date: null,
      calculation_error: "date_out_of_range",
    });
  });
  it.each([
    { last_care_date: null, due_date: "2025-01-01", calculation_error: null },
    { last_care_date: "2024-01-01", due_date: null, calculation_error: null },
    { last_care_date: "2024-01-01", due_date: "2024-01-01", calculation_error: null },
    { last_care_date: "2024-01-01", due_date: "2023-01-01", calculation_error: null },
    { last_care_date: null, due_date: null, calculation_error: "date_out_of_range" },
    { last_care_date: "2024-01-01", due_date: null, calculation_error: "private_error" },
  ])("refuse un calcul incohérent : %j", (value) => expect(() => parseSchedule(value)).toThrow());
});
