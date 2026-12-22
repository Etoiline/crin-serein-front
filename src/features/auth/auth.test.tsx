/**
 * Vérifier les contrats HTTP reçus, les parcours visibles et l'isolement entre comptes.
 * Les composants, le client HTTP et les échanges CSRF restent réels ; fetch simule
 * les réponses du backend sans ouvrir de connexion. Ces tests portent sur les états
 * web et les caches, tandis que les tests backend vérifient les cookies, quotas et SQL.
 * Les courses utilisent des promesses résolues explicitement, sans attente chronométrée.
 *
 * Les scénarios utilisent des caches propres à leur montage et contrôlent les transitions
 * visibles de navigation. Les réponses de l'ancien compte sont volontairement retardées
 * pour prouver qu'elles ne repeuplent pas l'espace privé après une déconnexion.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import App from "../../app/App";
import { TERMS_DOCUMENT } from "../../test/terms";
import { ApiError, SESSION_EXPIRED_EVENT } from "../../lib/api/client";
import { getSession, logIn, parseSession } from "./api";
import type { AuthSession } from "./api";
import { AuthProvider } from "./AuthProvider";
import { SESSION_QUERY_KEY, useAuth } from "./context";

// Secrets publics factices au bon format, utilisés uniquement dans les réponses
// simulées. Deux UUID distincts représentent un changement d'identité observable.
const CSRF = "c".repeat(43);
const TOKEN = "t".repeat(43);
const PASSWORD = "Mes chevaux au pré 2026!";

/** Fabriquer une vue complète du contrat public sans information interne ni cookie lisible. */
function session(name = "Laura", second = false): AuthSession {
  return {
    user: {
      id: second ? "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" : "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      email: `${name.toLowerCase()}@example.com`,
      display_name: name,
      role: "user",
      email_verified_at: "2026-10-08T10:00:00Z",
      created_at: "2026-10-08T10:00:00Z",
    },
    csrf_token: CSRF,
    expires_at: "2026-10-09T10:00:00Z",
    idle_expires_at: "2026-10-08T11:00:00Z",
    terms_acceptance_required: false,
  };
}

/**
 * Fournir un faux serveur pilotable avec une trace des appels de ce seul scénario.
 * state modifie les réponses sans remplacer les composants ni le client HTTP ;
 * calls permet d'observer en-têtes, corps et absence d'un POST avant soumission.
 * Ce simulateur ne réimplémente pas la sécurité backend : il fournit les statuts
 * que l'interface doit traduire et réserve les véritables contrôles aux tests Python.
 */
function server(initial: AuthSession | null = null) {
  const state = {
    session: initial,
    loginError: "",
    unavailable: false,
    logoutFailure: false,
    linkFailure: false,
    registrationStatus: "open",
    registrationRefusal: "",
  };
  const calls: Array<{ path: string; options: RequestInit | undefined }> = [];
  const fetchMock = vi.fn<typeof fetch>(async (input, options) => {
    const path = new URL(String(input), "http://localhost").pathname;
    calls.push({ path, options });
    if (path === "/api/auth/me") {
      if (state.unavailable)
        return Response.json({ error: { code: "service_unavailable" } }, { status: 503 });
      return state.session === null
        ? Response.json({ error: { code: "unauthenticated" } }, { status: 401 })
        : Response.json(state.session);
    }
    if (path === "/api/auth/csrf") return Response.json({ csrf_token: CSRF });
    if (path === "/api/auth/registration-status") {
      return Response.json({ status: state.registrationStatus });
    }
    if (
      state.registrationRefusal &&
      ["/api/auth/register", "/api/auth/email-verification/request"].includes(path)
    ) {
      return Response.json({ error: { code: state.registrationRefusal } }, { status: 503 });
    }
    if (path === "/api/terms/current") return Response.json(TERMS_DOCUMENT);
    if (path === "/api/auth/login") {
      if (state.loginError)
        return Response.json({ error: { code: state.loginError } }, { status: 401 });
      state.session = session();
      return Response.json(state.session);
    }
    if (path === "/api/auth/logout") {
      if (state.logoutFailure)
        return Response.json({ error: { code: "service_unavailable" } }, { status: 503 });
      state.session = null;
      return new Response(null, { status: 204 });
    }
    if (path.endsWith("/confirm") && state.linkFailure)
      return Response.json({ error: { code: "invalid_token" } }, { status: 400 });
    if (path === "/api/auth/password-reset/confirm") state.session = null;
    if (path.startsWith("/api/auth/"))
      return Response.json(
        { message: "Message public" },
        { status: path.endsWith("request") || path.endsWith("register") ? 202 : 200 },
      );
    if (path === "/api/horses")
      return Response.json({ items: [], total: 0, all_total: 0, offset: 0, limit: 25 });
    return Response.json({ status: "ready", database: "ok" });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { state, calls, fetchMock };
}

/**
 * Monter une application avec un cache neuf et une navigation déterministe en mémoire.
 * Désactiver les reprises et la rétention évite des appels cachés entre scénarios.
 * Le client est retourné pour préparer puis inspecter des données privées pendant
 * les transitions ; MemoryRouter n'effectue aucun chargement de page réseau.
 */
function renderApp(path = "/connexion") {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false, gcTime: 0 },
    },
  });
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <CurrentRoute />
        <AuthProvider>
          <App />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { client, ...view };
}

