/**
 * Vérifier les coordonnées privées avec les vrais composants et un transport fictif.
 * Le faux serveur distingue demande en attente et changement appliqué ; aucun email
 * réel n'est envoyé. Les assertions portent sur les états visibles, les corps JSON,
 * le retrait du fragment et le nettoyage des caches après une identité confirmée.
 * Le toast doit annoncer un changement appliqué, jamais une preuve partielle.
 *
 * La progression des deux preuves est exercée sans remplacer le client API par un résultat
 * direct de hook. Les réponses tardives et le changement de session contrôlent que
 * l'ancien compte ne récupère ni notification de réussite ni données privées.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import App from "../../app/App";
import { confirmEmailChange } from "./account-api";
import type { PendingEmailChange } from "./account-api";
import type { AuthSession } from "./api";
import { AuthProvider } from "./AuthProvider";
import { SESSION_QUERY_KEY } from "./context";

// Valeurs publiques de test, distinctes du cookie et de tout compte utilisateur réel.
const CURRENT_PASSWORD = "Mes chevaux au pré 2026!";
const NEW_PASSWORD = "Un autre carnet de soins 2026!";
const TOKEN = "t".repeat(43);
const CSRF = "c".repeat(43);

/** Fournir le contrat complet d'une identité fictive déjà vérifiée. */
function session(): AuthSession {
  return {
    user: {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      email: "laura@example.com",
      display_name: "Laura",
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

/** Produire une demande affichable, sans valeur de lien ni empreinte du backend. */
function pending(): PendingEmailChange {
  return {
    new_email: "nouvelle@example.com",
    expires_at: "2026-10-08T11:30:00Z",
    old_email_confirmed: false,
    new_email_confirmed: false,
  };
}

/**
 * Garder le client HTTP réel et simuler seulement ses réponses.
 * Les drapeaux permettent un refus de mot de passe, une panne de statut ou l'une
 * des deux étapes de confirmation, sans fabriquer un succès dans le composant.
 */
function server(authenticated = true) {
  const state = {
    session: authenticated ? session() : null,
    pending: null as PendingEmailChange | null,
    wrongPassword: false,
    statusFailure: false,
    complete: true,
    invalidLink: false,
  };
  const calls: Array<{ path: string; options: RequestInit | undefined }> = [];
  const fetchMock = vi.fn<typeof fetch>(async (input, options) => {
    const path = new URL(String(input), "http://localhost").pathname;
    calls.push({ path, options });
    if (path.endsWith("/auth/me"))
      return state.session
        ? Response.json(state.session)
        : Response.json({ error: { code: "unauthenticated" } }, { status: 401 });
    if (path.endsWith("/auth/csrf")) return Response.json({ csrf_token: CSRF });
    if (path.endsWith("/auth/email-change"))
      return state.statusFailure
        ? Response.json({ error: { code: "service_unavailable" } }, { status: 503 })
        : Response.json({ pending: state.pending });
    if (
      state.wrongPassword &&
      (path.endsWith("/password/change") || path.endsWith("/email-change/request"))
    )
      return Response.json({ error: { code: "current_password_incorrect" } }, { status: 403 });
    if (path.endsWith("/password/change")) {
      state.session = { ...session(), csrf_token: "n".repeat(43) };
      return Response.json(state.session);
    }
    if (path.endsWith("/email-change/request")) {
      const body = JSON.parse(String(options?.body)) as { email: string };
      state.pending = { ...pending(), new_email: body.email };
      return Response.json({ message: "Demande acceptée" }, { status: 202 });
    }
    if (path.endsWith("/email-change/cancel")) {
      state.pending = null;
      return Response.json({ message: "Demande annulée" });
    }
    if (path.endsWith("/email-change/confirm")) {
      if (state.invalidLink)
        return Response.json({ error: { code: "invalid_token" } }, { status: 400 });
      if (!state.complete)
        return Response.json({
          completed: false,
          pending: { ...pending(), old_email_confirmed: true },
          session: null,
        });
      state.session = { ...session(), user: { ...session().user, email: "nouvelle@example.com" } };
      state.pending = null;
      return Response.json({ completed: true, pending: null, session: state.session });
    }
    throw new Error(`Appel inattendu dans le scénario : ${path}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { state, calls, fetchMock };
}

/** Monter une navigation et un cache neufs pour isoler chaque scénario privé. */
function renderApp(path: string) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false, gcTime: 0 },
    },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

/** Saisir les trois champs par leurs labels, comme un utilisateur au clavier. */
async function fillPasswords(confirmation = NEW_PASSWORD) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Mot de passe actuel", { exact: true }), CURRENT_PASSWORD);
  await user.type(screen.getByLabelText("Nouveau mot de passe", { exact: true }), NEW_PASSWORD);
  await user.type(screen.getByLabelText("Confirmer le mot de passe"), confirmation);
  return user;
}

// Les liens manipulent l'adresse native en plus du routeur de test ; ne pas conserver
// un fragment du scénario précédent, même lorsqu'il n'a pas été consommé.
afterEach(() => window.history.replaceState({}, "", "/"));

describe("Accès aux coordonnées privées", () => {
  it.each([
    "/mon-compte/mot-de-passe",
    "/mon-compte/email",
    `/mon-compte/confirmer-email#token=${TOKEN}`,
  ])("refuse %s au visiteur sans monter le formulaire privé", async (path) => {
    const api = server(false);
    renderApp(path);
    expect(await screen.findByRole("heading", { name: "Bienvenue." })).toBeInTheDocument();
    expect(screen.queryByLabelText("Mot de passe actuel")).not.toBeInTheDocument();
    expect(api.calls.every((call) => call.path.endsWith("/auth/me"))).toBe(true);
    if (path.includes("confirmer-email"))
      expect(screen.getByRole("status")).toHaveTextContent("puis rouvrez le lien");
  });
});

describe("Mot de passe depuis le compte", () => {
  it("attend la session renouvelée, nettoie les caches et confirme la modification", async () => {
    const api = server();
    const client = renderApp("/mon-compte/mot-de-passe");
    await screen.findByRole("heading", { name: "Votre mot de passe." });
    // Garder ce cache inactif jusqu'au changement : sa disparition doit provenir
    // de la nouvelle session et non du ramasse-miettes immédiat du client de test.
    client.setQueryDefaults(["private"], { gcTime: Infinity });
    client.setQueryData(["private", "notes"], "ancien cache");
    const user = await fillPasswords();
    await user.click(screen.getByRole("button", { name: "Modifier mon mot de passe" }));
    expect(
      await screen.findByRole("heading", { name: "Votre mot de passe est modifié." }),
    ).toBeInTheDocument();
    expect(client.getQueryData(["private", "notes"])).toBeUndefined();
    expect(client.getQueryData(SESSION_QUERY_KEY)).toEqual(api.state.session);
    expect(screen.getByRole("status", { name: "Modification réussie" })).toHaveTextContent(
      "Votre mot de passe a été modifié avec succès.",
    );
    const call = api.calls.find((item) => item.path.endsWith("/password/change"));
    expect(JSON.parse(String(call?.options?.body))).toEqual({
      current_password: CURRENT_PASSWORD,
      password: NEW_PASSWORD,
    });
    expect(
      within(screen.getByRole("navigation", { name: "Navigation principale" })).getByRole("link", {
        name: "Mon compte",
      }),
    ).toBeInTheDocument();
    // Revenir au compte ne doit pas démonter l'annonce : elle appartient à App,
    // et le bouton permet ensuite de la fermer sans changer le résultat enregistré.
    await user.click(screen.getByRole("link", { name: "Retour à mon compte" }));
    expect(screen.getByRole("status", { name: "Modification réussie" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Fermer la notification de réussite" }));
    expect(screen.queryByRole("status", { name: "Modification réussie" })).not.toBeInTheDocument();
  });

  it("garde le compte et présente le refus du mot de passe actuel", async () => {
    const api = server();
    api.state.wrongPassword = true;
    const client = renderApp("/mon-compte/mot-de-passe");
    await screen.findByRole("heading", { name: "Votre mot de passe." });
    const user = await fillPasswords();
    await user.click(screen.getByRole("button", { name: "Modifier mon mot de passe" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("actuel est incorrect");
    expect(client.getQueryData(SESSION_QUERY_KEY)).toEqual(session());
    expect(screen.queryByText("Votre mot de passe est modifié.")).not.toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Modification réussie" })).not.toBeInTheDocument();
  });

  it("refuse une confirmation différente avant le POST", async () => {
    const api = server();
    renderApp("/mon-compte/mot-de-passe");
    await screen.findByRole("heading", { name: "Votre mot de passe." });
    const user = await fillPasswords("Une confirmation différente");
    await user.click(screen.getByRole("button", { name: "Modifier mon mot de passe" }));
    expect(screen.getByRole("alert")).toHaveTextContent("identiques");
    expect(api.calls.some((call) => call.path.endsWith("/password/change"))).toBe(false);
  });
});

describe("Adresse email depuis le compte", () => {
  it("demande les deux liens et affiche l'attente sans changer l'adresse actuelle", async () => {
    const api = server();
    renderApp("/mon-compte/email");
    await screen.findByRole("heading", { name: "Votre adresse email." });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Nouvelle adresse email"), "nouvelle@example.com");
    await user.type(screen.getByLabelText("Mot de passe actuel"), CURRENT_PASSWORD);
    await user.click(screen.getByRole("button", { name: "Envoyer les liens de confirmation" }));
    expect(
      await screen.findByRole("heading", { name: "Changement en attente" }),
    ).toBeInTheDocument();
    expect(screen.getByText("laura@example.com")).toBeInTheDocument();
    expect(screen.getByText("Ancienne boîte : à confirmer")).toBeInTheDocument();
    expect(screen.getByText("Nouvelle boîte : à confirmer")).toBeInTheDocument();
    expect(screen.getByLabelText("Mot de passe actuel")).toHaveValue("");
    expect(screen.queryByRole("status", { name: "Modification réussie" })).not.toBeInTheDocument();
    const call = api.calls.find((item) => item.path.endsWith("/email-change/request"));
    expect(JSON.parse(String(call?.options?.body))).toEqual({
      email: "nouvelle@example.com",
      current_password: CURRENT_PASSWORD,
    });
  });

  it("retire la demande après annulation et distingue le nouvel envoi", async () => {
    const api = server();
    api.state.pending = pending();
    renderApp("/mon-compte/email");
    await screen.findByRole("heading", { name: "Changement en attente" });
    await userEvent.click(screen.getByRole("button", { name: "Annuler cette demande" }));
    expect(await screen.findByRole("status")).toHaveTextContent("demande est annulée");
    expect(
      screen.queryByRole("heading", { name: "Changement en attente" }),
    ).not.toBeInTheDocument();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Nouvelle adresse email"), "autre@example.com");
    await user.type(screen.getByLabelText("Mot de passe actuel"), CURRENT_PASSWORD);
    await user.click(screen.getByRole("button", { name: "Envoyer les liens de confirmation" }));
    expect(
      await screen.findByRole("heading", { name: "Changement en attente" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Votre demande est annulée.")).not.toBeInTheDocument();
    expect(screen.getByText("autre@example.com")).toBeInTheDocument();
  });

  it("affiche une panne du statut sans annoncer qu'aucune demande n'existe", async () => {
    const api = server();
    api.state.statusFailure = true;
    renderApp("/mon-compte/email");
    expect(await screen.findByRole("alert")).toHaveTextContent("ne peut pas être vérifiée");
    expect(screen.getByRole("button", { name: "Réessayer" })).toBeInTheDocument();
  });

  it.each([false, true])(
    "consomme la preuve sur clic et annonce completed=%s sans anticiper l'adresse",
    async (complete) => {
      const api = server();
      api.state.complete = complete;
      window.history.replaceState({}, "", `/mon-compte/confirmer-email#token=${TOKEN}`);
      const client = renderApp("/mon-compte/confirmer-email");
      await screen.findByRole("heading", { name: "Confirmez votre adresse." });
      expect(window.location.hash).toBe("");
      expect(api.calls.some((call) => call.path.endsWith("/email-change/confirm"))).toBe(false);
      // La première preuve ne change pas l'identité et conserve les données privées.
      // Seule la confirmation finale doit vider ce cache volontairement persistant.
      client.setQueryDefaults(["private"], { gcTime: Infinity });
      client.setQueryData(["private", "notes"], "ancien cache");
      await userEvent.click(screen.getByRole("button", { name: "Confirmer cette boîte email" }));
      expect(
        await screen.findByRole("heading", {
          name: complete ? "Votre email est modifié." : "Cette boîte est confirmée.",
        }),
      ).toBeInTheDocument();
      const stored = client.getQueryData<AuthSession>(SESSION_QUERY_KEY);
      expect(stored?.user.email).toBe(complete ? "nouvelle@example.com" : "laura@example.com");
      expect(client.getQueryData(["private", "notes"])).toBe(complete ? undefined : "ancien cache");
      if (complete)
        expect(screen.getByRole("status", { name: "Modification réussie" })).toHaveTextContent(
          "Votre adresse email a été modifiée avec succès.",
        );
      else
        expect(
          screen.queryByRole("status", { name: "Modification réussie" }),
        ).not.toBeInTheDocument();
    },
  );

  it("refuse un contrat qui prétend terminer sans nouvelle session", async () => {
    server();
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async (input) =>
        String(input).endsWith("/auth/csrf")
          ? Response.json({ csrf_token: CSRF })
          : Response.json({ completed: true, pending: null, session: null }),
      ),
    );
    await expect(confirmEmailChange(TOKEN)).rejects.toThrow("réponse inattendue");
  });
});
