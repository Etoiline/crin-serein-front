/**
 * Vérifier qu'une erreur ou une donnée en cache ne peut pas annoncer une fausse disponibilité.
 *
 * Le composant est monté avec TanStack Query pour exercer attente, panne, reprise et
 * données précédentes. Les assertions portent sur le message de disponibilité visible, car
 * un résultat mémorisé ne prouve pas qu'une nouvelle vérification a réussi.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ApiStatus } from "./ApiStatus";

/** Isoler le cache et désactiver ses reprises automatiques pour maîtriser les scénarios réseau. */
function renderStatus() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(
    <QueryClientProvider client={client}>
      <ApiStatus />
    </QueryClientProvider>,
  );
}

describe("État de connexion affiché", () => {
  it("reste en chargement jusqu'à confirmation du service", async () => {
    let resolveResponse: ((response: Response) => void) | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(
        () =>
          new Promise<Response>((resolve) => {
            resolveResponse = resolve;
          }),
      ),
    );
    renderStatus();

    expect(screen.getByRole("status")).toHaveTextContent("Vérification de la connexion en cours");
    expect(screen.queryByText("Le service est disponible.")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Actualiser" })).toBeDisabled();

    if (!resolveResponse) throw new Error("La vérification doit avoir démarré.");
    resolveResponse(Response.json({ status: "ready", database: "ok" }));
    expect(await screen.findByText("Le service est disponible.")).toBeInTheDocument();
  });

  it("présente l'erreur puis permet une nouvelle tentative réussie", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ detail: "Unavailable" }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ status: "ready", database: "ok" }));
    vi.stubGlobal("fetch", fetchMock);
    renderStatus();

    expect(await screen.findByRole("alert")).toHaveTextContent("momentanément indisponible");
    expect(screen.queryByText("Le service est disponible.")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Réessayer" }));

    expect(await screen.findByText("Le service est disponible.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("refuse une disponibilité quand le serveur renvoie une réponse incorrecte", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(Response.json({ status: "ok" })),
    );
    renderStatus();

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText("Le service est disponible.")).not.toBeInTheDocument();
  });

  it("ne conserve pas l'état disponible si une actualisation échoue", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(Response.json({ status: "ready", database: "ok" }))
        .mockResolvedValueOnce(Response.json({ detail: "Unavailable" }, { status: 503 })),
    );
    renderStatus();

    expect(await screen.findByText("Le service est disponible.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Actualiser" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("momentanément indisponible");
    expect(screen.queryByText("Le service est disponible.")).not.toBeInTheDocument();
  });
});
