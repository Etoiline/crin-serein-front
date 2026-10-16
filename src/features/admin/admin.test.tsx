/**
 * Exercer l'administration avec les vraies gardes de routes et le transport HTTP.
 * Les réponses simulées couvrent filtres, pagination, erreurs et retrait des données
 * lors d'une rétrogradation du même compte, sans ouvrir de session réelle.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

import App from "../../app/App";
import { ApiError } from "../../lib/api/client";
import { AuthProvider } from "../auth/AuthProvider";
import { parseSession } from "../auth/api";
import type { AuthSession } from "../auth/api";
import { SESSION_QUERY_KEY } from "../auth/context";
import { listUsers } from "./api";
import type { AdminUser, UserList } from "./api";
import { adminKeys } from "./queries";

const OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const THIRD = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const SESSION: AuthSession = {
  user: {
    id: OWNER,
    email: "admin@example.com",
    display_name: "Laura",
    role: "admin",
    email_verified_at: "2026-10-15T10:00:00Z",
    created_at: "2026-10-15T10:00:00Z",
  },
  csrf_token: "c".repeat(43),
  expires_at: "2099-01-01T10:00:00Z",
  idle_expires_at: "2099-01-01T10:00:00Z",
};
const USERS: AdminUser[] = [
  { ...SESSION.user, is_active: true },
  {
    id: OTHER,
    email: "attente@example.com",
    display_name: null,
    role: "user",
    is_active: true,
    email_verified_at: null,
    created_at: "2026-10-14T10:00:00Z",
  },
  {
    id: THIRD,
    email: "desactive@example.com",
    display_name: "Ancien compte",
    role: "user",
    is_active: false,
    email_verified_at: "2026-10-13T10:00:00Z",
    created_at: "2026-10-13T10:00:00Z",
  },
];

/** Retourner uniquement les statuts attendus par le client réel, sans simuler ses gardes. */
function server(initial: AuthSession | null = SESSION) {
  const state = {
    session: initial,
    items: USERS as unknown[],
    secondPage: [] as unknown[],
    total: USERS.length,
    failure: 0,
    deferred: null as Promise<Response> | null,
    filtered: new Map<string, { items: unknown[]; total: number }>(),
  };
  const calls: URL[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input), "http://localhost");
      calls.push(url);
      if (url.pathname === "/api/auth/me")
        return state.session === null
          ? Response.json({ error: { code: "unauthenticated" } }, { status: 401 })
          : Response.json(state.session);
      if (url.pathname === "/api/admin/users") {
        if (state.deferred !== null) return state.deferred;
        if (state.failure)
          return Response.json(
            { error: { code: state.failure === 403 ? "admin_required" : "service_unavailable" } },
            { status: state.failure },
          );
        const filtered = state.filtered.get(url.search);
        return Response.json({
          items: url.searchParams.get("offset") === "0" ? state.items : state.secondPage,
          total: state.total,
          ...filtered,
          limit: 25,
          offset: Number(url.searchParams.get("offset")),
        });
      }
      if (url.pathname === "/api/auth/csrf")
        return Response.json({ csrf_token: SESSION.csrf_token });
      if (url.pathname === "/api/auth/logout") {
        state.session = null;
        return new Response(null, { status: 204 });
      }
      if (url.pathname === "/api/horses") return Response.json([]);
      throw new Error(`Route inattendue : ${url.pathname}`);
    }),
  );
  return { state, calls };
}

/** Fournir un cache neuf dont les listes privées restent inspectables après une transition. */
function renderApp(path = "/admin") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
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

