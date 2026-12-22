/**
 * Exercer inscription, nouvelle acceptation et administration avec les vraies routes React.
 * Le transport HTTP est simulé ; les tests backend vérifient séparément les décisions SQL.
 *
 * Les comptes et publications sont fictifs, mais les transitions de routes et les
 * validations de réponses restent celles de l'application. Les assertions vérifient qu'un
 * accord vise le texte affiché et qu'un refus conserve le brouillon sans annoncer une
 * publication.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

import App from "../../app/App";
import { TERMS_DOCUMENT } from "../../test/terms";
import { AuthProvider } from "../auth/AuthProvider";
import type { AuthSession } from "../auth/api";
import { SESSION_QUERY_KEY } from "../auth/context";
import type { TermsAcceptance, TermsDocument } from "./api";

const OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const NEW_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const TOKEN = "t".repeat(43);
const PASSWORD = "Mes chevaux au pré 2026!";
const SESSION: AuthSession = {
  user: {
    id: OWNER,
    email: "laura@example.com",
    display_name: "Laura",
    role: "user",
    email_verified_at: "2026-10-16T10:00:00Z",
    created_at: "2026-10-16T10:00:00Z",
  },
  csrf_token: "c".repeat(43),
  expires_at: "2099-01-01T10:00:00Z",
  idle_expires_at: "2099-01-01T10:00:00Z",
  terms_acceptance_required: true,
};

/** Piloter les réponses sans remplacer la logique de garde ou de confirmation de l'interface. */
function server(initial: AuthSession | null = SESSION) {
  const state = {
    session: initial,
    current: TERMS_DOCUMENT as TermsDocument | null,
    documents: new Map([[TERMS_DOCUMENT.id, TERMS_DOCUMENT]]),
    acceptances: [] as TermsAcceptance[],
    acceptGate: null as Promise<void> | null,
    acceptFailure: false,
    confirmConflict: false,
    horseRequires: false,
    saveFailure: false,
    saveGate: null as Promise<void> | null,
    termsFailure: false,
  };
  const calls: { path: string; method: string; body: Record<string, unknown> | null }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async (input, options) => {
      const url = new URL(String(input), "http://localhost");
      const path = url.pathname.replace(/^\/api/, "");
      const method = options?.method ?? "GET";
      const body = options?.body
        ? (JSON.parse(String(options.body)) as Record<string, unknown>)
        : null;
      calls.push({ path, method, body });
      if (path === "/auth/me")
        return state.session
          ? Response.json(state.session)
          : Response.json({ error: { code: "unauthenticated" } }, { status: 401 });
      if (path === "/auth/csrf") return Response.json({ csrf_token: SESSION.csrf_token });
      if (path === "/auth/logout") {
        state.session = null;
        return new Response(null, { status: 204 });
      }
      if (path === "/terms/current")
        return state.termsFailure
          ? Response.json({ error: { code: "service_unavailable" } }, { status: 503 })
          : Response.json(state.current);
      if (path === "/auth/terms")
        return Response.json({
          current: state.current,
          acceptance_required: state.session?.terms_acceptance_required ?? false,
          acceptances: state.acceptances,
        });
      if (path === "/auth/terms/accept") {
        const responseSession = { ...state.session!, terms_acceptance_required: false };
        await state.acceptGate;
        if (state.acceptFailure)
          return Response.json({ error: { code: "service_unavailable" } }, { status: 503 });
        if (state.session?.user.id === responseSession.user.id) state.session = responseSession;
        return Response.json(responseSession);
      }
      if (path === "/auth/email-verification/confirm") {
        if (state.confirmConflict) {
          state.confirmConflict = false;
          state.current = { ...TERMS_DOCUMENT, id: NEW_ID, version: "2.0", publication_number: 2 };
          return Response.json({ error: { code: "terms_changed" } }, { status: 409 });
        }
        return Response.json({ message: "Compte confirmé." });
      }
      if (path === "/horses") {
        if (state.horseRequires) {
          state.session = { ...state.session!, terms_acceptance_required: true };
          return Response.json({ error: { code: "terms_acceptance_required" } }, { status: 403 });
        }
        return Response.json({
          items: [],
          total: 0,
          all_total: 0,
          offset: Number(url.searchParams.get("offset")),
          limit: 25,
        });
      }
      if (path === "/admin/terms" && method === "GET")
        return Response.json({
          items: [...state.documents.values()],
          offset: Number(url.searchParams.get("offset")),
          limit: 25,
          total: state.documents.size,
        });
      if (path === "/admin/terms" && method === "POST") {
        await state.saveGate;
        if (state.saveFailure)
          return Response.json({ error: { code: "service_unavailable" } }, { status: 503 });
        const saved = {
          ...TERMS_DOCUMENT,
          ...body,
          id: NEW_ID,
          revision: 1,
          published_at: null,
          publication_number: null,
        } as TermsDocument;
        state.documents.set(saved.id, saved);
        return Response.json(saved, { status: 201 });
      }
      if (path.startsWith("/admin/terms/") && path.endsWith("/publish")) {
        const id = path.split("/")[3]!;
        const previous = state.documents.get(id)!;
        const saved = {
          ...previous,
          published_at: "2026-10-16T12:00:00Z",
          publication_number: 2,
          revision: previous.revision + 1,
        };
        state.documents.set(id, saved);
        state.current = saved;
        if (saved.requires_acceptance)
          state.session = { ...state.session!, terms_acceptance_required: true };
        return Response.json(saved);
      }
      if (path.startsWith("/admin/terms/") && method === "PUT") {
        if (state.saveFailure)
          return Response.json({ error: { code: "terms_draft_changed" } }, { status: 409 });
        const id = path.split("/")[3]!;
        const saved = {
          ...state.documents.get(id)!,
          ...body,
          revision: Number(body!.revision) + 1,
        } as TermsDocument;
        state.documents.set(id, saved);
        return Response.json(saved);
      }
      if (path.startsWith("/admin/terms/") || path.startsWith("/terms/")) {
        const id = path.split("/").at(-1)!;
        const document = state.documents.get(id);
        return document
          ? Response.json(document)
          : Response.json({ error: { code: "terms_not_found" } }, { status: 404 });
      }
      throw new Error(`Route inattendue : ${path}`);
    }),
  );
  return { state, calls };
}

