/**
 * Vérifier la page privée des dépenses avec l'authentification et le transport réels.
 * Les réponses HTTP fictives couvrent les filtres, les prix absents, les pannes et logout.
 *
 * La page est vérifiée avec ses sélecteurs, liens mensuels et états de chargement, pas
 * seulement avec un calcul isolé. Les réponses de l'ancienne sélection sont différées pour
 * contrôler l'affichage après changement de filtre ou de compte.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, it, vi } from "vitest";

import App from "../../app/App";
import { AuthProvider } from "../auth/AuthProvider";
import type { AuthSession } from "../auth/api";
import type { CareEvent, CareType } from "../care/api";
import { orderCareEvents } from "../care/api";
import type { Horse } from "../horses/api";

const YEAR = new Date().getUTCFullYear();
const OWNER = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const HORSE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SECOND_HORSE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const TYPE = "00000000-0000-4000-8000-000000000001";
const SECOND_TYPE = "00000000-0000-4000-8000-000000000002";
const SESSION: AuthSession = {
  user: {
    id: OWNER,
    email: "expenses@example.com",
    display_name: "Test",
    email_verified_at: "2020-01-01T10:00:00Z",
    role: "user",
    created_at: "2020-01-01T10:00:00Z",
  },
  csrf_token: "c".repeat(43),
  expires_at: "2099-01-01T10:00:00Z",
  idle_expires_at: "2099-01-01T10:00:00Z",
  terms_acceptance_required: false,
};
const HORSES: Horse[] = [
  {
    id: HORSE,
    revision: HORSE,
    photo_url: null,
    name: "Serein",
    birth_date: null,
    birth_year: 2015,
    sex: null,
    breed: null,
    notes: null,
    created_at: "2020-01-01T10:00:00Z",
    updated_at: "2020-01-01T10:00:00Z",
  },
  {
    id: SECOND_HORSE,
    revision: SECOND_HORSE,
    photo_url: null,
    name: "Aurore",
    birth_date: null,
    birth_year: 2017,
    sex: null,
    breed: null,
    notes: null,
    created_at: "2020-01-01T10:00:00Z",
    updated_at: "2020-01-01T10:00:00Z",
  },
];
const TYPES: CareType[] = [
  { id: TYPE, code: "marechal", label: "Maréchal" },
  { id: SECOND_TYPE, code: "vaccin", label: "Vaccin" },
];

/** Garder des identités uniques pour les contrôles de réponse du client. */
function care(
  index: number,
  date: string,
  price: string | null,
  horseId = HORSE,
  typeId = TYPE,
): CareEvent {
  return {
    id: `00000000-0000-4000-9000-${String(index).padStart(12, "0")}`,
    revision: `00000000-0000-4000-9000-${String(index).padStart(12, "0")}`,
    horse_id: horseId,
    care_type_id: typeId,
    care_date: date,
    price,
    end_date: null,
    professional: null,
    product: null,
    notes: null,
    created_at: "2020-01-01T10:00:00Z",
    updated_at: "2020-01-01T10:00:00Z",
  };
}
const EVENTS = [
  care(1, `${YEAR}-01-01`, "120.10"),
  care(2, `${YEAR}-02-05`, "80.20"),
  care(3, `${YEAR}-01-10`, "45.00", HORSE, SECOND_TYPE),
  care(4, `${YEAR}-01-17`, "60.00", SECOND_HORSE),
  care(5, `${YEAR}-02-19`, "0.00", SECOND_HORSE, SECOND_TYPE),
  care(6, `${YEAR}-02-20`, null),
  care(7, `${YEAR - 1}-12-28`, "90.50"),
  care(8, `${YEAR - 1}-01-01`, "70.00", SECOND_HORSE, SECOND_TYPE),
];

