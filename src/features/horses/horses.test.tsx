/**
 * Vérifier le parcours visible, les confirmations serveur et le nettoyage des caches.
 * Le serveur HTTP est simulé, tandis que les composants, CSRF et AuthProvider
 * restent réels. Les réponses différées contrôlent les courses sans délais fixes.
 * La recherche et le sexe filtrent l'affichage sans réduire le cache du compte.
 * PostgreSQL et le navigateur réel complètent ces tests de comportement web.
 *
 * Les formulaires et modales sont exercés avant et après résolution du transport pour
 * distinguer attente et sauvegarde. Les scénarios contrôlent le retour au carnet, la
 * précision de naissance et le comportement de la photo au fil des corrections.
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
import { reminderKeys } from "../reminders/queries";
import { HORSE_PAGE_SIZE, listHorses, listHorseOptions, parseHorse } from "./api";
import type { Horse, HorseInput, HorsePage } from "./api";
import { readHorsePhoto } from "./photos";
import { horseKeys } from "./queries";
import { filterHorses, parseHorseSexFilter } from "./search";

const OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const REVISION = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const NEW_REVISION = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const CSRF = "c".repeat(43);

// jsdom expose le dialogue sans ses méthodes natives. Ces doubles couvrent le
// montage et le focus explicite ; le confinement clavier est relu dans le navigateur.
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
const SESSION: AuthSession = {
  user: {
    id: OWNER,
    email: "test@example.com",
    display_name: "Test",
    email_verified_at: "2026-10-09T10:00:00Z",
    role: "user",
    created_at: "2026-10-09T10:00:00Z",
  },
  csrf_token: CSRF,
  expires_at: "2026-10-10T10:00:00Z",
  idle_expires_at: "2026-10-09T11:00:00Z",
  terms_acceptance_required: false,
};

/** Fournir une fiche complète connue pour distinguer saisie et réponse confirmée. */
function horse(overrides: Partial<Horse> = {}): Horse {
  return {
    id: ID,
    name: "Serein",
    birth_date: null,
    birth_year: 2015,
    sex: "gelding",
    breed: "Selle français",
    notes: "Note initiale",
    photo_url: null,
    created_at: "2026-10-09T10:00:00Z",
    updated_at: "2026-10-09T10:00:00Z",
    revision: REVISION,
    ...overrides,
  };
}

/** Représenter le contrat paginé avec l'ordre stable du serveur fictif. */
function horsePage(horses: Horse[], search = "", sex = "", offset = 0): HorsePage {
  const selected = filterHorses(horses, search, parseHorseSexFilter(sex)).sort((left, right) => {
    const a = left.name.toLowerCase(),
      b = right.name.toLowerCase();
    return a < b ? -1 : a > b ? 1 : left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });
  return {
    items: selected.slice(offset, offset + HORSE_PAGE_SIZE),
    total: selected.length,
    all_total: horses.length,
    offset,
    limit: HORSE_PAGE_SIZE,
  };
}