describe("Administration et droits", () => {
  it("affiche les comptes et leur état uniquement pour un administrateur", async () => {
    server();
    renderApp();
    const list = await screen.findByRole("list", { name: "Utilisateurs" });
    expect(screen.getByRole("link", { name: "Administration" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(within(list).getByText("Vous")).toBeVisible();
    expect(within(list).getByText("Admin")).toBeVisible();
    expect(within(list).getByText("Email à vérifier")).toBeVisible();
    expect(within(list).getByText("Désactivé")).toBeVisible();
    expect(within(list).getByText("Nom non renseigné")).toBeVisible();
  });

  it("refuse l'URL directe d'un compte user avant toute lecture administrative", async () => {
    const api = server({ ...SESSION, user: { ...SESSION.user, role: "user" } });
    renderApp();
    expect(await screen.findByRole("heading", { name: "Accès réservé" })).toBeVisible();
    expect(screen.queryByRole("link", { name: "Administration" })).not.toBeInTheDocument();
    expect(api.calls.some((url) => url.pathname === "/api/admin/users")).toBe(false);
  });

  it("ouvre la connexion pour un visiteur sans demander la liste", async () => {
    const api = server(null);
    renderApp();
    expect(await screen.findByRole("heading", { name: "Bienvenue." })).toBeVisible();
    expect(api.calls.some((url) => url.pathname === "/api/admin/users")).toBe(false);
  });

  it("change de page avec une lecture bornée puis retrouve la page précédente", async () => {
    const api = server();
    api.state.total = 26;
    api.state.items = [USERS[0]];
    api.state.secondPage = [USERS[1]];
    renderApp();
    await screen.findByText("admin@example.com");
    const user = userEvent.setup();
    expect(screen.getByRole("button", { name: "Précédent" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Suivant" }));
    expect(await screen.findByText("attente@example.com")).toBeVisible();
    expect(screen.queryByText("admin@example.com")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Suivant" })).toBeDisabled();
    expect(api.calls.some((url) => url.search === "?offset=25&limit=25")).toBe(true);
    await user.click(screen.getByRole("button", { name: "Précédent" }));
    expect(await screen.findByText("admin@example.com")).toBeVisible();
  });

  it("combine le filtre de rôle et la recherche dans des lectures distinctes", async () => {
    const api = server();
    api.state.filtered.set("?offset=0&limit=25&role=user", { items: USERS.slice(1), total: 2 });
    api.state.filtered.set("?offset=0&limit=25&role=user&q=attente%40example.com", {
      items: [USERS[1]],
      total: 1,
    });
    renderApp();
    await screen.findByText("admin@example.com");
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText("Filtrer par rôle"), "user");
    await waitFor(() => expect(screen.queryByText("admin@example.com")).not.toBeInTheDocument());
    await user.type(screen.getByLabelText("Rechercher un utilisateur"), "attente@example.com");
    expect(await screen.findByText("Recherche des utilisateurs…")).toBeVisible();
    await waitFor(() =>
      expect(screen.queryByText("Recherche des utilisateurs…")).not.toBeInTheDocument(),
    );
    const list = await screen.findByRole("list", { name: "Utilisateurs" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(within(list).getByText("attente@example.com")).toBeVisible();
    expect(api.calls.at(-1)?.searchParams.get("role")).toBe("user");
    expect(api.calls.at(-1)?.searchParams.get("q")).toBe("attente@example.com");
  });

  it("revient à la première page quand le rôle ou le pseudo recherché change", async () => {
    const api = server();
    api.state.total = 26;
    api.state.items = [USERS[0]];
    api.state.secondPage = [USERS[1]];
    api.state.filtered.set("?offset=0&limit=25&role=admin&q=Laura", {
      items: [USERS[0]],
      total: 1,
    });
    renderApp();
    await screen.findByText("admin@example.com");
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Suivant" }));
    await screen.findByText("attente@example.com");
    await user.selectOptions(screen.getByLabelText("Filtrer par rôle"), "admin");
    await screen.findByText("admin@example.com");
    expect(api.calls.at(-1)?.searchParams.get("offset")).toBe("0");
    await user.click(screen.getByRole("button", { name: "Suivant" }));
    await screen.findByText("attente@example.com");
    await user.type(screen.getByLabelText("Rechercher un utilisateur"), "Laura");
    await screen.findByText("admin@example.com");
    expect(api.calls.at(-1)?.searchParams.get("offset")).toBe("0");
    expect(api.calls.at(-1)?.searchParams.get("q")).toBe("Laura");
    expect(
      screen.queryByRole("navigation", { name: "Pagination des utilisateurs" }),
    ).not.toBeInTheDocument();
  });

  it("efface le texte en conservant le rôle puis réinitialise les deux filtres", async () => {
    const api = server();
    api.state.filtered.set("?offset=0&limit=25&role=user", { items: USERS.slice(1), total: 2 });
    api.state.filtered.set("?offset=0&limit=25&role=user&q=introuvable", { items: [], total: 0 });
    renderApp();
    await screen.findByText("admin@example.com");
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText("Filtrer par rôle"), "user");
    await user.type(screen.getByLabelText("Rechercher un utilisateur"), "introuvable");
    expect(await screen.findByText("Aucun utilisateur ne correspond à ces filtres.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Effacer la recherche" }));
    expect(screen.getByLabelText("Rechercher un utilisateur")).toHaveValue("");
    expect(screen.getByLabelText("Rechercher un utilisateur")).toHaveFocus();
    expect(screen.getByLabelText("Filtrer par rôle")).toHaveValue("user");
    await screen.findByText("attente@example.com");
    await user.click(screen.getByRole("button", { name: "Réinitialiser les filtres" }));
    expect(await screen.findByText("admin@example.com")).toBeVisible();
    expect(screen.getByLabelText("Filtrer par rôle")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Réinitialiser les filtres" })).toBeDisabled();
  });

  it("ignore une ancienne réponse reçue après un changement de rôle filtré", async () => {
    const api = server();
    api.state.filtered.set("?offset=0&limit=25&role=admin", { items: [USERS[0]], total: 1 });
    renderApp();
    await screen.findByText("admin@example.com");
    let resolve!: (value: Response) => void;
    api.state.deferred = new Promise((done) => {
      resolve = done;
    });
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText("Filtrer par rôle"), "user");
    await waitFor(() => expect(api.calls.at(-1)?.searchParams.get("role")).toBe("user"));
    api.state.deferred = null;
    await user.selectOptions(screen.getByLabelText("Filtrer par rôle"), "admin");
    await screen.findByText("admin@example.com");
    await act(async () =>
      resolve(Response.json({ items: USERS.slice(1), total: 2, offset: 0, limit: 25 })),
    );
    expect(screen.queryByText("attente@example.com")).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: "Utilisateurs" })).getAllByRole("listitem"),
    ).toHaveLength(1);
  });

  it("présente une panne et permet de relancer la lecture", async () => {
    const api = server();
    api.state.failure = 503;
    renderApp();
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    api.state.failure = 0;
    await userEvent.setup().click(screen.getByRole("button", { name: "Réessayer" }));
    expect(await screen.findByRole("list", { name: "Utilisateurs" })).toBeVisible();
  });

  it("distingue le chargement d'une liste vide", async () => {
    const api = server();
    let resolve!: (value: Response) => void;
    api.state.deferred = new Promise((done) => {
      resolve = done;
    });
    renderApp();
    expect(await screen.findByText("Chargement des utilisateurs…")).toBeVisible();
    expect(screen.queryByText("Aucun utilisateur inscrit.")).not.toBeInTheDocument();
    await act(async () => resolve(Response.json({ items: [], total: 0, limit: 25, offset: 0 })));
    expect(await screen.findByText("Aucun utilisateur inscrit.")).toBeVisible();
  });

  it("masque les données en cache dès un refus 403 et relit les droits", async () => {
    const api = server();
    const client = renderApp();
    await screen.findByText("admin@example.com");
    api.state.failure = 403;
    api.state.session = { ...SESSION, user: { ...SESSION.user, role: "user" } };
    await act(async () => {
      await client.invalidateQueries({ queryKey: adminKeys.users(OWNER, 0) });
    });
    expect(await screen.findByRole("heading", { name: "Accès réservé" })).toBeVisible();
    expect(screen.queryByText("admin@example.com")).not.toBeInTheDocument();
    await waitFor(() => expect(client.getQueriesData({ queryKey: ["admin"] })).toEqual([]));
  });

  it("purge aussi le cache quand /me rétrograde le même compte", async () => {
    const api = server();
    const client = renderApp();
    await screen.findByText("admin@example.com");
    api.state.session = { ...SESSION, user: { ...SESSION.user, role: "user" } };
    await act(async () => {
      await client.invalidateQueries({ queryKey: SESSION_QUERY_KEY });
    });
    expect(await screen.findByRole("heading", { name: "Accès réservé" })).toBeVisible();
    expect(screen.queryByRole("link", { name: "Administration" })).not.toBeInTheDocument();
    await waitFor(() => expect(client.getQueriesData({ queryKey: ["admin"] })).toEqual([]));
  });

  it("retire toutes les pages administratives après déconnexion", async () => {
    server();
    const client = renderApp();
    await screen.findByText("admin@example.com");
    await userEvent.setup().click(screen.getByRole("button", { name: "Se déconnecter" }));
    expect(await screen.findByRole("heading", { name: "Bienvenue." })).toBeVisible();
    expect(screen.queryByText("admin@example.com")).not.toBeInTheDocument();
    await waitFor(() => expect(client.getQueriesData({ queryKey: ["admin"] })).toEqual([]));
  });
});

describe("Contrats administratifs", () => {
  it.each([undefined, "owner", null])("refuse un rôle de session inconnu : %s", (role) => {
    expect(() => parseSession({ ...SESSION, user: { ...SESSION.user, role } })).toThrow(ApiError);
  });

  it("reconstruit les champs autorisés sans propager de propriété interne", async () => {
    const api = server();
    api.state.items = [{ ...USERS[0], password_hash: "secret-factice" }];
    const result: UserList = await listUsers(0);
    expect(result.items[0]).toEqual(USERS[0]);
  });

  it("refuse un rôle inattendu dans la liste des comptes", async () => {
    const api = server();
    api.state.items = [{ ...USERS[0], role: "owner" }];
    await expect(listUsers(0)).rejects.toBeInstanceOf(ApiError);
  });
});
