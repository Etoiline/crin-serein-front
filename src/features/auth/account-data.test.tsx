/**
 * Exercer les parcours de données avec le vrai client HTTP et une API fictive.
 * Vérifier les confirmations, refus et réponses tardives sans email ni téléchargement réel.
 *
 * Les réponses différées sont résolues après changement de compte pour vérifier l'absence
 * d'effet tardif. Les assertions portent aussi sur les corps soumis : le compte cible et
 * la date d'effacement doivent rester déterminés par le serveur.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import App from "../../app/App";
import type { AdminUser } from "../admin/api";
import { AuthProvider } from "./AuthProvider";
import type { AuthSession } from "./api";
import { SESSION_QUERY_KEY } from "./context";
import { requestAccountDeletion } from "./data-api";

const OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PASSWORD = "Mes chevaux au pré 2026!";
const SESSION: AuthSession = {
  user: {
    id: OWNER,
    email: "laura@example.com",
    display_name: "Laura",
    role: "user",
    email_verified_at: "2026-10-01T10:00:00Z",
    created_at: "2026-10-01T10:00:00Z",
  },
  csrf_token: "c".repeat(43),
  expires_at: "2099-01-01T10:00:00Z",
  idle_expires_at: "2099-01-01T10:00:00Z",
  terms_acceptance_required: false,
};
const RECEIPT = {
  requested_at: "2026-10-17T10:00:00Z",
  scheduled_at: "2026-10-24T10:00:00Z",
  support_email: "support@crin-serein.test",
};

/** Simuler les seules primitives de téléchargement et de dialogue absentes de jsdom. */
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
beforeEach(() => {
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: vi.fn(() => "blob:export-test"),
  });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
});

/** Contrôler les réponses côté serveur, sans remplacer les contrats HTTP de l'application. */
function server(session: AuthSession | null = SESSION) {
  const state = {
    session,
    wrongPassword: false,
    failure: false,
    gate: null as Promise<void> | null,
    malformedArchive: false,
    receipt: RECEIPT,
    items: [] as AdminUser[],
  };
  const calls: Array<{ path: string; options: RequestInit | undefined }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async (input, options) => {
      const path = new URL(String(input), "http://localhost").pathname.replace(/^\/api/u, "");
      calls.push({ path, options });
      if (path === "/auth/me")
        return state.session
          ? Response.json(state.session)
          : Response.json({ error: { code: "unauthenticated" } }, { status: 401 });
      if (path === "/auth/csrf") return Response.json({ csrf_token: SESSION.csrf_token });
      if (path === "/auth/account-data")
        return state.failure
          ? Response.json({ error: { code: "service_unavailable" } }, { status: 503 })
          : Response.json({
              horses: 2,
              care_events: 14,
              reminders: 3,
              general_reminders: 1,
              deletion_delay_days: 7,
              reminder_hours_before: 24,
              support_email: RECEIPT.support_email,
            });
      if (path === "/auth/data-export" || path === "/auth/account-deletion") {
        await state.gate;
        if (state.wrongPassword)
          return Response.json({ error: { code: "current_password_incorrect" } }, { status: 403 });
        if (path === "/auth/data-export")
          return new Response(new Uint8Array([80, 75, 3, 4]), {
            headers: { "Content-Type": state.malformedArchive ? "text/html" : "application/zip" },
          });
        state.session = null;
        return Response.json(state.receipt, { status: 202 });
      }
      if (path === "/admin/users")
        return Response.json({
          items: state.items,
          total: state.items.length,
          limit: 25,
          offset: 0,
        });
      if (path.endsWith("/deletion/cancel")) {
        const saved = {
          ...state.items[0]!,
          is_active: true,
          deletion_requested_at: null,
          deletion_scheduled_at: null,
          deletion_reminder_sent_at: null,
        };
        state.items = [saved];
        return Response.json(saved);
      }
      throw new Error(`Appel inattendu : ${path}`);
    }),
  );
  return { state, calls };
}

/** Monter les vraies gardes de route dans un cache isolé pour chaque scénario. */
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

/** Remplir les preuves de fermeture par les contrôles accessibles du formulaire. */
async function confirmForm() {
  const user = userEvent.setup();
  const form = await screen.findByRole("form", { name: "Demander la suppression de mon compte" });
  await user.type(within(form).getByLabelText("Mot de passe actuel", { exact: true }), PASSWORD);
  await user.click(within(form).getByRole("checkbox"));
  await user.click(
    within(form).getByRole("button", { name: "Confirmer la suppression de mon compte" }),
  );
}

