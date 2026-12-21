/**
 * Vérifier les modales, formulaires et listes des rappels avec session, HTTP et cache réels.
 * Des réponses fictives différables exercent les pannes, doublons et courses de navigation.
 *
 * Les scénarios rapprochent le brouillon visible, les requêtes CSRF et la réponse
 * réellement confirmée. Les lectures différées du calendrier et des listes contrôlent que
 * les filtres, journées et comptes précédents ne reprennent pas la main après une
 * navigation.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { beforeAll, describe, expect, it, vi } from "vitest";

import App from "../../app/App";
import { AuthProvider } from "../auth/AuthProvider";
import type { AuthSession } from "../auth/api";
import type { Horse } from "../horses/api";
import { horseKeys } from "../horses/queries";
import type { CareReminder, ReminderInput, ReminderSchedule, GeneralReminder } from "./api";
import { ALL_HORSES, orderReminders } from "./api";
import { reminderKeys } from "./queries";
import { calendarMonthLabel, calendarToday } from "./calendar";

const OWNER = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const HORSE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER_HORSE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const TYPE = "00000000-0000-4000-8000-000000000001";
const OTHER_TYPE = "00000000-0000-4000-8000-000000000002";
const REVISION = "00000000-0000-4000-8000-000000000003";
const SESSION: AuthSession = {
  user: {
    id: OWNER,
    email: "reminders@example.com",
    display_name: "Test",
    created_at: "2020-01-01T10:00:00Z",
    email_verified_at: "2020-01-01T10:00:00Z",
    role: "user",
  },
  csrf_token: "c".repeat(43),
  expires_at: "2099-01-01T10:00:00Z",
  idle_expires_at: "2099-01-01T10:00:00Z",
  terms_acceptance_required: false,
};
const horse: Horse = {
  photo_url: null,
  id: HORSE,
  revision: HORSE,
  name: "Serein",
  birth_date: null,
  birth_year: 2015,
  sex: null,
  breed: null,
  notes: null,
  created_at: "2020-01-01T10:00:00Z",
  updated_at: "2020-01-01T10:00:00Z",
};
const TYPES = [
  { id: TYPE, code: "marechal", label: "Maréchal" },
  { id: OTHER_TYPE, code: "vaccin", label: "Vaccin" },
];

function reminder(index = 1, changes: Partial<CareReminder> = {}): CareReminder {
  return {
    id: `00000000-0000-4000-9000-${String(index).padStart(12, "0")}`,
    revision: REVISION,
    horse_id: HORSE,
    care_type_id: TYPE,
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
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** Garder les échanges réels et ne simuler que les réponses HTTP du service. */
function server(initial: CareReminder[] = []) {
  const state = {
    session: SESSION as AuthSession | null,
    records: initial,
    horses: [horse, { ...horse, id: OTHER_HORSE, name: "Aurore" }],
    failures: {} as Record<string, number>,
    writeFailure: 0,
    writeFields: ["frequency_interval", "private-field"],
    malformedWrite: false,
    wrongHorse: false,
    writeGate: null as Promise<void> | null,
    readGate: null as Promise<void> | null,
    schedules: {} as Record<string, ReminderSchedule>,
    previewGate: null as Promise<void> | null,
    partialBatch: false,
    general: [] as GeneralReminder[],
  };
  const calls: Array<{ path: string; search: string; options: RequestInit | undefined }> = [];
  function effectiveRecords() {
    const specific = state.records
      .filter((item) => item.source !== "general")
      .map((item) => ({
        ...item,
        general_reminder_id: item.automatic
          ? (state.general.find((rule) => rule.care_type_id === item.care_type_id)?.id ?? null)
          : null,
      }));
    const inherited = state.general.flatMap((rule, ruleIndex) =>
      state.horses.flatMap((horse, index) =>
        specific.some(
          (item) =>
            item.automatic && item.horse_id === horse.id && item.care_type_id === rule.care_type_id,
        )
          ? []
          : [
              reminder(1000 + ruleIndex * 100 + index, {
                ...rule,
                id: `00000000-0000-4000-9000-${String(1000 + ruleIndex * 100 + index).padStart(12, "0")}`,
                horse_id: horse.id,
                automatic: true,
                source: "general",
                general_reminder_id: rule.id,
                ...(state.schedules[
                  `${horse.id}|${rule.care_type_id}|${rule.frequency_interval}|${rule.frequency_unit}`
                ] ?? { last_care_date: null, due_date: null, calculation_error: null }),
              }),
            ],
      ),
    );
    return [...specific, ...inherited];
  }
  const fetchMock = vi.fn<typeof fetch>(async (input, options) => {
    const url = new URL(String(input), "http://localhost"),
      path = url.pathname;
    calls.push({ path, search: url.search, options });
    const failure = (status: number, fields: string[] = [], code?: string) =>
      Response.json(
        {
          error: {
            code:
              code ??
              (status === 401
                ? "unauthenticated"
                : status === 422
                  ? "validation_error"
                  : status === 409
                    ? "reminder_already_configured"
                    : "service_unavailable"),
            message: "Texte privé du serveur",
            fields,
          },
        },
        { status },
      );
    if (path === "/api/auth/me") return state.session ? Response.json(state.session) : failure(401);
    if (path === "/api/auth/csrf") return Response.json({ csrf_token: SESSION.csrf_token });
    if (path === "/api/auth/logout") {
      state.session = null;
      return new Response(null, { status: 204 });
    }
    if (state.failures[path]) return failure(state.failures[path]!);
    if (path === "/api/horses/options")
      return Response.json(state.horses.map(({ id, name }) => ({ id, name })));
    const horseDetail = state.horses.find((horse) => path === `/api/horses/${horse.id}`);
    if (horseDetail) return Response.json(horseDetail);
    if (path === "/api/care-reminders/general") return Response.json(state.general);
    const generalTarget = state.general.find(
      (rule) => path === `/api/care-reminders/general/${rule.id}`,
    );
    if (generalTarget && options?.method === "DELETE") {
      await state.writeGate;
      if (state.writeFailure) return failure(state.writeFailure);
      if (new Headers(options.headers).get("X-Revision") !== generalTarget.revision)
        return failure(409, [], "reminder_revision_conflict");
      state.general = state.general.filter((rule) => rule.id !== generalTarget.id);
      state.records = state.records.filter(
        (item) => item.source !== "general" || item.general_reminder_id !== generalTarget.id,
      );
      return new Response(null, { status: 204 });
    }
    if (path === "/api/care-types") return Response.json(TYPES);
    if (path === "/api/care-reminders/preview") {
      const snapshots = state.horses.map((horse) => {
        const override = state.records.find(
          (item) =>
            item.source === "specific" &&
            item.automatic &&
            item.horse_id === horse.id &&
            item.care_type_id === url.searchParams.get("care_type_id"),
        );
        return {
          horse_id: horse.id,
          horse_name: horse.name,
          source: override ? "specific" : "general",
          ...(override
            ? {
                last_care_date: override.last_care_date,
                due_date: override.due_date,
                calculation_error: override.calculation_error,
              }
            : (state.schedules[
                `${horse.id}|${url.searchParams.get("care_type_id")}|${url.searchParams.get("frequency_interval")}|${url.searchParams.get("frequency_unit")}`
              ] ?? { last_care_date: null, due_date: null, calculation_error: null })),
        };
      });
      await state.previewGate;
      return Response.json(snapshots);
    }
    if (
      (path === "/api/care-reminders/automatic" && options?.method === "POST") ||
      (generalTarget && options?.method === "PUT")
    ) {
      const input = JSON.parse(String(options.body)) as Pick<
        ReminderInput,
        "care_type_id" | "frequency_interval" | "frequency_unit"
      > & { revision?: string };
      await state.writeGate;
      if (state.writeFailure) return failure(state.writeFailure, state.writeFields);
      if (options?.method === "POST" && !state.horses.length) return failure(422, ["horse_id"]);
      if (generalTarget && input.revision !== generalTarget.revision)
        return failure(409, [], "reminder_revision_conflict");
      if (
        options?.method === "POST" &&
        state.general.some((rule) => rule.care_type_id === input.care_type_id)
      )
        return failure(409, [], "general_reminder_already_configured");
      const generalRule: GeneralReminder = {
        ...input,
        id: generalTarget?.id ?? "11111111-1111-4111-8111-111111111111",
        revision: crypto.randomUUID(),
        frequency_interval: input.frequency_interval!,
        frequency_unit: input.frequency_unit!,
        created_at: "2020-01-01T10:00:00Z",
        updated_at: "2020-01-01T10:00:00Z",
      };
      state.general = [
        ...state.general.filter((rule) => rule.care_type_id !== input.care_type_id),
        generalRule,
      ];
      const saved = state.horses.map((horse, index) => {
        const existing = state.records.find(
          (item) =>
            item.automatic &&
            item.source !== "general" &&
            item.horse_id === horse.id &&
            item.care_type_id === input.care_type_id,
        );
        return {
          ...(existing ?? reminder(1000 + index)),
          ...(existing ? {} : input),
          revision: existing?.revision ?? generalRule.revision,
          horse_id: horse.id,
          automatic: true,
          source: existing ? ("specific" as const) : ("general" as const),
          general_reminder_id: generalRule.id,
          ...(existing
            ? {
                last_care_date: existing.last_care_date,
                due_date: existing.due_date,
                calculation_error: existing.calculation_error,
              }
            : (state.schedules[
                `${horse.id}|${input.care_type_id}|${input.frequency_interval}|${input.frequency_unit}`
              ] ?? { last_care_date: null, due_date: null, calculation_error: null })),
        };
      });
      state.records = [
        ...state.records.filter(
          (item) => !(item.automatic && item.care_type_id === input.care_type_id),
        ),
        ...saved,
      ];
      return Response.json({
        rule: generalRule,
        reminders: state.partialBatch ? saved.slice(0, 1) : saved,
      });
    }
    const previewHorse = state.horses.find(
      (item) => path === `/api/horses/${item.id}/care-reminders/preview`,
    );
    if (previewHorse) {
      const key = `${previewHorse.id}|${url.searchParams.get("care_type_id")}|${url.searchParams.get("frequency_interval")}|${url.searchParams.get("frequency_unit")}`;
      const snapshot = state.schedules[key] ?? {
        last_care_date: null,
        due_date: null,
        calculation_error: null,
      };
      await state.previewGate;
      return Response.json(snapshot);
    }
    if (path === "/api/care-reminders" || path === "/api/care-reminders/calendar") {
      const selectedHorse = url.searchParams.get("horse_id"),
        selectedType = url.searchParams.get("care_type_id");
      const snapshot = orderReminders(
        effectiveRecords().filter(
          (item) =>
            (!selectedHorse || item.horse_id === selectedHorse) &&
            (!selectedType || item.care_type_id === selectedType),
        ),
      );
      await state.readGate;
      if (state.failures[path]) return failure(state.failures[path]!);
      if (path === "/api/care-reminders/calendar") {
        const month = url.searchParams.get("month")!;
        const byDay = new Map<string, CareReminder[]>();
        for (const item of snapshot) {
          if (item.due_date?.startsWith(month + "-")) {
            const group = byDay.get(item.due_date) ?? [];
            group.push(item);
            byDay.set(item.due_date, group);
          }
        }
        return Response.json({
          month,
          days: [...byDay].map(([day, items]) => ({
            day,
            total: items.length,
            items: items.slice(0, 2),
          })),
          undated_total: snapshot.filter((item) => item.due_date === null).length,
        });
      }
      const day = url.searchParams.get("due_date");
      const selected = snapshot.filter(
        (item) =>
          (!day || item.due_date === day) &&
          (url.searchParams.get("undated") !== "true" || item.due_date === null),
      );
      const offset = Number(url.searchParams.get("offset"));
      return Response.json({
        items: selected.slice(offset, offset + 25),
        total: selected.length,
        offset,
        limit: 25,
      });
    }
    const target = state.horses.find((item) => path === `/api/horses/${item.id}/care-reminders`);
    const existing = state.records.find(
      (item) => path === `/api/horses/${item.horse_id}/care-reminders/${item.id}`,
    );
    if (existing && options?.method === "GET")
      return Response.json(effectiveRecords().find((item) => item.id === existing.id));
    if (!existing && options?.method === "DELETE") return failure(404, [], "reminder_not_found");
    if (existing && options?.method === "DELETE") {
      await state.writeGate;
      if (state.writeFailure) return failure(state.writeFailure);
      if (new Headers(options.headers).get("X-Revision") !== existing.revision)
        return failure(409, [], "reminder_revision_conflict");
      state.records = state.records.filter((item) => item.id !== existing.id);
      return new Response(null, { status: 204 });
    }
    if (existing && options?.method === "PUT") {
      const payload = JSON.parse(String(options.body)) as ReminderInput & { revision: string };
      await state.writeGate;
      if (state.writeFailure) return failure(state.writeFailure, state.writeFields);
      if (payload.revision !== existing.revision)
        return failure(409, [], "reminder_revision_conflict");
      const schedule = payload.automatic
        ? (state.schedules[
            `${existing.horse_id}|${payload.care_type_id}|${payload.frequency_interval}|${payload.frequency_unit}`
          ] ?? { last_care_date: null, due_date: null, calculation_error: null })
        : { last_care_date: null, calculation_error: null };
      const saved = {
        ...existing,
        ...payload,
        ...schedule,
        revision: crypto.randomUUID(),
        source: payload.automatic ? ("specific" as const) : ("punctual" as const),
      };
      state.records = state.records.map((item) => (item.id === existing.id ? saved : item));
      return Response.json(saved);
    }
    if (target && options?.method === "POST") {
      const payload = JSON.parse(String(options.body)) as ReminderInput;
      await state.writeGate;
      if (!state.horses.some((item) => item.id === target.id))
        return failure(404, [], "horse_not_found");
      if (state.writeFailure) return failure(state.writeFailure, state.writeFields);
      if (
        payload.automatic &&
        state.records.some(
          (item) =>
            item.automatic &&
            item.source !== "general" &&
            item.horse_id === target.id &&
            item.care_type_id === payload.care_type_id,
        )
      )
        return failure(409);
      if (state.malformedWrite) return Response.json({ id: reminder().id }, { status: 201 });
      const saved = reminder(state.records.length + 100, {
        ...payload,
        ...(payload.automatic
          ? (state.schedules[
              `${target.id}|${payload.care_type_id}|${payload.frequency_interval}|${payload.frequency_unit}`
            ] ?? { last_care_date: null, due_date: null, calculation_error: null })
          : {}),
        horse_id: state.wrongHorse ? OTHER_HORSE : target.id,
        general_reminder_id: payload.automatic
          ? (state.general.find((rule) => rule.care_type_id === payload.care_type_id)?.id ?? null)
          : null,
      });
      // L'ajout d'un rappel individuel renouvelle la révision de ce seul cheval.
      state.horses = state.horses.map((item) =>
        item.id === target.id ? { ...item, revision: crypto.randomUUID() } : item,
      );
      state.records = [
        ...state.records.filter(
          (item) =>
            !(
              payload.automatic &&
              item.source === "general" &&
              item.horse_id === target.id &&
              item.care_type_id === payload.care_type_id
            ),
        ),
        saved,
      ];
      return Response.json(saved, { status: 201 });
    }
    throw new Error(`Route de test inattendue : ${path}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { state, calls, fetchMock };
}
function CurrentRoute() {
  const location = useLocation();
  return <span data-testid="reminder-route">{location.pathname + location.search}</span>;
}
function renderApp(path = "/rappels") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <CurrentRoute />
        <AuthProvider>
          <App />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}
async function openForm(automatic = false) {
  const action = "Ajouter un rappel";
  const user = userEvent.setup();
  await waitFor(() => expect(screen.getByRole("button", { name: action })).toBeEnabled());
  await user.click(screen.getByRole("button", { name: action }));
  if (automatic) await user.click(screen.getByRole("radio", { name: "Automatique" }));
  return user;
}
async function fillForm(user: ReturnType<typeof userEvent.setup>) {
  await user.selectOptions(screen.getByLabelText("Cheval concerné"), HORSE);
  await user.selectOptions(screen.getByLabelText("Type de soin"), TYPE);
  if (screen.queryByLabelText("Date du prochain soin"))
    fireEvent.change(screen.getByLabelText("Date du prochain soin"), {
      target: { value: "2099-12-31" },
    });
}
const writes = (api: ReturnType<typeof server>) =>
  api.calls.filter(
    (call) => call.path.endsWith("/care-reminders") && call.options?.method === "POST",
  );

// jsdom simule seulement l'ouverture native ; le navigateur vérifie aussi le fond inactif et Échap.
beforeAll(() => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.setAttribute("open", "");
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.removeAttribute("open");
      },
    },
  });
});

describe("Rappels de soins", () => {
  it.each([
    ["/rappels", "page"],
    [`/mes-chevaux/${HORSE}?onglet=rappels&type=${OTHER_TYPE}&q=notes&page=7`, "rappel_page"],
  ])(
    "pagine 25 rappels et garde indépendants les filtres des soins : %s",
    async (path, pageKey) => {
      const api = server(Array.from({ length: 31 }, (_, index) => reminder(index + 1)));
      renderApp(path);
      const user = userEvent.setup();
      let list = await screen.findByRole("list", { name: "Rappels" });
      expect(within(list).getAllByRole("listitem")).toHaveLength(25);
      await user.click(screen.getByRole("button", { name: "Suivant" }));
      list = await screen.findByRole("list", { name: "Rappels" });
      expect(within(list).getAllByRole("listitem")).toHaveLength(6);
      expect(screen.getByTestId("reminder-route")).toHaveTextContent(`${pageKey}=2`);
      expect(screen.getByRole("navigation", { name: "Pagination des rappels" })).toHaveTextContent(
        "Page 2 sur 2 · 31 rappels",
      );
      expect(
        api.calls.some(
          (call) =>
            call.path === "/api/care-reminders" &&
            new URLSearchParams(call.search).get("offset") === "25",
        ),
      ).toBe(true);
      await user.click(within(list).getAllByRole("button")[0]!);
      await user.click(await screen.findByRole("button", { name: "Annuler" }));
      expect(screen.getByTestId("reminder-route")).toHaveTextContent(`${pageKey}=2`);
      await user.selectOptions(screen.getByLabelText("Filtrer les rappels par type"), OTHER_TYPE);
      expect(await screen.findByText("Aucun rappel pour cette sélection.")).toBeInTheDocument();
      expect(screen.getByTestId("reminder-route")).not.toHaveTextContent(`${pageKey}=2`);
      if (pageKey === "rappel_page") {
        expect(screen.getByTestId("reminder-route")).toHaveTextContent(
          `type=${OTHER_TYPE}&q=notes&page=7`,
        );
      }
    },
  );

  it("récupère la page précédente après désactivation du dernier rappel", async () => {
    server(Array.from({ length: 26 }, (_, index) => reminder(index + 1)));
    renderApp("/rappels?page=2");
    const user = userEvent.setup();
    await user.click(
      within(await screen.findByRole("list", { name: "Rappels" })).getByRole("button"),
    );
    await user.click(await screen.findByRole("button", { name: "Désactiver le rappel" }));
    await user.click(screen.getByRole("button", { name: "Confirmer la désactivation" }));
    await screen.findByText("Le rappel a été désactivé.");
    await waitFor(() =>
      expect(screen.getByTestId("reminder-route")).toHaveTextContent(/^\/rappels$/),
    );
    expect(
      within(await screen.findByRole("list", { name: "Rappels" })).getAllByRole("listitem"),
    ).toHaveLength(25);
    expect(
      screen.queryByRole("navigation", { name: "Pagination des rappels" }),
    ).not.toBeInTheDocument();
  });

  it("affiche les journées avec un ou deux rappels sans redemander la liste", async () => {
    const api = server([
      reminder(1, { due_date: "2024-02-01" }),
      reminder(2, { due_date: "2024-02-29" }),
      reminder(3, { due_date: "2024-02-29", horse_id: OTHER_HORSE }),
    ]);
    renderApp("/rappels?vue=calendrier&mois=2024-02");
    const user = userEvent.setup();
    await screen.findByText("3 rappels ce mois-ci");

    // Changer de jour dans les deux sens doit suffire pour retrouver les
    // enregistrements complets du mois, y compris les deux chevaux différents.
    for (const [label, count] of [
      ["jeudi 1 février 2024", 1],
      ["jeudi 29 février 2024", 2],
      ["jeudi 1 février 2024", 1],
    ] as const) {
      await user.click(
        screen.getByRole("button", {
          name: `Voir les rappels du ${label} : ${count} ${count === 1 ? "rappel" : "rappels"}`,
        }),
      );
      const agenda = screen.getByRole("region", { name: `Rappels du ${label}` });
      expect(await within(agenda).findAllByRole("listitem")).toHaveLength(count);
      if (count === 2) expect(within(agenda).getByText("Aurore")).toBeInTheDocument();
    }
    expect(api.calls.filter((call) => call.path === "/api/care-reminders/calendar")).toHaveLength(
      1,
    );
    expect(api.calls.filter((call) => call.path === "/api/care-reminders")).toHaveLength(0);
  });

  it("adapte le détail ouvert quand une actualisation change le nombre de rappels", async () => {
    const records = [1, 2, 3].map((index) => reminder(index, { due_date: "2024-02-29" }));
    const api = server(records.slice(0, 2));
    const client = renderApp("/rappels?vue=calendrier&mois=2024-02");
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", {
        name: "Voir les rappels du jeudi 29 février 2024 : 2 rappels",
      }),
    );
    const agenda = screen.getByRole("region", { name: "Rappels du jeudi 29 février 2024" });
    const refresh = () =>
      act(async () => {
        await client.invalidateQueries({
          queryKey: reminderKeys.calendar(OWNER, "", "", "2024-02"),
        });
      });
    const details = () => api.calls.filter((call) => call.path === "/api/care-reminders");
    expect(within(agenda).getAllByRole("listitem")).toHaveLength(2);
    expect(details()).toHaveLength(0);

    // Un troisième rappel oblige à lire la page. Si la journée redevient
    // complète, l'ancienne page en cache ne doit plus alimenter son détail.
    api.state.records = records;
    await refresh();
    await waitFor(() => expect(within(agenda).getAllByRole("listitem")).toHaveLength(3));
    expect(details()).toHaveLength(1);
    api.state.records = records.slice(0, 1);
    await refresh();
    await waitFor(() => expect(within(agenda).getAllByRole("listitem")).toHaveLength(1));
    expect(details()).toHaveLength(1);
  });

  it("garde le compteur mensuel complet et pagine une journée de 30 rappels", async () => {
    const api = server(
      Array.from({ length: 30 }, (_, index) => reminder(index + 1, { due_date: "2024-02-29" })),
    );
    renderApp("/rappels?vue=calendrier&mois=2024-02");
    const user = userEvent.setup();
    await screen.findByText("30 rappels ce mois-ci");
    expect(api.calls.some((call) => call.path === "/api/care-reminders")).toBe(false);
    const more = screen.getByRole("link", {
      name: "+ 28 autres : tous les rappels du jeudi 29 février 2024",
    });
    await user.click(more);
    const dialog = screen.getByRole("dialog", { name: "Rappels du jeudi 29 février 2024" });
    expect(
      within(await within(dialog).findByRole("list", { name: "Rappels" })).getAllByRole("listitem"),
    ).toHaveLength(25);
    expect(within(dialog).getByText("30 rappels", { exact: true })).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Suivant" }));
    expect(
      within(await within(dialog).findByRole("list", { name: "Rappels" })).getAllByRole("listitem"),
    ).toHaveLength(5);
    expect(
      api.calls
        .filter((call) => call.path === "/api/care-reminders")
        .every((call) => new URLSearchParams(call.search).get("due_date") === "2024-02-29"),
    ).toBe(true);
    await user.click(within(dialog).getByRole("button", { name: "Fermer" }));
    expect(more).toHaveFocus();
  });

  it("charge les rappels sans date seulement à l'ouverture puis par pages de 25", async () => {
    const horses = Array.from({ length: 30 }, (_, index) => ({
      ...horse,
      id: index === 0 ? HORSE : `10000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    }));
    const api = server(
      horses.map((item, index) =>
        reminder(index + 1, {
          horse_id: item.id,
          automatic: true,
          due_date: null,
          frequency_interval: 1,
          frequency_unit: "years",
        }),
      ),
    );
    api.state.horses = horses;
    renderApp("/rappels?vue=calendrier&mois=2024-02");
    const user = userEvent.setup();
    const summary = await screen.findByText("30 rappels sans date");
    expect(api.calls.some((call) => call.path === "/api/care-reminders")).toBe(false);
    await user.click(summary);
    const panel = summary.closest("details")!;
    expect(
      within(await within(panel).findByRole("list", { name: "Rappels" })).getAllByRole("listitem"),
    ).toHaveLength(25);
    await user.click(within(panel).getByRole("button", { name: "Suivant" }));
    expect(
      within(await within(panel).findByRole("list", { name: "Rappels" })).getAllByRole("listitem"),
    ).toHaveLength(5);
    expect(
      api.calls
        .filter((call) => call.path === "/api/care-reminders")
        .every((call) => new URLSearchParams(call.search).get("undated") === "true"),
    ).toBe(true);
  });

  it("ignore le retour tardif d'un mois quitté pendant son chargement", async () => {
    const api = server([
      reminder(1, { due_date: "2026-10-29" }),
      reminder(2, { due_date: "2026-12-01" }),
    ]);
    renderApp("/rappels?vue=calendrier&mois=2026-10");
    await screen.findByText("1 rappel ce mois-ci");
    const user = userEvent.setup();
    const gate = deferred();
    api.state.readGate = gate.promise;
    await user.click(screen.getByRole("button", { name: "Mois suivant" }));
    await waitFor(() =>
      expect(
        api.calls.some((call) => new URLSearchParams(call.search).get("month") === "2026-11"),
      ).toBe(true),
    );
    api.state.readGate = null;
    await user.click(screen.getByRole("button", { name: "Mois suivant" }));
    await screen.findByRole("button", {
      name: "Voir les rappels du mardi 1 décembre 2026 : 1 rappel",
    });
    await act(async () => gate.resolve());
    expect(
      screen.getByRole("table", { name: "Calendrier des rappels — Décembre 2026" }),
    ).toBeInTheDocument();
    expect(screen.getByText("1 rappel ce mois-ci")).toBeInTheDocument();
  });

  it.each(["Fermer", "Annuler", "Échap"])(
    "ouvre l'ajout en modale puis rend le focus après %s sans enregistrer",
    async (action) => {
      const api = server();
      renderApp();
      const user = await openForm();
      const dialog = screen.getByRole("dialog", { name: "Ajouter un rappel" });
      expect(dialog).toHaveAttribute("open");
      expect(within(dialog).getByRole("form", { name: "Ajouter un rappel" })).toBeInTheDocument();
      await fillForm(user);
      if (action === "Échap") fireEvent(dialog, new Event("cancel", { cancelable: true }));
      else await user.click(within(dialog).getByRole("button", { name: action }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(dialog).not.toHaveAttribute("open");
      expect(screen.getByRole("button", { name: "Ajouter un rappel" })).toHaveFocus();
      expect(writes(api)).toHaveLength(0);
    },
  );

  it("garde le clavier dans la modale en suivant le mode sélectionné", async () => {
    server();
    renderApp();
    const user = await openForm();
    const dialog = screen.getByRole("dialog", { name: "Ajouter un rappel" });
    const close = within(dialog).getByRole("button", { name: "Fermer" });
    const cancel = within(dialog).getByRole("button", { name: "Annuler" });
    await user.tab({ shift: true });
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(cancel).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("radio", { name: "Ponctuel" })).toHaveFocus();
    await user.click(screen.getByRole("radio", { name: "Automatique" }));
    await user.tab({ shift: true });
    expect(close).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("radio", { name: "Automatique" })).toHaveFocus();
  });

  it("propose un ajout unique et conserve le brouillon entre les deux modes sans mélanger leurs champs", async () => {
    const api = server();
    renderApp();
    const user = await openForm();
    expect(screen.getAllByRole("button", { name: /^Ajouter un rappel/ })).toHaveLength(1);
    const punctual = screen.getByRole("radio", { name: "Ponctuel" });
    const automatic = screen.getByRole("radio", { name: "Automatique" });
    expect(punctual).toBeChecked();
    expect(punctual).toHaveFocus();
    await fillForm(user);
    await user.click(automatic);
    expect(screen.queryByLabelText("Date du prochain soin")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Cheval concerné")).toHaveValue(HORSE);
    expect(screen.getByLabelText("Type de soin")).toHaveValue(TYPE);
    await user.clear(screen.getByLabelText("Rappel après"));
    await user.type(screen.getByLabelText("Rappel après"), "6");
    await user.selectOptions(screen.getByLabelText("Unité de fréquence"), "weeks");
    await user.click(punctual);
    expect(screen.getByLabelText("Date du prochain soin")).toHaveValue("2099-12-31");
    expect(screen.queryByLabelText("Rappel après")).not.toBeInTheDocument();
    await user.click(automatic);
    expect(screen.getByLabelText("Rappel après")).toHaveValue(6);
    expect(screen.getByLabelText("Unité de fréquence")).toHaveValue("weeks");
    await user.clear(screen.getByLabelText("Rappel après"));
    await user.type(screen.getByLabelText("Rappel après"), "1.5");
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    expect(screen.getByText("Saisissez un nombre entier entre 1 et 999.")).toBeInTheDocument();
    await user.click(punctual);
    expect(
      screen.queryByText("Saisissez un nombre entier entre 1 et 999."),
    ).not.toBeInTheDocument();
    const gate = deferred();
    api.state.writeGate = gate.promise;
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    await waitFor(() => expect(writes(api)).toHaveLength(1));
    expect(punctual).toBeDisabled();
    expect(automatic).toBeDisabled();
    expect(JSON.parse(String(writes(api)[0]!.options!.body))).toMatchObject({
      automatic: false,
      due_date: "2099-12-31",
      frequency_interval: null,
      frequency_unit: null,
    });
    await act(async () => gate.resolve());
    await screen.findByText("Le rappel a été ajouté.");
    expect(screen.getByRole("button", { name: "Ajouter un rappel" })).toHaveFocus();
  });

  it("retrouve le cheval individuel en passant de tous les chevaux à un rappel ponctuel", async () => {
    const api = server();
    renderApp(`/rappels?cheval=${HORSE}&type=${OTHER_TYPE}`);
    const user = await openForm(true);
    await user.selectOptions(screen.getByLabelText("Cheval concerné"), ALL_HORSES);
    await user.click(screen.getByRole("radio", { name: "Ponctuel" }));
    expect(screen.getByLabelText("Cheval concerné")).toHaveValue(HORSE);
    expect(screen.getByLabelText("Type de soin")).toHaveValue(OTHER_TYPE);
    expect(
      within(screen.getByLabelText("Cheval concerné")).queryByRole("option", {
        name: "Tous les chevaux",
      }),
    ).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Date du prochain soin"), {
      target: { value: "2099-12-31" },
    });
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    await screen.findByText("Le rappel a été ajouté.");
    expect(writes(api)).toHaveLength(1);
    expect(writes(api)[0]!.path).toBe(`/api/horses/${HORSE}/care-reminders`);
    expect(api.calls.some((call) => call.path === "/api/care-reminders/automatic")).toBe(false);
    expect(api.state.records[0]!.automatic).toBe(false);
    await user.click(
      await screen.findByRole("button", { name: "Modifier le rappel Vaccin de Serein" }),
    );
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  });
  it("regroupe les échéances du même jour dans une liste commune et conserve les règles sans date", async () => {
    const specific = reminder(1, {
      automatic: true,
      frequency_interval: 6,
      frequency_unit: "weeks",
      last_care_date: "2026-09-03",
      due_date: "2026-10-15",
    });
    const manual = reminder(2, { care_type_id: OTHER_TYPE, due_date: "2026-10-29" });
    const otherManual = reminder(3, {
      care_type_id: OTHER_TYPE,
      horse_id: OTHER_HORSE,
      due_date: "2026-10-29",
    });
    const waiting = reminder(4, {
      automatic: true,
      care_type_id: OTHER_TYPE,
      horse_id: OTHER_HORSE,
      due_date: null,
      frequency_interval: 1,
      frequency_unit: "years",
    });
    const api = server([specific, manual, otherManual, waiting]);
    api.state.general = [
      {
        id: "11111111-1111-4111-8111-111111111111",
        revision: REVISION,
        care_type_id: TYPE,
        frequency_interval: 8,
        frequency_unit: "weeks",
        created_at: "2020-01-01T10:00:00Z",
        updated_at: "2020-01-01T10:00:00Z",
      },
    ];
    for (const horseId of [HORSE, OTHER_HORSE])
      api.state.schedules[`${horseId}|${TYPE}|8|weeks`] = {
        last_care_date: "2026-09-03",
        due_date: "2026-10-29",
        calculation_error: null,
      };
    renderApp("/rappels?vue=calendrier&mois=2026-10");
    const user = userEvent.setup();
    const grid = await screen.findByRole("table", {
      name: "Calendrier des rappels — Octobre 2026",
    });
    expect(await screen.findByText("4 rappels ce mois-ci")).toBeInTheDocument();
    const day = within(grid).getByRole("button", {
      name: "Voir les rappels du jeudi 29 octobre 2026 : 3 rappels",
    });
    const more = within(grid).getByRole("link", {
      name: "+ 1 autre : tous les rappels du jeudi 29 octobre 2026",
    });
    expect(more).toHaveTextContent("+ 1 autre");
    expect(more.closest("button")).toBeNull();
    await user.click(day);
    const agenda = screen.getByRole("region", { name: "Rappels du jeudi 29 octobre 2026" });
    const list = await within(agenda).findByRole("list", { name: "Rappels" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(within(list).getAllByText("Automatique", { exact: true })).toHaveLength(1);
    expect(within(list).getAllByText("Ponctuel", { exact: true })).toHaveLength(2);
    expect(
      within(list).getByRole("button", { name: "Personnaliser le rappel Maréchal de Aurore" }),
    ).toBeInTheDocument();
    expect(
      within(list).queryByRole("button", { name: "Personnaliser le rappel Maréchal de Serein" }),
    ).not.toBeInTheDocument();
    more.focus();
    await user.keyboard("{Enter}");
    const dialog = screen.getByRole("dialog", { name: "Rappels du jeudi 29 octobre 2026" });
    expect(dialog).toHaveAttribute("open");
    const all = within(dialog).getByRole("list", { name: "Rappels" });
    expect(within(all).getAllByRole("listitem")).toHaveLength(3);
    expect(within(all).getAllByText("Automatique", { exact: true })).toHaveLength(1);
    expect(within(all).getAllByText("Ponctuel", { exact: true })).toHaveLength(2);
    const close = within(dialog).getByRole("button", { name: "Fermer" });
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(within(all).getAllByRole("button").at(-1)).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
    await user.click(close);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(more).toHaveFocus();
    await user.click(more);
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(more).toHaveFocus();
    await user.click(
      within(grid).getByRole("button", {
        name: "Voir les rappels du jeudi 15 octobre 2026 : 1 rappel",
      }),
    );
    expect(
      await within(
        screen.getByRole("region", { name: "Rappels du jeudi 15 octobre 2026" }),
      ).findByText("Automatique", { exact: true }),
    ).toBeInTheDocument();
    await user.click(screen.getByText("1 rappel sans date"));
    expect(await screen.findByText("En attente du premier soin")).toBeVisible();
    expect(writes(api)).toHaveLength(0);
  });

  it("ouvre tous les rappels filtrés du cheval dans la modale puis leur formulaire sans perdre le contexte", async () => {
    const records = [1, 2, 3].map((index) => reminder(index, { due_date: "2026-10-29" }));
    const api = server([
      ...records,
      reminder(4, { horse_id: OTHER_HORSE, due_date: "2026-10-29" }),
      reminder(5, { care_type_id: OTHER_TYPE, due_date: "2026-10-29" }),
      reminder(6, { due_date: "2026-10-30" }),
    ]);
    renderApp(
      `/mes-chevaux/${HORSE}?onglet=rappels&rappel_vue=calendrier&rappel_mois=2026-10&rappel_type=${TYPE}`,
    );
    const more = await screen.findByRole("link", {
      name: "+ 1 autre : tous les rappels du jeudi 29 octobre 2026",
    });
    const user = userEvent.setup();
    await user.click(more);
    const dialog = screen.getByRole("dialog", { name: "Rappels du jeudi 29 octobre 2026" });
    const list = within(dialog).getByRole("list", { name: "Rappels" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(list).not.toHaveTextContent("Aurore");
    expect(list).not.toHaveTextContent("Vaccin");
    expect(within(list).queryByText("Cheval", { exact: true })).not.toBeInTheDocument();
    expect(list).not.toHaveTextContent("30 octobre 2026");
    await user.click(within(list).getAllByRole("button")[0]!);
    expect(dialog).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Modifier le rappel ponctuel" })).toBeInTheDocument();
    expect(screen.getByRole("form", { name: "Modifier le rappel ponctuel" })).toBeInTheDocument();
    expect(screen.getByLabelText("Cheval concerné")).toHaveValue(HORSE);
    expect(screen.getByLabelText("Cheval concerné")).toBeDisabled();
    expect(screen.getByLabelText("Date du prochain soin")).toHaveValue("2026-10-29");
    expect(more).toHaveAttribute("aria-disabled", "true");
    await user.click(more);
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(
      screen.queryByRole("dialog", { name: "Rappels du jeudi 29 octobre 2026" }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Annuler" }));
    expect(more).toHaveFocus();
    expect(screen.getByTestId("reminder-route")).toHaveTextContent(
      `rappel_mois=2026-10&rappel_type=${TYPE}`,
    );
    expect(writes(api)).toHaveLength(0);
  });

  it("conserve le mois et la vue en combinant les filtres, navigue entre années puis revient à aujourd’hui", async () => {
    server([reminder(1, { care_type_id: OTHER_TYPE, due_date: "2027-01-04" })]);
    renderApp(`/rappels?vue=calendrier&mois=2026-12&cheval=${HORSE}&type=${OTHER_TYPE}`);
    const user = userEvent.setup();
    await screen.findByRole("table", { name: "Calendrier des rappels — Décembre 2026" });
    await user.click(screen.getByRole("button", { name: "Mois suivant" }));
    expect(
      screen.getByRole("table", { name: "Calendrier des rappels — Janvier 2027" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Filtrer les rappels par cheval")).toHaveValue(HORSE);
    expect(screen.getByLabelText("Filtrer les rappels par type")).toHaveValue(OTHER_TYPE);
    expect(screen.getByText("1 rappel ce mois-ci")).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Filtrer les rappels par cheval"), OTHER_HORSE);
    expect(
      await screen.findByText("Aucun rappel pour ce mois avec les filtres actuels."),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Réinitialiser les filtres" }));
    await screen.findByText("1 rappel ce mois-ci");
    expect(screen.getByTestId("reminder-route")).toHaveTextContent("vue=calendrier&mois=2027-01");
    await user.click(screen.getByRole("button", { name: "Liste" }));
    expect(await screen.findByRole("list", { name: "Rappels" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Calendrier" }));
    expect(
      screen.getByRole("table", { name: "Calendrier des rappels — Janvier 2027" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Aujourd’hui" }));
    expect(
      screen.getByRole("table", {
        name: `Calendrier des rappels — ${calendarMonthLabel(calendarToday().slice(0, 7))}`,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: new RegExp(`Voir les rappels du .* : 0 rappels`),
        current: "date",
      }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it.each([false, true])(
    "ajoute puis déplace un rappel depuis le calendrier de la fiche sans perdre les filtres des soins (lecture différée : %s)",
    async (deferredRead) => {
      const api = server();
      renderApp(
        `/mes-chevaux/${HORSE}?onglet=rappels&type=${TYPE}&q=notes&rappel_vue=calendrier&rappel_mois=2026-10&rappel_type=${OTHER_TYPE}`,
      );
      await screen.findByRole("table", { name: "Calendrier des rappels — Octobre 2026" });
      const user = await openForm();
      expect(screen.getByLabelText("Cheval concerné")).toHaveValue(HORSE);
      expect(screen.getByLabelText("Cheval concerné")).toBeDisabled();
      expect(screen.getByLabelText("Type de soin")).toHaveValue(OTHER_TYPE);
      expect(screen.getByRole("button", { name: "Mois suivant" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Liste" })).toBeDisabled();
      fireEvent.change(screen.getByLabelText("Date du prochain soin"), {
        target: { value: "2026-10-29" },
      });
      const reload = deferred();
      if (deferredRead) api.state.readGate = reload.promise;
      await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
      await screen.findByText("Le rappel a été ajouté.");
      // Le retrait du filtre recrée le calendrier ; attendre cette instance et ses
      // données avant de sélectionner un jour, même si la notification est déjà visible.
      await waitFor(() =>
        expect(screen.getByLabelText("Filtrer les rappels par type")).toHaveValue(""),
      );
      if (deferredRead) {
        expect(
          screen.getByRole("button", {
            name: "Voir les rappels du jeudi 29 octobre 2026 : 0 rappels",
          }),
        ).toBeDisabled();
        await act(async () => {
          api.state.readGate = null;
          reload.resolve();
        });
      }
      await waitFor(() =>
        expect(
          screen.getByRole("button", {
            name: "Voir les rappels du jeudi 29 octobre 2026 : 1 rappel",
          }),
        ).toBeEnabled(),
      );
      await user.click(
        screen.getByRole("button", {
          name: "Voir les rappels du jeudi 29 octobre 2026 : 1 rappel",
        }),
      );
      const agenda = await screen.findByRole("region", {
        name: "Rappels du jeudi 29 octobre 2026",
      });
      expect(within(agenda).queryByText("Cheval", { exact: true })).not.toBeInTheDocument();
      await user.click(
        await within(agenda).findByRole("button", { name: "Modifier le rappel Vaccin de Serein" }),
      );
      fireEvent.change(screen.getByLabelText("Date du prochain soin"), {
        target: { value: "2026-11-01" },
      });
      await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
      await screen.findByText("Le rappel a été modifié.");
      await waitFor(() =>
        expect(
          screen.getByRole("button", {
            name: "Voir les rappels du jeudi 29 octobre 2026 : 0 rappels",
          }),
        ).toBeEnabled(),
      );
      expect(screen.getByTestId("reminder-route")).toHaveTextContent(
        `onglet=rappels&type=${TYPE}&q=notes&rappel_vue=calendrier&rappel_mois=2026-10`,
      );
      await user.click(screen.getByRole("button", { name: "Mois suivant" }));
      expect(
        await screen.findByRole("button", {
          name: "Voir les rappels du dimanche 1 novembre 2026 : 1 rappel",
        }),
      ).toBeInTheDocument();
      expect(writes(api)).toHaveLength(1);
      // L'unique rappel de la fiche vient directement du mois filtré.
      expect(api.calls.some((call) => call.path === "/api/care-reminders")).toBe(false);
      expect(
        api.calls
          .filter((call) => call.path === "/api/care-reminders/calendar")
          .every((call) => new URLSearchParams(call.search).get("horse_id") === HORSE),
      ).toBe(true);
    },
  );

  it("masque le calendrier et les échéances en cache lorsqu’une lecture devient interdite", async () => {
    const api = server([1, 2, 3].map((index) => reminder(index, { due_date: "2026-10-29" })));
    const client = renderApp("/rappels?vue=calendrier&mois=2026-10");
    await screen.findByRole("table", { name: "Calendrier des rappels — Octobre 2026" });
    await userEvent.setup().click(
      await screen.findByRole("link", {
        name: /autre : tous les rappels du jeudi 29 octobre 2026/,
      }),
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    api.state.failures["/api/care-reminders/calendar"] = 403;
    await act(async () => {
      await client.invalidateQueries({ queryKey: reminderKeys.all(OWNER) });
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Vous n’avez pas accès à ces rappels.",
    );
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /Rappels du/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it.each([
    ["0001-01", "Mois précédent"],
    ["9999-12", "Mois suivant"],
  ])("bloque la navigation au bord du calendrier : %s", async (month, button) => {
    server();
    renderApp(`/rappels?vue=calendrier&mois=${month}`);
    await screen.findByRole("table");
    expect(screen.getByRole("button", { name: button })).toBeDisabled();
  });

  it("remplace un mois invalide par le mois courant sans perdre les filtres", async () => {
    server();
    renderApp(`/rappels?vue=calendrier&mois=2026-99&cheval=${HORSE}`);
    await screen.findByRole("table", {
      name: `Calendrier des rappels — ${calendarMonthLabel(calendarToday().slice(0, 7))}`,
    });
    expect(screen.getByLabelText("Filtrer les rappels par cheval")).toHaveValue(HORSE);
  });

  it("personnalise le rappel depuis l’onglet du cheval puis retrouve le réglage général après suppression", async () => {
    const api = server();
    const rule: GeneralReminder = {
      id: "11111111-1111-4111-8111-111111111111",
      revision: REVISION,
      care_type_id: OTHER_TYPE,
      frequency_interval: 1,
      frequency_unit: "years",
      created_at: "2020-01-01T10:00:00Z",
      updated_at: "2020-01-01T10:00:00Z",
    };
    api.state.general = [rule];
    api.state.schedules[`${HORSE}|${OTHER_TYPE}|1|years`] = {
      last_care_date: "2026-03-01",
      due_date: "2027-03-01",
      calculation_error: null,
    };
    api.state.schedules[`${HORSE}|${OTHER_TYPE}|6|months`] = {
      last_care_date: "2026-03-01",
      due_date: "2026-09-01",
      calculation_error: null,
    };
    const client = renderApp(
      `/mes-chevaux/${HORSE}?onglet=rappels&q=brouillon&type=${TYPE}&rappel_type=${OTHER_TYPE}`,
    );
    const user = userEvent.setup();
    expect(await screen.findByRole("tab", { name: "Rappels" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const list = await screen.findByRole("list", { name: "Rappels" });
    expect(list).toHaveTextContent("Automatique");
    expect(list).toHaveTextContent("1 mars 2027");
    expect(within(list).queryByText("Cheval", { exact: true })).not.toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "Personnaliser le rappel Vaccin de Serein" }),
    );
    expect(screen.getByLabelText("Cheval concerné")).toHaveValue(HORSE);
    expect(screen.getByLabelText("Cheval concerné")).toBeDisabled();
    expect(
      within(screen.getByLabelText("Cheval concerné")).queryByRole("option", {
        name: "Tous les chevaux",
      }),
    ).not.toBeInTheDocument();
    await user.clear(screen.getByLabelText("Rappel après"));
    await user.type(screen.getByLabelText("Rappel après"), "6");
    await user.selectOptions(screen.getByLabelText("Unité de fréquence"), "months");
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    await screen.findByText("Le rappel a été ajouté.");
    expect(writes(api)).toHaveLength(1);
    expect(api.state.general).toEqual([rule]);
    const updated = api.state.horses[0]!;
    expect(updated.revision).not.toBe(horse.revision);
    await waitFor(() =>
      expect(client.getQueryData(horseKeys.detail(OWNER, HORSE))).toEqual(updated),
    );
    expect(screen.getByTestId("reminder-route")).toHaveTextContent(
      `onglet=rappels&q=brouillon&type=${TYPE}`,
    );
    const specificList = await screen.findByRole("list", { name: "Rappels" });
    expect(specificList).toHaveTextContent("Automatique");
    expect(specificList).toHaveTextContent("1 septembre 2026");
    await user.click(screen.getByRole("button", { name: "Configurer le rappel Vaccin de Serein" }));
    await user.click(screen.getByRole("button", { name: "Désactiver le rappel" }));
    expect(
      screen.getByText(/Le rappel spécifique sera retiré et le rappel général s’appliquera/),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Confirmer la désactivation" }));
    await screen.findByText("Le rappel a été désactivé.");
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Personnaliser le rappel Vaccin de Serein" }),
      ).toBeInTheDocument(),
    );
    expect(screen.getByRole("list", { name: "Rappels" })).toHaveTextContent("1 mars 2027");
    expect(
      within(screen.getByRole("list", { name: "Rappels" })).getAllByRole("listitem"),
    ).toHaveLength(1);
    expect(
      api.calls
        .filter((call) => call.path === "/api/care-reminders")
        .every((call) => new URLSearchParams(call.search).get("horse_id") === HORSE),
    ).toBe(true);
  });

  it.each(["cheval", "général", "général non chargé"])(
    "refuse un nouvel ajout automatique existant (%s) sans modifier le réglage ni perdre la saisie",
    async (scope) => {
      const specific = reminder(1, {
        automatic: true,
        due_date: null,
        care_type_id: OTHER_TYPE,
        frequency_interval: 6,
        frequency_unit: "months",
      });
      const general: GeneralReminder = {
        id: "11111111-1111-4111-8111-111111111111",
        revision: REVISION,
        care_type_id: OTHER_TYPE,
        frequency_interval: 1,
        frequency_unit: "years",
        created_at: "2020-01-01T10:00:00Z",
        updated_at: "2020-01-01T10:00:00Z",
      };
      const api = server(scope === "cheval" ? [specific] : []);
      if (scope === "général") api.state.general = [general];
      const client = renderApp();
      const user = await openForm(true);
      await user.selectOptions(
        screen.getByLabelText("Cheval concerné"),
        scope === "cheval" ? HORSE : ALL_HORSES,
      );
      await user.selectOptions(screen.getByLabelText("Type de soin"), OTHER_TYPE);
      await user.clear(screen.getByLabelText("Rappel après"));
      await user.type(screen.getByLabelText("Rappel après"), "2");
      // Un autre onglet peut créer la règle après la lecture du formulaire courant.
      if (scope === "général non chargé") api.state.general = [general];
      const cached = client.getQueryData(reminderKeys.list(OWNER, "", ""));
      await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent("existe déjà");
      expect(alert).toHaveTextContent(
        scope === "cheval" ? "liste des rappels pour le modifier" : "Réglages généraux",
      );
      expect(alert).toHaveTextContent("Votre saisie est conservée");
      expect(alert).toHaveFocus();
      expect(screen.getByRole("dialog", { name: "Ajouter un rappel" })).toHaveAttribute("open");
      expect(screen.getByLabelText("Rappel après")).toHaveValue(2);
      expect(screen.getByLabelText("Unité de fréquence")).toHaveValue("years");
      expect(api.state.general).toEqual(scope === "cheval" ? [] : [general]);
      expect(api.state.records).toEqual(scope === "cheval" ? [specific] : []);
      expect(client.getQueryData(reminderKeys.list(OWNER, "", ""))).toEqual(cached);
      expect(screen.queryByText(/a été (ajouté|enregistré|modifié)/)).not.toBeInTheDocument();
      expect(api.calls.filter((call) => call.options?.method === "PUT")).toHaveLength(0);
      await user.tab();
      expect(screen.getByRole("button", { name: "Fermer" })).toHaveFocus();
      await user.click(screen.getByRole("button", { name: "Annuler" }));
      expect(screen.getByRole("button", { name: "Ajouter un rappel" })).toHaveFocus();
    },
  );

  it("permet de modifier et désactiver un réglage général sans retirer les rappels spécifiques", async () => {
    const specific = reminder(1, {
      automatic: true,
      due_date: null,
      frequency_interval: 6,
      frequency_unit: "months",
      care_type_id: OTHER_TYPE,
    });
    const api = server([specific]);
    api.state.general = [
      {
        id: "11111111-1111-4111-8111-111111111111",
        revision: REVISION,
        care_type_id: OTHER_TYPE,
        frequency_interval: 1,
        frequency_unit: "years",
        created_at: "2020-01-01T10:00:00Z",
        updated_at: "2020-01-01T10:00:00Z",
      },
    ];
    renderApp();
    const user = userEvent.setup();
    await user.click(await screen.findByText("Réglages généraux", { exact: true }));
    await user.click(
      await screen.findByRole("button", { name: "Configurer le rappel général Vaccin" }),
    );
    expect(screen.getByLabelText("Cheval concerné")).toHaveValue(ALL_HORSES);
    expect(screen.getByLabelText("Type de soin")).toBeDisabled();
    await user.clear(screen.getByLabelText("Rappel après"));
    await user.type(screen.getByLabelText("Rappel après"), "2");
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    await screen.findByText(
      "Le rappel général a été enregistré. Les rappels spécifiques sont conservés.",
    );
    expect(api.state.general[0]!.frequency_interval).toBe(2);
    expect(
      api.calls.filter((call) => call.options?.method === "PUT").map((call) => call.path),
    ).toEqual(["/api/care-reminders/general/11111111-1111-4111-8111-111111111111"]);
    expect(api.calls.some((call) => call.path === "/api/care-reminders/automatic")).toBe(false);
    expect(api.state.records.find((item) => item.id === specific.id)!.frequency_interval).toBe(6);
    await user.click(screen.getByRole("button", { name: "Configurer le rappel général Vaccin" }));
    await user.click(screen.getByRole("button", { name: "Désactiver le rappel général" }));
    await user.click(screen.getByRole("button", { name: "Confirmer la désactivation" }));
    await screen.findByText("Le rappel général a été désactivé.");
    await waitFor(() => expect(api.state.general).toHaveLength(0));
    await waitFor(() =>
      expect(
        within(screen.getByRole("list", { name: "Rappels" })).getAllByRole("listitem"),
      ).toHaveLength(1),
    );
    expect(screen.getByRole("list", { name: "Rappels" })).toHaveTextContent("Automatique");
  });

  /** Simuler deux onglets avec le même brouillon initial pour les deux types de réglage. */
  async function openReminderDraft(general: boolean) {
    const individual = reminder(1, {
      automatic: true,
      care_type_id: OTHER_TYPE,
      frequency_interval: 1,
      frequency_unit: "years",
      due_date: null,
    });
    const rule: GeneralReminder = {
      id: "11111111-1111-4111-8111-111111111111",
      revision: REVISION,
      care_type_id: OTHER_TYPE,
      frequency_interval: 1,
      frequency_unit: "years",
      created_at: individual.created_at,
      updated_at: individual.updated_at,
    };
    const api = server(general ? [] : [individual]);
    if (general) api.state.general = [rule];
    const client = renderApp();
    const user = userEvent.setup();
    if (general) await user.click(await screen.findByText("Réglages généraux", { exact: true }));
    await user.click(
      await screen.findByRole("button", {
        name: general
          ? "Configurer le rappel général Vaccin"
          : "Configurer le rappel Vaccin de Serein",
      }),
    );
    const frequency = () => screen.getByLabelText("Rappel après");
    const save = () => screen.getByRole("button", { name: "Enregistrer le rappel" });
    await user.clear(frequency());
    await user.type(frequency(), "2");

    async function changeElsewhere() {
      const revision = crypto.randomUUID();
      const updated = { revision, frequency_interval: 3, frequency_unit: "months" as const };
      if (general) api.state.general = [{ ...rule, ...updated }];
      else api.state.records = [{ ...individual, ...updated }];
      await act(async () => {
        await client.refetchQueries({
          queryKey: general ? reminderKeys.general(OWNER) : reminderKeys.list(OWNER, "", ""),
        });
      });
      return revision;
    }
    return { api, user, save, frequency, changeElsewhere };
  }

  it.each([false, true])(
    "bloque une désactivation périmée jusqu’à relecture et nouvelle confirmation (général %s)",
    async (general) => {
      const { api, user, save, frequency, changeElsewhere } = await openReminderDraft(general);
      const disable = () =>
        screen.getByRole("button", {
          name: general ? "Désactiver le rappel général" : "Désactiver le rappel",
        });
      const confirm = "Confirmer la désactivation";
      const requests = () => api.calls.filter((call) => call.options?.method === "DELETE");
      await user.click(disable());
      const revision = await changeElsewhere();
      await user.click(screen.getByRole("button", { name: confirm }));
      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent("Ce rappel a été modifié ailleurs");
      expect(alert).toHaveFocus();
      expect(frequency()).toHaveValue(2);
      expect(requests()[0]?.options?.headers).toMatchObject({
        "X-Revision": REVISION,
        "X-CSRF-Token": SESSION.csrf_token,
      });
      expect(requests()[0]?.options?.body).toBeUndefined();
      expect((general ? api.state.general : api.state.records)[0]?.revision).toBe(revision);

      // La saisie reste consultable, mais changer une valeur ne renouvelle
      // pas la révision et ne permet pas de contourner le conflit.
      await user.selectOptions(screen.getByLabelText("Unité de fréquence"), "weeks");
      expect(save()).toBeDisabled();
      expect(disable()).toBeDisabled();
      expect(screen.queryByRole("button", { name: confirm })).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Recharger et remplacer ma saisie" }));
      await waitFor(() => expect(frequency()).toHaveValue(3));
      expect(requests()).toHaveLength(1);
      expect(screen.queryByRole("button", { name: confirm })).not.toBeInTheDocument();
      await user.click(disable());
      await user.click(screen.getByRole("button", { name: confirm }));
      await screen.findByText(
        general ? "Le rappel général a été désactivé." : "Le rappel a été désactivé.",
      );
      expect(requests()).toHaveLength(2);
      expect(requests()[1]?.options?.headers).toMatchObject({ "X-Revision": revision });
    },
  );

  it.each([false, true])(
    "conserve le brouillon et relit le réglage avant un nouvel enregistrement (général : %s)",
    async (general) => {
      const { api, user, save, frequency, changeElsewhere } = await openReminderDraft(general);
      const revision = await changeElsewhere();
      await user.click(save());
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Ce rappel a été modifié ailleurs",
      );
      expect(frequency()).toHaveValue(2);
      expect(save()).toBeDisabled();
      await user.selectOptions(screen.getByLabelText("Unité de fréquence"), "weeks");
      expect(save()).toBeDisabled();

      await user.click(screen.getByRole("button", { name: "Recharger et remplacer ma saisie" }));
      await waitFor(() => expect(frequency()).toHaveValue(3));
      expect(screen.getByLabelText("Unité de fréquence")).toHaveValue("months");
      await user.clear(frequency());
      await user.type(frequency(), "4");
      await user.click(save());
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      const updates = api.calls
        .filter((call) => call.options?.method === "PUT")
        .map((call) => JSON.parse(String(call.options?.body)));
      expect(updates).toEqual([
        expect.objectContaining({
          revision: REVISION,
          frequency_interval: 2,
          frequency_unit: "years",
        }),
        expect.objectContaining({ revision, frequency_interval: 4, frequency_unit: "months" }),
      ]);
    },
  );

  it("configure tous les chevaux avec un seul POST et une date calculée pour chacun", async () => {
    const existing = reminder(1, {
      automatic: true,
      care_type_id: OTHER_TYPE,
      frequency_interval: 6,
      frequency_unit: "weeks",
      last_care_date: "2024-02-29",
      due_date: "2024-04-11",
    });
    const manual = reminder(2, { care_type_id: OTHER_TYPE });
    const api = server([existing, manual]);
    api.state.schedules[`${HORSE}|${OTHER_TYPE}|1|years`] = {
      last_care_date: "2024-02-29",
      due_date: "2025-02-28",
      calculation_error: null,
    };
    renderApp(`/rappels?cheval=${HORSE}&type=${OTHER_TYPE}`);
    const user = await openForm(true);
    await user.selectOptions(screen.getByLabelText("Cheval concerné"), ALL_HORSES);
    const preview = await screen.findByRole("list", {
      name: "Aperçu des rappels de tous les chevaux",
    });
    expect(preview).toHaveTextContent("Serein");
    expect(preview).toHaveTextContent("11 avril 2024");
    expect(preview).toHaveTextContent("Rappel spécifique conservé");
    expect(preview).toHaveTextContent("Aurore");
    expect(preview).toHaveTextContent("En attente du premier soin");
    const gate = deferred();
    api.state.writeGate = gate.promise;
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    await waitFor(() =>
      expect(api.calls.some((call) => call.path === "/api/care-reminders/automatic")).toBe(true),
    );
    expect(screen.queryByText(/Le rappel général a été enregistré/)).not.toBeInTheDocument();
    await act(async () => gate.resolve());
    await screen.findByText(
      "Le rappel général a été enregistré. Les rappels spécifiques sont conservés.",
    );
    const batch = api.calls.find((call) => call.path === "/api/care-reminders/automatic")!;
    expect(JSON.parse(String(batch.options!.body))).toEqual({
      care_type_id: OTHER_TYPE,
      frequency_interval: 1,
      frequency_unit: "years",
    });
    expect(new Headers(batch.options!.headers).get("X-CSRF-Token")).toBe(SESSION.csrf_token);
    expect(writes(api)).toHaveLength(0);
    expect(api.state.records).toHaveLength(3);
    expect(api.state.records.find((item) => item.id === existing.id)!.frequency_unit).toBe("weeks");
    expect(api.state.records.find((item) => item.id === manual.id)).toEqual(manual);
    expect(screen.getByLabelText("Filtrer les rappels par cheval")).toHaveValue("");
    const list = await screen.findByRole("list", { name: "Rappels" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(list).toHaveTextContent("Serein");
    expect(list).toHaveTextContent("Aurore");
  });

  it("applique à tous les chevaux une configuration automatique existante", async () => {
    const configured = reminder(1, {
      automatic: true,
      care_type_id: OTHER_TYPE,
      frequency_interval: 1,
      frequency_unit: "years",
      due_date: null,
    });
    const api = server([configured]);
    renderApp();
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: "Configurer le rappel Vaccin de Serein" }),
    );
    await user.selectOptions(screen.getByLabelText("Cheval concerné"), ALL_HORSES);
    expect(screen.queryByRole("button", { name: "Désactiver le rappel" })).not.toBeInTheDocument();
    expect(
      await screen.findByText(/Les rappels spécifiques à un cheval restent prioritaires/),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    await screen.findByText(
      "Le rappel général a été enregistré. Les rappels spécifiques sont conservés.",
    );
    expect(api.state.records).toHaveLength(2);
    expect(api.state.records.find((item) => item.horse_id === HORSE)!.id).toBe(configured.id);
  });

  it("réserve la sélection de tous les chevaux aux rappels automatiques", async () => {
    server();
    renderApp();
    await openForm();
    const form = screen.getByRole("form", { name: "Ajouter un rappel" });
    expect(
      within(form).queryByRole("option", { name: "Tous les chevaux" }),
    ).not.toBeInTheDocument();
  });

  it("conserve tous les paramètres après une panne de l'écriture groupée", async () => {
    const api = server();
    renderApp();
    const user = await openForm(true);
    await user.selectOptions(screen.getByLabelText("Cheval concerné"), ALL_HORSES);
    await user.selectOptions(screen.getByLabelText("Type de soin"), OTHER_TYPE);
    api.state.writeFailure = 503;
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Votre saisie est conservée");
    expect(screen.getByLabelText("Cheval concerné")).toHaveValue(ALL_HORSES);
    expect(api.state.records).toHaveLength(0);
    api.state.writeFailure = 0;
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    await screen.findByText(
      "Le rappel général a été enregistré. Les rappels spécifiques sont conservés.",
    );
  });

  it("explique le refus de la règle générale quand le dernier cheval disparaît", async () => {
    const api = server();
    api.state.horses = [horse];
    renderApp();
    const user = await openForm(true);
    await user.selectOptions(screen.getByLabelText("Cheval concerné"), ALL_HORSES);
    await user.selectOptions(screen.getByLabelText("Type de soin"), OTHER_TYPE);
    const save = screen.getByRole("button", { name: "Enregistrer le rappel" });
    api.state.horses = [];
    await user.click(save);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Il ne reste aucun cheval dans le carnet",
    );
    expect(screen.getByLabelText("Type de soin")).toHaveValue(OTHER_TYPE);
    expect(save).toBeDisabled();
    expect(api.state.general).toHaveLength(0);
    expect(api.calls.filter((call) => call.path === "/api/care-reminders/automatic")).toHaveLength(
      1,
    );
  });

  it("vérifie la liste actuelle si un cheval disparaît pendant l'ajout d'une règle générale", async () => {
    const api = server();
    const client = renderApp();
    const user = await openForm(true);
    await user.selectOptions(screen.getByLabelText("Cheval concerné"), ALL_HORSES);
    await user.selectOptions(screen.getByLabelText("Type de soin"), OTHER_TYPE);
    // Le formulaire connaît deux chevaux. Au moment du POST il n'en reste qu'un.
    api.state.horses = [horse];
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    await screen.findByText(/Le rappel général a été enregistré/);
    expect(client.getQueryData(horseKeys.options(OWNER))).toEqual([
      { id: HORSE, name: horse.name },
    ]);
    expect(api.calls.filter((call) => call.path === "/api/care-reminders/automatic")).toHaveLength(
      1,
    );
    expect(api.state.general).toHaveLength(1);
  });

  it("ne confirme pas un lot qui omet un cheval de la sélection", async () => {
    const api = server();
    api.state.partialBatch = true;
    renderApp();
    const user = await openForm(true);
    await user.selectOptions(screen.getByLabelText("Cheval concerné"), ALL_HORSES);
    await user.selectOptions(screen.getByLabelText("Type de soin"), OTHER_TYPE);
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("réponse inattendue");
    expect(screen.queryByText(/Le rappel général a été enregistré/)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Cheval concerné")).toHaveValue(ALL_HORSES);
  });

  it("ignore une écriture groupée tardive après déconnexion", async () => {
    const api = server();
    const client = renderApp();
    const user = await openForm(true);
    await user.selectOptions(screen.getByLabelText("Cheval concerné"), ALL_HORSES);
    await user.selectOptions(screen.getByLabelText("Type de soin"), OTHER_TYPE);
    const gate = deferred();
    api.state.writeGate = gate.promise;
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    await waitFor(() =>
      expect(api.calls.some((call) => call.path === "/api/care-reminders/automatic")).toBe(true),
    );
    await user.click(screen.getByRole("button", { name: "Se déconnecter" }));
    await screen.findByRole("heading", { name: "Bienvenue." });
    await act(async () => gate.resolve());
    expect(client.getQueryCache().findAll({ queryKey: reminderKeys.all(OWNER) })).toHaveLength(0);
    expect(screen.queryByText(/Le rappel général a été enregistré/)).not.toBeInTheDocument();
  });

  it("mélange les deux modes par échéance pour le même cheval et type, avec des lignes cliquables", async () => {
    server([
      reminder(1, {
        automatic: true,
        care_type_id: OTHER_TYPE,
        frequency_interval: 1,
        frequency_unit: "years",
        last_care_date: "2024-02-29",
        due_date: "2025-02-28",
      }),
      reminder(2, {
        care_type_id: OTHER_TYPE,
        due_date: "2026-10-20",
        frequency_interval: 6,
        frequency_unit: "weeks",
      }),
      reminder(3, {
        automatic: true,
        care_type_id: TYPE,
        frequency_interval: 1,
        frequency_unit: "years",
        last_care_date: "2026-03-01",
        due_date: "2027-03-01",
      }),
    ]);
    renderApp();
    const list = await screen.findByRole("list", { name: "Rappels" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("28 février 2025");
    expect(rows[0]).toHaveTextContent("Automatique");
    expect(rows[1]).toHaveTextContent("20 octobre 2026");
    expect(rows[1]).toHaveTextContent("Ponctuel");
    expect(rows[2]).toHaveTextContent("1 mars 2027");
    expect(rows[2]).toHaveTextContent("Automatique");
    expect(list).not.toHaveTextContent("Fréquence");
    expect(
      screen.queryByRole("heading", { name: /Rappels automatiques|Rappels ponctuels/ }),
    ).not.toBeInTheDocument();
    const user = userEvent.setup();
    const automaticRow = within(rows[0]!).getByRole("button", {
      name: "Configurer le rappel Vaccin de Serein",
    });
    automaticRow.focus();
    await user.keyboard("{Enter}");
    expect(
      screen.getByRole("form", { name: "Configurer le rappel automatique" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Annuler" }));
    expect(automaticRow).toHaveFocus();
    await user.click(
      within(rows[1]!).getByRole("button", { name: "Modifier le rappel Vaccin de Serein" }),
    );
    expect(screen.getByRole("form", { name: "Modifier le rappel ponctuel" })).toBeInTheDocument();
  });

  it("filtre la liste commune, préremplit l'ajout unique et affiche un seul état vide", async () => {
    server([
      reminder(1, {
        automatic: true,
        due_date: null,
        frequency_interval: 1,
        frequency_unit: "years",
      }),
      reminder(2),
      reminder(3, { horse_id: OTHER_HORSE, care_type_id: OTHER_TYPE }),
    ]);
    renderApp();
    await screen.findByRole("list", { name: "Rappels" });
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText("Filtrer les rappels par cheval"), OTHER_HORSE);
    await user.selectOptions(screen.getByLabelText("Filtrer les rappels par type"), OTHER_TYPE);
    const list = await screen.findByRole("list", { name: "Rappels" });
    await waitFor(() =>
      expect(
        within(screen.getByRole("list", { name: "Rappels" })).getAllByRole("listitem"),
      ).toHaveLength(1),
    );
    expect(list).toHaveTextContent("Aurore");
    expect(list).not.toHaveTextContent("Serein");
    await openForm(true);
    expect(screen.getByLabelText("Cheval concerné")).toHaveValue(OTHER_HORSE);
    expect(screen.getByLabelText("Type de soin")).toHaveValue(OTHER_TYPE);
    expect(screen.queryByLabelText("Date du prochain soin")).not.toBeInTheDocument();
    expect(
      screen.getByRole("form", {
        name: "Ajouter un rappel",
      }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("form")).toHaveLength(1);
    expect(screen.getByRole("radio", { name: "Automatique" })).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Annuler" }));
    await user.selectOptions(screen.getByLabelText("Filtrer les rappels par type"), TYPE);
    expect(await screen.findByText("Aucun rappel pour cette sélection.")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Rappels" })).not.toBeInTheDocument();
  });

  it("prévisualise puis enregistre un vaccin un an après le dernier soin sans date saisie", async () => {
    const api = server();
    api.state.schedules[`${HORSE}|${OTHER_TYPE}|1|years`] = {
      last_care_date: "2024-02-29",
      due_date: "2025-02-28",
      calculation_error: null,
    };
    renderApp();
    const user = await openForm(true);
    await user.selectOptions(screen.getByLabelText("Cheval concerné"), HORSE);
    await user.selectOptions(screen.getByLabelText("Type de soin"), OTHER_TYPE);
    expect(screen.queryByLabelText("Date du prochain soin")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Rappel après")).toHaveValue(1);
    expect(screen.getByLabelText("Unité de fréquence")).toHaveValue("years");
    const form = screen.getByRole("form", { name: "Ajouter un rappel" });
    expect(await within(form).findByText("28 février 2025")).toBeInTheDocument();
    expect(form).toHaveTextContent("Dernier soin : 29 février 2024");
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    await screen.findByText("Le rappel a été ajouté.");
    expect(JSON.parse(String(writes(api)[0]!.options!.body))).toEqual({
      care_type_id: OTHER_TYPE,
      automatic: true,
      due_date: null,
      frequency_interval: 1,
      frequency_unit: "years",
    });
    const list = await screen.findByRole("list", { name: "Rappels" });
    expect(list).toHaveTextContent("Automatique");
    expect(list).toHaveTextContent("28 février 2025");
    expect(api.state.records[0]!.frequency_interval).toBe(1);
    expect(api.state.records).toHaveLength(1);
  });

  it("garde un réglage en attente du premier soin et ignore un ancien aperçu d'un autre cheval", async () => {
    const api = server();
    const gate = deferred();
    api.state.previewGate = gate.promise;
    api.state.schedules[`${HORSE}|${OTHER_TYPE}|1|years`] = {
      last_care_date: "2024-01-01",
      due_date: "2025-01-01",
      calculation_error: null,
    };
    renderApp();
    const user = await openForm(true);
    await user.selectOptions(screen.getByLabelText("Cheval concerné"), HORSE);
    await user.selectOptions(screen.getByLabelText("Type de soin"), OTHER_TYPE);
    await waitFor(() =>
      expect(
        api.calls.some((call) => call.path === `/api/horses/${HORSE}/care-reminders/preview`),
      ).toBe(true),
    );
    api.state.previewGate = null;
    await user.selectOptions(screen.getByLabelText("Cheval concerné"), OTHER_HORSE);
    await screen.findByText(/En attente du premier soin :/);
    await act(async () => gate.resolve());
    expect(screen.queryByText("1 janvier 2025")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    await screen.findByText("Le rappel a été ajouté.");
    expect(screen.getByRole("list", { name: "Rappels" })).toHaveTextContent(
      "En attente du premier soin",
    );
    expect(api.state.records[0]!.horse_id).toBe(OTHER_HORSE);
    expect(api.state.records[0]!.due_date).toBeNull();
  });

  it("valide la durée automatique et ouvre un formulaire ponctuel indépendant après annulation", async () => {
    const api = server();
    renderApp();
    const user = await openForm(true);
    await fillForm(user);
    fireEvent.change(screen.getByLabelText("Rappel après"), { target: { value: "1.5" } });
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    expect(screen.getByLabelText("Rappel après")).toHaveFocus();
    expect(writes(api)).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Annuler" }));
    expect(screen.getByRole("button", { name: "Ajouter un rappel" })).toHaveFocus();
    await openForm();
    await fillForm(user);
    expect(screen.queryByLabelText("Rappel après")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    await screen.findByText("Le rappel a été ajouté.");
    expect(api.state.records[0]!.automatic).toBe(false);
    expect(api.state.records[0]!.frequency_interval).toBeNull();
  });

  it("modifie une règle dans les listes filtrées sans créer de doublon", async () => {
    const saved = reminder(1, {
      automatic: true,
      care_type_id: OTHER_TYPE,
      frequency_interval: 1,
      frequency_unit: "years",
      last_care_date: "2024-02-29",
      due_date: "2025-02-28",
    });
    const api = server([saved]);
    api.state.schedules[`${HORSE}|${OTHER_TYPE}|1|years`] = {
      last_care_date: "2024-02-29",
      due_date: "2025-02-28",
      calculation_error: null,
    };
    api.state.schedules[`${HORSE}|${TYPE}|6|months`] = {
      last_care_date: "2024-01-31",
      due_date: "2024-07-31",
      calculation_error: null,
    };
    const client = renderApp(`/rappels?type=${OTHER_TYPE}`);
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: "Configurer le rappel Vaccin de Serein" }),
    );
    expect(screen.getByLabelText("Cheval concerné")).toBeEnabled();
    expect(screen.getByLabelText("Rappel après")).toHaveValue(1);
    await user.selectOptions(screen.getByLabelText("Type de soin"), TYPE);
    await user.clear(screen.getByLabelText("Rappel après"));
    await user.type(screen.getByLabelText("Rappel après"), "6");
    await user.selectOptions(screen.getByLabelText("Unité de fréquence"), "months");
    expect(
      await within(
        screen.getByRole("form", { name: "Configurer le rappel automatique" }),
      ).findByText("31 juillet 2024"),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    await screen.findByText("Le rappel a été modifié.");
    expect(api.state.records).toHaveLength(1);
    expect(api.state.records[0]!.id).toBe(saved.id);
    expect(
      client.getQueryData<{ items: CareReminder[] }>(reminderKeys.list(OWNER, "", OTHER_TYPE))
        ?.items ?? [],
    ).toEqual([]);
    expect(await screen.findByRole("list", { name: "Rappels" })).toHaveTextContent("Automatique");
  });

  it.each([false, true])(
    "conserve le brouillon si l’autre onglet a déjà désactivé le rappel (général %s)",
    async (general) => {
      const { api, user, save, frequency } = await openReminderDraft(general);
      const disable = screen.getByRole("button", {
        name: general ? "Désactiver le rappel général" : "Désactiver le rappel",
      });
      await user.click(disable);
      api.state.records = [];
      api.state.general = [];
      await user.click(screen.getByRole("button", { name: "Confirmer la désactivation" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("Ce rappel est introuvable");
      expect(frequency()).toHaveValue(2);
      expect(disable).toBeDisabled();
      expect(save()).toBeDisabled();
      expect(screen.queryByText(/a été désactivé/)).not.toBeInTheDocument();
      expect(api.calls.filter((call) => call.options?.method === "DELETE")).toHaveLength(1);
      await user.click(screen.getByRole("button", { name: "Annuler" }));
      await waitFor(() =>
        expect(
          screen.queryByRole("button", { name: /Configurer le rappel/ }),
        ).not.toBeInTheDocument(),
      );
    },
  );

  it.each([false, true])(
    "préserve le brouillon quand le cheval disparaît pendant l'ajout du rappel (automatique %s)",
    async (automatic) => {
      const api = server();
      renderApp();
      const user = await openForm(automatic);
      await fillForm(user);
      const gate = deferred();
      api.state.writeGate = gate.promise;
      const save = screen.getByRole("button", { name: "Enregistrer le rappel" });
      await user.click(save);
      await waitFor(() => expect(writes(api)).toHaveLength(1));
      api.state.horses = api.state.horses.filter((item) => item.id !== HORSE);
      await act(async () => gate.resolve());

      expect(await screen.findByRole("alert")).toHaveTextContent("Ce cheval est introuvable");
      const choice = screen.getByLabelText("Cheval concerné");
      expect(choice).toHaveValue(HORSE);
      expect(screen.getByLabelText("Type de soin")).toHaveValue(TYPE);
      expect(api.state.records).toHaveLength(0);
      expect(screen.queryByText("Le rappel a été ajouté.")).not.toBeInTheDocument();
      expect(save).toBeDisabled();

      // Changer le cheval conserve les champs et n'envoie rien sans validation.
      await user.selectOptions(choice, OTHER_HORSE);
      expect(writes(api)).toHaveLength(1);
      await user.click(save);
      await screen.findByText("Le rappel a été ajouté.");
      expect(writes(api)).toHaveLength(2);
      expect(api.state.records[0]).toMatchObject({ horse_id: OTHER_HORSE, automatic });
    },
  );

  it("attend la désactivation confirmée et conserve les autres rappels", async () => {
    const api = server([reminder(1), reminder(2, { horse_id: OTHER_HORSE })]);
    renderApp();
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: "Modifier le rappel Maréchal de Serein" }),
    );
    await user.click(screen.getByRole("button", { name: "Désactiver le rappel" }));
    expect(api.calls.some((call) => call.options?.method === "DELETE")).toBe(false);
    api.state.writeFailure = 503;
    await user.click(screen.getByRole("button", { name: "Confirmer la désactivation" }));
    await screen.findByRole("alert");
    expect(api.state.records).toHaveLength(2);
    expect(screen.getByRole("list", { name: "Rappels" })).toHaveTextContent("Serein");
    api.state.writeFailure = 0;
    const gate = deferred();
    api.state.writeGate = gate.promise;
    await user.click(screen.getByRole("button", { name: "Confirmer la désactivation" }));
    await screen.findByText("Désactivation du rappel…");
    expect(screen.queryByText("Le rappel a été désactivé.")).not.toBeInTheDocument();
    await act(async () => gate.resolve());
    await screen.findByText("Le rappel a été désactivé.");
    expect(api.state.records).toHaveLength(1);
    expect(screen.getByRole("list", { name: "Rappels" })).not.toHaveTextContent("Serein");
  });

  it("conserve le réglage lorsqu'une autre règle automatique existe déjà", async () => {
    const api = server();
    api.state.writeFailure = 409;
    renderApp();
    const user = await openForm(true);
    await fillForm(user);
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Ouvrez-le dans la liste des rappels pour le modifier",
    );
    expect(screen.getByLabelText("Rappel après")).toHaveValue(1);
    expect(api.state.records).toHaveLength(0);
  });

  it("permet de reprendre un aperçu indisponible sans perdre les paramètres", async () => {
    const api = server();
    const path = `/api/horses/${HORSE}/care-reminders/preview`;
    api.state.failures[path] = 503;
    renderApp();
    const user = await openForm(true);
    await fillForm(user);
    await screen.findByRole("button", { name: "Réessayer le calcul" });
    expect(screen.getByLabelText("Rappel après")).toHaveValue(1);
    api.state.failures[path] = 0;
    await user.click(screen.getByRole("button", { name: "Réessayer le calcul" }));
    expect(await screen.findByText(/En attente du premier soin :/)).toBeInTheDocument();
  });

  it("conserve le type et la date lorsque plusieurs champs changent dans le même rendu", async () => {
    const api = server();
    renderApp();
    const user = await openForm();
    await user.selectOptions(screen.getByLabelText("Cheval concerné"), HORSE);
    act(() => {
      fireEvent.change(screen.getByLabelText("Type de soin"), { target: { value: TYPE } });
      fireEvent.change(screen.getByLabelText("Date du prochain soin"), {
        target: { value: "2099-12-31" },
      });
    });
    expect(screen.getByLabelText("Date du prochain soin")).toHaveValue("2099-12-31");
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    await screen.findByText("Le rappel a été ajouté.");
    expect(JSON.parse(String(writes(api)[0]!.options!.body)).due_date).toBe("2099-12-31");
  });
  it("crée une échéance ponctuelle avec CSRF, attend la confirmation puis la relit", async () => {
    const api = server();
    renderApp();
    const user = await openForm();
    const dialog = screen.getByRole("dialog", { name: "Ajouter un rappel" });
    expect(screen.getByRole("radio", { name: "Ponctuel" })).toHaveFocus();
    expect(screen.getByLabelText("Filtrer les rappels par cheval")).toBeDisabled();
    await fillForm(user);
    const gate = deferred();
    api.state.writeGate = gate.promise;
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    await waitFor(() => expect(writes(api)).toHaveLength(1));
    expect(screen.queryByText("Le rappel a été ajouté.")).not.toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Rappels" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Annuler" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Fermer" })).toBeDisabled();
    expect(dialog).toHaveFocus();
    await user.tab();
    expect(dialog).toHaveFocus();
    await user.tab({ shift: true });
    expect(dialog).toHaveFocus();
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(dialog).toHaveAttribute("open");
    expect(JSON.parse(String(writes(api)[0]!.options!.body))).toEqual({
      care_type_id: TYPE,
      automatic: false,
      due_date: "2099-12-31",
      frequency_interval: null,
      frequency_unit: null,
    });
    expect(new Headers(writes(api)[0]!.options!.headers).get("X-CSRF-Token")).toBe(
      SESSION.csrf_token,
    );
    await act(async () => gate.resolve());
    await screen.findByText("Le rappel a été ajouté.");
    expect(dialog).not.toBeInTheDocument();
    expect(dialog).not.toHaveAttribute("open");
    expect(screen.getByRole("button", { name: "Ajouter un rappel" })).toHaveFocus();
    const list = await screen.findByRole("list", { name: "Rappels" });
    expect(list).toHaveTextContent("Serein");
    expect(list).toHaveTextContent("31 décembre 2099");
    expect(within(list).queryByText("Fréquence")).not.toBeInTheDocument();
    expect(list).toHaveTextContent("À venir");
    await user.click(screen.getByRole("link", { name: "Mon compte" }));
    await screen.findByRole("heading", { name: /^Bonjour/ });
    await user.click(screen.getByRole("link", { name: "Rappels" }));
    expect(await screen.findByRole("list", { name: "Rappels" })).toHaveTextContent(
      "31 décembre 2099",
    );
  });

  it("valide les champs et la fréquence automatique sans accepter de fraction", async () => {
    const api = server();
    renderApp();
    const user = await openForm(true);
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    expect(screen.getByLabelText("Cheval concerné")).toHaveFocus();
    expect(writes(api)).toHaveLength(0);
    await fillForm(user);
    await user.type(screen.getByLabelText("Rappel après"), "1.5");
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    expect(screen.getByLabelText("Rappel après")).toHaveFocus();
    expect(screen.getByText("Saisissez un nombre entier entre 1 et 999.")).toBeInTheDocument();
    expect(writes(api)).toHaveLength(0);
    await user.clear(screen.getByLabelText("Rappel après"));
    await user.type(screen.getByLabelText("Rappel après"), "6");
    await user.selectOptions(screen.getByLabelText("Unité de fréquence"), "weeks");
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    await screen.findByText("Le rappel a été ajouté.");
    expect(screen.getByRole("list", { name: "Rappels" })).toHaveTextContent("Automatique");
    expect(JSON.parse(String(writes(api)[0]!.options!.body)).frequency_unit).toBe("weeks");
  });

  it("le formulaire ponctuel ne propose aucune fréquence et garde son déclencheur après annulation", async () => {
    const api = server();
    renderApp();
    const user = await openForm();
    expect(screen.queryByLabelText("Rappel après")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Unité de fréquence")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Déclenchement du rappel")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ajouter un rappel" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Annuler" }));
    expect(screen.getByRole("button", { name: "Ajouter un rappel" })).toHaveFocus();
    expect(writes(api)).toHaveLength(0);
    await openForm();
    await fillForm(user);
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    await screen.findByText("Le rappel a été ajouté.");
    expect(JSON.parse(String(writes(api)[0]!.options!.body))).toMatchObject({
      automatic: false,
      frequency_unit: null,
      frequency_interval: null,
    });
  });

  it("combine les filtres dans l'adresse et préremplit le formulaire depuis la sélection", async () => {
    const api = server([
      reminder(1),
      reminder(2, { horse_id: OTHER_HORSE, care_type_id: OTHER_TYPE, due_date: "2020-01-01" }),
    ]);
    renderApp();
    await screen.findByRole("list", { name: "Rappels" });
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText("Filtrer les rappels par cheval"), OTHER_HORSE);
    await waitFor(() =>
      expect(screen.getByRole("list", { name: "Rappels" })).not.toHaveTextContent("Serein"),
    );
    await user.selectOptions(screen.getByLabelText("Filtrer les rappels par type"), OTHER_TYPE);
    await waitFor(() =>
      expect(
        api.calls.some(
          (call) =>
            call.search.includes(`horse_id=${OTHER_HORSE}`) &&
            call.search.includes(`care_type_id=${OTHER_TYPE}`),
        ),
      ).toBe(true),
    );
    expect(screen.getByTestId("reminder-route")).toHaveTextContent(
      `cheval=${OTHER_HORSE}&type=${OTHER_TYPE}`,
    );
    await openForm();
    expect(screen.getByLabelText("Cheval concerné")).toHaveValue(OTHER_HORSE);
    expect(screen.getByLabelText("Type de soin")).toHaveValue(OTHER_TYPE);
    await user.click(screen.getByRole("button", { name: "Annuler" }));
    await user.click(screen.getByRole("button", { name: "Réinitialiser les filtres" }));
    expect(await screen.findByRole("list", { name: "Rappels" })).toHaveTextContent("Serein");
  });

  it("restaure une adresse directe et trie les échéances avec leurs états textuels", async () => {
    server([
      reminder(1),
      reminder(2, { due_date: "2020-01-01" }),
      reminder(3, { due_date: new Date().toISOString().slice(0, 10) }),
    ]);
    renderApp(`/rappels?cheval=${HORSE}&type=${TYPE}`);
    const list = await screen.findByRole("list", { name: "Rappels" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("En retard");
    expect(rows[1]).toHaveTextContent("Aujourd’hui");
    expect(rows[2]).toHaveTextContent("À venir");
    expect(screen.getByLabelText("Filtrer les rappels par cheval")).toHaveValue(HORSE);
  });

  it.each(["cheval=inconnu", "type=inconnu"])(
    "signale une cible invalide sans charger ses rappels : %s",
    async (filter) => {
      const api = server();
      renderApp(`/rappels?${filter}`);
      await screen.findByRole("alert");
      expect(screen.getByRole("button", { name: "Ajouter un rappel" })).toBeDisabled();
      expect(api.calls.some((call) => call.path === "/api/care-reminders")).toBe(false);
      await userEvent
        .setup()
        .click(screen.getByRole("button", { name: "Réinitialiser les filtres" }));
      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Ajouter un rappel" })).toBeEnabled(),
      );
    },
  );

  it("conserve le brouillon sur 503 et guide un champ refusé sur 422", async () => {
    const api = server();
    renderApp();
    const user = await openForm(true);
    await fillForm(user);
    await user.clear(screen.getByLabelText("Rappel après"));
    await user.type(screen.getByLabelText("Rappel après"), "12");
    await user.selectOptions(screen.getByLabelText("Unité de fréquence"), "months");
    api.state.writeFailure = 503;
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Votre saisie est conservée");
    expect(screen.getByRole("dialog", { name: "Ajouter un rappel" })).toHaveAttribute("open");
    expect(screen.getByRole("button", { name: "Fermer" })).toBeEnabled();
    expect(screen.queryByLabelText("Date du prochain soin")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Rappel après")).toHaveValue(12);
    expect(writes(api)).toHaveLength(1);
    api.state.writeFailure = 422;
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    await waitFor(() => expect(screen.getByLabelText("Rappel après")).toHaveFocus());
    expect(screen.queryByText("private-field")).not.toBeInTheDocument();
    api.state.writeFailure = 0;
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    await screen.findByText("Le rappel a été ajouté.");
    expect(screen.getByRole("list", { name: "Rappels" })).toHaveTextContent("Automatique");
  });

  it.each(["malformedWrite", "wrongHorse"] as const)(
    "ne confirme pas une réponse invalide : %s",
    async (failure) => {
      const api = server();
      api.state[failure] = true;
      renderApp();
      const user = await openForm();
      await fillForm(user);
      await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("réponse inattendue");
      expect(screen.queryByText("Le rappel a été ajouté.")).not.toBeInTheDocument();
      expect(screen.getByLabelText("Date du prochain soin")).toHaveValue("2099-12-31");
    },
  );

  it("préserve un brouillon sur panne du carnet puis masque la liste et le formulaire sur refus", async () => {
    const api = server([reminder(1)]);
    const client = renderApp();
    const user = await openForm();
    const dialog = screen.getByRole("dialog", { name: "Ajouter un rappel" });
    await fillForm(user);
    api.state.failures["/api/horses/options"] = 503;
    await act(async () => {
      await client.invalidateQueries({ queryKey: ["horses", OWNER, "options"] });
    });
    await screen.findByRole("alert");
    expect(screen.getByLabelText("Date du prochain soin")).toHaveValue("2099-12-31");
    api.state.failures["/api/horses/options"] = 403;
    await act(async () => {
      await client.invalidateQueries({ queryKey: ["horses", OWNER, "options"] });
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Vous n’avez pas accès à ces rappels.",
    );
    expect(screen.queryByRole("list", { name: "Rappels" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Date du prochain soin")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(dialog).not.toHaveAttribute("open");
    expect(screen.queryByRole("button", { name: "Ajouter un rappel" })).not.toBeInTheDocument();
  });

  it("annule une ancienne lecture avant de relire la page après création confirmée", async () => {
    const api = server();
    const client = renderApp();
    const user = await openForm();
    const gate = deferred();
    api.state.readGate = gate.promise;
    act(() => {
      void client.invalidateQueries({ queryKey: reminderKeys.all(OWNER) });
    });
    await waitFor(() =>
      expect(api.calls.filter((call) => call.path === "/api/care-reminders")).toHaveLength(2),
    );
    api.state.readGate = null;
    await fillForm(user);
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    await screen.findByText("Le rappel a été ajouté.");
    expect(await screen.findByRole("list", { name: "Rappels" })).toHaveTextContent(
      "31 décembre 2099",
    );
    await act(async () => gate.resolve());
    expect(screen.getByRole("list", { name: "Rappels" })).toHaveTextContent("31 décembre 2099");
  });

  it("ignore une sauvegarde tardive après navigation et recharge le rappel au retour", async () => {
    const api = server();
    const client = renderApp();
    const user = await openForm();
    await fillForm(user);
    const gate = deferred();
    api.state.writeGate = gate.promise;
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    await waitFor(() => expect(writes(api)).toHaveLength(1));
    await user.click(screen.getByRole("link", { name: "Mon compte" }));
    await screen.findByRole("heading", { name: /^Bonjour/ });
    await act(async () => gate.resolve());
    expect(screen.queryByText("Le rappel a été ajouté.")).not.toBeInTheDocument();
    expect(client.getQueryData(reminderKeys.list(OWNER, "", ""))).toEqual({
      items: [],
      total: 0,
      offset: 0,
      limit: 25,
    });
    await user.click(screen.getByRole("link", { name: "Rappels" }));
    expect(await screen.findByRole("list", { name: "Rappels" })).toHaveTextContent("Serein");
  });

  it("ignore une sauvegarde tardive après déconnexion sans recréer de données privées", async () => {
    const api = server();
    const client = renderApp();
    const user = await openForm();
    await fillForm(user);
    const gate = deferred();
    api.state.writeGate = gate.promise;
    await user.click(screen.getByRole("button", { name: "Enregistrer le rappel" }));
    await waitFor(() => expect(writes(api)).toHaveLength(1));
    await user.click(screen.getByRole("button", { name: "Se déconnecter" }));
    await screen.findByRole("heading", { name: "Bienvenue." });
    await act(async () => gate.resolve());
    expect(screen.queryByText("Le rappel a été ajouté.")).not.toBeInTheDocument();
    expect(client.getQueryCache().findAll({ queryKey: reminderKeys.all(OWNER) })).toHaveLength(0);
  });

  it("invite à ajouter un cheval lorsque le carnet est vide", async () => {
    const api = server();
    api.state.horses = [];
    renderApp();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Ajouter un cheval" }));
    expect(screen.getByRole("dialog", { name: "Ajouter un cheval" })).toHaveAttribute("open");
    await user.click(screen.getByRole("button", { name: "Annuler" }));
    expect(screen.getByRole("button", { name: "Ajouter un rappel" })).toBeDisabled();
    expect(api.calls.some((call) => call.path === "/api/care-reminders")).toBe(false);
  });

  it("refuse l'accès direct sans session et ne charge aucun rappel", async () => {
    const api = server();
    api.state.session = null;
    renderApp();
    await screen.findByRole("heading", { name: "Bienvenue." });
    expect(api.calls.every((call) => call.path.startsWith("/api/auth/"))).toBe(true);
  });
});