/** Fournir un cache inspectable pour vérifier les transitions de compte et de droits. */
function renderApp(path: string) {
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

describe("Acceptation des CGU", () => {
  it("exige une case décochée puis transmet la version affichée à la confirmation du compte", async () => {
    window.history.replaceState({}, "", `/verifier-email#token=${TOKEN}`);
    const api = server(null);
    renderApp(`/verifier-email#token=${TOKEN}`);
    const user = userEvent.setup();
    const checkbox = await screen.findByRole("checkbox", { name: /J’accepte les conditions/ });
    expect(checkbox).not.toBeChecked();
    await user.type(screen.getByLabelText("Mot de passe", { exact: true }), PASSWORD);
    await user.type(screen.getByLabelText("Confirmer le mot de passe"), PASSWORD);
    expect(screen.getByRole("button", { name: "Confirmer mon compte" })).toBeDisabled();
    expect(api.calls.some((call) => call.path.endsWith("/confirm"))).toBe(false);
    await user.click(checkbox);
    await user.click(screen.getByRole("button", { name: "Confirmer mon compte" }));
    await screen.findByRole("heading", { name: "Votre email est vérifié." });
    expect(api.calls.find((call) => call.path.endsWith("/confirm"))?.body).toEqual({
      token: TOKEN,
      password: PASSWORD,
      terms_version_id: TERMS_DOCUMENT.id,
      accepted: true,
    });
  });

  it("recharge un texte remplacé sans conserver l'accord précédent ni perdre le mot de passe", async () => {
    window.history.replaceState({}, "", `/verifier-email#token=${TOKEN}`);
    const api = server(null);
    api.state.confirmConflict = true;
    renderApp(`/verifier-email#token=${TOKEN}`);
    const user = userEvent.setup();
    await screen.findByRole("checkbox", { name: /J’accepte les conditions/ });
    await user.type(screen.getByLabelText("Mot de passe", { exact: true }), PASSWORD);
    await user.type(screen.getByLabelText("Confirmer le mot de passe"), PASSWORD);
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Confirmer mon compte" }));
    const replacement = await screen.findByRole("checkbox", { name: /version 2.0/ });
    expect(replacement).not.toBeChecked();
    expect(screen.getByLabelText("Mot de passe", { exact: true })).toHaveValue(PASSWORD);
    await user.click(replacement);
    await user.click(screen.getByRole("button", { name: "Confirmer mon compte" }));
    await screen.findByRole("heading", { name: "Votre email est vérifié." });
    expect(
      api.calls.filter((call) => call.path.endsWith("/confirm")).at(-1)?.body?.terms_version_id,
    ).toBe(NEW_ID);
  });

  it("bloque la confirmation sans texte publié et permet de reprendre une lecture en panne", async () => {
    window.history.replaceState({}, "", `/verifier-email#token=${TOKEN}`);
    const api = server(null);
    api.state.termsFailure = true;
    renderApp(`/verifier-email#token=${TOKEN}`);
    const user = userEvent.setup();
    await screen.findByRole("button", { name: "Recharger les CGU" });
    api.state.termsFailure = false;
    api.state.current = null;
    await user.click(screen.getByRole("button", { name: "Recharger les CGU" }));
    await screen.findByText(/Les CGU ne sont pas encore publiées/);
    expect(screen.getByRole("button", { name: "Confirmer mon compte" })).toBeDisabled();
    // Un ancien lien doit pouvoir être repris dans le même onglet. L'adresse
    // affichée ne contient déjà plus le secret initial du fragment.
    api.state.current = TERMS_DOCUMENT;
    await user.click(screen.getByRole("button", { name: "Vérifier à nouveau" }));
    expect(await screen.findByRole("checkbox")).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Confirmer mon compte" })).toBeDisabled();
  });

  it("redirige une session existante et attend la preuve serveur avant de rouvrir le carnet", async () => {
    const api = server();
    let finish: (() => void) | undefined;
    api.state.acceptGate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    renderApp("/mes-chevaux");
    const user = userEvent.setup();
    await screen.findByRole("heading", { name: "Accepter les conditions d’utilisation" });
    expect(api.calls.some((call) => call.path === "/horses")).toBe(false);
    await user.click(await screen.findByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Accepter les CGU" }));
    await screen.findByRole("button", { name: "Acceptation en cours…" });
    expect(screen.queryByRole("heading", { name: "Mes chevaux" })).not.toBeInTheDocument();
    await act(async () => {
      finish?.();
    });
    await screen.findByRole("heading", { name: "Mes chevaux" });
    expect(api.calls.find((call) => call.path === "/auth/terms/accept")?.body).toEqual({
      terms_version_id: TERMS_DOCUMENT.id,
      accepted: true,
    });
  });

  it("réagit au refus des CGU sur une session déjà ouverte et conserve la connexion", async () => {
    const api = server({ ...SESSION, terms_acceptance_required: false });
    api.state.horseRequires = true;
    const client = renderApp("/mes-chevaux");
    await screen.findByRole("heading", { name: "Accepter les conditions d’utilisation" });
    expect(client.getQueryData<AuthSession>(SESSION_QUERY_KEY)?.user.id).toBe(OWNER);
    expect(client.getQueryData<AuthSession>(SESSION_QUERY_KEY)?.terms_acceptance_required).toBe(
      true,
    );
  });

  it("ne restaure pas un ancien compte si sa réponse d'accord arrive après un changement d'identité", async () => {
    const api = server();
    let finish: (() => void) | undefined;
    api.state.acceptGate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const client = renderApp("/accepter-cgu");
    const user = userEvent.setup();
    await screen.findByRole("checkbox");
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Accepter les CGU" }));
    await screen.findByRole("button", { name: "Acceptation en cours…" });
    api.state.session = {
      ...SESSION,
      user: { ...SESSION.user, id: OTHER, display_name: "Autre compte" },
    };
    await act(async () => {
      await client.invalidateQueries({ queryKey: SESSION_QUERY_KEY });
    });
    await act(async () => {
      finish?.();
    });
    await waitFor(() =>
      expect(client.getQueryData<AuthSession>(SESSION_QUERY_KEY)?.user.id).toBe(OTHER),
    );
  });

  it("rend le texte archivé accessible connecté et affiche le balisage comme du texte", async () => {
    const api = server();
    api.state.documents.set(TERMS_DOCUMENT.id, {
      ...TERMS_DOCUMENT,
      content: "<script>document.body.remove()</script>\nUn texte à consulter.",
    });
    renderApp(`/cgu/${TERMS_DOCUMENT.id}`);
    expect(await screen.findByText(/document.body.remove/)).toBeInTheDocument();
    expect(document.querySelector("article script")).toBeNull();
    expect(screen.getByRole("link", { name: "Consulter la version actuelle" })).toBeInTheDocument();
  });

  it("affiche les preuves du compte avec un lien vers chaque texte exact", async () => {
    const api = server();
    api.state.acceptances = [
      {
        terms_version_id: TERMS_DOCUMENT.id,
        version: "1.0",
        accepted_at: "2026-10-16T11:00:00Z",
        channel: "web",
        context: "registration",
      },
    ];
    renderApp("/mon-compte/cgu");
    expect(await screen.findByRole("link", { name: "CGU version 1.0" })).toHaveAttribute(
      "href",
      `/cgu/${TERMS_DOCUMENT.id}`,
    );
    expect(screen.getByText(/Acceptées le/)).toBeInTheDocument();
  });
});

describe("Administration des CGU", () => {
  const ADMIN = {
    ...SESSION,
    user: { ...SESSION.user, role: "admin" as const },
    terms_acceptance_required: false,
  };

  it.each(["Fermer", "Annuler", "Échap"])(
    "ferme la création de version par %s sans écriture",
    async (action) => {
      const api = server(ADMIN);
      renderApp("/admin/cgu");
      const user = userEvent.setup();
      const trigger = await screen.findByRole("button", { name: "Créer une version" });
      await user.click(trigger);
      const dialog = screen.getByRole("dialog", { name: "Créer une version" });
      expect(screen.getByLabelText("Numéro de version")).toHaveFocus();
      await user.type(screen.getByLabelText("Numéro de version"), "Brouillon");
      if (action === "Échap") fireEvent(dialog, new Event("cancel", { cancelable: true }));
      else await user.click(within(dialog).getByRole("button", { name: action }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(dialog).not.toHaveAttribute("open");
      expect(trigger).toHaveFocus();
      expect(api.calls.some((call) => call.method === "POST")).toBe(false);
    },
  );

  it("garde la modale pendant l'enregistrement et conserve la saisie en cas de panne", async () => {
    const api = server(ADMIN);
    let release!: () => void;
    api.state.saveGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    api.state.saveFailure = true;
    renderApp("/admin/cgu/nouvelle");
    const user = userEvent.setup();
    const dialog = await screen.findByRole("dialog", { name: "Créer une version" });
    await user.type(screen.getByLabelText("Numéro de version"), "2.0");
    await user.type(screen.getByLabelText("Résumé des changements"), "Brouillon fictif");
    await user.type(screen.getByLabelText("Texte des CGU"), "Texte conservé");
    await user.click(screen.getByRole("button", { name: "Enregistrer le brouillon" }));
    expect(within(dialog).getByRole("button", { name: "Fermer" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Annuler" })).toBeDisabled();
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(dialog).toHaveAttribute("open");
    await act(async () => {
      release();
    });
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByLabelText("Texte des CGU")).toHaveValue("Texte conservé");
    expect(dialog).toHaveAttribute("open");
    expect(api.calls.filter((call) => call.method === "POST")).toHaveLength(1);
    expect(api.calls.some((call) => call.path.endsWith("/publish"))).toBe(false);
  });

  it("copie une version publiée dans une modale de création", async () => {
    const api = server(ADMIN);
    renderApp(`/admin/cgu/${TERMS_DOCUMENT.id}`);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("link", { name: "Préparer une nouvelle version" }));
    const dialog = screen.getByRole("dialog", { name: "Créer une version" });
    expect(screen.getByLabelText("Texte des CGU")).toHaveValue(TERMS_DOCUMENT.content);
    expect(screen.getByLabelText("Numéro de version")).toHaveValue("");
    await user.click(within(dialog).getByRole("button", { name: "Annuler" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Créer une version" })).toBeInTheDocument();
    expect(api.calls.some((call) => call.method === "POST")).toBe(false);
  });

  it("crée un brouillon, prévisualise le texte et exige une confirmation avant publication", async () => {
    const api = server(ADMIN);
    renderApp("/admin/cgu");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Créer une version" }));
    expect(screen.getByRole("dialog", { name: "Créer une version" })).toHaveAttribute("open");
    await user.type(screen.getByLabelText("Numéro de version"), "2.0");
    await user.type(
      screen.getByLabelText("Résumé des changements"),
      "Nouvelles règles de partage.",
    );
    await user.type(screen.getByLabelText("Texte des CGU"), "Texte fictif de la nouvelle version.");
    await user.click(screen.getByRole("button", { name: "Prévisualiser" }));
    expect(
      screen.getByText("Texte fictif de la nouvelle version.", { selector: ".terms-document" }),
    ).toBeInTheDocument();
    expect(api.calls.some((call) => call.path.endsWith("/publish"))).toBe(false);
    await user.click(screen.getByRole("button", { name: "Enregistrer le brouillon" }));
    const publish = await screen.findByRole("button", { name: "Publier les CGU" });
    expect(publish).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: /J’ai vérifié le texte/ }));
    await user.click(publish);
    await screen.findByRole("link", { name: "Version 2.0" });
    expect(screen.getByRole("heading", { name: "Administration" })).toBeInTheDocument();
    expect(api.calls.find((call) => call.path === `/admin/terms/${NEW_ID}/publish`)?.body).toEqual({
      revision: 1,
    });
    expect(api.state.current?.requires_acceptance).toBe(true);
  });

  it("conserve le brouillon local en cas de conflit et propose de relire la révision courante", async () => {
    const api = server(ADMIN);
    api.state.documents.set(NEW_ID, {
      ...TERMS_DOCUMENT,
      id: NEW_ID,
      version: "2.0",
      published_at: null,
      publication_number: null,
      revision: 1,
    });
    api.state.saveFailure = true;
    renderApp(`/admin/cgu/${NEW_ID}`);
    const user = userEvent.setup();
    const textarea = await screen.findByLabelText("Texte des CGU");
    await user.type(textarea, " Modification locale.");
    await user.click(screen.getByRole("button", { name: "Enregistrer le brouillon" }));
    await screen.findByRole("button", { name: "Recharger le brouillon" });
    expect(textarea).toHaveValue(TERMS_DOCUMENT.content + " Modification locale.");
    expect(screen.queryByRole("button", { name: "Publier les CGU" })).not.toBeInTheDocument();
  });

  it("fige une publication et réserve l'éditeur aux administrateurs", async () => {
    server(ADMIN);
    renderApp(`/admin/cgu/${TERMS_DOCUMENT.id}`);
    await screen.findByText(/Cette version publiée est archivée/);
    expect(screen.queryByLabelText("Texte des CGU")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Préparer une nouvelle version" })).toBeInTheDocument();
  });

  it("refuse l'accès direct aux versions administratives pour un compte ordinaire", async () => {
    const api = server();
    renderApp("/admin/cgu");
    await screen.findByRole("heading", { name: "Accès réservé" });
    expect(api.calls.some((call) => call.path.startsWith("/admin/terms"))).toBe(false);
  });
});