describe("Export des données", () => {
  it("télécharge le ZIP avec CSRF et mot de passe même après refus des nouvelles CGU", async () => {
    const api = server({ ...SESSION, terms_acceptance_required: true });
    renderApp("/mon-compte/donnees");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Mot de passe actuel", { exact: true }), PASSWORD);
    await user.click(screen.getByRole("button", { name: "Télécharger mes données" }));
    await screen.findByText("Le téléchargement de votre archive a démarré.");
    expect(URL.createObjectURL).toHaveBeenCalledOnce();
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("Mot de passe actuel", { exact: true })).toHaveValue("");
    const call = api.calls.find((item) => item.path === "/auth/data-export");
    expect(JSON.parse(String(call?.options?.body))).toEqual({ current_password: PASSWORD });
    expect(call?.options?.headers).toMatchObject({ "X-CSRF-Token": SESSION.csrf_token });
  });

  it.each(["password", "archive"])("refuse le téléchargement en cas d’erreur %s", async (mode) => {
    const api = server();
    api.state.wrongPassword = mode === "password";
    api.state.malformedArchive = mode === "archive";
    renderApp("/mon-compte/donnees");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Mot de passe actuel", { exact: true }), PASSWORD);
    await user.click(screen.getByRole("button", { name: "Télécharger mes données" }));
    await screen.findByRole("alert");
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it("ignore une archive reçue après changement de compte", async () => {
    const api = server();
    let release!: () => void;
    api.state.gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const client = renderApp("/mon-compte/donnees");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Mot de passe actuel", { exact: true }), PASSWORD);
    await user.click(screen.getByRole("button", { name: "Télécharger mes données" }));
    await waitFor(() =>
      expect(api.calls.some((item) => item.path === "/auth/data-export")).toBe(true),
    );
    api.state.session = { ...SESSION, user: { ...SESSION.user, id: OTHER } };
    await act(async () => {
      client.setQueryData(SESSION_QUERY_KEY, api.state.session);
    });
    await act(async () => {
      release();
    });
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });
});

describe("Suppression différée", () => {
  it("exige la confirmation et attend le serveur avant de fermer la session et ses caches", async () => {
    const api = server({ ...SESSION, terms_acceptance_required: true });
    let release!: () => void;
    api.state.gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const client = renderApp("/mon-compte/suppression");
    await screen.findByText("2 chevaux et leurs fiches");
    expect(
      screen.getByRole("button", { name: "Confirmer la suppression de mon compte" }),
    ).toBeDisabled();
    expect(screen.getByRole("link", { name: RECEIPT.support_email })).toHaveAttribute(
      "href",
      `mailto:${RECEIPT.support_email}`,
    );
    client.setQueryDefaults(["private"], { gcTime: Infinity });
    client.setQueryData(["private", "notes"], "ancien carnet");
    await confirmForm();
    await waitFor(() =>
      expect(api.calls.some((item) => item.path === "/auth/account-deletion")).toBe(true),
    );
    expect(screen.getByRole("button", { name: "Programmation en cours…" })).toBeDisabled();
    expect(client.getQueryData(SESSION_QUERY_KEY)).not.toBeNull();
    await act(async () => {
      release();
    });
    await screen.findByRole("heading", { name: "Suppression programmée" });
    await waitFor(() => expect(client.getQueryData(SESSION_QUERY_KEY)).toBeNull());
    expect(client.getQueryData(["private", "notes"])).toBeUndefined();
    expect(screen.queryByText(SESSION.user.email)).not.toBeInTheDocument();
    expect(screen.getByText(/24 octobre 2026/)).toBeInTheDocument();
    expect(
      JSON.parse(
        String(api.calls.find((item) => item.path === "/auth/account-deletion")?.options?.body),
      ),
    ).toEqual({ current_password: PASSWORD, confirmed: true });
  });

  it("conserve le formulaire après un refus et propose une reprise du récapitulatif en panne", async () => {
    const api = server();
    api.state.failure = true;
    const client = renderApp("/mon-compte/suppression");
    await screen.findByRole("alert");
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    api.state.failure = false;
    await userEvent.setup().click(screen.getByRole("button", { name: "Réessayer" }));
    await screen.findByText("14 soins, avec leurs notes et prix");
    api.state.wrongPassword = true;
    await confirmForm();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Le mot de passe actuel est incorrect.",
    );
    expect(client.getQueryData(SESSION_QUERY_KEY)).toEqual(SESSION);
  });

  it("refuse une date de suppression incohérente", async () => {
    const api = server();
    api.state.receipt = { ...RECEIPT, scheduled_at: RECEIPT.requested_at };
    await expect(requestAccountDeletion(PASSWORD)).rejects.toThrow("réponse inattendue");
  });

  it.each(["/mon-compte/donnees", "/mon-compte/suppression"])(
    "protège %s sans session",
    async (path) => {
      const api = server(null);
      renderApp(path);
      await screen.findByRole("heading", { name: "Bienvenue." });
      expect(api.calls.every((item) => item.path === "/auth/me")).toBe(true);
    },
  );
});

it("permet au support d’annuler après vérification du mail reçu", async () => {
  const api = server({ ...SESSION, user: { ...SESSION.user, role: "admin" } });
  api.state.items = [
    {
      ...SESSION.user,
      id: OTHER,
      email: "depart@example.com",
      is_active: false,
      deletion_requested_at: RECEIPT.requested_at,
      deletion_scheduled_at: RECEIPT.scheduled_at,
      deletion_reminder_sent_at: null,
    },
  ];
  renderApp("/admin");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: /Annuler la suppression de/ }));
  const dialog = screen.getByRole("dialog");
  const save = within(dialog).getByRole("button", { name: "Conserver le compte" });
  expect(save).toBeDisabled();
  await user.click(within(dialog).getByRole("checkbox"));
  await user.click(save);
  await screen.findByText("La suppression du compte a été annulée.");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(api.calls.filter((item) => item.path.endsWith("/deletion/cancel"))).toHaveLength(1);
});