/** Résoudre explicitement une réponse réseau pour observer l'état avant confirmation. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** Simuler les réponses utiles sans prétendre réimplémenter les droits du backend. */
function server(initial: Horse[] = [], signedIn = true) {
  const state = {
    session: signedIn ? (SESSION as AuthSession | null) : null,
    horses: initial,
    readFailure: 0,
    writeFailure: 0,
    writeCode: "validation_error",
    networkFailure: false,
    writeGate: null as Promise<void> | null,
    listGate: null as Promise<void> | null,
  };
  const calls: Array<{ path: string; search: string; options: RequestInit | undefined }> = [];
  const fetchMock = vi.fn<typeof fetch>(async (input, options) => {
    const url = new URL(String(input), "http://localhost");
    const path = url.pathname;
    calls.push({ path, search: url.search, options });
    if (path === "/api/auth/me")
      return state.session
        ? Response.json(state.session)
        : Response.json({ error: { code: "unauthenticated" } }, { status: 401 });
    if (path === "/api/auth/csrf") return Response.json({ csrf_token: CSRF });
    // Le lien de la fiche ouvre la page des soins, sans charger ses données
    // avant la navigation. Ces scénarios restent centrés sur les chevaux.
    if (path === "/api/care-types") return Response.json([{ id: ID, code: "cure", label: "Cure" }]);
    if (path.endsWith("/care-events") && options?.method === "GET")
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
    if ((path === "/api/horses" || path === "/api/horses/options") && options?.method === "GET") {
      const snapshot = path.endsWith("/options")
        ? state.horses.map(({ id, name }) => ({ id, name }))
        : horsePage(
            state.horses,
            url.searchParams.get("q") ?? "",
            url.searchParams.get("sex") ?? "",
            Number(url.searchParams.get("offset")),
          );
      await state.listGate;
      if (state.readFailure)
        return Response.json(
          {
            error: { code: state.readFailure === 401 ? "unauthenticated" : "service_unavailable" },
          },
          { status: state.readFailure },
        );
      return Response.json(snapshot);
    }
    if (path.startsWith("/api/horses")) {
      if (options?.method === "GET") {
        if (state.readFailure)
          return Response.json(
            {
              error: {
                code: state.readFailure === 401 ? "unauthenticated" : "service_unavailable",
              },
            },
            { status: state.readFailure },
          );
        const found = state.horses.find((item) => path.endsWith(item.id));
        return found && !state.readFailure
          ? Response.json(found)
          : Response.json({ error: { code: "horse_not_found" } }, { status: 404 });
      }
      await state.writeGate;
      if (state.networkFailure) throw new TypeError("Network failure");
      if (state.writeFailure)
        return Response.json(
          {
            error: {
              code: state.writeCode,
              message: "corps privé ignoré",
              fields: ["name", "champ_inconnu"],
            },
          },
          { status: state.writeFailure },
        );
      if (options?.method === "DELETE") {
        const found = state.horses.find((item) => path.endsWith(item.id));
        if (!found) return Response.json({ error: { code: "horse_not_found" } }, { status: 404 });
        if (new Headers(options.headers).get("X-Revision") !== found.revision)
          return Response.json({ error: { code: "horse_revision_conflict" } }, { status: 409 });
        state.horses = state.horses.filter((item) => item.id !== found.id);
        return new Response(null, { status: 204 });
      }
      const input = JSON.parse(String(options?.body)) as Partial<Horse & HorseInput>;
      const targetId = options?.method === "PUT" ? path.split("/").at(-1)! : ID;
      const previous = state.horses.find((item) => item.id === targetId);
      if (options?.method === "PUT" && previous?.revision !== input.revision)
        return Response.json({ error: { code: "horse_revision_conflict" } }, { status: 409 });
      const saved = horse({
        ...previous,
        ...input,
        ...(Object.hasOwn(input, "photo")
          ? { photo_url: input.photo ? `/horses/${targetId}/photo?v=${OWNER}` : null }
          : {}),
        id: targetId,
        name: `${input.name} confirmé`,
        revision: crypto.randomUUID(),
        updated_at: "2026-10-09T10:05:00Z",
      });
      state.horses = [...state.horses.filter((item) => item.id !== saved.id), saved];
      return Response.json(saved, { status: options?.method === "POST" ? 201 : 200 });
    }
    throw new Error(`Route de test inattendue : ${path}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { state, calls, fetchMock };
}

/** Montrer le chemin et les filtres réels du routeur dans le banc de test uniquement. */
function CurrentRoute() {
  const location = useLocation();
  return <span data-testid="route">{location.pathname + location.search}</span>;
}

/** Monter une session et un cache neufs, sans reprises silencieuses de mutations. */
function renderApp(path = "/mes-chevaux") {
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

describe("Photos des chevaux", () => {
  it("choisit un portrait distinct pour chaque sexe et un portrait neutre", async () => {
    const horses = (["mare", "gelding", "stallion", null] as const).map((sex, index) =>
      horse({ id: `00000000-0000-4000-8000-00000000000${index}`, name: `Cheval ${index}`, sex }),
    );
    server(horses);
    renderApp();
    const list = await screen.findByRole("list", { name: "Chevaux" });
    expect(
      within(list)
        .getAllByRole("img")
        .map((image) => image.getAttribute("src")),
    ).toEqual([
      "/horses/mare.svg",
      "/horses/gelding.svg",
      "/horses/stallion.svg",
      "/horses/unknown.svg",
    ]);
  });

  it("affiche la photo privée et revient au portrait si son chargement échoue", async () => {
    server([horse({ photo_url: `/horses/${ID}/photo?v=${OWNER}` })]);
    renderApp();
    const image = await screen.findByRole("img", { name: "Photo de Serein" });
    expect(image).toHaveAttribute("src", `/api/horses/${ID}/photo?v=${OWNER}`);
    fireEvent.error(image);
    expect(screen.getByRole("img", { name: "Illustration par défaut — Serein" })).toHaveAttribute(
      "src",
      "/horses/gelding.svg",
    );
  });

  it("diffère les photos du carnet et demande immédiatement celle de la fiche", async () => {
    const url = `/horses/${ID}/photo?v=${OWNER}`;
    server([horse({ photo_url: url })]);
    renderApp();
    const user = userEvent.setup();

    // jsdom permet de contrôler les consignes transmises au navigateur.
    // La distance de préchargement dépend ensuite de la fenêtre et du réseau.
    const card = await screen.findByRole("img", { name: "Photo de Serein" });
    expect(card).toHaveAttribute("loading", "lazy");
    expect(card).toHaveAttribute("decoding", "async");
    await user.click(screen.getByRole("link", { name: "Serein" }));
    await screen.findByRole("heading", { name: "Serein", level: 1 });
    const header = screen.getByRole("img", { name: "Photo de Serein" });
    expect(header).toHaveAttribute("src", `/api${url}`);
    expect(header).toHaveAttribute("loading", "eager");
    expect(header).toHaveAttribute("decoding", "async");
  });

  it("prévisualise puis ajoute la photo dans la même sauvegarde que la fiche", async () => {
    const api = server();
    renderApp("/mes-chevaux/ajouter");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Nom du cheval"), "Aurore");
    await user.upload(
      screen.getByLabelText(/Photo du cheval/),
      new File(["photo fictive"], "aurore.png", { type: "image/png" }),
    );
    const image = await screen.findByRole("img", { name: "Photo de Aurore" });
    expect(image).toHaveAttribute("loading", "eager");
    const source = image.getAttribute("src");
    expect(source).toMatch(/^data:image\/png;base64,/);
    await user.click(screen.getByRole("button", { name: "Ajouter ce cheval" }));
    await screen.findByRole("heading", { name: "Aurore confirmé" });
    const create = api.calls.find(
      (call) => call.path === "/api/horses" && call.options?.method === "POST",
    );
    expect(JSON.parse(String(create?.options?.body))).toMatchObject({
      name: "Aurore",
      photo: source,
    });
  });

  it("préserve la photo omise et permet de la retirer explicitement", async () => {
    const api = server([horse({ photo_url: `/horses/${ID}/photo?v=${OWNER}` })]);
    renderApp(`/mes-chevaux/${ID}/modifier`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Enregistrer les modifications" }));
    await screen.findByRole("heading", { name: "Serein confirmé" });
    const preserved = api.calls.find((call) => call.options?.method === "PUT");
    expect(JSON.parse(String(preserved?.options?.body))).not.toHaveProperty("photo");
    await user.click(screen.getByRole("link", { name: "Modifier la fiche" }));
    await user.click(await screen.findByRole("button", { name: "Retirer la photo" }));
    expect(screen.getByRole("img")).toHaveAttribute("src", "/horses/gelding.svg");
    await user.click(screen.getByRole("button", { name: "Enregistrer les modifications" }));
    await screen.findByRole("heading", { name: "Serein confirmé confirmé" });
    const updates = api.calls.filter((call) => call.options?.method === "PUT");
    expect(JSON.parse(String(updates[1]?.options?.body))).toHaveProperty("photo", null);
  });

  it("conserve la photo et le brouillon après un échec de sauvegarde", async () => {
    const api = server();
    api.state.writeFailure = 503;
    renderApp("/mes-chevaux/ajouter");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Nom du cheval"), "Aurore");
    await user.upload(
      screen.getByLabelText(/Photo du cheval/),
      new File(["photo fictive"], "aurore.png", { type: "image/png" }),
    );
    const source = (await screen.findByRole("img", { name: "Photo de Aurore" })).getAttribute(
      "src",
    );
    await user.click(screen.getByRole("button", { name: "Ajouter ce cheval" }));
    await screen.findByText(/Votre saisie est conservée/);
    expect(screen.getByLabelText("Nom du cheval")).toHaveValue("Aurore");
    expect(screen.getByRole("img", { name: "Photo de Aurore" })).toHaveAttribute("src", source);
  });

  it("refuse un format non accepté et une photo vide ou trop lourde", async () => {
    await expect(
      readHorsePhoto(new File(["svg"], "horse.svg", { type: "image/svg+xml" })),
    ).rejects.toThrow(/JPEG, PNG ou WebP/);
    await expect(readHorsePhoto(new File([], "empty.png", { type: "image/png" }))).rejects.toThrow(
      /5 Mo/,
    );
    await expect(
      readHorsePhoto(
        new File([new Uint8Array(5 * 1024 * 1024 + 1)], "large.png", { type: "image/png" }),
      ),
    ).rejects.toThrow(/5 Mo/);
  });

  it("refuse une URL de photo externe, d'une autre fiche ou sans version", () => {
    for (const photo_url of [
      "https://example.com/image.jpg",
      `/horses/${OWNER}/photo?v=${OWNER}`,
      `/horses/${ID}/photo`,
    ]) {
      expect(() => parseHorse(horse({ photo_url }))).toThrow(ApiError);
    }
  });
});

describe("Contrats chevaux", () => {
  it("transmet les filtres et le décalage et garde les compteurs complets", async () => {
    const data = { items: [horse()], total: 26, all_total: 55, offset: 25, limit: 25 };
    const fetchMock = vi.fn().mockResolvedValue(Response.json(data));
    vi.stubGlobal("fetch", fetchMock);
    await expect(listHorses(undefined, "Serein", "gelding", 25)).resolves.toEqual(data);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/api/horses?offset=25&limit=25&q=Serein&sex=gelding",
    );
  });

  it.each([
    { total: -1 },
    { all_total: 0 },
    { offset: 2 },
    { limit: 100 },
    { items: [horse(), horse()] },
  ])("refuse une page incohérente : %o", async (change) => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(Response.json({ ...horsePage([horse()]), ...change })),
    );
    await expect(listHorses()).rejects.toThrow(ApiError);
  });

  it("refuse des lignes hors filtre et des choix partiels ou en double", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(horsePage([horse()]))));
    await expect(listHorses(undefined, "", "mare")).rejects.toThrow(ApiError);
    await expect(listHorses(undefined, "Aurore")).rejects.toThrow(ApiError);
    for (const options of [
      [{ id: ID }],
      [
        { id: ID, name: "Serein" },
        { id: ID, name: "Autre" },
      ],
    ]) {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(options)));
      await expect(listHorseOptions()).rejects.toThrow(ApiError);
    }
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json([horse()])));
    await expect(listHorseOptions()).resolves.toEqual([{ id: ID, name: "Serein" }]);
  });

  it("rejette une fiche partielle, un calendrier impossible et deux précisions", () => {
    expect(() => parseHorse({ name: "Serein" })).toThrow(ApiError);
    expect(() => parseHorse(horse({ birth_date: "2015-02-30", birth_year: null }))).toThrow(
      ApiError,
    );
    expect(() => parseHorse(horse({ birth_date: "2015-04-12" }))).toThrow(ApiError);
    expect(parseHorse({ ...horse(), owner_id: "interne" })).toEqual(horse());
  });
});

describe("Recherche et filtres des chevaux", () => {
  const horses = [
    horse({ name: "Éclair", notes: "Calme en extérieur, cœur sensible" }),
    horse({
      id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      name: "Aurore",
      sex: "mare",
      breed: "Connemara",
      notes: "Travail en carrière",
    }),
    horse({
      id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
      name: "Atlas",
      sex: "stallion",
      breed: null,
      notes: null,
    }),
    horse({
      id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
      name: "Lune",
      sex: null,
      breed: "Ardennais",
      notes: "Travail en extérieur",
    }),
  ];

  it.each([
    ["ECLAIR", "Éclair"],
    ["francais", "Éclair"],
    ["CARRIERE", "Aurore"],
    ["coeur", "Éclair"],
    ["  eclair   FRANÇAIS exterieur  ", "Éclair"],
  ])("recherche %s dans le nom, la race et les notes", async (search, name) => {
    server(horses);
    const client = renderApp(`/mes-chevaux?q=${encodeURIComponent(search)}`);
    const list = await screen.findByRole("list", { name: "Chevaux" });
    expect(
      within(list)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual([name]);
    expect(screen.getByLabelText("Rechercher un cheval")).toHaveValue(search);
    expect(screen.getByRole("status")).toHaveTextContent("1 cheval trouvé sur 4");
    expect(client.getQueryData<HorsePage>(horseKeys.page(OWNER, search))?.total).toBe(1);
    expect(client.getQueryData<HorsePage>(horseKeys.page(OWNER, search))?.all_total).toBe(4);
  });

  it("combine les critères, efface seulement la recherche puis réinitialise les filtres", async () => {
    const api = server(horses);
    const client = renderApp();
    const user = userEvent.setup();
    await screen.findByRole("list", { name: "Chevaux" });
    await user.selectOptions(screen.getByLabelText("Filtrer par sexe"), "mare");
    await user.type(screen.getByLabelText("Rechercher un cheval"), "exterieur");
    expect(screen.queryByRole("list", { name: "Chevaux" })).not.toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { name: "Aucun cheval ne correspond à ces filtres." }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Votre carnet attend son premier cheval.")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("0 chevaux trouvés sur 4");
    expect(screen.getByTestId("route")).toHaveTextContent("sexe=mare");
    expect(screen.getByTestId("route")).toHaveTextContent("q=exterieur");

    await user.click(screen.getByRole("button", { name: "Effacer la recherche" }));
    expect(screen.getByLabelText("Rechercher un cheval")).toHaveFocus();
    expect(screen.getByLabelText("Filtrer par sexe")).toHaveValue("mare");
    expect(within(screen.getByRole("list", { name: "Chevaux" })).getAllByRole("link")).toHaveLength(
      1,
    );
    expect(screen.getByRole("link", { name: "Aurore" })).toBeInTheDocument();
    expect(screen.getByTestId("route")).not.toHaveTextContent("q=");

    await user.click(screen.getByRole("button", { name: "Réinitialiser les filtres" }));
    expect(screen.getByLabelText("Filtrer par sexe")).toHaveValue("");
    expect(within(screen.getByRole("list", { name: "Chevaux" })).getAllByRole("link")).toHaveLength(
      4,
    );
    expect(screen.getByRole("button", { name: "Réinitialiser les filtres" })).toBeDisabled();
    expect(screen.getByTestId("route")).toHaveTextContent(/^\/mes-chevaux$/);
    expect(client.getQueryData(horseKeys.page(OWNER))).toEqual(horsePage(horses));
    expect(api.calls.filter((call) => call.path === "/api/horses").length).toBeGreaterThan(1);
  });

  it("filtre chaque sexe et les fiches non renseignées", async () => {
    server(horses);
    renderApp();
    const user = userEvent.setup();
    await screen.findByRole("list", { name: "Chevaux" });
    for (const [sex, name] of [
      ["mare", "Aurore"],
      ["gelding", "Éclair"],
      ["stallion", "Atlas"],
      ["unknown", "Lune"],
    ] as const) {
      await user.selectOptions(screen.getByLabelText("Filtrer par sexe"), sex);
      const list = screen.getByRole("list", { name: "Chevaux" });
      expect(
        within(list)
          .getAllByRole("link")
          .map((link) => link.textContent),
      ).toEqual([name]);
    }
  });

  it("restaure les critères de l'adresse et exige tous les mots saisis", async () => {
    server(horses);
    renderApp("/mes-chevaux?q=EXTERIEUR&sexe=unknown");
    const user = userEvent.setup();
    const list = await screen.findByRole("list", { name: "Chevaux" });
    expect(
      within(list)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["Lune"]);
    expect(screen.getByLabelText("Rechercher un cheval")).toHaveValue("EXTERIEUR");
    expect(screen.getByLabelText("Filtrer par sexe")).toHaveValue("unknown");
    await user.type(screen.getByLabelText("Rechercher un cheval"), " connemara");
    expect(screen.queryByRole("list", { name: "Chevaux" })).not.toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { name: "Aucun cheval ne correspond à ces filtres." }),
    ).toBeInTheDocument();
  });

  it("ignore un sexe inconnu et permet de retirer le paramètre", async () => {
    server(horses);
    renderApp("/mes-chevaux?sexe=toString");
    const user = userEvent.setup();
    const list = await screen.findByRole("list", { name: "Chevaux" });
    expect(within(list).getAllByRole("link")).toHaveLength(4);
    expect(screen.getByLabelText("Filtrer par sexe")).toHaveValue("");
    await user.click(screen.getByRole("button", { name: "Réinitialiser les filtres" }));
    expect(screen.getByTestId("route")).toHaveTextContent(/^\/mes-chevaux$/);
  });

  it("distingue le carnet vide d'une recherche sans résultat et masque un cache refusé", async () => {
    const api = server();
    const client = renderApp("/mes-chevaux?q=ECLAIR&sexe=gelding");
    expect(await screen.findByText("Votre carnet attend son premier cheval.")).toBeInTheDocument();
    expect(screen.queryByText("Aucun cheval ne correspond à ces filtres.")).not.toBeInTheDocument();
    api.state.horses = horses;
    await act(async () => {
      await client.refetchQueries({ queryKey: horseKeys.list(OWNER) });
    });
    expect(await screen.findByRole("link", { name: "Éclair" })).toBeInTheDocument();
    api.state.readFailure = 403;
    await act(async () => {
      await client.refetchQueries({ queryKey: horseKeys.list(OWNER) });
    });
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Chevaux" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Éclair" })).not.toBeInTheDocument();
    expect(screen.queryByText("1 cheval trouvé sur 4")).not.toBeInTheDocument();
  });
});

describe("Pagination des chevaux", () => {
  const horses = Array.from({ length: 55 }, (_, index) =>
    horse({
      id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
      name: `Cheval ${String(index + 1).padStart(2, "0")}`,
      sex: index < 30 ? "gelding" : "mare",
    }),
  );

  it("parcourt 25, 25 et 5 fiches et revient à la même page après consultation", async () => {
    const api = server(horses);
    renderApp();
    const user = userEvent.setup();
    let list = await screen.findByRole("list", { name: "Chevaux" });
    expect(within(list).getAllByRole("link")).toHaveLength(25);
    expect(api.calls.some((call) => call.path === "/api/horses/options")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Suivant" }));
    list = await screen.findByRole("list", { name: "Chevaux" });
    expect(within(list).getAllByRole("link")).toHaveLength(25);
    await user.click(screen.getByRole("button", { name: "Suivant" }));
    list = await screen.findByRole("list", { name: "Chevaux" });
    expect(within(list).getAllByRole("link")).toHaveLength(5);
    expect(screen.getByRole("navigation", { name: "Pagination des chevaux" })).toHaveTextContent(
      "Page 3 sur 3 · 55 chevaux",
    );
    await user.click(within(list).getAllByRole("link")[0]!);
    await user.click(await screen.findByRole("link", { name: "← Mes chevaux" }));
    expect(
      await screen.findByRole("navigation", { name: "Pagination des chevaux" }),
    ).toHaveTextContent("Page 3 sur 3");
    expect(screen.getByTestId("route")).toHaveTextContent("/mes-chevaux?page=3");
    await user.selectOptions(screen.getByLabelText("Filtrer par sexe"), "gelding");
    expect(
      await screen.findByRole("navigation", { name: "Pagination des chevaux" }),
    ).toHaveTextContent("Page 1 sur 2 · 30 chevaux");
    expect(screen.getByTestId("route")).not.toHaveTextContent("page=");
    await user.type(screen.getByRole("searchbox"), "Cheval 01");
    expect(await screen.findByRole("link", { name: "Cheval 01" })).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Chevaux" })).getAllByRole("link")).toHaveLength(
      1,
    );
  });

  it("relit le compte filtré après modification et conserve le retour de la page d'origine", async () => {
    server(horses);
    renderApp("/mes-chevaux?q=Cheval&sexe=gelding&page=2");
    const user = userEvent.setup();
    await user.click(
      within(await screen.findByRole("list", { name: "Chevaux" })).getAllByRole("link")[0]!,
    );
    // Le changement d'onglet conserve aussi le retour à la liste d'origine.
    await user.click(await screen.findByRole("tab", { name: "Soins" }));
    await user.click(screen.getByRole("tab", { name: "Informations" }));
    await user.click(screen.getByRole("link", { name: "Modifier la fiche" }));
    await user.clear(await screen.findByLabelText("Nom du cheval"));
    await user.type(screen.getByLabelText("Nom du cheval"), "Zéphyr");
    await user.click(screen.getByRole("button", { name: "Enregistrer les modifications" }));
    await screen.findByRole("heading", { name: "Zéphyr confirmé" });
    await user.click(screen.getByRole("link", { name: "← Mes chevaux" }));
    expect(
      await screen.findByRole("navigation", { name: "Pagination des chevaux" }),
    ).toHaveTextContent("Page 2 sur 2 · 29 chevaux");
    expect(screen.getByTestId("route")).toHaveTextContent("q=Cheval&sexe=gelding&page=2");
    expect(screen.queryByRole("link", { name: "Zéphyr confirmé" })).not.toBeInTheDocument();
  });

  it("ignore une réponse tardive d'une page quittée par une recherche", async () => {
    const api = server(horses);
    renderApp();
    await screen.findByRole("list", { name: "Chevaux" });
    const gate = deferred<void>();
    api.state.listGate = gate.promise;
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Suivant" }));
    await waitFor(() =>
      expect(
        api.calls.some((call) => new URLSearchParams(call.search).get("offset") === "25"),
      ).toBe(true),
    );
    api.state.listGate = null;
    await user.type(screen.getByRole("searchbox"), "Cheval 55");
    await screen.findByRole("link", { name: "Cheval 55" });
    await act(async () => gate.resolve());
    expect(within(screen.getByRole("list", { name: "Chevaux" })).getAllByRole("link")).toHaveLength(
      1,
    );
    expect(screen.getByTestId("route")).not.toHaveTextContent("page=");
  });

  it("rejoint la page précédente après suppression de la seule fiche de la dernière page", async () => {
    server(horses.slice(0, 26));
    renderApp("/mes-chevaux?page=2");
    const user = userEvent.setup();
    await user.click(
      within(await screen.findByRole("list", { name: "Chevaux" })).getByRole("link"),
    );
    await user.click(await screen.findByRole("button", { name: "Supprimer le cheval" }));
    await user.click(screen.getByRole("button", { name: "Supprimer définitivement" }));
    await screen.findByText("Votre cheval a été supprimé.");
    await waitFor(() => expect(screen.getByTestId("route")).toHaveTextContent(/^\/mes-chevaux$/));
    expect(
      within(await screen.findByRole("list", { name: "Chevaux" })).getAllByRole("link"),
    ).toHaveLength(25);
    expect(
      screen.queryByRole("navigation", { name: "Pagination des chevaux" }),
    ).not.toBeInTheDocument();
  });

  it.each(["999", "-1", "invalide"])("récupère une page hors limites : %s", async (page) => {
    server(horses);
    renderApp(`/mes-chevaux?page=${page}`);
    await waitFor(() =>
      expect(screen.getByRole("navigation", { name: "Pagination des chevaux" })).toHaveTextContent(
        page === "999" ? "Page 3 sur 3" : "Page 1 sur 3",
      ),
    );
  });
});

describe("Parcours chevaux web", () => {
  it.each([
    "/mes-chevaux",
    "/mes-chevaux/ajouter",
    `/mes-chevaux/${ID}`,
    `/mes-chevaux/${ID}/modifier`,
  ])("réserve %s au compte identifié", async (path) => {
    const api = server([], false);
    renderApp(path);
    expect(await screen.findByRole("heading", { name: "Bienvenue." })).toBeInTheDocument();
    expect(screen.getByTestId("route")).toHaveTextContent("/connexion");
    expect(api.calls.some((call) => call.path.startsWith("/api/horses"))).toBe(false);
  });

  it("ouvre le carnet vide depuis le menu et attend la création confirmée", async () => {
    const api = server();
    const client = renderApp("/mon-compte");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("link", { name: "Mes chevaux" }));
    expect(await screen.findByText("Votre carnet attend son premier cheval.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Ajouter un cheval" }));
    const dialog = screen.getByRole("dialog", { name: "Ajouter un cheval" });
    expect(dialog).toHaveAttribute("open");
    expect(screen.getByLabelText("Nom du cheval")).toHaveFocus();
    expect(screen.getByTestId("route")).toHaveTextContent(/^\/mes-chevaux$/);
    await user.type(screen.getByLabelText("Nom du cheval"), "Serein");
    await user.selectOptions(screen.getByLabelText(/Précision de la naissance/), "year");
    await user.type(screen.getByLabelText("Année de naissance"), "2015");
    const gate = deferred<void>();
    api.state.writeGate = gate.promise;
    await user.click(screen.getByRole("button", { name: "Ajouter ce cheval" }));
    expect(screen.getByLabelText("Nom du cheval")).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Fermer" })).toBeDisabled();
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(dialog).toHaveAttribute("open");
    expect(screen.queryByText("Votre cheval a été ajouté avec succès.")).not.toBeInTheDocument();
    expect(client.getQueryData(horseKeys.page(OWNER))).toEqual(horsePage([]));
    await act(async () => {
      gate.resolve();
    });
    expect(await screen.findByRole("heading", { name: "Serein confirmé" })).toBeInTheDocument();
    expect(screen.getByText("Votre cheval a été ajouté avec succès.")).toBeInTheDocument();
    const create = api.calls.find(
      (call) => call.options?.method === "POST" && call.path === "/api/horses",
    );
    expect(create?.options?.headers).toMatchObject({
      "X-CSRF-Token": CSRF,
      "Content-Type": "application/json",
    });
    expect(JSON.parse(String(create?.options?.body))).toEqual({
      name: "Serein",
      birth_year: 2015,
      birth_date: null,
      breed: null,
      sex: null,
      notes: null,
    });
    await user.click(screen.getByRole("link", { name: "← Mes chevaux" }));
    expect(await screen.findByRole("link", { name: "Serein confirmé" })).toBeInTheDocument();
    expect(client.getQueryData<HorsePage>(horseKeys.page(OWNER))?.items[0]?.name).toBe(
      "Serein confirmé",
    );
  });

  it.each(["Fermer", "Annuler", "Échap"])(
    "ferme l'ajout par %s sans perdre les filtres",
    async (action) => {
      const api = server([horse()]);
      renderApp("/mes-chevaux?q=Serein&sexe=gelding");
      const user = userEvent.setup();
      await screen.findByRole("list", { name: "Chevaux" });
      const trigger = screen.getByRole("button", { name: "Ajouter un cheval" });
      await user.click(trigger);
      const dialog = screen.getByRole("dialog", { name: "Ajouter un cheval" });
      await user.type(screen.getByLabelText("Nom du cheval"), "Brouillon");
      if (action === "Échap") fireEvent(dialog, new Event("cancel", { cancelable: true }));
      else await user.click(within(dialog).getByRole("button", { name: action }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(dialog).not.toHaveAttribute("open");
      expect(trigger).toHaveFocus();
      expect(screen.getByLabelText("Rechercher un cheval")).toHaveValue("Serein");
      expect(screen.getByLabelText("Filtrer par sexe")).toHaveValue("gelding");
      expect(api.calls.some((call) => call.options?.method === "POST")).toBe(false);
    },
  );

  it("ouvre aussi les liens directs en modale et revient au carnet après annulation", async () => {
    server();
    renderApp("/mes-chevaux/ajouter");
    const user = userEvent.setup();
    const dialog = await screen.findByRole("dialog", { name: "Ajouter un cheval" });
    expect(screen.getByRole("heading", { name: "Mes chevaux" })).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Annuler" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByTestId("route")).toHaveTextContent(/^\/mes-chevaux$/);
  });

  it("garde le brouillon d'ajout dans la modale après un refus puis une panne", async () => {
    const api = server();
    renderApp();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Ajouter un cheval" }));
    await user.type(screen.getByLabelText("Nom du cheval"), "Brouillon");
    for (const status of [422, 503]) {
      api.state.writeFailure = status;
      await user.click(screen.getByRole("button", { name: "Ajouter ce cheval" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("Votre saisie est conservée.");
      expect(screen.getByRole("dialog", { name: "Ajouter un cheval" })).toHaveAttribute("open");
      expect(screen.getByLabelText("Nom du cheval")).toHaveValue("Brouillon");
    }
    expect(api.calls.filter((call) => call.options?.method === "POST")).toHaveLength(2);
  });

  it.each([
    [409, "demo_horse_limit", "La limite de chevaux du carnet partagé est atteinte"],
    [409, "demo_photo_limit", "Le stockage des photos de la démonstration est plein"],
    [429, "demo_write_limited", "Trop de modifications dans la démonstration"],
  ] as const)("explique le refus démo %s/%s et garde la saisie", async (status, code, message) => {
    const api = server();
    api.state.writeFailure = status;
    api.state.writeCode = code;
    renderApp();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Ajouter un cheval" }));
    await user.type(screen.getByLabelText("Nom du cheval"), "Mon essai fictif");
    await user.click(screen.getByRole("button", { name: "Ajouter ce cheval" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(message);
    expect(alert).toHaveTextContent("Votre saisie est conservée.");
    expect(screen.getByLabelText("Nom du cheval")).toHaveValue("Mon essai fictif");
    expect(screen.getByRole("dialog", { name: "Ajouter un cheval" })).toHaveAttribute("open");
    expect(api.calls.filter((call) => call.options?.method === "POST")).toHaveLength(1);
  });

  it("préremplit, modifie la précision et retire les champs facultatifs", async () => {
    const api = server([horse()]);
    const client = renderApp(`/mes-chevaux/${ID}/modifier`);
    const user = userEvent.setup();
    expect(await screen.findByLabelText("Nom du cheval")).toHaveValue("Serein");
    expect(screen.getByLabelText("Année de naissance")).toHaveValue("2015");
    await user.selectOptions(screen.getByLabelText(/Précision de la naissance/), "date");
    await user.type(screen.getByLabelText("Date de naissance"), "2015-04-12");
    await user.clear(screen.getByLabelText(/Notes/));
    await user.clear(screen.getByLabelText(/Race/));
    await user.selectOptions(screen.getByLabelText(/Sexe/), "");
    await user.click(screen.getByRole("button", { name: "Enregistrer les modifications" }));
    expect(await screen.findByRole("heading", { name: "Serein confirmé" })).toBeInTheDocument();
    expect(screen.getByText("12 avril 2015")).toBeInTheDocument();
    expect(screen.getByText("Aucune note pour le moment.")).toBeInTheDocument();
    expect(client.getQueryData<Horse>(horseKeys.detail(OWNER, ID))?.birth_year).toBeNull();
    const update = api.calls.find((call) => call.options?.method === "PUT");
    expect(JSON.parse(String(update?.options?.body))).toMatchObject({
      birth_date: "2015-04-12",
      birth_year: null,
      notes: null,
      breed: null,
      sex: null,
      revision: REVISION,
    });
    expect(
      screen.getByText("La fiche de votre cheval a été modifiée avec succès."),
    ).toBeInTheDocument();
  });

  it("garde les saisies invalides et les refuse avant tout POST", async () => {
    const api = server();
    renderApp("/mes-chevaux/ajouter");
    const user = userEvent.setup();
    await screen.findByLabelText("Nom du cheval");
    await user.type(screen.getByLabelText(/Race/), "Selle français");
    await user.click(screen.getByRole("button", { name: "Ajouter ce cheval" }));
    expect(screen.getByText("Renseignez le nom de votre cheval.")).toBeInTheDocument();
    expect(screen.getByLabelText("Nom du cheval")).toHaveFocus();
    await user.type(screen.getByLabelText("Nom du cheval"), "Serein");
    await user.selectOptions(screen.getByLabelText(/Précision de la naissance/), "year");
    await user.type(screen.getByLabelText("Année de naissance"), "2999");
    await user.click(screen.getByRole("button", { name: "Ajouter ce cheval" }));
    expect(screen.getByText("La naissance ne peut pas être future.")).toBeInTheDocument();
    expect(screen.getByLabelText(/Race/)).toHaveValue("Selle français");
    expect(api.calls.some((call) => call.options?.method === "POST")).toBe(false);
  });

  it("conserve le brouillon après un refus serveur puis une panne réseau sans reprise", async () => {
    const api = server([horse()]);
    const client = renderApp(`/mes-chevaux/${ID}/modifier`);
    const user = userEvent.setup();
    await screen.findByLabelText("Nom du cheval");
    await user.clear(screen.getByLabelText("Nom du cheval"));
    await user.type(screen.getByLabelText("Nom du cheval"), "Nouveau nom");
    api.state.writeFailure = 422;
    await user.click(screen.getByRole("button", { name: "Enregistrer les modifications" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Votre saisie est conservée.");
    expect(screen.getByLabelText("Nom du cheval")).toHaveValue("Nouveau nom");
    expect(screen.getByLabelText("Nom du cheval")).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByText("corps privé ignoré")).not.toBeInTheDocument();
    expect(client.getQueryData<Horse>(horseKeys.detail(OWNER, ID))?.name).toBe("Serein");
    api.state.writeFailure = 0;
    api.state.networkFailure = true;
    await user.click(screen.getByRole("button", { name: "Enregistrer les modifications" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "La connexion au service Crin Serein a échoué.",
    );
    expect(screen.getByLabelText("Nom du cheval")).toHaveValue("Nouveau nom");
    expect(api.calls.filter((call) => call.options?.method === "PUT")).toHaveLength(2);
    expect(
      screen.queryByText("La fiche de votre cheval a été modifiée avec succès."),
    ).not.toBeInTheDocument();
  });

  it("présente le chargement et une reprise après panne de liste", async () => {
    const api = server();
    const gate = deferred<void>();
    api.state.listGate = gate.promise;
    api.state.readFailure = 503;
    renderApp();
    expect(await screen.findByText("Chargement de vos chevaux…")).toBeInTheDocument();
    await act(async () => {
      gate.resolve();
    });
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    api.state.readFailure = 0;
    await userEvent.setup().click(screen.getByRole("button", { name: "Réessayer" }));
    expect(await screen.findByText("Votre carnet attend son premier cheval.")).toBeInTheDocument();
  });

  it("masque une fiche inaccessible et ne propose aucune modification", async () => {
    server();
    renderApp(`/mes-chevaux/${ID}`);
    expect(await screen.findByRole("alert")).toHaveTextContent("vous n’avez pas accès à sa fiche");
    expect(screen.queryByRole("link", { name: "Modifier la fiche" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Supprimer le cheval" })).not.toBeInTheDocument();
  });

  it("annule la modification sans écrire au serveur", async () => {
    const api = server([horse()]);
    renderApp(`/mes-chevaux/${ID}/modifier`);
    const user = userEvent.setup();
    await screen.findByLabelText("Nom du cheval");
    await user.type(screen.getByLabelText("Nom du cheval"), " brouillon");
    await user.click(screen.getByRole("link", { name: "Annuler" }));
    expect(await screen.findByRole("heading", { name: "Serein" })).toBeInTheDocument();
    expect(api.calls.some((call) => call.options?.method === "PUT")).toBe(false);
  });

  it("préserve le brouillon lors d'une panne de relecture en arrière-plan", async () => {
    const api = server([horse()]);
    const client = renderApp(`/mes-chevaux/${ID}/modifier`);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Nom du cheval"), " brouillon");
    api.state.readFailure = 503;
    await act(async () => {
      await client.refetchQueries({ queryKey: horseKeys.detail(OWNER, ID) });
    });
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByLabelText("Nom du cheval")).toHaveValue("Serein brouillon");
    api.state.readFailure = 0;
    await user.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(screen.getByLabelText("Nom du cheval")).toHaveValue("Serein brouillon");
  });

  it("garde la révision du brouillon après une relecture et permet une reprise explicite", async () => {
    const api = server([horse()]);
    const client = renderApp(`/mes-chevaux/${ID}/modifier`);
    const user = userEvent.setup();
    const name = await screen.findByLabelText("Nom du cheval");
    await user.clear(name);
    await user.type(name, "Nom de mon brouillon");

    api.state.horses = [horse({ name: "Nom enregistré ailleurs", revision: NEW_REVISION })];
    await act(async () => {
      await client.refetchQueries({ queryKey: horseKeys.detail(OWNER, ID) });
    });
    expect(client.getQueryData<Horse>(horseKeys.detail(OWNER, ID))?.revision).toBe(NEW_REVISION);
    expect(name).toHaveValue("Nom de mon brouillon");

    const submit = screen.getByRole("button", { name: "Enregistrer les modifications" });
    await user.click(submit);
    expect(await screen.findByRole("alert")).toHaveTextContent("Votre saisie est conservée.");
    expect(name).toHaveValue("Nom de mon brouillon");
    expect(submit).toBeDisabled();
    const writes = () => api.calls.filter((call) => call.options?.method === "PUT");
    expect(writes()).toHaveLength(1);
    expect(JSON.parse(String(writes()[0]?.options?.body))).toHaveProperty("revision", REVISION);

    await user.click(screen.getByRole("button", { name: "Recharger et remplacer ma saisie" }));
    await waitFor(() => expect(name).toHaveValue("Nom enregistré ailleurs"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.type(screen.getByLabelText(/Notes/), " et ma précision");
    await user.click(submit);
    expect(
      await screen.findByText("La fiche de votre cheval a été modifiée avec succès."),
    ).toBeInTheDocument();
    expect(writes()).toHaveLength(2);
    expect(JSON.parse(String(writes()[1]?.options?.body))).toMatchObject({
      name: "Nom enregistré ailleurs",
      revision: NEW_REVISION,
      notes: "Note initiale et ma précision",
    });
  });

  it("nettoie les fiches après une expiration reçue pendant la sauvegarde", async () => {
    const api = server([horse()]);
    const client = renderApp(`/mes-chevaux/${ID}/modifier`);
    await screen.findByLabelText("Nom du cheval");
    api.state.session = null;
    api.state.writeFailure = 401;
    api.state.writeCode = "unauthenticated";
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Enregistrer les modifications" }));
    expect(await screen.findByRole("heading", { name: "Bienvenue." })).toBeInTheDocument();
    expect(client.getQueryCache().findAll({ queryKey: horseKeys.all(OWNER) })).toHaveLength(0);
    expect(screen.queryByText("Serein")).not.toBeInTheDocument();
  });

  it("ignore une sauvegarde tardive après la déconnexion et la purge des caches", async () => {
    const api = server();
    const client = renderApp("/mes-chevaux/ajouter");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Nom du cheval"), "Serein");
    const gate = deferred<void>();
    api.state.writeGate = gate.promise;
    await user.click(screen.getByRole("button", { name: "Ajouter ce cheval" }));
    await waitFor(() => expect(api.calls.some((call) => call.path === "/api/horses")).toBe(true));
    await user.click(screen.getByRole("button", { name: "Se déconnecter" }));
    expect(await screen.findByRole("heading", { name: "Bienvenue." })).toBeInTheDocument();
    await act(async () => {
      gate.resolve();
    });
    expect(client.getQueryCache().findAll({ queryKey: horseKeys.all(OWNER) })).toHaveLength(0);
    expect(within(screen.getByRole("main")).queryByText("Serein confirmé")).not.toBeInTheDocument();
    expect(screen.queryByText("Votre cheval a été ajouté avec succès.")).not.toBeInTheDocument();
    expect(screen.getByTestId("route")).toHaveTextContent("/connexion");
  });
});

describe("Suppression des chevaux", () => {
  it("nomme le cheval, donne le focus à Annuler et ferme sans écriture", async () => {
    const api = server([horse()]);
    renderApp(`/mes-chevaux/${ID}`);
    const user = userEvent.setup();
    const trigger = await screen.findByRole("button", { name: "Supprimer le cheval" });
    await user.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "Supprimer « Serein » ?" });
    expect(dialog).toHaveTextContent("tout son historique de soins seront supprimés");
    expect(dialog).toHaveTextContent("sa photo, ses rappels individuels");
    expect(dialog).toHaveTextContent("Cette action est définitive.");
    expect(within(dialog).getByRole("button", { name: "Annuler" })).toHaveFocus();
    await user.tab({ shift: true });
    expect(within(dialog).getByRole("button", { name: "Supprimer définitivement" })).toHaveFocus();
    await user.tab();
    expect(within(dialog).getByRole("button", { name: "Annuler" })).toHaveFocus();
    expect(api.calls.some((call) => call.path === "/api/auth/csrf")).toBe(false);
    await user.click(within(dialog).getByRole("button", { name: "Annuler" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    await user.click(trigger);
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(api.calls.some((call) => call.options?.method === "DELETE")).toBe(false);
    expect(api.state.horses).toEqual([horse()]);
  });

  it("attend le 204 puis retire la bonne fiche du cache et revient au carnet", async () => {
    const other = horse({ id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", name: "Autre cheval" });
    const api = server([horse(), other]);
    const client = renderApp(`/mes-chevaux/${ID}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Supprimer le cheval" }));
    client.setQueryData(horseKeys.page(OWNER), horsePage([horse(), other]));
    client.setQueryData(horseKeys.detail(OWNER, other.id), other);
    const deletedCare = [...horseKeys.care(OWNER, ID), "list", ""];
    const keptCare = [...horseKeys.care(OWNER, other.id), "list", ""];
    client.setQueryData(deletedCare, []);
    client.setQueryData(keptCare, []);
    const allCare = [...horseKeys.care(OWNER, "all"), "list", ""];
    client.setQueryData(allCare, []);
    const allReminders = reminderKeys.list(OWNER, "", "");
    client.setQueryData(allReminders, [{ horse_id: ID }]);
    const gate = deferred<void>();
    api.state.writeGate = gate.promise;
    await user.click(screen.getByRole("button", { name: "Supprimer définitivement" }));
    await waitFor(() =>
      expect(api.calls.some((call) => call.options?.method === "DELETE")).toBe(true),
    );
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("button", { name: "Annuler" })).toBeDisabled();
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(client.getQueryData(horseKeys.detail(OWNER, ID))).toEqual(horse());
    expect(client.getQueryData<HorsePage>(horseKeys.page(OWNER))?.items).toHaveLength(2);
    expect(screen.queryByText("Votre cheval a été supprimé.")).not.toBeInTheDocument();
    await act(async () => gate.resolve());
    expect(await screen.findByRole("heading", { name: "Mes chevaux" })).toBeInTheDocument();
    expect(screen.getByTestId("route")).toHaveTextContent(/^\/mes-chevaux$/);
    expect(screen.getByText("Votre cheval a été supprimé.")).toBeInTheDocument();
    expect(client.getQueryData(horseKeys.detail(OWNER, ID))).toBeUndefined();
    expect(client.getQueryData(horseKeys.detail(OWNER, other.id))).toEqual(other);
    expect(client.getQueryData(deletedCare)).toBeUndefined();
    expect(client.getQueryData(keptCare)).toEqual([]);
    expect(client.getQueryData(allCare)).toBeUndefined();
    expect(client.getQueryData(allReminders)).toBeUndefined();
    expect(client.getQueryData(horseKeys.page(OWNER))).toEqual(horsePage([other]));
    const request = api.calls.find((call) => call.options?.method === "DELETE");
    expect(request?.path).toBe(`/api/horses/${ID}`);
    expect(request?.options?.headers).toMatchObject({
      "X-CSRF-Token": CSRF,
      "X-Revision": REVISION,
    });
    expect(request?.options?.credentials).toBe("same-origin");
    expect(request?.options?.body).toBeUndefined();
    expect(api.calls.filter((call) => call.options?.method === "DELETE")).toHaveLength(1);
  });

  it("garde le nom et la révision confirmés malgré une actualisation, puis exige une nouvelle confirmation", async () => {
    const api = server([horse()]);
    const client = renderApp(`/mes-chevaux/${ID}`);
    const user = userEvent.setup();
    const open = () => screen.findByRole("button", { name: "Supprimer le cheval" });
    const confirm = "Supprimer définitivement";
    const requests = () => api.calls.filter((call) => call.options?.method === "DELETE");
    await user.click(await open());

    // Le cache a déjà changé au moment du clic. La décision porte encore
    // sur « Serein », jamais sur la fiche renommée derrière la modale.
    const current = horse({ name: "Aurore", revision: NEW_REVISION });
    api.state.horses = [current];
    await act(async () => {
      await client.refetchQueries({ queryKey: horseKeys.detail(OWNER, ID) });
    });
    const dialog = screen.getByRole("dialog", { name: "Supprimer « Serein » ?" });
    await user.click(within(dialog).getByRole("button", { name: confirm }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Rien n’a été supprimé");
    expect(within(dialog).queryByRole("button", { name: confirm })).not.toBeInTheDocument();
    expect(requests()[0]?.options?.headers).toMatchObject({ "X-Revision": REVISION });
    expect(client.getQueryData(horseKeys.detail(OWNER, ID))).toEqual(current);
    expect(api.state.horses).toEqual([current]);
    expect(screen.queryByText("Votre cheval a été supprimé.")).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Recharger la fiche" }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(requests()).toHaveLength(1);
    await user.click(await open());
    expect(screen.getByRole("dialog", { name: "Supprimer « Aurore » ?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: confirm }));
    await screen.findByText("Votre cheval a été supprimé.");
    expect(requests()).toHaveLength(2);
    expect(requests()[1]?.options?.headers).toMatchObject({ "X-Revision": NEW_REVISION });
  });

  it("annonce une fiche déjà supprimée sans rejouer la demande ni afficher de succès", async () => {
    const api = server([horse()]);
    renderApp(`/mes-chevaux/${ID}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Supprimer le cheval" }));
    api.state.horses = [];
    await user.click(screen.getByRole("button", { name: "Supprimer définitivement" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Ce cheval est introuvable");
    await user.click(screen.getByRole("button", { name: "Recharger la fiche" }));
    await screen.findByRole("heading", { name: "Fiche indisponible" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText("Votre cheval a été supprimé.")).not.toBeInTheDocument();
    expect(api.calls.filter((call) => call.options?.method === "DELETE")).toHaveLength(1);
  });

  it("conserve la fiche sur erreur et permet une nouvelle confirmation explicite", async () => {
    const api = server([horse()]);
    const client = renderApp(`/mes-chevaux/${ID}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Supprimer le cheval" }));
    api.state.networkFailure = true;
    await user.click(screen.getByRole("button", { name: "Supprimer définitivement" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("La connexion au service");
    expect(client.getQueryData(horseKeys.detail(OWNER, ID))).toEqual(horse());
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(api.calls.filter((call) => call.options?.method === "DELETE")).toHaveLength(1);
    expect(screen.queryByText("Votre cheval a été supprimé.")).not.toBeInTheDocument();
    api.state.networkFailure = false;
    await user.click(screen.getByRole("button", { name: "Supprimer définitivement" }));
    expect(await screen.findByText("Votre carnet attend son premier cheval.")).toBeInTheDocument();
    expect(api.calls.filter((call) => call.options?.method === "DELETE")).toHaveLength(2);
  });

  it("refuse un succès inattendu au lieu de confirmer une suppression", async () => {
    const api = server([horse()]);
    const original = api.fetchMock.getMockImplementation();
    if (!original) throw new Error("Le serveur fictif doit être présent.");
    api.fetchMock.mockImplementation((input, options) =>
      options?.method === "DELETE"
        ? Promise.resolve(Response.json(horse()))
        : original(input, options),
    );
    renderApp(`/mes-chevaux/${ID}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Supprimer le cheval" }));
    await user.click(screen.getByRole("button", { name: "Supprimer définitivement" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("réponse inattendue");
    expect(screen.getByTestId("route")).toHaveTextContent(`/mes-chevaux/${ID}`);
    expect(screen.queryByText("Votre cheval a été supprimé.")).not.toBeInTheDocument();
  });

  it("ignore une suppression tardive après l'expiration de la session", async () => {
    const api = server([horse()]);
    const client = renderApp(`/mes-chevaux/${ID}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Supprimer le cheval" }));
    const gate = deferred<void>();
    api.state.writeGate = gate.promise;
    await user.click(screen.getByRole("button", { name: "Supprimer définitivement" }));
    await waitFor(() =>
      expect(api.calls.some((call) => call.options?.method === "DELETE")).toBe(true),
    );
    api.state.session = null;
    act(() => window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT)));
    expect(await screen.findByRole("heading", { name: "Bienvenue." })).toBeInTheDocument();
    await act(async () => gate.resolve());
    expect(client.getQueryCache().findAll({ queryKey: horseKeys.all(OWNER) })).toHaveLength(0);
    expect(screen.queryByText("Votre cheval a été supprimé.")).not.toBeInTheDocument();
    expect(screen.getByTestId("route")).toHaveTextContent("/connexion");
  });
});