/** Différer explicitement une lecture pour vérifier une réponse après déconnexion. */
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** Simuler uniquement les routes que les parcours consultent, sans remplacer les hooks. */
function server(events = EVENTS) {
  const state = {
    session: SESSION as AuthSession | null,
    events,
    horses: HORSES,
    failures: {} as Record<string, number>,
    gate: null as Promise<void> | null,
  };
  const fetchMock = vi.fn<typeof fetch>(async (input, options) => {
    const url = new URL(String(input), "http://localhost");
    const path = url.pathname;
    function failure(status: number) {
      return Response.json(
        {
          error: {
            code: status === 401 ? "unauthenticated" : "service_unavailable",
            message: "Texte privé du serveur",
          },
        },
        { status },
      );
    }
    if (path === "/api/auth/me") return state.session ? Response.json(state.session) : failure(401);
    if (path === "/api/auth/csrf") return Response.json({ csrf_token: SESSION.csrf_token });
    if (path === "/api/auth/logout") {
      state.session = null;
      return new Response(null, { status: 204 });
    }
    if (path === "/api/care-events/expenses") await state.gate;
    if (state.failures[path]) return failure(state.failures[path]!);
    if (path === "/api/horses/options")
      return Response.json(state.horses.map(({ id, name }) => ({ id, name })));
    if (path === "/api/care-types") return Response.json(TYPES);
    const historyHorse = state.horses.find((item) => path === `/api/horses/${item.id}/care-events`);
    if (path === "/api/care-events" || historyHorse) {
      const offset = Number(url.searchParams.get("offset"));
      const selected = orderCareEvents(
        state.events.filter(
          (item) =>
            (!historyHorse || item.horse_id === historyHorse.id) &&
            (!url.searchParams.has("care_type_id") ||
              item.care_type_id === url.searchParams.get("care_type_id")) &&
            (!url.searchParams.has("year") ||
              Number(item.care_date.slice(0, 4)) === Number(url.searchParams.get("year"))) &&
            (!url.searchParams.has("month") ||
              Number(item.care_date.slice(5, 7)) === Number(url.searchParams.get("month"))),
        ),
      );
      return Response.json({
        items: selected.slice(offset, offset + 25),
        total: selected.length,
        offset,
        limit: 25,
      });
    }
    if (path === "/api/care-events/expenses") {
      const year = Number(url.searchParams.get("year"));
      const horseId = url.searchParams.get("horse_id") ?? "";
      const typeId = url.searchParams.get("care_type_id") ?? "";
      // Ce double HTTP produit le contrat agrégé ; le SQL réel est vérifié au backend.
      const months = Array.from({ length: 12 }, (_, index) => ({
        month: index + 1,
        cents: 0n,
        care_count: 0,
        priced_count: 0,
      }));
      for (const event of state.events) {
        if (
          (horseId && event.horse_id !== horseId) ||
          (typeId && event.care_type_id !== typeId) ||
          Number(event.care_date.slice(0, 4)) !== year
        )
          continue;
        const month = months[Number(event.care_date.slice(5, 7)) - 1]!;
        month.care_count++;
        if (event.price !== null) {
          month.priced_count++;
          month.cents += BigInt(event.price.replace(".", ""));
        }
      }
      return Response.json({
        year,
        years: [...new Set(state.events.map((item) => Number(item.care_date.slice(0, 4))))],
        months: months.map((month) => ({
          month: month.month,
          total: `${month.cents / 100n}.${String(month.cents % 100n).padStart(2, "0")}`,
          care_count: month.care_count,
          priced_count: month.priced_count,
        })),
      });
    }
    const horse = state.horses.find((item) => path === `/api/horses/${item.id}`);
    if (horse) return Response.json(horse);
    const detail = state.events.find(
      (item) => path === `/api/horses/${item.horse_id}/care-events/${item.id}`,
    );
    if (detail) {
      if (options?.method === "PUT") {
        const saved = {
          ...detail,
          ...JSON.parse(String(options.body)),
          updated_at: "2090-01-01T10:00:00Z",
        } as CareEvent;
        state.events = state.events.map((item) => (item.id === saved.id ? saved : item));
        return Response.json(saved);
      }
      return Response.json(detail);
    }
    throw new Error(`Route de test inattendue : ${path}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { state, fetchMock };
}

/** Rendre l'adresse observable pour les combinaisons de filtres et leur réinitialisation. */
function CurrentRoute() {
  const location = useLocation();
  return <span data-testid="expenses-route">{location.pathname + location.search}</span>;
}
function renderApp(path = "/depenses") {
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

describe("Page des dépenses", () => {
  it("garde un cheval au-delà de la première page dans les filtres et les montants", async () => {
    const choices = Array.from({ length: 55 }, (_, index) => ({
      ...HORSES[0]!,
      id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
      name: `Cheval ${index + 1}`,
    }));
    const last = choices[54]!;
    const api = server([care(1, `${YEAR}-01-01`, "12.50", last.id)]);
    api.state.horses = choices;
    renderApp(`/depenses?cheval=${last.id}&annee=${YEAR}`);
    expect(await screen.findByLabelText("Total des dépenses")).toHaveTextContent("12,50 €");
    expect(screen.getByLabelText("Cheval")).toHaveValue(last.id);
    expect(screen.getByRole("option", { name: last.name })).toBeInTheDocument();
    expect(
      api.fetchMock.mock.calls.some(
        ([path]) => new URL(String(path), "http://localhost").pathname === "/api/horses",
      ),
    ).toBe(false);
  });

  it.each(["", HORSE])("conserve l'année et le type en ouvrant les soins : %s", async (horseId) => {
    const api = server();
    renderApp(`/depenses?type=${TYPE}&annee=${YEAR - 1}${horseId ? `&cheval=${horseId}` : ""}`);
    await screen.findByLabelText("Total des dépenses");
    await userEvent.setup().click(screen.getByRole("link", { name: "Voir les soins" }));
    const list = await screen.findByRole("list", { name: "Historique des soins" });
    expect(within(list).getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("group", { name: "Période des soins" })).toHaveTextContent(
      `Année ${YEAR - 1}`,
    );
    expect(screen.getByTestId("expenses-route")).toHaveTextContent(
      `/soins${horseId ? `/${horseId}` : ""}?type=${TYPE}&annee=${YEAR - 1}`,
    );
    expect(
      api.fetchMock.mock.calls.some(([path]) => {
        const url = new URL(String(path), "http://localhost");
        return (
          url.pathname.endsWith("care-events") && url.searchParams.get("year") === String(YEAR - 1)
        );
      }),
    ).toBe(true);
  });

  it("ouvre un mois au clavier, pagine ses soins et conserve la période au retour du détail", async () => {
    const api = server([
      ...Array.from({ length: 30 }, (_, index) => care(index + 1, `${YEAR}-02-01`, "1.00")),
      care(31, `${YEAR}-03-01`, "2.00"),
      care(32, `${YEAR - 1}-02-01`, "3.00"),
      care(33, `${YEAR}-02-01`, "4.00", SECOND_HORSE),
      care(34, `${YEAR}-02-01`, "5.00", HORSE, SECOND_TYPE),
    ]);
    renderApp(`/depenses?cheval=${HORSE}&type=${TYPE}&annee=${YEAR}`);
    await screen.findByLabelText("Total des dépenses");
    const february = screen.getByRole("link", { name: /^Février.*30,00/ });
    expect(february).toHaveAttribute("href", `/soins/${HORSE}?type=${TYPE}&annee=${YEAR}&mois=2`);
    const user = userEvent.setup();
    act(() => february.focus());
    await user.keyboard("{Enter}");
    let list = await screen.findByRole("list", { name: "Historique des soins" });
    expect(within(list).getAllByRole("link")).toHaveLength(25);
    expect(screen.getByRole("group", { name: "Période des soins" })).toHaveTextContent(
      `Février ${YEAR}`,
    );
    await user.click(screen.getByRole("button", { name: "Suivant" }));
    list = await screen.findByRole("list", { name: "Historique des soins" });
    expect(within(list).getAllByRole("link")).toHaveLength(5);
    await user.click(within(list).getAllByRole("link")[0]!);
    await user.click(await screen.findByRole("link", { name: "← Retour aux soins" }));
    expect(
      await screen.findByRole("navigation", { name: "Pagination des soins" }),
    ).toHaveTextContent("Page 2 sur 2 · 30 soins");
    expect(screen.getByTestId("expenses-route")).toHaveTextContent(`annee=${YEAR}&mois=2&page=2`);
    await user.selectOptions(screen.getByLabelText("Filtrer les soins par cheval"), SECOND_HORSE);
    list = await screen.findByRole("list", { name: "Historique des soins" });
    expect(within(list).getAllByRole("link")).toHaveLength(1);
    expect(screen.getByTestId("expenses-route")).toHaveTextContent(
      `/soins/${SECOND_HORSE}?type=${TYPE}&annee=${YEAR}&mois=2`,
    );
    expect(screen.getByTestId("expenses-route")).not.toHaveTextContent("page=");
    expect(
      api.fetchMock.mock.calls
        .filter(([path]) =>
          new URL(String(path), "http://localhost").pathname.endsWith("care-events"),
        )
        .every(([path]) => {
          const params = new URL(String(path), "http://localhost").searchParams;
          return params.get("year") === String(YEAR) && params.get("month") === "2";
        }),
    ).toBe(true);
    await user.click(screen.getByRole("button", { name: "Retirer le filtre de période" }));
    expect(screen.getByTestId("expenses-route")).toHaveTextContent(
      `/soins/${SECOND_HORSE}?type=${TYPE}`,
    );
    expect(screen.queryByRole("group", { name: "Période des soins" })).not.toBeInTheDocument();
  });

  it("ouvre aussi un mois sans dépense avec un état vide limité à la période", async () => {
    server([care(1, `${YEAR}-02-01`, "1.00")]);
    renderApp();
    await screen.findByLabelText("Total des dépenses");
    await userEvent.setup().click(screen.getByRole("link", { name: /^Janvier.*0,00/ }));
    expect(
      await screen.findByText("Aucun soin pour cette période et ces filtres."),
    ).toBeInTheDocument();
    expect(screen.getByTestId("expenses-route")).toHaveTextContent(`/soins?annee=${YEAR}&mois=1`);
  });

  it("conserve les dépenses au-delà de la première page sans télécharger l'historique", async () => {
    const api = server(
      Array.from({ length: 30 }, (_, index) => care(index + 1, `${YEAR}-01-01`, "0.10")),
    );
    renderApp();
    expect(await screen.findByLabelText("Total des dépenses")).toHaveTextContent("3,00 €");
    expect(screen.getByText("30 soins avec un prix")).toBeInTheDocument();
    expect(
      api.fetchMock.mock.calls.some(([path]) =>
        String(path).startsWith("/api/care-events/expenses?"),
      ),
    ).toBe(true);
    expect(
      api.fetchMock.mock.calls.some(
        ([path]) => new URL(String(path), "http://localhost").pathname === "/api/care-events",
      ),
    ).toBe(false);
  });

  it("ouvre l'année courante et donne les douze montants au survol, au clavier et dans le tableau", async () => {
    server();
    renderApp();
    expect(await screen.findByLabelText("Total des dépenses")).toHaveTextContent("305,30 €");
    expect(screen.getByRole("link", { name: "Dépenses" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByLabelText("Année")).toHaveValue(String(YEAR));
    expect(
      screen.getByText("1 soin sans prix n’est pas inclus dans ce total."),
    ).toBeInTheDocument();
    const chart = screen.getByRole("figure", { name: `Dépenses mensuelles de ${YEAR}` });
    expect(within(chart).getAllByRole("link")).toHaveLength(12);
    const january = within(chart).getByRole("link", { name: /^Janvier.*225,10/ });
    const user = userEvent.setup();
    await user.hover(january);
    act(() => january.focus());
    expect(january).toHaveFocus();
    expect(within(chart).getByText(`Janvier ${YEAR}`)).toBeInTheDocument();
    await user.keyboard("{Tab}");
    expect(within(chart).getByRole("link", { name: /^Février.*80,20/ })).toHaveFocus();
    expect(within(chart).getByText(`Février ${YEAR}`)).toBeInTheDocument();
    await user.click(screen.getByText("Voir les montants par mois"));
    const table = screen.getByRole("table", { name: `Détail des dépenses de ${YEAR}` });
    expect(within(table).getAllByRole("row")).toHaveLength(13);
    expect(within(table).getByRole("row", { name: /^Février 2 80,20\s€$/ })).toBeInTheDocument();
  });

  it("combine les trois filtres, conserve les années et réinitialise l'année courante", async () => {
    const api = server();
    renderApp();
    await screen.findByLabelText("Total des dépenses");
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText("Cheval"), HORSE);
    expect(screen.getByLabelText("Total des dépenses")).toHaveTextContent("245,30 €");
    await user.selectOptions(screen.getByLabelText("Type de soin"), TYPE);
    expect(screen.getByLabelText("Total des dépenses")).toHaveTextContent("200,30 €");
    await user.selectOptions(screen.getByLabelText("Année"), String(YEAR - 1));
    expect(screen.getByLabelText("Total des dépenses")).toHaveTextContent("90,50 €");
    expect(screen.getByTestId("expenses-route")).toHaveTextContent(`cheval=${HORSE}`);
    expect(screen.getByTestId("expenses-route")).toHaveTextContent(`type=${TYPE}`);
    expect(screen.getByTestId("expenses-route")).toHaveTextContent(`annee=${YEAR - 1}`);
    expect(screen.getByRole("link", { name: /^Décembre.*90,50/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Voir les soins" })).toHaveAttribute(
      "href",
      `/soins/${HORSE}?type=${TYPE}&annee=${YEAR - 1}`,
    );
    await user.selectOptions(screen.getByLabelText("Cheval"), "");
    await user.selectOptions(screen.getByLabelText("Type de soin"), "");
    expect(screen.getByLabelText("Total des dépenses")).toHaveTextContent("160,50 €");
    await user.click(screen.getByRole("button", { name: "Réinitialiser les filtres" }));
    expect(screen.getByLabelText("Total des dépenses")).toHaveTextContent("305,30 €");
    expect(screen.getByTestId("expenses-route")).toHaveTextContent(/^\/depenses$/);
    expect(api.fetchMock.mock.calls.some(([path]) => path === "/api/care-events")).toBe(false);
    expect(
      api.fetchMock.mock.calls.some(([path]) =>
        String(path).includes(`horse_id=${HORSE}&care_type_id=${TYPE}`),
      ),
    ).toBe(true);
  });

  it("restaure les filtres d'une adresse directe", async () => {
    server();
    renderApp(`/depenses?cheval=${HORSE}&type=${TYPE}&annee=${YEAR - 1}`);
    expect(await screen.findByLabelText("Total des dépenses")).toHaveTextContent("90,50 €");
    expect(screen.getByLabelText("Cheval")).toHaveValue(HORSE);
    expect(screen.getByLabelText("Type de soin")).toHaveValue(TYPE);
    expect(screen.getByLabelText("Année")).toHaveValue(String(YEAR - 1));
  });

  it.each(["annee=oops", "cheval=cheval-inconnu", "type=type-inconnu"])(
    "ne présente pas un total pour un filtre invalide : %s",
    async (params) => {
      server();
      renderApp(`/depenses?${params}`);
      await waitFor(() => expect(screen.getByLabelText("Cheval")).toBeEnabled());
      expect(await screen.findByRole("alert")).toBeInTheDocument();
      expect(screen.queryByLabelText("Total des dépenses")).not.toBeInTheDocument();
      await userEvent
        .setup()
        .click(screen.getByRole("button", { name: "Réinitialiser les filtres" }));
      expect(await screen.findByLabelText("Total des dépenses")).toHaveTextContent("305,30 €");
    },
  );

  it.each([null, "0.00"])("distingue un prix absent d'un soin gratuit : %s", async (price) => {
    server([care(1, `${YEAR}-01-01`, price)]);
    renderApp();
    expect(await screen.findByLabelText("Total des dépenses")).toHaveTextContent("0,00 €");
    if (price === null) {
      expect(screen.queryByRole("figure")).not.toBeInTheDocument();
      expect(
        screen.getByText("Les soins de cette sélection n’ont pas encore de prix."),
      ).toBeInTheDocument();
    } else {
      expect(screen.getByRole("figure")).toBeInTheDocument();
      expect(screen.getByText("1 soin avec un prix")).toBeInTheDocument();
      expect(screen.queryByText(/sans prix n’est pas inclus/)).not.toBeInTheDocument();
    }
  });

  it("sépare l'absence de soins d'un carnet sans chevaux", async () => {
    const api = server([]);
    const client = renderApp();
    expect(await screen.findByLabelText("Total des dépenses")).toHaveTextContent("0,00 €");
    expect(screen.getByText(`Aucun soin pour cette sélection en ${YEAR}.`)).toBeInTheDocument();
    api.state.horses = [];
    await act(async () => {
      await client.invalidateQueries({ queryKey: ["horses", OWNER, "options"] });
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Ajouter un cheval" }));
    expect(screen.getByRole("dialog", { name: "Ajouter un cheval" })).toHaveAttribute("open");
    await user.click(screen.getByRole("button", { name: "Annuler" }));
    expect(screen.queryByLabelText("Total des dépenses")).not.toBeInTheDocument();
  });

  it.each(["/api/horses/options", "/api/care-types", "/api/care-events/expenses"])(
    "masque aussi les montants et options en cache après un refus de %s",
    async (path) => {
      const api = server();
      const client = renderApp();
      await screen.findByLabelText("Total des dépenses");
      api.state.failures[path] = 403;
      await act(async () => {
        await client.invalidateQueries();
      });
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Vous n’avez pas accès à ces dépenses.",
      );
      expect(screen.queryByLabelText("Total des dépenses")).not.toBeInTheDocument();
      expect(screen.queryByRole("figure")).not.toBeInTheDocument();
      expect(screen.queryByRole("option", { name: "Serein" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Réessayer" })).not.toBeInTheDocument();
      expect(screen.queryByText("Texte privé du serveur")).not.toBeInTheDocument();
    },
  );

  it("préserve la sélection et la dernière lecture sur panne puis reprend", async () => {
    const api = server();
    const client = renderApp(`/depenses?cheval=${HORSE}&type=${TYPE}&annee=${YEAR - 1}`);
    await screen.findByLabelText("Total des dépenses");
    api.state.failures["/api/care-events/expenses"] = 503;
    await act(async () => {
      await client.invalidateQueries();
    });
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByLabelText("Total des dépenses")).toHaveTextContent("90,50 €");
    expect(
      screen.getByText("Les montants affichés proviennent de la dernière lecture réussie."),
    ).toBeInTheDocument();
    api.state.failures["/api/care-events/expenses"] = 0;
    await userEvent.setup().click(screen.getByRole("button", { name: "Réessayer" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(screen.getByLabelText("Année")).toHaveValue(String(YEAR - 1));
  });

  it("reprend un prix modifié dans la fiche du soin", async () => {
    server([care(1, `${YEAR}-01-01`, "120.10")]);
    renderApp();
    await screen.findByLabelText("Total des dépenses");
    const user = userEvent.setup();
    await user.click(screen.getByRole("link", { name: "Voir les soins" }));
    await user.click(await screen.findByRole("link", { name: /Voir le soin Maréchal/ }));
    await user.click(await screen.findByRole("button", { name: "Modifier le soin" }));
    await user.clear(screen.getByLabelText(/^Prix \(€\)/));
    await user.type(screen.getByLabelText(/^Prix \(€\)/), "135,25");
    await user.click(screen.getByRole("button", { name: "Enregistrer les modifications" }));
    await screen.findByText("Le soin a été modifié.");
    await user.click(screen.getByRole("link", { name: "Dépenses" }));
    expect(await screen.findByLabelText("Total des dépenses")).toHaveTextContent("135,25 €");
    expect(screen.getByRole("link", { name: /^Janvier.*135,25/ })).toBeInTheDocument();
  });

  it("protège l'accès direct sans session", async () => {
    const api = server();
    api.state.session = null;
    renderApp();
    expect(await screen.findByRole("heading", { name: "Bienvenue." })).toBeInTheDocument();
    expect(screen.queryByLabelText("Total des dépenses")).not.toBeInTheDocument();
    expect(api.fetchMock.mock.calls.every(([path]) => String(path).startsWith("/api/auth/"))).toBe(
      true,
    );
  });

  it("annule une lecture encore en cours lorsque le compte se déconnecte", async () => {
    const gate = deferred();
    const api = server();
    api.state.gate = gate.promise;
    const client = renderApp();
    await waitFor(() =>
      expect(
        api.fetchMock.mock.calls.some(([path]) =>
          String(path).startsWith("/api/care-events/expenses?"),
        ),
      ).toBe(true),
    );
    const requestSignal = api.fetchMock.mock.calls.find(([path]) =>
      String(path).startsWith("/api/care-events/expenses?"),
    )![1]!.signal;
    await userEvent.setup().click(screen.getByRole("button", { name: "Se déconnecter" }));
    await screen.findByRole("heading", { name: "Bienvenue." });
    expect(requestSignal?.aborted).toBe(true);
    await act(async () => {
      gate.resolve();
      await gate.promise;
    });
    expect(screen.queryByLabelText("Total des dépenses")).not.toBeInTheDocument();
    await waitFor(() => {
      const retainedKeys = client
        .getQueryCache()
        .getAll()
        .filter((query) => query.queryKey.includes(OWNER) && query.state.data !== undefined)
        .map((query) => query.queryKey);
      expect(retainedKeys, JSON.stringify(retainedKeys)).toEqual([]);
    });
  });
});
