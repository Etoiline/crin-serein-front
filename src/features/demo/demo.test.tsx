/**
 * Vérifier les vrais échanges de connexion et les accès directs du build de démonstration.
 *
 * Les scénarios changent le réglage de build simulé puis traversent les vrais composants
 * de connexion. Ils vérifient aussi les URL directes des parcours fermés, car masquer un
 * lien ne suffit pas à définir le comportement de la navigation.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import App from "../../app/App";
import type { AuthSession } from "../auth/api";
import { AuthProvider } from "../auth/AuthProvider";
import { DEMO_EMAIL, DEMO_PASSWORD } from "./config";

const SESSION: AuthSession = {
  user: {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    email: DEMO_EMAIL,
    display_name: "Camille (démo)",
    role: "user",
    created_at: "2026-10-18T10:00:00Z",
    email_verified_at: "2026-10-18T10:00:00Z",
  },
  csrf_token: "c".repeat(43),
  expires_at: "2026-10-18T22:00:00Z",
  idle_expires_at: "2026-10-18T11:00:00Z",
  terms_acceptance_required: false,
};

/** Simuler uniquement le transport ; conserver le client CSRF, le routeur et les gardes. */
function openDemo(path: string, connected = false) {
  let session: AuthSession | null = connected ? SESSION : null;
  const submitted: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async (input, options) => {
      const url = new URL(String(input), "http://localhost").pathname;
      if (url === "/api/auth/me")
        return session
          ? Response.json(session)
          : Response.json({ error: { code: "unauthenticated" } }, { status: 401 });
      if (url === "/api/auth/csrf") return Response.json({ csrf_token: SESSION.csrf_token });
      if (url === "/api/auth/login") {
        submitted.push(JSON.parse(String(options?.body)) as unknown);
        session = SESSION;
        return Response.json(session);
      }
      if (url === "/api/horses")
        return Response.json({ items: [], total: 0, all_total: 0, offset: 0, limit: 25 });
      if (url === "/api/health/ready") return Response.json({ status: "ready", database: "ok" });
      return Response.json({ error: { code: "request_rejected" } }, { status: 404 });
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return submitted;
}

beforeEach(() => vi.stubEnv("VITE_DEMO_MODE", "true"));
afterEach(() => vi.unstubAllEnvs());

describe("Démonstration", () => {
  it("connecte le compte prérempli puis ouvre le carnet", async () => {
    const submitted = openDemo("/connexion");
    expect(await screen.findByLabelText("Adresse email")).toHaveValue(DEMO_EMAIL);
    expect(screen.getByLabelText("Mot de passe", { exact: true })).toHaveValue(DEMO_PASSWORD);
    await userEvent.click(screen.getByRole("button", { name: "Se connecter" }));
    expect(await screen.findByRole("heading", { name: "Mes chevaux" })).toBeVisible();
    expect(submitted).toEqual([{ email: DEMO_EMAIL, password: DEMO_PASSWORD, remember_me: false }]);
    expect(screen.getByRole("complementary", { name: "Démonstration" })).toHaveTextContent(
      "remise à zéro chaque jour à minuit (heure de Paris)",
    );
    expect(screen.queryByRole("link", { name: "Administration" })).not.toBeInTheDocument();
  });

  it("remplace les inscriptions par un accès à la démo et ferme leur URL directe", async () => {
    openDemo("/inscription");
    expect(await screen.findByLabelText("Adresse email")).toHaveValue(DEMO_EMAIL);
    expect(screen.queryByRole("link", { name: /Créer un compte/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Mot de passe oublié/ })).not.toBeInTheDocument();
  });

  it("retire les actions personnelles et redirige leur URL directe vers Mon compte", async () => {
    openDemo("/mon-compte/mot-de-passe", true);
    expect(await screen.findByRole("heading", { name: "Bonjour, Camille (démo)." })).toBeVisible();
    expect(screen.queryByRole("link", { name: /Changer mon/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Supprimer mon compte" })).not.toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.getByText(/identifiants et la gestion du compte sont désactivés/),
      ).toBeVisible(),
    );
  });
});
