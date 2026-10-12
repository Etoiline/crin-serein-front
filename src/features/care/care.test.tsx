/**
 * Exercer les soins depuis la fiche réelle avec session, cache, transport et CSRF.
 * Les réponses HTTP sont fictives et différables ; les assertions portent sur
 * la saisie visible, les confirmations, les refus et les courses de navigation.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeAll, describe, expect, it, vi } from "vitest";

import App from "../../app/App";
import { ApiError, SESSION_EXPIRED_EVENT } from "../../lib/api/client";
import type { AuthSession } from "../auth/api";
import { AuthProvider } from "../auth/AuthProvider";
import type { Horse } from "../horses/api";
import { horseKeys } from "../horses/queries";
import {
  carePriceLabel,
  listCareEvents,
  orderCareEvents,
  parseCareEvent,
  parseCareType,
} from "./api";
import type { CareEvent, CareInput, CareType } from "./api";
import { careKeys } from "./queries";

const OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const HORSE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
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
    created_at: "2026-10-10T10:00:00Z",
  },
  csrf_token: CSRF,
  expires_at: "2027-01-01T10:00:00Z",
  idle_expires_at: "2027-01-01T10:00:00Z",
};
const horse: Horse = {
  id: HORSE,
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
    created_at: "2020-01-03T10:00:00.000001Z",
    updated_at: "2020-01-03T10:00:00.000001Z",
    ...changes,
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
    readFailure: 0,
    catalogueFailure: 0,
    writeFailure: 0,
    writeFields: ["price", "birth_date", "inconnu"],
    malformedWrite: false,
    writeGate: null as Promise<void> | null,
    readGate: null as Promise<void> | null,
  };
  const calls: Array<{ path: string; search: string; options: RequestInit | undefined }> = [];
  const fetchMock = vi.fn<typeof fetch>(async (input, options) => {
    const url = new URL(String(input), "http://localhost");
    const path = url.pathname;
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
    if (path === "/api/auth/logout") {
      state.session = null;
      return new Response(null, { status: 204 });
    }
    if (path === "/api/care-types")
      return state.catalogueFailure ? failure(state.catalogueFailure) : Response.json(TYPES);
    if (path === `/api/horses/${HORSE}`) return Response.json(horse);
    if (path === "/api/horses") return Response.json([horse]);
    if (path.startsWith(`/api/horses/${HORSE}/care-events`)) {
      if (options?.method === "GET") {
        const selected = url.searchParams.get("care_type_id");
        const snapshot = state.events.filter(
          (event) => !selected || event.care_type_id === selected,
        );
        await state.readGate;
        return state.readFailure ? failure(state.readFailure) : Response.json(snapshot);
      }
      await state.writeGate;
      if (state.writeFailure) return failure(state.writeFailure, state.writeFields);
      if (state.malformedWrite) return Response.json({ id: CARE });
      if (options?.method === "DELETE") {
        state.events = state.events.filter((event) => !path.endsWith(event.id));
        return new Response(null, { status: 204 });
      }
      const inputCare = JSON.parse(String(options?.body)) as CareInput;
      const saved = care({ ...inputCare, updated_at: "2026-10-12T10:00:00Z" });
      state.events = [...state.events.filter((event) => event.id !== saved.id), saved];
      return Response.json(saved, { status: options?.method === "POST" ? 201 : 200 });
    }
    throw new Error(`Route de test inattendue : ${path}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { state, calls, fetchMock };
}

/** Monter l'application privée avec un cache neuf et sans reprise automatique. */
function renderApp() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false, gcTime: Infinity },
    },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/mes-chevaux/${HORSE}`]}>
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

describe("Contrats de soins", () => {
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
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json([care()])));
    await expect(listCareEvents(HORSE, typeId("cure"))).rejects.toThrow(ApiError);
  });
});

describe("Ajout et historique web", () => {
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
    expect(screen.queryByText("Le soin a été ajouté.")).not.toBeInTheDocument();
    expect(client.getQueryData(careKeys.history(OWNER, HORSE))).toEqual([]);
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
    await screen.findByText("Note privée");
    api.state.readFailure = 404;
    await act(async () => {
      await client.invalidateQueries({ queryKey: careKeys.history(OWNER, HORSE) });
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("Ce soin est introuvable");
    expect(screen.queryByText("Note privée")).not.toBeInTheDocument();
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

describe("Modification et suppression web", () => {
  it("revient au déclencheur après annulation sans envoyer de modification", async () => {
    const api = server([care()]);
    renderApp();
    const user = userEvent.setup();
    const trigger = await screen.findByRole("button", { name: /Modifier le soin Maréchal/ });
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
    await user.click(await screen.findByRole("button", { name: /Modifier le soin Maréchal/ }));
    const gate = deferred();
    api.state.readGate = gate.promise;
    const previousReads = api.calls.filter((call) => call.path.endsWith("care-events")).length;
    act(() => {
      void client.invalidateQueries({ queryKey: careKeys.history(OWNER, HORSE) });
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
    expect(client.getQueryData<CareEvent[]>(careKeys.history(OWNER, HORSE))?.[0]?.price).toBe(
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
    await user.click(await screen.findByRole("button", { name: /Modifier le soin Cure/ }));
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
    expect(client.getQueryData<CareEvent[]>(careKeys.history(OWNER, HORSE))?.[0]?.price).toBeNull();
    expect(screen.getByRole("heading", { name: "Serein" })).toBeInTheDocument();
  });

  it("annule la suppression sans requête et attend le 204 avant de retirer le soin", async () => {
    const api = server([care()]);
    const client = renderApp();
    const user = userEvent.setup();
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
    expect(client.getQueryData(careKeys.history(OWNER, HORSE))).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Annuler" })).toBeDisabled();
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await act(async () => {
      gate.resolve();
    });
    expect(await screen.findByText("Aucun soin enregistré pour ce cheval.")).toBeInTheDocument();
    expect(client.getQueryData(horseKeys.detail(OWNER, HORSE))).toEqual(horse);
    expect(client.getQueryData(careKeys.types(OWNER))).toHaveLength(8);
    expect(screen.getByRole("button", { name: "Ajouter un soin" })).toHaveFocus();
    const request = api.calls.find((call) => call.options?.method === "DELETE")!;
    expect(request.options?.body).toBeUndefined();
    expect(request.options?.headers).toMatchObject({ "X-CSRF-Token": CSRF });
  });

  it("garde le soin et le dialogue sur erreur de suppression", async () => {
    const api = server([care()]);
    api.state.writeFailure = 503;
    const client = renderApp();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /Supprimer le soin Maréchal/ }));
    await user.click(screen.getByRole("button", { name: "Supprimer définitivement" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("indisponible");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(client.getQueryData(careKeys.history(OWNER, HORSE))).toHaveLength(1);
    expect(screen.queryByText("Le soin a été supprimé.")).not.toBeInTheDocument();
  });
});
