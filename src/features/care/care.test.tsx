/**
 * Exercer la liste, l'onglet cheval et le détail des soins avec session, cache et CSRF réels.
 * Les réponses HTTP sont fictives et différables ; les assertions portent sur
 * la saisie visible, les confirmations, les refus et les courses de navigation.
 *
 * Les montages traversent les vrais formulaires et adaptateurs API pour observer les corps
 * soumis et les erreurs visibles. Les promesses différées séparent volontairement l'envoi
 * de sa confirmation, notamment pendant une fermeture de modale ou un changement de
 * compte.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { beforeAll, describe, expect, it, vi } from "vitest";

import App from "../../app/App";
import { ApiError, SESSION_EXPIRED_EVENT } from "../../lib/api/client";
import type { AuthSession } from "../auth/api";
import { AuthProvider } from "../auth/AuthProvider";
import type { Horse } from "../horses/api";
import { horseKeys } from "../horses/queries";
import { reminderKeys } from "../reminders/queries";
import {
  carePriceLabel,
  CARE_PAGE_SIZE,
  getCareEvent,
  listCareEvents,
  orderCareEvents,
  parseCareEvent,
  parseCareType,
} from "./api";
import type { CareEvent, CareInput, CarePage, CareType } from "./api";
import { careKeys } from "./queries";

const OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const HORSE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const SECOND_HORSE = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const CARE = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const CSRF = "c".repeat(43);
const TYPES: CareType[] = (
  [
    ["marechal", "Maréchal"],
    ["vaccin", "Vaccin"],
    ["dentiste", "Dentiste"],
    ["osteo", "Ostéo"],
    ["vermifuge", "Vermifuge"],
    ["veterinaire", "Vétérinaire"],
    ["cure", "Cure"],
    ["autre", "Autre"],
  ] as const
).map(([code, label], index) => ({
  code,
  label,
  id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
}));
const typeId = (code: string) => TYPES.find((type) => type.code === code)!.id;
const SESSION: AuthSession = {
  user: {
    id: OWNER,
    email: "care@example.com",
    display_name: "Test",
    email_verified_at: "2026-10-10T10:00:00Z",
    role: "user",
    created_at: "2026-10-10T10:00:00Z",
  },
  csrf_token: CSRF,
  expires_at: "2027-01-01T10:00:00Z",
  idle_expires_at: "2027-01-01T10:00:00Z",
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

/** Fournir un soin complet dont chaque scénario peut changer les seules données utiles. */
function care(changes: Partial<CareEvent> = {}): CareEvent {
  return {
    id: CARE,
    horse_id: HORSE,
    care_type_id: typeId("marechal"),
    care_date: "2020-01-02",
    end_date: null,
    professional: null,
    product: null,
    notes: null,
    price: null,
    revision: CARE,
    created_at: "2020-01-03T10:00:00.000001Z",
    updated_at: "2020-01-03T10:00:00.000001Z",
    ...changes,
  };
}

/** Simuler une page serveur bornée, avec son total avant découpage. */
function carePage(events: CareEvent[], offset = 0): CarePage {
  return {
    items: orderCareEvents(events).slice(offset, offset + CARE_PAGE_SIZE),
    total: events.length,
    offset,
    limit: CARE_PAGE_SIZE,
  };
}

/** Résoudre une réponse explicitement, sans délais fixes pour les courses de requêtes. */
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

// jsdom ne fournit pas showModal et close ; le navigateur réel vérifie aussi
// le confinement natif du focus et les dimensions de cette confirmation.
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