/**
 * Exposer la vraie adresse du routeur uniquement dans le banc de test.
 * Les assertions vérifient une redirection effective, pas seulement l'affichage
 * d'un autre composant ; elles contrôlent aussi le retrait d'un fragment de lien.
 * Un span évite d'ajouter un rôle status qui interférerait avec les annonces du produit.
 */
function CurrentRoute() {
  const { pathname, search, hash } = useLocation();
  return <span data-testid="current-route">{pathname + search + hash}</span>;
}

/** Saisir les deux champs comme un utilisateur, avec leur libellé accessible exact. */
async function fillPasswords() {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Mot de passe", { exact: true }), PASSWORD);
  await user.type(screen.getByLabelText("Confirmer le mot de passe"), PASSWORD);
  return user;
}

// Les parcours de lien modifient aussi l'historique natif : revenir à une adresse
// neutre évite que le fragment d'un scénario soit repris par le composant suivant.
afterEach(() => {
  window.history.replaceState({}, "", "/");
});

// Ce groupe vérifie la frontière JSON avant les parcours : une réponse partielle
// ne doit jamais devenir une identité, et une panne de /me doit rester distinguée
// d'un visiteur dont le serveur a explicitement refusé le cookie.
describe("Contrats de session", () => {
  it("refuse une identité incohérente au lieu d'annoncer une connexion", () => {
    expect(() => parseSession({ user: { email: "laura@example.com" } })).toThrow(ApiError);
    expect(() => parseSession({ ...session(), expires_at: "invalide" })).toThrow(ApiError);
  });

  it("traite le 401 de /me comme une session absente et conserve les pannes réseau", async () => {
    const api = server();
    expect(await getSession()).toBeNull();
    api.state.unavailable = true;
    await expect(getSession()).rejects.toMatchObject({ status: 503 });
  });

  it("transmet les cookies, le corps JSON et le CSRF courant sans persistance locale", async () => {
    const api = server();
    expect(await logIn("laura@example.com", PASSWORD, true)).toEqual(session());
    const call = api.calls.find((item) => item.path === "/api/auth/login");
    expect(call?.options?.credentials).toBe("same-origin");
    expect(call?.options?.headers).toMatchObject({
      "X-CSRF-Token": CSRF,
      "Content-Type": "application/json",
    });
    expect(JSON.parse(String(call?.options?.body))).toEqual({
      email: "laura@example.com",
      password: PASSWORD,
      remember_me: true,
    });
    expect(localStorage.length).toBe(0);
  });
});