/** Simuler les réponses, sans remplacer les composants ni les protections du transport. */
function server(initial: CareEvent[] = []) {
  const state = {
    session: SESSION as AuthSession | null,
    events: initial,
    horses: [horse],
    horsesFailure: 0,
    horseFailure: 0,
    readFailure: 0,
    catalogueFailure: 0,
    writeFailure: 0,
    writeFields: ["price", "birth_date", "inconnu"],
    malformedWrite: false,
    writeGate: null as Promise<void> | null,
    readGate: null as Promise<void> | null,
    detailGate: null as Promise<void> | null,
    // Chaque recherche du scénario décrit la réponse attendue de l'API.
    // Le double ne réimplémente pas le pliage Unicode et le filtre SQL du backend.
    searchResults: {} as Record<string, string[]>,
  };
  const calls: Array<{ path: string; search: string; options: RequestInit | undefined }> = [];
  const fetchMock = vi.fn<typeof fetch>(async (input, options) => {
    const url = new URL(String(input), "http://localhost");
    const path = url.pathname;
    const query = url.searchParams.get("q");
    const matchesSearch = (event: CareEvent) =>
      !query || state.searchResults[query]?.includes(event.id);
    const matchesPeriod = (event: CareEvent) =>
      (!url.searchParams.has("year") ||
        Number(event.care_date.slice(0, 4)) === Number(url.searchParams.get("year"))) &&
      (!url.searchParams.has("month") ||
        Number(event.care_date.slice(5, 7)) === Number(url.searchParams.get("month")));
    calls.push({ path, search: url.search, options });
    const failure = (status: number, fields: string[] = []) =>
      Response.json(
        {
          error: {
            code:
              status === 401
                ? "unauthenticated"
                : status === 404
                  ? "care_not_found"
                  : status === 422
                    ? "validation_error"
                    : "service_unavailable",
            message: "contenu privé à ne pas afficher",
            fields,
          },
        },
        { status },
      );
    if (path === "/api/auth/me") return state.session ? Response.json(state.session) : failure(401);
    if (path === "/api/auth/csrf") return Response.json({ csrf_token: CSRF });
    if (path === "/api/care-reminders")
      return Response.json({
        items: [],
        total: 0,
        offset: Number(url.searchParams.get("offset")),
        limit: 25,
      });
    if (path === "/api/auth/logout") {
      state.session = null;
      return new Response(null, { status: 204 });
    }
    if (path === "/api/care-types")
      return state.catalogueFailure ? failure(state.catalogueFailure) : Response.json(TYPES);
    const requestedHorseDetail = state.horses.find((item) => path === `/api/horses/${item.id}`);
    if (requestedHorseDetail)
      return state.horseFailure ? failure(state.horseFailure) : Response.json(requestedHorseDetail);
    if (path === "/api/horses/options")
      return state.horsesFailure
        ? failure(state.horsesFailure)
        : Response.json(state.horses.map(({ id, name }) => ({ id, name })));
    if (path === "/api/care-events") {
      const selected = url.searchParams.get("care_type_id");
      const snapshot = state.events.filter(
        (event) =>
          (!selected || event.care_type_id === selected) &&
          matchesSearch(event) &&
          matchesPeriod(event),
      );
      await state.readGate;
      return state.readFailure
        ? failure(state.readFailure)
        : Response.json(carePage(snapshot, Number(url.searchParams.get("offset"))));
    }
    const requestedHorse = state.horses.find((item) =>
      path.startsWith(`/api/horses/${item.id}/care-events`),
    );
    if (requestedHorse) {
      if (options?.method === "GET") {
        if (path !== `/api/horses/${requestedHorse.id}/care-events`) {
          const record = state.events.find(
            (event) => event.horse_id === requestedHorse.id && path.endsWith("/" + event.id),
          );
          await state.detailGate;
          return state.readFailure
            ? failure(state.readFailure)
            : record
              ? Response.json(record)
              : failure(404);
        }
        const selected = url.searchParams.get("care_type_id");
        const snapshot = state.events.filter(
          (event) =>
            event.horse_id === requestedHorse.id &&
            (!selected || event.care_type_id === selected) &&
            matchesSearch(event) &&
            matchesPeriod(event),
        );
        await state.readGate;
        return state.readFailure
          ? failure(state.readFailure)
          : Response.json(carePage(snapshot, Number(url.searchParams.get("offset"))));
      }
      await state.writeGate;
      // L'autre onglet peut avoir retiré le cheval pendant l'envoi du formulaire.
      if (options?.method === "POST" && !state.horses.some((item) => item.id === requestedHorse.id))
        return Response.json({ error: { code: "horse_not_found" } }, { status: 404 });
      if (state.writeFailure) return failure(state.writeFailure, state.writeFields);
      if (state.malformedWrite) return Response.json({ id: CARE });
      if (options?.method === "DELETE") {
        const current = state.events.find((event) => path.endsWith("/" + event.id));
        if (!current || current.horse_id !== requestedHorse.id) return failure(404);
        if (new Headers(options.headers).get("X-Revision") !== current.revision)
          return Response.json({ error: { code: "care_revision_conflict" } }, { status: 409 });
        state.events = state.events.filter((event) => event.id !== current.id);
        return new Response(null, { status: 204 });
      }
      const inputCare = JSON.parse(String(options?.body)) as CareInput & { revision?: string };
      if (options?.method === "PUT") {
        const current = state.events.find((event) => path.endsWith("/" + event.id));
        if (inputCare.revision !== current?.revision)
          return Response.json({ error: { code: "care_revision_conflict" } }, { status: 409 });
      }
      const saved = care({
        ...inputCare,
        id: options?.method === "PUT" ? (path.split("/").at(-1) ?? CARE) : CARE,
        horse_id: requestedHorse.id,
        revision: crypto.randomUUID(),
        updated_at: "2026-10-12T10:00:00Z",
      });
      state.events = [...state.events.filter((event) => event.id !== saved.id), saved];
      if (options?.method === "POST")
        state.horses = state.horses.map((item) =>
          item.id === requestedHorse.id ? { ...item, revision: crypto.randomUUID() } : item,
        );
      return Response.json(saved, { status: options?.method === "POST" ? 201 : 200 });
    }
    if (path.startsWith("/api/horses/")) return failure(404);
    throw new Error(`Route de test inattendue : ${path}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { state, calls, fetchMock };
}

/** Exposer l'adresse réelle pour vérifier les liens et la sélection du cheval. */
function CurrentRoute() {
  const location = useLocation();
  return <span data-testid="care-route">{location.pathname + location.search}</span>;
}

/** Monter l'application privée avec un cache neuf et sans reprise automatique. */
function renderApp(path = `/mes-chevaux/${HORSE}?onglet=soins`) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false, gcTime: Infinity },
    },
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

/** Ouvrir le formulaire une fois son catalogue disponible. */
async function openForm(code = "marechal") {
  const user = userEvent.setup();
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Ajouter un soin" })).toBeEnabled(),
  );
  await user.click(screen.getByRole("button", { name: "Ajouter un soin" }));
  await user.selectOptions(screen.getByLabelText("Type de soin"), typeId(code));
  fireEvent.change(screen.getByLabelText(code === "cure" ? "Date de début" : "Date du soin"), {
    target: { value: "2020-01-02" },
  });
  return user;
}

describe("Onglet soins de la fiche cheval", () => {
  it("conserve dans les sélecteurs un cheval au-delà des 25 premières fiches", async () => {
    const choices = Array.from({ length: 55 }, (_, index) => ({
      ...horse,
      id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
      name: `Cheval ${index + 1}`,
    }));
    const last = choices[54]!;
    const api = server([care({ horse_id: last.id })]);
    api.state.horses = choices;
    renderApp(`/soins/${last.id}`);
    expect(await screen.findByRole("list", { name: "Historique des soins" })).toHaveTextContent(
      last.name,
    );
    expect(screen.getByLabelText("Filtrer les soins par cheval")).toHaveValue(last.id);
    expect(screen.getByRole("option", { name: last.name })).toBeInTheDocument();
    expect(api.calls.some((call) => call.path === "/api/horses/options")).toBe(true);
    expect(api.calls.some((call) => call.path === "/api/horses")).toBe(false);
  });

  it("garde la période en changeant de type puis réinitialise uniquement les soins du cheval", async () => {
    server([
      care(),
      care({ id: OWNER, care_type_id: typeId("cure"), care_date: "2020-02-29" }),
      care({ id: SECOND_HORSE, care_date: "2019-12-31" }),
    ]);
    renderApp(`/mes-chevaux/${HORSE}?onglet=soins&annee=2020&mois=2&rappel_page=3`);
    const user = userEvent.setup();
    expect(await screen.findByRole("link", { name: /Voir le soin Cure/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Voir le soin Maréchal/ })).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Filtrer les soins par type"), typeId("cure"));
    expect(screen.getByTestId("care-route")).toHaveTextContent("annee=2020&mois=2&rappel_page=3");
    await user.click(screen.getByRole("button", { name: "Réinitialiser le filtre" }));
    const list = await screen.findByRole("list", { name: "Historique des soins" });
    expect(within(list).getAllByRole("link")).toHaveLength(3);
    expect(screen.getByTestId("care-route")).toHaveTextContent(
      `/mes-chevaux/${HORSE}?onglet=soins&rappel_page=3`,
    );
  });

  it.each([
    "annee=0",
    "annee=10000",
    "annee=oops",
    "mois=2",
    "annee=2020&mois=13",
    "annee=2020&mois=",
  ])("refuse une période invalide sans charger un historique élargi : %s", async (period) => {
    const api = server([care()]);
    renderApp(`/soins?${period}`);
    expect(await screen.findByRole("alert")).toHaveTextContent("Choisissez une période valide");
    expect(screen.queryByRole("list", { name: "Historique des soins" })).not.toBeInTheDocument();
    expect(api.calls.some((call) => call.path.endsWith("care-events"))).toBe(false);
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Retirer le filtre de période" }));
    expect(await screen.findByRole("list", { name: "Historique des soins" })).toBeInTheDocument();
    expect(screen.getByTestId("care-route")).toHaveTextContent(/^\/soins$/);
  });

  it("charge les soins à l'ouverture de l'onglet puis permet de rejoindre la vue générale", async () => {
    const api = server([
      care({ notes: "Soin de Serein" }),
      care({ id: OWNER, horse_id: SECOND_HORSE, notes: "Soin d’Aurore" }),
    ]);
    api.state.horses = [horse, { ...horse, id: SECOND_HORSE, name: "Aurore" }];
    renderApp(`/mes-chevaux/${HORSE}`);
    const user = userEvent.setup();
    expect(await screen.findByRole("tab", { name: "Informations" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("heading", { name: "Notes" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Modifier la fiche" })).toBeInTheDocument();
    expect(api.calls.some((call) => call.path.includes("care-"))).toBe(false);
    await user.click(screen.getByRole("tab", { name: "Soins" }));
    expect(await screen.findByRole("list", { name: "Historique des soins" })).toBeInTheDocument();
    expect(screen.getByRole("tabpanel", { name: "Soins" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Modifier la fiche" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Ajouter un soin" })).toHaveLength(1);
    const list = screen.getByRole("list", { name: "Historique des soins" });
    expect(
      within(list).getByRole("link", { name: /Voir le soin Maréchal.*pour Serein/ }),
    ).toBeInTheDocument();
    expect(
      within(list).queryByRole("link", { name: /Voir le soin.*pour Aurore/ }),
    ).not.toBeInTheDocument();
    expect(within(list).queryByText("Cheval")).not.toBeInTheDocument();
    expect(within(list).queryByText("Serein")).not.toBeInTheDocument();
    expect(within(list).getByText("Type")).toBeInTheDocument();
    expect(within(list).getByText("Date")).toBeInTheDocument();
    expect(within(list).getByText("Prix")).toBeInTheDocument();
    expect(screen.queryByText("Soin de Serein")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Filtrer les soins par cheval")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Notes" })).not.toBeInTheDocument();
    expect(screen.getByTestId("care-route")).toHaveTextContent(
      `/mes-chevaux/${HORSE}?onglet=soins`,
    );
    expect(api.calls.filter((call) => call.path === "/api/care-types")).toHaveLength(1);
    expect(api.calls.some((call) => call.path === "/api/care-events")).toBe(false);
    await user.click(screen.getByRole("link", { name: "Voir tous les soins de mes chevaux" }));
    expect(
      await screen.findByRole("link", { name: /Voir le soin Maréchal.*pour Aurore/ }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Filtrer les soins par cheval")).toHaveValue("");
    expect(screen.getByRole("link", { name: "Soins" })).toHaveAttribute("aria-current", "page");
  });

  it("ouvre un onglet partagé par URL et réinitialise le type en gardant le cheval", async () => {
    const api = server([
      care({ price: "72.50", notes: "Ferrure" }),
      care({ id: OWNER, care_type_id: typeId("cure"), notes: "Cure de Serein" }),
    ]);
    renderApp(`/mes-chevaux/${HORSE}?onglet=soins&type=${typeId("cure")}`);
    const user = userEvent.setup();
    expect(await screen.findByRole("link", { name: /Voir le soin Cure/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Voir le soin Maréchal/ })).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Soins" })).toHaveAttribute("aria-selected", "true");
    await user.click(screen.getByRole("button", { name: "Réinitialiser le filtre" }));
    expect(await screen.findByRole("link", { name: /Voir le soin Maréchal/ })).toBeInTheDocument();
    expect(screen.getByText(/72,50/)).toBeInTheDocument();
    expect(screen.getByTestId("care-route")).toHaveTextContent(
      `/mes-chevaux/${HORSE}?onglet=soins`,
    );
    expect(screen.getByLabelText("Filtrer les soins par type")).toHaveValue("");
    expect(api.calls.some((call) => call.path === "/api/care-events")).toBe(false);
  });

  it("permet la navigation au clavier après fermeture de la modale d'ajout", async () => {
    server();
    renderApp(`/mes-chevaux/${HORSE}`);
    const user = userEvent.setup();
    const informations = await screen.findByRole("tab", { name: "Informations" });
    informations.focus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Soins" })).toHaveFocus();
    expect(screen.getByRole("tab", { name: "Soins" })).toHaveAttribute("aria-selected", "true");
    await openForm("cure");
    expect(screen.getByLabelText("Cheval du soin")).toHaveValue(HORSE);
    expect(screen.getByLabelText("Cheval du soin")).toBeDisabled();
    await user.type(screen.getByLabelText(/Notes/), "Brouillon conservé");
    await user.click(screen.getByRole("button", { name: "Annuler" }));
    await user.click(informations);
    expect(screen.queryByRole("form", { name: "Ajouter un soin" })).not.toBeInTheDocument();
    await user.keyboard("{End}");
    expect(screen.getByRole("tab", { name: "Rappels" })).toHaveFocus();
    expect(screen.getByRole("tab", { name: "Rappels" })).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowLeft}");
    await openForm("cure");
    expect(screen.getByLabelText(/Notes/)).toHaveValue("");
    await user.click(screen.getByRole("button", { name: "Annuler" }));
    screen.getByRole("tab", { name: "Soins" }).focus();
    await user.keyboard("{ArrowLeft}");
    expect(informations).toHaveFocus();
    await user.keyboard("{End}{Home}");
    expect(informations).toHaveAttribute("aria-selected", "true");
  });

  it("ajoute un soin au cheval de la fiche avec son prix et actualise la vue générale", async () => {
    const api = server();
    const client = renderApp(`/mes-chevaux/${HORSE}?onglet=soins`);
    const user = await openForm("cure");
    client.setQueryData(careKeys.history(OWNER, ""), carePage([]));
    client.setQueryData(horseKeys.page(OWNER), { items: [horse] });
    const remindersKey = reminderKeys.list(OWNER, "", "");
    client.setQueryData(remindersKey, []);
    await user.type(screen.getByLabelText(/Prix/), "45,50");
    await user.click(screen.getByRole("button", { name: "Enregistrer le soin" }));
    expect(await screen.findByText(/45,50/)).toBeInTheDocument();
    const post = api.calls.find((call) => call.options?.method === "POST");
    expect(post?.path).toBe(`/api/horses/${HORSE}/care-events`);
    expect(JSON.parse(String(post?.options?.body))).toMatchObject({
      price: "45.50",
      end_date: null,
    });
    expect(client.getQueryData(careKeys.history(OWNER, ""))).toBeUndefined();
    expect(screen.getByRole("tab", { name: "Soins" })).toHaveAttribute("aria-selected", "true");
    expect(client.getQueryState(remindersKey)?.isInvalidated).toBe(true);
    // L'écran doit disposer de la révision du cheval, distincte de celle du soin.
    const updated = api.state.horses[0]!;
    expect(updated.revision).not.toBe(horse.revision);
    await waitFor(() =>
      expect(client.getQueryData(horseKeys.detail(OWNER, HORSE))).toEqual(updated),
    );
    expect(client.getQueryState(horseKeys.page(OWNER))?.isInvalidated).toBe(true);
  });

  it("ouvre le détail depuis la liste du cheval pour modifier et supprimer un soin", async () => {
    const api = server([care()]);
    renderApp(`/mes-chevaux/${HORSE}?onglet=soins`);
    const user = userEvent.setup();
    const detailLink = await screen.findByRole("link", { name: /Voir le soin Maréchal/ });
    const list = screen.getByRole("list", { name: "Historique des soins" });
    expect(within(list).queryByRole("button", { name: /Modifier/ })).not.toBeInTheDocument();
    expect(within(list).queryByRole("button", { name: /Supprimer/ })).not.toBeInTheDocument();
    await user.click(detailLink);
    await user.click(await screen.findByRole("button", { name: "Modifier le soin" }));
    await user.type(screen.getByLabelText(/Prix/), "0");
    await user.click(screen.getByRole("button", { name: "Enregistrer les modifications" }));
    expect(await screen.findByText(/0,00/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Supprimer le soin Maréchal/ }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/Serein/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Supprimer définitivement" }));
    expect(await screen.findByText("Aucun soin enregistré pour ce cheval.")).toBeInTheDocument();
    expect(api.state.events).toHaveLength(0);
    expect(screen.getByTestId("care-route")).toHaveTextContent(
      `/mes-chevaux/${HORSE}?onglet=soins`,
    );
  });

  it("conserve le brouillon sur panne de la fiche mais masque tous les panneaux sur refus", async () => {
    const api = server();
    const client = renderApp(`/mes-chevaux/${HORSE}?onglet=soins`);
    const user = await openForm();
    await user.type(screen.getByLabelText(/Notes/), "Saisie intacte");
    api.state.horseFailure = 503;
    await act(async () => {
      await client.invalidateQueries({ queryKey: horseKeys.detail(OWNER, HORSE) });
    });
    expect(screen.getByLabelText(/Notes/)).toHaveValue("Saisie intacte");
    expect(await screen.findByRole("button", { name: "Réessayer" })).toBeInTheDocument();
    api.state.horseFailure = 403;
    await act(async () => {
      await client.invalidateQueries({ queryKey: horseKeys.detail(OWNER, HORSE) });
    });
    expect(await screen.findByRole("heading", { name: "Fiche indisponible" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Soins" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Notes/)).not.toBeInTheDocument();
  });

  it("ne rouvre pas les soins après un enregistrement confirmé dans un onglet masqué", async () => {
    const api = server();
    const gate = deferred();
    api.state.writeGate = gate.promise;
    renderApp(`/mes-chevaux/${HORSE}?onglet=soins&type=${typeId("cure")}`);
    const user = await openForm();
    await user.click(screen.getByRole("button", { name: "Enregistrer le soin" }));
    await user.click(screen.getByRole("tab", { name: "Informations" }));
    await act(async () => {
      gate.resolve();
    });
    await waitFor(() => expect(api.state.events).toHaveLength(1));
    expect(screen.getByRole("tab", { name: "Informations" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("heading", { name: "Notes" })).toBeInTheDocument();
    expect(screen.getByTestId("care-route")).not.toHaveTextContent("onglet=soins");
  });
});

describe("Page dédiée aux soins", () => {
  it("regroupe tous les soins et combine les filtres sans perdre le type choisi", async () => {
    const api = server([
      care({ notes: "Soin de Serein" }),
      care({
        id: OWNER,
        horse_id: SECOND_HORSE,
        care_type_id: typeId("vaccin"),
        notes: "Vaccin Rivage",
      }),
      care({ id: HORSE, horse_id: SECOND_HORSE, notes: "Maréchal Rivage" }),
    ]);
    api.state.horses.push({ ...horse, id: SECOND_HORSE, name: "Rivage" });
    renderApp("/mon-compte");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("link", { name: "Soins" }));
    expect(
      await screen.findByRole("link", { name: /Voir le soin Maréchal.*pour Serein/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Voir le soin Vaccin.*pour Rivage/ }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Filtrer les soins par cheval")).toHaveValue("");
    await user.selectOptions(
      screen.getByLabelText("Filtrer les soins par type"),
      typeId("marechal"),
    );
    expect(
      await screen.findByRole("link", { name: /Voir le soin Maréchal.*pour Rivage/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /Voir le soin Vaccin.*pour Rivage/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("Filtrer les soins par type")).toHaveFocus();
    const gate = deferred();
    api.state.readGate = gate.promise;
    await user.selectOptions(screen.getByLabelText("Filtrer les soins par cheval"), SECOND_HORSE);
    expect(
      screen.queryByRole("link", { name: /Voir le soin Maréchal.*pour Serein/ }),
    ).not.toBeInTheDocument();
    await act(async () => gate.resolve());
    api.state.readGate = null;
    expect(
      await screen.findByRole("link", { name: /Voir le soin Maréchal.*pour Rivage/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /Voir le soin Vaccin.*pour Rivage/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText("Filtrer les soins par type")).toHaveValue(typeId("marechal"));
    expect(screen.getByTestId("care-route")).toHaveTextContent("/soins/" + SECOND_HORSE + "?type=");
    await user.selectOptions(screen.getByLabelText("Filtrer les soins par cheval"), "");
    expect(
      await screen.findByRole("link", { name: /Voir le soin Maréchal.*pour Serein/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /Voir le soin Vaccin.*pour Rivage/ }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Réinitialiser les filtres" }));
    expect(
      await screen.findByRole("link", { name: /Voir le soin Vaccin.*pour Rivage/ }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Filtrer les soins par cheval")).toHaveValue("");
    expect(screen.getByLabelText("Filtrer les soins par type")).toHaveValue("");
  });

  it("choisit le cheval à l’ajout et bloque les filtres pendant le brouillon", async () => {
    const api = server();
    renderApp("/soins");
    const user = await openForm();
    await user.type(screen.getByLabelText(/Notes/), "Brouillon à conserver");
    expect(screen.getByLabelText("Filtrer les soins par cheval")).toHaveValue("");
    expect(screen.getByLabelText("Cheval du soin")).toHaveValue(HORSE);
    expect(screen.getByLabelText("Filtrer les soins par cheval")).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Annuler" }));
    expect(screen.getByLabelText("Filtrer les soins par cheval")).toBeEnabled();
    api.state.horses.push({ ...horse, id: SECOND_HORSE, name: "Rivage" });
    await user.click(screen.getByRole("link", { name: "Mes chevaux" }));
    await user.click(screen.getByRole("link", { name: "Soins" }));
    await user.selectOptions(
      await screen.findByLabelText("Filtrer les soins par cheval"),
      SECOND_HORSE,
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Ajouter un soin" })).toBeEnabled(),
    );
    await user.click(screen.getByRole("button", { name: "Ajouter un soin" }));
    expect(screen.getByLabelText(/Notes/)).toHaveValue("");
  });

  it("garde le soin en brouillon si le cheval disparaît pendant l'ajout", async () => {
    const api = server();
    const other = { ...horse, id: SECOND_HORSE, name: "Rivage" };
    api.state.horses.push(other);
    renderApp("/soins");
    const user = await openForm();
    const choice = screen.getByLabelText("Cheval du soin");
    await user.selectOptions(choice, HORSE);
    await user.type(screen.getByLabelText(/Notes/), "Note privée");
    const save = screen.getByRole("button", { name: "Enregistrer le soin" });
    const writes = () => api.calls.filter((call) => call.options?.method === "POST");
    const gate = deferred();
    api.state.writeGate = gate.promise;
    await user.click(save);
    await waitFor(() => expect(writes()).toHaveLength(1));
    api.state.horses = [other];
    await act(async () => gate.resolve());

    expect(await screen.findByRole("alert")).toHaveTextContent("Ce cheval est introuvable");
    expect(screen.getByLabelText(/Notes/)).toHaveValue("Note privée");
    expect(choice).toHaveValue(HORSE);
    expect(screen.queryByText("Le soin a été ajouté.")).not.toBeInTheDocument();
    await user.type(screen.getByLabelText(/Notes/), " à relire");
    expect(save).toBeDisabled();
    expect(api.state.events).toHaveLength(0);

    // Seule la sélection volontaire d'une autre fiche autorise un nouveau POST.
    await user.selectOptions(choice, SECOND_HORSE);
    expect(writes()).toHaveLength(1);
    await user.click(save);
    await screen.findByText("Le soin a été ajouté.");
    expect(writes()).toHaveLength(2);
    expect(api.state.events[0]).toMatchObject({
      horse_id: SECOND_HORSE,
      notes: "Note privée à relire",
    });
  });

  it("propose d'ajouter un cheval sans charger de soins quand le carnet est vide", async () => {
    const api = server();
    api.state.horses = [];
    renderApp("/soins");
    expect(
      await screen.findByRole("heading", { name: "Ajoutez un cheval pour commencer." }),
    ).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Ajouter un cheval" }));
    expect(screen.getByRole("dialog", { name: "Ajouter un cheval" })).toHaveAttribute("open");
    expect(screen.getByTestId("care-route")).toHaveTextContent(/^\/soins$/);
    await user.click(screen.getByRole("button", { name: "Annuler" }));
    expect(api.calls.some((call) => call.path.includes("care-events"))).toBe(false);
  });

  it("refuse un cheval absent du carnet sans charger son historique", async () => {
    const api = server();
    renderApp(`/soins/${SECOND_HORSE}`);
    expect(await screen.findByRole("alert")).toHaveTextContent("Ce cheval est introuvable");
    expect(api.calls.some((call) => call.path.includes("care-events"))).toBe(false);
    expect(screen.queryByRole("button", { name: "Ajouter un soin" })).not.toBeInTheDocument();
  });

  it("garde le brouillon sur une panne de relecture des chevaux et masque un refus d'accès", async () => {
    const api = server([care({ notes: "Note privée" })]);
    const client = renderApp(`/soins/${HORSE}`);
    const user = await openForm();
    await user.type(screen.getByLabelText(/Notes/), "Brouillon intact");
    api.state.horsesFailure = 503;
    await act(async () => {
      await client.invalidateQueries({ queryKey: horseKeys.options(OWNER) });
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("indisponible");
    expect(screen.getByLabelText(/Notes/)).toHaveValue("Brouillon intact");
    api.state.horsesFailure = 0;
    await user.click(screen.getByRole("button", { name: "Réessayer les chevaux" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(screen.getByLabelText(/Notes/)).toHaveValue("Brouillon intact");
    api.state.horsesFailure = 403;
    await act(async () => {
      await client.invalidateQueries({ queryKey: horseKeys.options(OWNER) });
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("Vous n’avez pas accès à ce carnet");
    expect(screen.queryByText("Note privée")).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Notes/)).not.toBeInTheDocument();
  });

  it.each(["/soins", `/soins/${HORSE}`])("réserve %s au compte identifié", async (path) => {
    const api = server();
    api.state.session = null;
    renderApp(path);
    expect(await screen.findByRole("heading", { name: "Bienvenue." })).toBeInTheDocument();
    expect(screen.getByTestId("care-route")).toHaveTextContent("/connexion");
    expect(api.calls.some((call) => call.path.startsWith("/api/horses/options"))).toBe(false);
  });
});

describe("Vue globale des soins", () => {
  it("exige le cheval à l’ajout et publie le soin confirmé dans la vue globale", async () => {
    const api = server();
    api.state.horses.push({ ...horse, id: SECOND_HORSE, name: "Rivage" });
    const client = renderApp("/soins");
    const user = await openForm("cure");
    await user.type(screen.getByLabelText(/Prix/), "40,50");
    await user.click(screen.getByRole("button", { name: "Enregistrer le soin" }));
    expect(screen.getByLabelText("Cheval du soin")).toHaveFocus();
    expect(api.calls.some((call) => call.options?.method === "POST")).toBe(false);
    await user.selectOptions(screen.getByLabelText("Cheval du soin"), SECOND_HORSE);
    await user.click(screen.getByRole("button", { name: "Enregistrer le soin" }));
    expect(await screen.findByText("Le soin a été ajouté.")).toBeInTheDocument();
    const request = api.calls.find((call) => call.options?.method === "POST")!;
    expect(request.path).toBe("/api/horses/" + SECOND_HORSE + "/care-events");
    expect(JSON.parse(String(request.options?.body))).not.toHaveProperty("horse_id");
    await waitFor(() =>
      expect(client.getQueryData<CarePage>(careKeys.history(OWNER, ""))?.items[0]?.horse_id).toBe(
        SECOND_HORSE,
      ),
    );
    expect(screen.getByText("40,50 €")).toBeInTheDocument();
    expect(screen.getByLabelText("Filtrer les soins par cheval")).toHaveValue("");
  });

  it("actualise les caches globaux et ceux du cheval après une suppression confirmée", async () => {
    const first = care();
    const second = care({ id: OWNER, horse_id: SECOND_HORSE, care_type_id: typeId("vaccin") });
    const api = server([first, second]);
    api.state.horses.push({ ...horse, id: SECOND_HORSE, name: "Rivage" });
    const client = renderApp("/soins");
    await screen.findByRole("list", { name: "Historique des soins" });
    client.setQueryData(careKeys.history(OWNER, HORSE), carePage([first]));
    client.setQueryData(careKeys.history(OWNER, SECOND_HORSE), carePage([second]));
    const remindersKey = reminderKeys.list(OWNER, "", "");
    client.setQueryData(remindersKey, []);
    const user = userEvent.setup();
    await user.click(screen.getByRole("link", { name: /Voir le soin Maréchal.*pour Serein/ }));
    await screen.findByRole("button", { name: "Modifier le soin" });
    await user.click(screen.getByRole("button", { name: /Supprimer le soin Maréchal/ }));
    const gate = deferred();
    api.state.writeGate = gate.promise;
    await user.click(screen.getByRole("button", { name: "Supprimer définitivement" }));
    expect(client.getQueryData<CarePage>(careKeys.history(OWNER, ""))?.items).toHaveLength(2);
    await act(async () => gate.resolve());
    expect(await screen.findByText("Le soin a été supprimé.")).toBeInTheDocument();
    await waitFor(() =>
      expect(client.getQueryData(careKeys.history(OWNER, ""))).toEqual(carePage([second])),
    );
    expect(client.getQueryData(careKeys.history(OWNER, HORSE))).toBeUndefined();
    expect(client.getQueryData(careKeys.history(OWNER, SECOND_HORSE))).toEqual(carePage([second]));
    expect(client.getQueryState(remindersKey)?.isInvalidated).toBe(true);
  });
});

describe("Détail d’un soin", () => {
  it("allège la liste générale et ouvre les informations complètes avec le retour au filtre", async () => {
    server([
      care({
        care_type_id: typeId("cure"),
        end_date: "2020-01-05",
        professional: "Camille",
        product: "Produit précis",
        notes: "Observation complète",
        price: "85.50",
      }),
    ]);
    renderApp(`/soins/${HORSE}?type=${typeId("cure")}`);
    const user = userEvent.setup();
    const history = await screen.findByRole("list", { name: "Historique des soins" });
    expect(within(history).getByText(/85,50/)).toBeInTheDocument();
    expect(within(history).queryByRole("button")).not.toBeInTheDocument();
    expect(within(history).queryByText("Professionnel")).not.toBeInTheDocument();
    expect(within(history).queryByText("Produit utilisé")).not.toBeInTheDocument();
    expect(within(history).queryByText("Fin de cure")).not.toBeInTheDocument();
    expect(within(history).queryByText("5 janvier 2020")).not.toBeInTheDocument();
    for (const text of ["Camille", "Produit précis", "Observation complète"]) {
      expect(within(history).queryByText(text)).not.toBeInTheDocument();
    }
    await user.click(within(history).getByRole("link", { name: /Voir le soin Cure/ }));
    expect(await screen.findByRole("heading", { name: "Cure", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("5 janvier 2020")).toBeInTheDocument();
    for (const text of ["Camille", "Produit précis", "Observation complète"]) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
    expect(screen.getByRole("button", { name: "Modifier le soin" })).toBeEnabled();
    expect(screen.getByTestId("care-route")).toHaveTextContent(`/soins/${HORSE}/${CARE}`);
    await user.click(screen.getByRole("link", { name: "← Retour aux soins" }));
    expect(await screen.findByLabelText("Filtrer les soins par type")).toHaveValue(typeId("cure"));
    expect(screen.getByLabelText("Filtrer les soins par cheval")).toHaveValue(HORSE);
  });

  it("ouvre directement une cure et distingue la fin facultative et le prix gratuit", async () => {
    const api = server([care({ care_type_id: typeId("cure"), price: "0.00" })]);
    renderApp(`/soins/${HORSE}/${CARE}`);
    expect(await screen.findByRole("heading", { name: "Cure", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("Date de début")).toBeInTheDocument();
    expect(screen.getByText("Fin de cure")).toBeInTheDocument();
    expect(screen.getByText("Non renseignée")).toBeInTheDocument();
    expect(screen.getByText(/0,00/)).toBeInTheDocument();
    expect(screen.getByText("Aucune note pour ce soin.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "← Retour aux soins" })).toHaveAttribute(
      "href",
      "/soins",
    );
    expect(api.calls.some((call) => call.path === `/api/horses/${HORSE}/care-events/${CARE}`)).toBe(
      true,
    );
    expect(api.calls.some((call) => call.path === "/api/care-events")).toBe(false);
  });

  it("revient à l’onglet du cheval après une consultation depuis sa fiche", async () => {
    server([care()]);
    renderApp();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("link", { name: /Voir le soin Maréchal/ }));
    await screen.findByRole("heading", { name: "Maréchal", level: 1 });
    await user.click(screen.getByRole("link", { name: "← Retour aux soins" }));
    expect(await screen.findByRole("tab", { name: "Soins" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByTestId("care-route")).toHaveTextContent(
      `/mes-chevaux/${HORSE}?onglet=soins`,
    );
  });

  it("annule puis enregistre une modification en actualisant la fiche et les listes", async () => {
    const initial = care({ price: "85.50", notes: "Avant modification" });
    const api = server([initial]);
    const client = renderApp(`/soins/${HORSE}/${CARE}`);
    const user = userEvent.setup();
    const modify = await screen.findByRole("button", { name: "Modifier le soin" });
    client.setQueryData(careKeys.history(OWNER, ""), carePage([initial]));
    client.setQueryData(careKeys.history(OWNER, HORSE, typeId("marechal")), carePage([initial]));
    const remindersKey = reminderKeys.list(OWNER, "", "");
    const previewKey = reminderKeys.preview(OWNER, HORSE, typeId("marechal"), 6, "weeks");
    client.setQueryData(remindersKey, []);
    client.setQueryData(previewKey, {
      last_care_date: "2020-01-01",
      due_date: "2020-02-12",
      calculation_error: null,
    });
    await user.click(modify);
    expect(screen.getByLabelText("Cheval du soin")).toBeDisabled();
    expect(screen.getByLabelText(/Notes/)).toHaveValue("Avant modification");
    await user.clear(screen.getByLabelText(/Prix/));
    await user.type(screen.getByLabelText(/Prix/), "120,30");
    await user.click(screen.getByRole("button", { name: "Annuler" }));
    expect(screen.getByText(/85,50/)).toBeInTheDocument();
    expect(modify).toHaveFocus();
    await user.click(modify);
    await user.selectOptions(screen.getByLabelText("Type de soin"), typeId("vaccin"));
    await user.clear(screen.getByLabelText(/Prix/));
    await user.type(screen.getByLabelText(/Prix/), "120,30");
    await user.click(screen.getByRole("button", { name: "Enregistrer les modifications" }));
    expect(await screen.findByRole("heading", { name: "Vaccin", level: 1 })).toBeInTheDocument();
    expect(client.getQueryState(remindersKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(previewKey)?.isInvalidated).toBe(true);
    expect(screen.getByText(/120,30/)).toBeInTheDocument();
    expect(client.getQueryData<CareEvent>(careKeys.detail(OWNER, HORSE, CARE))?.price).toBe(
      "120.30",
    );
    expect(client.getQueryData(careKeys.history(OWNER, ""))).toBeUndefined();
    expect(client.getQueryData(careKeys.history(OWNER, HORSE, typeId("marechal")))).toBeUndefined();
    expect(api.calls.filter((call) => call.options?.method === "PUT")).toHaveLength(1);
  });

  it("garde le brouillon sur panne de lecture du soin puis masque ses données sur refus", async () => {
    const api = server([care({ notes: "Note privée du soin" })]);
    const client = renderApp(`/soins/${HORSE}/${CARE}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Modifier le soin" }));
    await user.clear(screen.getByLabelText(/Notes/));
    await user.type(screen.getByLabelText(/Notes/), "Brouillon intact");
    api.state.readFailure = 503;
    await act(async () => {
      await client.invalidateQueries({ queryKey: careKeys.detail(OWNER, HORSE, CARE) });
    });
    expect(await screen.findByRole("button", { name: "Réessayer le soin" })).toBeInTheDocument();
    expect(screen.getByLabelText(/Notes/)).toHaveValue("Brouillon intact");
    api.state.readFailure = 0;
    await user.click(screen.getByRole("button", { name: "Réessayer le soin" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(screen.getByLabelText(/Notes/)).toHaveValue("Brouillon intact");
    api.state.readFailure = 404;
    await act(async () => {
      await client.invalidateQueries({ queryKey: careKeys.detail(OWNER, HORSE, CARE) });
    });
    expect(await screen.findByRole("heading", { name: "Soin indisponible" })).toBeInTheDocument();
    expect(screen.queryByLabelText(/Notes/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Modifier le soin" })).not.toBeInTheDocument();
  });

  it("conserve le brouillon périmé et recharge volontairement la version enregistrée", async () => {
    const initial = care({ notes: "Note initiale", price: "85.50" });
    const api = server([initial]);
    const client = renderApp(`/soins/${HORSE}/${CARE}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Modifier le soin" }));
    const notes = () => screen.getByLabelText(/Notes/);
    const save = () => screen.getByRole("button", { name: "Enregistrer les modifications" });
    const reload = () => screen.getByRole("button", { name: "Recharger et remplacer ma saisie" });
    await user.clear(notes());
    await user.type(notes(), "Mon brouillon");

    const current = care({ ...initial, price: "120.30", revision: crypto.randomUUID() });
    api.state.events = [current];
    await act(async () => {
      await client.refetchQueries({ queryKey: careKeys.detail(OWNER, HORSE, CARE) });
    });
    expect(screen.getByLabelText(/Prix/)).toHaveValue("85,50");
    await user.click(save());
    expect(await screen.findByRole("alert")).toHaveTextContent("Ce soin a été modifié ailleurs");
    expect(save()).toBeDisabled();
    expect(notes()).toHaveValue("Mon brouillon");
    expect(api.state.events).toEqual([current]);

    api.state.readFailure = 503;
    await user.click(reload());
    await screen.findByRole("button", { name: "Réessayer le soin" });
    expect(notes()).toHaveValue("Mon brouillon");
    expect(save()).toBeDisabled();

    api.state.readFailure = 0;
    await user.click(reload());
    await waitFor(() => expect(notes()).toHaveValue("Note initiale"));
    expect(screen.getByLabelText(/Prix/)).toHaveValue("120,30");
    await user.type(notes(), " complétée");
    await user.click(save());
    expect(await screen.findByText("Le soin a été modifié.")).toBeInTheDocument();
    const updates = api.calls
      .filter((call) => call.options?.method === "PUT")
      .map((call) => JSON.parse(String(call.options?.body)));
    expect(updates).toEqual([
      expect.objectContaining({
        notes: "Mon brouillon",
        price: "85.50",
        revision: initial.revision,
      }),
      expect.objectContaining({
        notes: "Note initiale complétée",
        price: "120.30",
        revision: current.revision,
      }),
    ]);
  });

  it("ne laisse pas une ancienne lecture du détail écraser la modification confirmée", async () => {
    const api = server([care({ price: "85.50" })]);
    const client = renderApp(`/soins/${HORSE}/${CARE}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Modifier le soin" }));
    const gate = deferred();
    api.state.detailGate = gate.promise;
    void client.invalidateQueries({ queryKey: careKeys.detail(OWNER, HORSE, CARE) });
    await user.clear(screen.getByLabelText(/Prix/));
    await user.type(screen.getByLabelText(/Prix/), "120,30");
    await user.click(screen.getByRole("button", { name: "Enregistrer les modifications" }));
    expect(await screen.findByText(/120,30/)).toBeInTheDocument();
    await act(async () => gate.resolve());
    expect(client.getQueryData<CareEvent>(careKeys.detail(OWNER, HORSE, CARE))?.price).toBe(
      "120.30",
    );
  });

  it("ignore une modification tardive après navigation hors de la fiche du soin", async () => {
    const api = server([care()]);
    const client = renderApp(`/soins/${HORSE}/${CARE}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Modifier le soin" }));
    const gate = deferred();
    api.state.writeGate = gate.promise;
    await user.click(screen.getByRole("button", { name: "Enregistrer les modifications" }));
    await user.click(screen.getByRole("link", { name: "Soins" }));
    await screen.findByRole("list", { name: "Historique des soins" });
    client.removeQueries({ queryKey: careKeys.detail(OWNER, HORSE, CARE) });
    await act(async () => gate.resolve());
    expect(screen.queryByText("Le soin a été modifié.")).not.toBeInTheDocument();
    expect(client.getQueryData(careKeys.detail(OWNER, HORSE, CARE))).toBeUndefined();
    expect(screen.getByTestId("care-route")).toHaveTextContent("/soins");
  });

  it("refuse un cheval absent avant de charger le soin", async () => {
    const api = server([care()]);
    renderApp(`/soins/${SECOND_HORSE}/${CARE}`);
    expect(await screen.findByRole("heading", { name: "Soin indisponible" })).toBeInTheDocument();
    expect(api.calls.some((call) => call.path.includes("care-events"))).toBe(false);
    expect(screen.queryByRole("button", { name: "Modifier le soin" })).not.toBeInTheDocument();
  });

  it.each([403, 404, 422])("refuse la lecture du soin avec le statut %s", async (status) => {
    const api = server([care()]);
    api.state.readFailure = status;
    renderApp(`/soins/${HORSE}/${CARE}`);
    expect(await screen.findByRole("heading", { name: "Soin indisponible" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Réessayer le soin" })).not.toBeInTheDocument();
  });

  it("protège l'accès direct au soin sans session", async () => {
    const api = server();
    api.state.session = null;
    renderApp(`/soins/${HORSE}/${CARE}`);
    expect(await screen.findByRole("heading", { name: "Bienvenue." })).toBeInTheDocument();
    expect(api.calls.some((call) => call.path.startsWith("/api/horses/options"))).toBe(false);
  });
});

describe("Contrats de soins", () => {
  it.each([
    [2019, 1],
    [2020, 2],
  ])("refuse un soin hors de la période demandée : %i/%i", async (year, month) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(carePage([care()]))));
    await expect(listCareEvents(HORSE, "", undefined, "", 0, year, month)).rejects.toThrow(
      ApiError,
    );
  });

  it("refuse les réponses partielles, croisées et les prix approximatifs", () => {
    expect(() => parseCareType({ id: CARE })).toThrow(ApiError);
    for (const changes of [
      { horse_id: OWNER },
      { care_date: "2020-02-30" },
      { price: "0.001" },
      { price: "NaN" },
      { price: 85.5 },
      { end_date: "2019-12-31" },
    ]) {
      expect(() => parseCareEvent({ ...care(), ...changes }, HORSE)).toThrow(ApiError);
    }
    expect(parseCareEvent({ ...care(), owner_id: "interne" }, HORSE)).toEqual(care());
    expect(carePriceLabel("0.00")).toBe("0,00\u00a0€");
    expect(carePriceLabel("99999999.99")).toMatch(/99\s999\s999,99\s€/);
  });

  it("respecte les dates et les microsecondes avant les UUID", () => {
    const old = care({ id: OWNER });
    const recent = care({
      created_at: "2020-01-03T10:00:00.000002Z",
      updated_at: "2020-01-03T10:00:00.000002Z",
    });
    const latestDay = care({ id: HORSE, care_date: "2020-02-01" });
    expect(orderCareEvents([old, recent, latestDay]).map((event) => event.id)).toEqual([
      HORSE,
      CARE,
      OWNER,
    ]);
  });

  it("refuse une réponse de filtre contenant un autre type de soin", async () => {
    server([care()]);
    // Le double ignore volontairement le filtre pour provoquer un contrat incohérent.
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(carePage([care()]))));
    await expect(listCareEvents(HORSE, typeId("cure"))).rejects.toThrow(ApiError);
  });

  it("refuse un détail partiel ou portant d'autres identifiants", async () => {
    for (const response of [{ id: CARE }, care({ id: OWNER }), care({ horse_id: SECOND_HORSE })]) {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(response)));
      await expect(getCareEvent(HORSE, CARE)).rejects.toThrow(ApiError);
    }
  });
});

describe("Ajout et historique web", () => {
  it.each(["Fermer", "Annuler", "Échap"])(
    "ferme la modale d'ajout par %s et rend le focus",
    async (action) => {
      const api = server();
      renderApp();
      const user = await openForm("cure");
      const dialog = screen.getByRole("dialog", { name: "Ajouter un soin" });
      expect(dialog).toHaveAttribute("open");
      expect(within(dialog).getByRole("form", { name: "Ajouter un soin" })).toBeInTheDocument();
      if (action === "Échap") fireEvent(dialog, new Event("cancel", { cancelable: true }));
      else await user.click(within(dialog).getByRole("button", { name: action }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(dialog).not.toHaveAttribute("open");
      expect(screen.getByRole("button", { name: "Ajouter un soin" })).toHaveFocus();
      expect(api.calls.some((call) => call.options?.method === "POST")).toBe(false);
    },
  );

  it("confine le clavier à la modale et abandonne l'ajout lors d'une navigation", async () => {
    server();
    renderApp();
    const user = await openForm("cure");
    const dialog = screen.getByRole("dialog", { name: "Ajouter un soin" });
    const close = within(dialog).getByRole("button", { name: "Fermer" });
    const cancel = within(dialog).getByRole("button", { name: "Annuler" });
    close.focus();
    await user.tab({ shift: true });
    expect(cancel).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
    // Une navigation imposée retire aussi la modale de sa page d'origine.
    await user.click(screen.getByRole("link", { name: "Mon compte" }));
    expect(await screen.findByRole("heading", { name: /^Bonjour/ })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(dialog).not.toHaveAttribute("open");
  });

  it("envoie une cure sans fin et un prix français, puis attend la confirmation", async () => {
    const api = server();
    const client = renderApp();
    const user = await openForm("cure");
    expect(screen.getByLabelText(/Date de fin/)).not.toBeRequired();
    expect(within(screen.getByLabelText("Type de soin")).getAllByRole("option")).toHaveLength(9);
    await user.type(screen.getByLabelText(/Professionnel/), "  Camille  ");
    await user.type(screen.getByLabelText(/Produit utilisé/), "  Produit  ");
    await user.type(screen.getByLabelText(/Prix/), "85,50");
    await user.type(screen.getByLabelText(/Notes/), "  Première ligne\nDeuxième ligne  ");
    const gate = deferred();
    api.state.writeGate = gate.promise;
    await user.click(screen.getByRole("button", { name: "Enregistrer le soin" }));
    await waitFor(() =>
      expect(api.calls.some((call) => call.options?.method === "POST")).toBe(true),
    );
    expect(screen.getByRole("button", { name: "Enregistrement en cours…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Annuler" })).toBeDisabled();
    const dialog = screen.getByRole("dialog", { name: "Ajouter un soin" });
    expect(within(dialog).getByRole("button", { name: "Fermer" })).toBeDisabled();
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(dialog).toHaveAttribute("open");
    expect(screen.queryByText("Le soin a été ajouté.")).not.toBeInTheDocument();
    expect(client.getQueryData(careKeys.history(OWNER, HORSE))).toEqual(carePage([]));
    const request = api.calls.find((call) => call.options?.method === "POST")!;
    expect(request.path).toBe(`/api/horses/${HORSE}/care-events`);
    expect(JSON.parse(String(request.options?.body))).toEqual({
      care_type_id: typeId("cure"),
      care_date: "2020-01-02",
      end_date: null,
      professional: "Camille",
      product: "Produit",
      notes: "Première ligne\nDeuxième ligne",
      price: "85.50",
    });
    expect(request.options?.headers).toMatchObject({ "X-CSRF-Token": CSRF });
    expect(request.options?.credentials).toBe("same-origin");
    await act(async () => {
      gate.resolve();
    });
    expect(await screen.findByText("Le soin a été ajouté.")).toBeInTheDocument();
    expect(screen.getByText(/85,50\s€/)).toBeInTheDocument();
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ajouter un soin" })).toHaveFocus();
  });

  it("distingue un prix absent du gratuit et filtre sans confondre vide et panne", async () => {
    const api = server([care(), care({ id: OWNER, care_type_id: typeId("cure"), price: "0.00" })]);
    renderApp();
    const user = userEvent.setup();
    const history = await screen.findByRole("list", { name: "Historique des soins" });
    expect(within(history).getByText("Prix non renseigné")).toBeInTheDocument();
    expect(within(history).getByText(/0,00\s€/)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Filtrer les soins par type"), typeId("vaccin"));
    expect(await screen.findByText("Aucun soin pour ce type.")).toBeInTheDocument();
    expect(api.calls.at(-1)?.search).toContain(`care_type_id=${typeId("vaccin")}`);
    api.state.readFailure = 503;
    await user.selectOptions(
      screen.getByLabelText("Filtrer les soins par type"),
      typeId("dentiste"),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("indisponible");
    expect(screen.queryByText("Aucun soin pour ce type.")).not.toBeInTheDocument();
    api.state.readFailure = 0;
    await user.click(screen.getByRole("button", { name: "Réessayer l’historique" }));
    expect(await screen.findByText("Aucun soin pour ce type.")).toBeInTheDocument();
  });

  it.each(["-1", "0,001", "NaN", "100000000", "12.345"])(
    "refuse le prix %s avant toute écriture",
    async (price) => {
      const api = server();
      renderApp();
      const user = await openForm();
      await user.type(screen.getByLabelText(/Prix/), price);
      await user.click(screen.getByRole("button", { name: "Enregistrer le soin" }));
      expect(screen.getByLabelText(/Prix/)).toHaveAttribute("aria-invalid", "true");
      expect(screen.getByLabelText(/Prix/)).toHaveFocus();
      expect(api.calls.some((call) => call.options?.method === "POST")).toBe(false);
    },
  );

  it("refuse une fin antérieure et efface sa saisie quand le type quitte Cure", async () => {
    const api = server();
    renderApp();
    const user = await openForm("cure");
    fireEvent.change(screen.getByLabelText(/Date de fin/), { target: { value: "2020-01-01" } });
    await user.click(screen.getByRole("button", { name: "Enregistrer le soin" }));
    expect(screen.getByLabelText(/Date de fin/)).toHaveAttribute("aria-invalid", "true");
    expect(api.calls.some((call) => call.options?.method === "POST")).toBe(false);
    fireEvent.change(screen.getByLabelText(/Date de fin/), { target: { value: "9999-01-01" } });
    await user.selectOptions(screen.getByLabelText("Type de soin"), typeId("marechal"));
    expect(screen.queryByLabelText(/Date de fin/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Enregistrer le soin" }));
    await screen.findByText("Le soin a été ajouté.");
    expect(
      JSON.parse(String(api.calls.find((call) => call.options?.method === "POST")?.options?.body))
        .end_date,
    ).toBeNull();
  });

  it("conserve le brouillon et associe une erreur serveur au prix", async () => {
    const api = server();
    api.state.writeFailure = 422;
    renderApp();
    const user = await openForm();
    await user.type(screen.getByLabelText(/Prix/), "85,50");
    await user.click(screen.getByRole("button", { name: "Enregistrer le soin" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Votre saisie est conservée");
    expect(screen.getByLabelText(/Prix/)).toHaveValue("85,50");
    expect(screen.getByLabelText(/Prix/)).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText(/Prix/)).toHaveFocus();
    expect(screen.queryByText(/contenu privé/)).not.toBeInTheDocument();
    expect(screen.queryByText("Le soin a été ajouté.")).not.toBeInTheDocument();
  });

  it("ne confirme pas une réponse partielle et permet une nouvelle soumission explicite", async () => {
    const api = server();
    api.state.malformedWrite = true;
    renderApp();
    const user = await openForm();
    await user.click(screen.getByRole("button", { name: "Enregistrer le soin" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("réponse inattendue");
    expect(screen.getByRole("form", { name: "Ajouter un soin" })).toBeInTheDocument();
    api.state.malformedWrite = false;
    await user.click(screen.getByRole("button", { name: "Enregistrer le soin" }));
    expect(await screen.findByText("Le soin a été ajouté.")).toBeInTheDocument();
    expect(api.calls.filter((call) => call.options?.method === "POST")).toHaveLength(2);
  });

  it("masque les réponses en cache si l'historique devient inaccessible", async () => {
    const api = server([care({ notes: "Note privée" })]);
    const client = renderApp();
    await screen.findByRole("link", { name: /Voir le soin Maréchal/ });
    api.state.readFailure = 404;
    await act(async () => {
      await client.invalidateQueries({ queryKey: careKeys.history(OWNER, HORSE) });
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("Ce soin est introuvable");
    expect(screen.queryByRole("link", { name: /Voir le soin Maréchal/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ajouter un soin" })).not.toBeInTheDocument();
  });

  it("ignore l'ajout tardif après expiration de la session", async () => {
    const api = server();
    const client = renderApp();
    const user = await openForm();
    const gate = deferred();
    api.state.writeGate = gate.promise;
    await user.click(screen.getByRole("button", { name: "Enregistrer le soin" }));
    await waitFor(() =>
      expect(api.calls.some((call) => call.options?.method === "POST")).toBe(true),
    );
    api.state.session = null;
    act(() => window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT)));
    await screen.findByRole("heading", { name: "Bienvenue." });
    await act(async () => {
      gate.resolve();
    });
    expect(client.getQueryCache().findAll({ queryKey: careKeys.horse(OWNER, HORSE) })).toHaveLength(
      0,
    );
    expect(screen.queryByText("Le soin a été ajouté.")).not.toBeInTheDocument();
  });
});

describe("Recherche des soins", () => {
  it("attend la pause de saisie puis cumule recherche, type et cheval", async () => {
    const api = server([
      care({ professional: "Camille", product: "Argile" }),
      care({ id: OWNER, horse_id: SECOND_HORSE, care_type_id: typeId("cure") }),
    ]);
    api.state.horses.push({ ...horse, id: SECOND_HORSE, name: "Rivage" });
    api.state.searchResults["Camille argile"] = [CARE, OWNER];
    renderApp("/soins");
    const user = userEvent.setup();
    await screen.findByRole("list", { name: "Historique des soins" });
    const input = screen.getByRole("searchbox", { name: "Rechercher un soin" });
    fireEvent.change(input, { target: { value: "Cam" } });
    fireEvent.change(input, { target: { value: "Camille" } });
    fireEvent.change(input, { target: { value: "Camille argile" } });
    expect(screen.getByText("Recherche des soins…")).toBeInTheDocument();
    expect(api.calls.some((call) => call.search.includes("q="))).toBe(false);
    await screen.findByRole("list", { name: "Historique des soins" });
    expect(api.calls.filter((call) => call.search.includes("q="))).toHaveLength(1);
    expect(new URLSearchParams(api.calls.at(-1)?.search).get("q")).toBe("Camille argile");
    await user.selectOptions(
      screen.getByLabelText("Filtrer les soins par type"),
      typeId("marechal"),
    );
    expect(await screen.findByRole("link", { name: /Voir le soin Maréchal/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Voir le soin Cure/ })).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Filtrer les soins par cheval"), SECOND_HORSE);
    expect(
      await screen.findByText("Aucun soin ne correspond à votre recherche."),
    ).toBeInTheDocument();
    expect(input).toHaveValue("Camille argile");
    expect(api.calls.at(-1)?.path).toBe(`/api/horses/${SECOND_HORSE}/care-events`);
    expect(new URLSearchParams(api.calls.at(-1)?.search).get("care_type_id")).toBe(
      typeId("marechal"),
    );
    await user.click(screen.getByRole("button", { name: "Réinitialiser les filtres" }));
    expect(await screen.findByRole("link", { name: /Voir le soin Cure/ })).toBeInTheDocument();
    expect(screen.getByRole("searchbox")).toHaveValue("");
    expect(screen.getByTestId("care-route")).toHaveTextContent(/^\/soins$/);
  });

  it("rouvre une recherche par URL et la garde au retour du détail", async () => {
    const api = server([
      care({ professional: "Camille", product: "Argile", notes: "Note privée" }),
    ]);
    api.state.searchResults["Camille argile"] = [CARE];
    const path = `/soins/${HORSE}?type=${typeId("marechal")}&q=Camille+argile`;
    renderApp(path);
    const user = userEvent.setup();
    const link = await screen.findByRole("link", { name: /Voir le soin Maréchal/ });
    expect(screen.getByRole("searchbox")).toHaveValue("Camille argile");
    expect(screen.queryByText("Note privée")).not.toBeInTheDocument();
    await user.click(link);
    expect(await screen.findByText("Note privée")).toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: "← Retour aux soins" }));
    expect(await screen.findByRole("searchbox")).toHaveValue("Camille argile");
    expect(screen.getByLabelText("Filtrer les soins par type")).toHaveValue(typeId("marechal"));
    expect(screen.getByLabelText("Filtrer les soins par cheval")).toHaveValue(HORSE);
    expect(screen.getByTestId("care-route")).toHaveTextContent(path);
  });

  it("conserve la recherche entre onglets et réinitialise sans changer de cheval", async () => {
    const api = server([
      care({ professional: "Camille" }),
      care({ id: OWNER, horse_id: SECOND_HORSE, professional: "Camille" }),
    ]);
    api.state.horses.push({ ...horse, id: SECOND_HORSE, name: "Rivage" });
    api.state.searchResults.camille = [CARE, OWNER];
    renderApp(`/mes-chevaux/${HORSE}?onglet=soins&q=camille`);
    const user = userEvent.setup();
    expect(
      await screen.findByRole("link", { name: /Voir le soin Maréchal.*pour Serein/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /Voir le soin.*pour Rivage/ }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Informations" }));
    await user.click(screen.getByRole("tab", { name: "Soins" }));
    expect(screen.getByRole("searchbox")).toHaveValue("camille");
    await user.click(screen.getByRole("button", { name: "Réinitialiser le filtre" }));
    expect(screen.getByRole("searchbox")).toHaveValue("");
    expect(screen.getByTestId("care-route")).toHaveTextContent(
      `/mes-chevaux/${HORSE}?onglet=soins`,
    );
    expect(api.calls.some((call) => call.path === "/api/care-events")).toBe(false);
  });

  it("distingue une panne d'un résultat vide et efface seulement la recherche avec le focus", async () => {
    const api = server([care()]);
    api.state.searchResults.absent = [];
    renderApp(`/soins?type=${typeId("marechal")}`);
    const user = userEvent.setup();
    await screen.findByRole("list", { name: "Historique des soins" });
    api.state.readFailure = 503;
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "absent" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("indisponible");
    expect(screen.getByRole("searchbox")).toHaveValue("absent");
    expect(
      screen.queryByText("Aucun soin ne correspond à votre recherche."),
    ).not.toBeInTheDocument();
    api.state.readFailure = 0;
    await user.click(screen.getByRole("button", { name: "Réessayer l’historique" }));
    expect(
      await screen.findByText("Aucun soin ne correspond à votre recherche."),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Effacer la recherche" }));
    expect(screen.getByRole("searchbox")).toHaveFocus();
    expect(screen.getByRole("searchbox")).toHaveValue("");
    expect(screen.getByLabelText("Filtrer les soins par type")).toHaveValue(typeId("marechal"));
    expect(await screen.findByRole("link", { name: /Voir le soin Maréchal/ })).toBeInTheDocument();
  });

  it("ignore une réponse de recherche ancienne après une nouvelle saisie", async () => {
    const api = server([
      care({ professional: "Camille" }),
      care({ id: OWNER, care_type_id: typeId("cure"), product: "Argile" }),
    ]);
    api.state.searchResults.camille = [CARE];
    api.state.searchResults.argile = [OWNER];
    const client = renderApp();
    await screen.findByRole("list", { name: "Historique des soins" });
    const gate = deferred();
    api.state.readGate = gate.promise;
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "camille" } });
    await waitFor(() =>
      expect(
        api.calls.some((call) => new URLSearchParams(call.search).get("q") === "camille"),
      ).toBe(true),
    );
    api.state.readGate = null;
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "argile" } });
    expect(await screen.findByRole("link", { name: /Voir le soin Cure/ })).toBeInTheDocument();
    await act(async () => {
      gate.resolve();
    });
    expect(screen.queryByRole("link", { name: /Voir le soin Maréchal/ })).not.toBeInTheDocument();
    expect(screen.getByRole("searchbox")).toHaveValue("argile");
    expect(
      client
        .getQueryData<CarePage>(careKeys.history(OWNER, HORSE, "", "argile"))
        ?.items.map((item) => item.id),
    ).toEqual([OWNER]);
  });

  it("retire les pages devenues périmées lorsqu'une modification change la recherche", async () => {
    const api = server([care({ professional: "Camille", product: "Argile" })]);
    api.state.searchResults.camille = [CARE];
    api.state.searchResults.elodie = [CARE];
    const client = renderApp(`/mes-chevaux/${HORSE}?onglet=soins&q=camille`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("link", { name: /Voir le soin Maréchal/ }));
    client.setQueryData(careKeys.history(OWNER, "", "", "elodie"), carePage([]));
    client.setQueryData(careKeys.history(OWNER, "", "", "absent"), carePage([]));
    client.setQueryData(careKeys.history(OWNER, "", typeId("cure"), "elodie"), carePage([]));
    await user.click(await screen.findByRole("button", { name: "Modifier le soin" }));
    await user.clear(screen.getByLabelText(/Professionnel/));
    await user.type(screen.getByLabelText(/Professionnel/), "Élodie");
    api.state.searchResults.camille = [];
    await user.click(screen.getByRole("button", { name: "Enregistrer les modifications" }));
    await screen.findByText("Le soin a été modifié.");
    expect(client.getQueryData(careKeys.history(OWNER, HORSE, "", "camille"))).toBeUndefined();
    expect(client.getQueryData(careKeys.history(OWNER, "", "", "elodie"))).toBeUndefined();
    expect(client.getQueryData(careKeys.history(OWNER, "", "", "absent"))).toBeUndefined();
    expect(
      client.getQueryData(careKeys.history(OWNER, "", typeId("cure"), "elodie")),
    ).toBeUndefined();
    await user.click(screen.getByRole("link", { name: "← Retour aux soins" }));
    expect(
      await screen.findByText("Aucun soin ne correspond à votre recherche."),
    ).toBeInTheDocument();
    expect(screen.getByRole("searchbox")).toHaveValue("camille");
  });
});

describe("Pagination des soins", () => {
  const events = Array.from({ length: 26 }, (_, index) =>
    care({
      id: `00000000-0000-4000-8000-${String(index + 100).padStart(12, "0")}`,
      professional: "Camille",
    }),
  );

  it.each([
    `/soins?type=${typeId("marechal")}&q=camille`,
    `/mes-chevaux/${HORSE}?onglet=soins&type=${typeId("marechal")}&q=camille`,
  ])(
    "charge 25 soins, conserve la page au retour du détail et réinitialise les filtres : %s",
    async (path) => {
      const api = server(events);
      api.state.searchResults.camille = events.map((item) => item.id);
      renderApp(path);
      const user = userEvent.setup();
      let list = await screen.findByRole("list", { name: "Historique des soins" });
      expect(within(list).getAllByRole("link")).toHaveLength(25);
      let pagination = screen.getByRole("navigation", { name: "Pagination des soins" });
      expect(within(pagination).getByRole("button", { name: "Précédent" })).toBeDisabled();
      await user.click(within(pagination).getByRole("button", { name: "Suivant" }));
      list = await screen.findByRole("list", { name: "Historique des soins" });
      expect(within(list).getAllByRole("link")).toHaveLength(1);
      expect(screen.getByTestId("care-route")).toHaveTextContent("page=2");
      pagination = screen.getByRole("navigation", { name: "Pagination des soins" });
      expect(pagination).toHaveTextContent("Page 2 sur 2 · 26 soins");
      expect(within(pagination).getByRole("button", { name: "Suivant" })).toBeDisabled();
      expect(
        api.calls.some((call) => new URLSearchParams(call.search).get("offset") === "25"),
      ).toBe(true);
      await user.click(within(list).getByRole("link"));
      await user.click(await screen.findByRole("link", { name: "← Retour aux soins" }));
      expect(
        await screen.findByRole("navigation", { name: "Pagination des soins" }),
      ).toHaveTextContent("Page 2 sur 2");
      expect(screen.getByRole("searchbox")).toHaveValue("camille");
      await user.click(screen.getByRole("button", { name: "Effacer la recherche" }));
      await waitFor(() =>
        expect(screen.getByRole("navigation", { name: "Pagination des soins" })).toHaveTextContent(
          "Page 1 sur 2",
        ),
      );
      expect(screen.getByTestId("care-route")).not.toHaveTextContent("page=");
      expect(screen.getByLabelText("Filtrer les soins par type")).toHaveValue(typeId("marechal"));
      await user.click(screen.getByRole("button", { name: "Suivant" }));
      await screen.findByText(/Page 2 sur 2/);
      await user.selectOptions(
        screen.getByLabelText("Filtrer les soins par type"),
        typeId("vaccin"),
      );
      expect(await screen.findByText("Aucun soin pour ce type.")).toBeInTheDocument();
      expect(screen.getByTestId("care-route")).not.toHaveTextContent("page=");
    },
  );

  it("revient à la page précédente après suppression du dernier soin de la dernière page", async () => {
    server(events);
    renderApp("/soins?page=2");
    const user = userEvent.setup();
    const list = await screen.findByRole("list", { name: "Historique des soins" });
    await user.click(within(list).getByRole("link"));
    await user.click(await screen.findByRole("button", { name: /Supprimer le soin/ }));
    await user.click(screen.getByRole("button", { name: "Supprimer définitivement" }));
    await screen.findByText("Le soin a été supprimé.");
    await waitFor(() => expect(screen.getByTestId("care-route")).toHaveTextContent(/^\/soins$/));
    expect(
      within(await screen.findByRole("list", { name: "Historique des soins" })).getAllByRole(
        "link",
      ),
    ).toHaveLength(25);
    expect(
      screen.queryByRole("navigation", { name: "Pagination des soins" }),
    ).not.toBeInTheDocument();
  });

  it.each(["100", "-1", "invalide", "99999999999999999999"])(
    "récupère une adresse hors limites : page=%s",
    async (page) => {
      const api = server(events);
      renderApp(`/soins?page=${page}`);
      const expected = page === "100" ? "Page 2 sur 2" : "Page 1 sur 2";
      await waitFor(() =>
        expect(screen.getByRole("navigation", { name: "Pagination des soins" })).toHaveTextContent(
          expected,
        ),
      );
      expect(
        api.calls
          .filter((call) => call.path === "/api/care-events")
          .every((call) => Number(new URLSearchParams(call.search).get("offset")) >= 0),
      ).toBe(true);
    },
  );

  it.each([{ total: -1 }, { total: 0.5 }, { offset: 25 }, { limit: 100 }, { items: events }])(
    "refuse les métadonnées de page incohérentes : %o",
    async (change) => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(Response.json({ ...carePage([care()]), ...change })),
      );
      await expect(listCareEvents(HORSE, "")).rejects.toThrow(ApiError);
    },
  );
});

describe("Modification et suppression web", () => {
  it("revient au déclencheur après annulation sans envoyer de modification", async () => {
    const api = server([care()]);
    renderApp();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("link", { name: /Voir le soin Maréchal/ }));
    const trigger = await screen.findByRole("button", { name: "Modifier le soin" });
    await user.click(trigger);
    await user.type(screen.getByLabelText(/Prix/), "42,50");
    await user.click(screen.getByRole("button", { name: "Annuler" }));
    expect(trigger).toHaveFocus();
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
    expect(api.calls.some((call) => call.options?.method === "PUT")).toBe(false);
  });

  it("empêche une ancienne lecture d'écraser le prix confirmé", async () => {
    const api = server([care({ price: "85.50" })]);
    const client = renderApp();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("link", { name: /Voir le soin Maréchal/ }));
    await user.click(await screen.findByRole("button", { name: "Modifier le soin" }));
    const gate = deferred();
    api.state.readGate = gate.promise;
    const previousReads = api.calls.filter((call) => call.path.endsWith("care-events")).length;
    act(() => {
      void client.invalidateQueries({
        queryKey: careKeys.history(OWNER, HORSE),
        refetchType: "all",
      });
    });
    await waitFor(() =>
      expect(api.calls.filter((call) => call.path.endsWith("care-events")).length).toBeGreaterThan(
        previousReads,
      ),
    );
    api.state.readGate = null;
    await user.clear(screen.getByLabelText(/Prix/));
    await user.type(screen.getByLabelText(/Prix/), "120,30");
    await user.click(screen.getByRole("button", { name: "Enregistrer les modifications" }));
    await screen.findByText("Le soin a été modifié.");
    await act(async () => {
      gate.resolve();
    });
    expect(client.getQueryData(careKeys.history(OWNER, HORSE))).toBeUndefined();
    expect(client.getQueryData<CareEvent>(careKeys.detail(OWNER, HORSE, CARE))?.price).toBe(
      "120.30",
    );
    expect(screen.getByText(/120,30\s€/)).toBeInTheDocument();
    expect(screen.queryByText(/85,50\s€/)).not.toBeInTheDocument();
  });

  it("préremplit une cure et remplace tous les champs pour effacer son prix et sa fin", async () => {
    const api = server([
      care({
        care_type_id: typeId("cure"),
        end_date: "2020-01-05",
        price: "85.50",
        professional: "Camille",
        notes: "Observation",
      }),
    ]);
    const client = renderApp();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("link", { name: /Voir le soin Cure/ }));
    await user.click(await screen.findByRole("button", { name: "Modifier le soin" }));
    expect(screen.getByLabelText(/Prix/)).toHaveValue("85,50");
    expect(screen.getByLabelText(/Date de fin/)).toHaveValue("2020-01-05");
    await user.clear(screen.getByLabelText(/Prix/));
    await user.selectOptions(screen.getByLabelText("Type de soin"), typeId("marechal"));
    await user.click(screen.getByRole("button", { name: "Enregistrer les modifications" }));
    await screen.findByText("Le soin a été modifié.");
    const input = JSON.parse(
      String(api.calls.find((call) => call.options?.method === "PUT")?.options?.body),
    );
    expect(input).toMatchObject({
      end_date: null,
      price: null,
      professional: "Camille",
      notes: "Observation",
    });
    expect(client.getQueryData(careKeys.history(OWNER, HORSE))).toBeUndefined();
    await user.click(screen.getByRole("link", { name: "← Retour aux soins" }));
    expect(await screen.findByRole("tab", { name: "Soins" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("annule la suppression sans requête et attend le 204 avant de retirer le soin", async () => {
    const api = server([care()]);
    const client = renderApp();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("link", { name: /Voir le soin Maréchal/ }));
    const trigger = await screen.findByRole("button", { name: /Supprimer le soin Maréchal/ });
    await user.click(trigger);
    expect(screen.getByRole("button", { name: "Annuler" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Annuler" }));
    expect(trigger).toHaveFocus();
    expect(api.calls.some((call) => call.options?.method === "DELETE")).toBe(false);
    await user.click(trigger);
    const gate = deferred();
    api.state.writeGate = gate.promise;
    await user.click(screen.getByRole("button", { name: "Supprimer définitivement" }));
    await waitFor(() =>
      expect(api.calls.some((call) => call.options?.method === "DELETE")).toBe(true),
    );
    expect(client.getQueryData<CarePage>(careKeys.history(OWNER, HORSE))?.items).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Annuler" })).toBeDisabled();
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await act(async () => {
      gate.resolve();
    });
    expect(await screen.findByText("Aucun soin enregistré pour ce cheval.")).toBeInTheDocument();
    expect(client.getQueryData(horseKeys.detail(OWNER, HORSE))).toEqual(horse);
    expect(client.getQueryData(careKeys.types(OWNER))).toHaveLength(8);
    expect(screen.getByRole("main")).toHaveFocus();
    const request = api.calls.find((call) => call.options?.method === "DELETE")!;
    expect(request.options?.body).toBeUndefined();
    expect(request.options?.headers).toMatchObject({
      "X-CSRF-Token": CSRF,
      "X-Revision": care().revision,
    });
  });

  it("préserve le soin modifié et permet de réessayer la lecture sans rejouer la suppression", async () => {
    const initial = care({ revision: crypto.randomUUID() });
    const api = server([initial]);
    const client = renderApp(`/soins/${HORSE}/${CARE}`);
    const user = userEvent.setup();
    const trigger = () => screen.findByRole("button", { name: /Supprimer le soin Maréchal/ });
    const confirm = "Supprimer définitivement";
    const requests = () => api.calls.filter((call) => call.options?.method === "DELETE");
    await user.click(await trigger());

    const current = care({ care_date: "2020-01-03", revision: crypto.randomUUID() });
    api.state.events = [current];
    await act(async () => {
      await client.refetchQueries({ queryKey: careKeys.detail(OWNER, HORSE, CARE) });
    });
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("2 janvier 2020");
    await user.click(within(dialog).getByRole("button", { name: confirm }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Ce soin a été modifié ailleurs",
    );
    expect(requests()[0]?.options?.headers).toMatchObject({ "X-Revision": initial.revision });
    expect(api.state.events).toEqual([current]);
    expect(client.getQueryData(careKeys.detail(OWNER, HORSE, CARE))).toEqual(current);

    // Une lecture en panne ne doit ni fermer la modale ni réactiver le DELETE.
    api.state.readFailure = 503;
    const reload = within(dialog).getByRole("button", { name: "Recharger le soin" });
    await user.click(reload);
    await within(dialog).findByText(/Le rechargement a échoué/);
    expect(within(dialog).queryByRole("button", { name: confirm })).not.toBeInTheDocument();
    api.state.readFailure = 0;
    await user.click(reload);
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(requests()).toHaveLength(1);

    await user.click(await trigger());
    expect(screen.getByRole("dialog")).toHaveTextContent("3 janvier 2020");
    await user.click(screen.getByRole("button", { name: confirm }));
    await screen.findByText("Le soin a été supprimé.");
    expect(requests()).toHaveLength(2);
    expect(requests()[1]?.options?.headers).toMatchObject({ "X-Revision": current.revision });
  });

  it("retire les commandes après relecture d’un soin déjà supprimé ailleurs", async () => {
    const api = server([care()]);
    renderApp(`/soins/${HORSE}/${CARE}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /Supprimer le soin Maréchal/ }));
    api.state.events = [];
    await user.click(screen.getByRole("button", { name: "Supprimer définitivement" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Ce soin est introuvable");
    await user.click(screen.getByRole("button", { name: "Recharger le soin" }));
    await screen.findByRole("heading", { name: "Soin indisponible" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText("Le soin a été supprimé.")).not.toBeInTheDocument();
    expect(api.calls.filter((call) => call.options?.method === "DELETE")).toHaveLength(1);
  });

  it("garde le soin et le dialogue sur erreur de suppression", async () => {
    const api = server([care()]);
    api.state.writeFailure = 503;
    const client = renderApp();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("link", { name: /Voir le soin Maréchal/ }));
    await user.click(await screen.findByRole("button", { name: /Supprimer le soin Maréchal/ }));
    await user.click(screen.getByRole("button", { name: "Supprimer définitivement" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("indisponible");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(client.getQueryData<CarePage>(careKeys.history(OWNER, HORSE))?.items).toHaveLength(1);
    expect(screen.queryByText("Le soin a été supprimé.")).not.toBeInTheDocument();
  });
});