// Les assertions utilisent titres, libellés et rôles visibles, afin de suivre le
// comportement présenté à l'utilisateur. Le faux serveur confirme chaque étape ;
// un résultat seulement local ne suffit pas à annoncer connexion ou enregistrement.
describe("Parcours web", () => {
  // Les sept points d'entrée publics partagent la même règle, y compris les liens
  // email. Leur accès direct avec une session connue ne doit monter aucun formulaire
  // ni demander CSRF : la redirection retire également le secret de l'adresse.
  it.each([
    "/",
    "/connexion",
    "/inscription",
    "/mot-de-passe-oublie",
    "/renvoyer-verification",
    `/verifier-email#token=${TOKEN}`,
    `/reinitialiser-mot-de-passe#token=${TOKEN}`,
  ])("redirige le compte connecté depuis %s vers Mes chevaux", async (path) => {
    const api = server(session());
    renderApp(path);
    expect(await screen.findByRole("heading", { name: "Mes chevaux" })).toBeInTheDocument();
    expect(screen.getByTestId("current-route")).toHaveTextContent(/^\/mes-chevaux$/);
    expect(screen.queryByLabelText("Adresse email")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Mot de passe", { exact: true })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Changer de compte" })).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Réinitialiser mon mot de passe" }),
    ).not.toBeInTheDocument();
    expect(api.calls.every((call) => ["/api/auth/me", "/api/horses"].includes(call.path))).toBe(
      true,
    );
  });

  it("attend la restauration avant de décider de l'accès à une page publique", async () => {
    const api = server(session());
    const original = api.fetchMock.getMockImplementation();
    if (!original) throw new Error("Le serveur fictif doit être présent.");
    let restore: ((response: Response) => void) | undefined;
    // Retenir /me reproduit une ouverture avec cookie encore inconnu du client.
    // L'inscription ne doit pas apparaître pendant cette attente, même un instant.
    api.fetchMock.mockImplementation((input, options) =>
      String(input).endsWith("/auth/me")
        ? new Promise<Response>((resolve) => {
            restore = resolve;
          })
        : original(input, options),
    );
    renderApp("/inscription");
    expect(screen.getByRole("status")).toHaveTextContent("Ouverture de votre espace");
    expect(screen.queryByLabelText("Adresse email")).not.toBeInTheDocument();
    if (!restore) throw new Error("La restauration doit attendre sa réponse.");
    await act(async () => {
      restore?.(Response.json(session()));
    });
    expect(await screen.findByRole("heading", { name: "Mes chevaux" })).toBeInTheDocument();
    expect(screen.getByTestId("current-route")).toHaveTextContent(/^\/mes-chevaux$/);
  });

  it("restaure le compte depuis /me lors de chaque chargement", async () => {
    const api = server(session());
    const first = renderApp("/mon-compte");
    expect(await screen.findByRole("heading", { name: "Bonjour, Laura." })).toBeInTheDocument();
    // Remonter avec un nouveau cache simule une nouvelle ouverture : la seconde
    // identité doit aussi venir de /me, pas d'un objet global ou de localStorage.
    first.unmount();
    renderApp("/mon-compte");
    expect(await screen.findByRole("heading", { name: "Bonjour, Laura." })).toBeInTheDocument();
    expect(api.calls.filter((item) => item.path === "/api/auth/me")).toHaveLength(2);
  });

  it("redirige une route privée vers la connexion après un refus du backend", async () => {
    server();
    renderApp("/mon-compte");
    expect(await screen.findByRole("heading", { name: "Bienvenue." })).toBeInTheDocument();
    expect(screen.queryByText("Votre compte est prêt.")).not.toBeInTheDocument();
  });

  it("attend une identité confirmée puis ouvre Mes chevaux avec l'option persistante", async () => {
    const api = server();
    renderApp();
    await screen.findByRole("heading", { name: "Bienvenue." });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Adresse email"), "laura@example.com");
    await user.type(screen.getByLabelText("Mot de passe"), PASSWORD);
    await user.click(screen.getByLabelText("Rester connecté"));
    await user.click(screen.getByRole("button", { name: "Se connecter" }));
    expect(await screen.findByRole("heading", { name: "Mes chevaux" })).toBeInTheDocument();
    expect(screen.getByTestId("current-route")).toHaveTextContent(/^\/mes-chevaux$/);
    expect(await screen.findByText("Votre carnet attend son premier cheval.")).toBeInTheDocument();
    const login = api.calls.find((item) => item.path.endsWith("/login"));
    expect(JSON.parse(String(login?.options?.body)).remember_me).toBe(true);
  });

  it("présente un refus de connexion puis permet le renvoi de vérification", async () => {
    const api = server();
    api.state.loginError = "invalid_credentials";
    renderApp();
    await screen.findByRole("heading", { name: "Bienvenue." });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Adresse email"), "laura@example.com");
    await user.type(screen.getByLabelText("Mot de passe"), PASSWORD);
    await user.click(screen.getByRole("button", { name: "Se connecter" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("incorrect");
    // Le renvoi est accessible même si l'API ne peut prouver l'existence d'un
    // compte en attente qui n'a pas encore de mot de passe.
    expect(
      await screen.findByRole("link", { name: "Renvoyer le lien de vérification" }),
    ).toBeInTheDocument();
  });

  // Une installation neuve doit rester accessible à l'administrateur avant sa
  // première publication. La vérification ne soumet ni adresse ni demande CSRF.
  it.each(["/inscription", "/renvoyer-verification"])(
    "attend la publication des CGU puis ouvre %s sans envoyer de message",
    async (path) => {
      const api = server();
      api.state.registrationStatus = "terms_unavailable";
      renderApp(path);
      await screen.findByText(/conditions générales d’utilisation .*ne sont pas encore publiées/);
      expect(screen.queryByLabelText("Adresse email")).not.toBeInTheDocument();
      expect(
        screen
          .getAllByRole("link", { name: "Se connecter" })
          .some((link) => link.getAttribute("href") === "/connexion"),
      ).toBe(true);

      api.state.registrationStatus = "open";
      await userEvent.setup().click(screen.getByRole("button", { name: "Réessayer" }));
      expect(await screen.findByLabelText("Adresse email")).toBeInTheDocument();
      expect(
        api.calls.every(({ path }) =>
          ["/api/auth/me", "/api/auth/registration-status"].includes(path),
        ),
      ).toBe(true);
    },
  );

  it("ferme la saisie si la réponse de disponibilité est invalide ou les emails désactivés", async () => {
    const api = server();
    api.state.registrationStatus = "unknown";
    renderApp("/inscription");
    expect(await screen.findByRole("alert")).toHaveTextContent("Impossible de vérifier");
    expect(screen.queryByLabelText("Adresse email")).not.toBeInTheDocument();
    api.state.registrationStatus = "email_unavailable";
    await userEvent.setup().click(screen.getByRole("button", { name: "Réessayer" }));
    await screen.findByText(/L’envoi des liens par email est indisponible/);
    expect(screen.queryByLabelText("Adresse email")).not.toBeInTheDocument();
  });

  it("respecte la fermeture annoncée au POST d'un ancien onglet sans rejouer la demande", async () => {
    const api = server();
    const user = userEvent.setup();
    renderApp("/inscription");
    await user.type(await screen.findByLabelText("Adresse email"), "essai@example.com");
    api.state.registrationRefusal = "terms_unavailable";
    await user.click(screen.getByRole("button", { name: "Recevoir le lien" }));
    await screen.findByRole("heading", { name: "Inscriptions indisponibles" });
    expect(screen.queryByLabelText("Adresse email")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(await screen.findByLabelText("Adresse email")).toHaveValue("");
    expect(api.calls.filter(({ path }) => path.endsWith("/register"))).toHaveLength(1);
  });

  it.each(["/connexion", "/mot-de-passe-oublie"])(
    "conserve %s accessible lorsque les inscriptions sont fermées",
    async (path) => {
      const api = server();
      api.state.registrationStatus = "terms_unavailable";
      renderApp(path);
      await screen.findByLabelText("Adresse email");
      expect(api.calls.some(({ path }) => path.endsWith("/registration-status"))).toBe(false);
    },
  );

  it("inscrit avec l'email sans mot de passe et attend le 202 avant la confirmation", async () => {
    const api = server();
    renderApp("/inscription");
    await screen.findByRole("heading", { name: "Votre compte." });
    const user = userEvent.setup();
    expect(screen.queryByLabelText("Mot de passe", { exact: true })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Confirmer le mot de passe")).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("Adresse email"), "laura@example.com");
    await user.click(screen.getByRole("button", { name: "Recevoir le lien" }));
    expect(
      await screen.findByRole("heading", { name: "Consultez votre boîte email." }),
    ).toBeInTheDocument();
    const call = api.calls.find((item) => item.path.endsWith("/register"));
    expect(JSON.parse(String(call?.options?.body))).toEqual({
      email: "laura@example.com",
      display_name: null,
    });
    expect(screen.getByRole("status")).toHaveTextContent("Si cette adresse");
  });

  it("refuse une confirmation différente à l'étape du lien email avant d'activer le compte", async () => {
    window.history.replaceState({}, "", `/verifier-email#token=${TOKEN}`);
    const api = server();
    renderApp("/verifier-email");
    await screen.findByRole("heading", { name: "Confirmez votre compte." });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Mot de passe", { exact: true }), PASSWORD);
    await user.type(screen.getByLabelText("Confirmer le mot de passe"), "différent");
    await user.click(await screen.findByRole("checkbox", { name: /J’accepte les conditions/ }));
    await user.click(screen.getByRole("button", { name: "Confirmer mon compte" }));
    expect(screen.getByRole("alert")).toHaveTextContent("identiques");
    expect(api.calls.some((item) => item.path.endsWith("/confirm"))).toBe(false);
  });

  it("retire le lien de l'adresse et ne le consomme qu'après une action explicite", async () => {
    window.history.replaceState({}, "", `/verifier-email#token=${TOKEN}`);
    const api = server();
    renderApp("/verifier-email");
    await screen.findByRole("heading", { name: "Confirmez votre compte." });
    // Le secret a disparu de l'adresse, mais doit rester utilisable uniquement
    // après le clic. L'absence de POST prouve que l'ouverture ne le consomme pas.
    expect(window.location.hash).toBe("");
    expect(api.calls.some((item) => item.path.endsWith("/confirm"))).toBe(false);
    const user = await fillPasswords();
    await user.click(await screen.findByRole("checkbox", { name: /J’accepte les conditions/ }));
    await user.click(screen.getByRole("button", { name: "Confirmer mon compte" }));
    expect(
      await screen.findByRole("heading", { name: "Votre email est vérifié." }),
    ).toBeInTheDocument();
    const call = api.calls.find((item) => item.path.endsWith("/confirm"));
    expect(JSON.parse(String(call?.options?.body)).token).toBe(TOKEN);
  });

  it("affiche le refus d'un lien expiré et propose une nouvelle demande", async () => {
    window.history.replaceState({}, "", `/reinitialiser-mot-de-passe#token=${TOKEN}`);
    const api = server();
    api.state.linkFailure = true;
    renderApp("/reinitialiser-mot-de-passe");
    await screen.findByRole("heading", { name: "Votre nouveau mot de passe." });
    const user = await fillPasswords();
    await user.click(screen.getByRole("button", { name: "Modifier mon mot de passe" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("expiré");
    expect(screen.getByRole("link", { name: "Demander un nouveau lien" })).toHaveAttribute(
      "href",
      "/mot-de-passe-oublie",
    );
  });

  it("retire le cache privé après déconnexion confirmée", async () => {
    server(session());
    const { client } = renderApp("/mon-compte");
    await screen.findByRole("heading", { name: "Bonjour, Laura." });
    client.setQueryData(["private", "notes"], "données du compte Laura");
    // Une clé partageant le préfixe auth peut aussi être privée. Préserver toute
    // cette famille serait trop large : seule la clé exacte auth/me peut rester.
    client.setQueryData(["auth", "preferences"], "préférences privées du compte Laura");
    await userEvent.click(screen.getByRole("button", { name: "Se déconnecter" }));
    expect(await screen.findByRole("heading", { name: "Bienvenue." })).toBeInTheDocument();
    expect(client.getQueryData(["private", "notes"])).toBeUndefined();
    expect(client.getQueryData(["auth", "preferences"])).toBeUndefined();
    expect(client.getQueryData(SESSION_QUERY_KEY)).toBeNull();
  });

  it("ne prétend pas confirmer une déconnexion qui a échoué", async () => {
    const api = server(session());
    api.state.logoutFailure = true;
    renderApp("/mon-compte");
    await screen.findByRole("heading", { name: "Bonjour, Laura." });
    await userEvent.click(screen.getByRole("button", { name: "Se déconnecter" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("n’a pas pu être confirmée");
  });

  it("permet de reprendre la vérification de session après une panne", async () => {
    const api = server(session());
    api.state.unavailable = true;
    renderApp("/mon-compte");
    expect(await screen.findByRole("alert")).toHaveTextContent("session n’a pas pu être vérifiée");
    api.state.unavailable = false;
    await userEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(await screen.findByRole("heading", { name: "Bonjour, Laura." })).toBeInTheDocument();
  });
});

// Ce groupe prépare l'ordre des événements pour reproduire des défauts difficiles
// à voir avec un serveur instantané : ancien succès de lien, POST encore en attente
// et réponse /me reçue après le passage au compte suivant.
describe("Cache et réponses concurrentes", () => {
  it("réouvre un lien dans le même onglet sans conserver l'ancienne réussite", async () => {
    window.history.replaceState({}, "", `/reinitialiser-mot-de-passe#token=${TOKEN}`);
    const api = server();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[`/reinitialiser-mot-de-passe#token=${TOKEN}`]}>
          <AuthProvider>
            <Link to={`/reinitialiser-mot-de-passe#token=${TOKEN}`}>Rouvrir le lien</Link>
            <App />
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByRole("heading", { name: "Votre nouveau mot de passe." });
    const user = await fillPasswords();
    await user.click(screen.getByRole("button", { name: "Modifier mon mot de passe" }));
    await screen.findByRole("heading", { name: "Votre mot de passe est modifié." });
    // Après le premier succès, le serveur considère le secret consommé. Rouvrir
    // le même fragment doit proposer une nouvelle saisie avant d'afficher son refus,
    // jamais réutiliser la carte de réussite de la mutation précédente.
    api.state.linkFailure = true;
    await user.click(screen.getByRole("link", { name: "Rouvrir le lien" }));
    expect(await screen.findByLabelText("Mot de passe", { exact: true })).toHaveValue("");
    expect(
      screen.queryByRole("heading", { name: "Votre mot de passe est modifié." }),
    ).not.toBeInTheDocument();
    expect(window.location.hash).toBe("");
    await fillPasswords();
    await user.click(screen.getByRole("button", { name: "Modifier mon mot de passe" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("expiré");
  });

  it("n'annonce pas l'inscription tant que la réponse n'est pas confirmée", async () => {
    const api = server();
    const original = api.fetchMock.getMockImplementation();
    if (!original) throw new Error("Le serveur fictif doit être présent.");
    // Retenir seulement la réponse d'inscription isole l'attente du POST : les
    // lectures /me et CSRF continuent de répondre normalement. finish déclenche
    // ensuite le succès au moment voulu, dans act pour suivre les mises à jour React.
    let finish: ((response: Response) => void) | undefined;
    api.fetchMock.mockImplementation((input, options) =>
      String(input).endsWith("/auth/register")
        ? new Promise<Response>((resolve) => {
            finish = resolve;
          })
        : original(input, options),
    );
    renderApp("/inscription");
    await screen.findByRole("heading", { name: "Votre compte." });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Adresse email"), "laura@example.com");
    await user.click(screen.getByRole("button", { name: "Recevoir le lien" }));
    expect(await screen.findByRole("button", { name: "Demande en cours…" })).toBeDisabled();
    expect(screen.queryByText("Consultez votre boîte email.")).not.toBeInTheDocument();
    if (!finish) throw new Error("L'inscription doit attendre sa réponse.");
    await act(async () => {
      finish?.(Response.json({ message: "Accepté" }, { status: 202 }));
    });
    expect(
      await screen.findByRole("heading", { name: "Consultez votre boîte email." }),
    ).toBeInTheDocument();
  });

  it("retire les caches résiduels après une récupération effectuée comme visiteur", async () => {
    window.history.replaceState({}, "", `/reinitialiser-mot-de-passe#token=${TOKEN}`);
    // La récupération est réservée au visiteur. Son succès invalide aussi un
    // éventuel cache résiduel, même si /me ne fournit déjà plus d'identité.
    server();
    const { client } = renderApp("/reinitialiser-mot-de-passe");
    await screen.findByRole("heading", { name: "Votre nouveau mot de passe." });
    client.setQueryData(["private", "notes"], "ancien compte");
    const user = await fillPasswords();
    await user.click(screen.getByRole("button", { name: "Modifier mon mot de passe" }));
    expect(
      await screen.findByRole("heading", { name: "Votre mot de passe est modifié." }),
    ).toBeInTheDocument();
    expect(client.getQueryData(["private", "notes"])).toBeUndefined();
    expect(client.getQueryData(SESSION_QUERY_KEY)).toBeNull();
  });

  it("annule l'ancien /me avant un changement de compte et ignore sa réponse tardive", async () => {
    // Le faux transport ignore volontairement l'annulation et résout plus tard.
    // Cela vérifie la garde après await : une ancienne réponse ne doit ni restaurer
    // Laura, ni retirer les données créées entre-temps pour Marie.
    let resolveOld: ((value: Response) => void) | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(
        () =>
          new Promise<Response>((resolve) => {
            resolveOld = resolve;
          }),
      ),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    /** Déclencher directement la transition validée sans un second formulaire de connexion. */
    function Probe() {
      const auth = useAuth();
      return (
        <>
          <span>{auth.session?.user.email ?? "anonyme"}</span>
          <button
            onClick={() => {
              void auth.acceptLogin(session("Marie", true));
            }}
          >
            Changer
          </button>
        </>
      );
    }
    render(
      <QueryClientProvider client={client}>
        <AuthProvider>
          <Probe />
        </AuthProvider>
      </QueryClientProvider>,
    );
    client.setQueryData(["private", "Laura"], "ancien compte");
    await userEvent.click(screen.getByRole("button", { name: "Changer" }));
    expect(await screen.findByText("marie@example.com")).toBeInTheDocument();
    expect(client.getQueryData(["private", "Laura"])).toBeUndefined();
    client.setQueryData(["private", "Marie"], "nouveau compte");
    if (!resolveOld) throw new Error("La lecture initiale doit être en attente.");
    await act(async () => {
      resolveOld?.(Response.json(session()));
    });
    expect(screen.getByText("marie@example.com")).toBeInTheDocument();
    expect(client.getQueryData(["private", "Marie"])).toBe("nouveau compte");
    client.clear();
  });

  it("nettoie les données lorsqu'une route privée annonce l'expiration", async () => {
    server(session());
    const { client } = renderApp("/mon-compte");
    await screen.findByRole("heading", { name: "Bonjour, Laura." });
    client.setQueryData(["private", "notes"], "confidentiel");
    act(() => {
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    });
    await waitFor(() => expect(client.getQueryData(["private", "notes"])).toBeUndefined());
    expect(await screen.findByRole("heading", { name: "Bienvenue." })).toBeInTheDocument();
  });
});
