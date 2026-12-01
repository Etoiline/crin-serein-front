/**
 * Vérifier les réponses réelles attendues, la confidentialité des erreurs et l'annulation réseau.
 *
 * Le transport reste celui de l'application et fetch fournit les réponses choisies par le
 * scénario. Les contrats incomplets, erreurs HTTP et annulations sont testés séparément
 * d'un vrai succès ready/database=ok.
 */
import { describe, expect, it, vi } from "vitest";

import { ApiError, REQUEST_TIMEOUT_MS } from "../../lib/api/client";
import { getApiReadiness } from "./api";

/** Simuler un réseau bloqué qui respecte réellement le signal d'annulation de fetch. */
function blockNetworkUntilAbort() {
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>((_input, options) => {
      const signal = options?.signal;
      if (!signal) throw new Error("Le client doit fournir un signal d'annulation.");
      return new Promise<Response>((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), {
          once: true,
        });
      });
    }),
  );
}

describe("Disponibilité de l'API", () => {
  it("accepte uniquement une réponse qui confirme la disponibilité", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ status: "ready", database: "ok" }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getApiReadiness()).resolves.toEqual({ status: "ready", database: "ok" });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/health/ready",
      expect.objectContaining({
        headers: { Accept: "application/json" },
        cache: "no-store",
      }),
    );
  });

  it("refuse une erreur HTTP sans lire ses détails internes", async () => {
    const response = Response.json(
      { detail: "private database connection detail" },
      { status: 503 },
    );
    const readBody = vi.spyOn(response, "json");
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(response));

    await expect(getApiReadiness()).rejects.toMatchObject({
      name: "ApiError",
      status: 503,
      message: "Le service Crin Serein est indisponible.",
    });
    expect(readBody).not.toHaveBeenCalled();
  });

  it.each([null, {}, { status: "ok" }, { status: "ready", database: "down" }])(
    "refuse une réponse HTTP 200 avec un contrat incorrect : %j",
    async (payload) => {
      vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(Response.json(payload)));
      await expect(getApiReadiness()).rejects.toBeInstanceOf(ApiError);
    },
  );

  it("refuse un corps non JSON sans annoncer que le service est disponible", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(new Response("<html>Unavailable</html>")),
    );
    await expect(getApiReadiness()).rejects.toBeInstanceOf(ApiError);
  });

  it("relaie l'annulation d'une requête qui n'est plus nécessaire", async () => {
    blockNetworkUntilAbort();
    const controller = new AbortController();
    const pending = getApiReadiness(controller.signal);
    const rejection = expect(pending).rejects.toMatchObject({ name: "AbortError" });

    controller.abort();
    await rejection;
  });

  it("interrompt une requête réseau bloquée après le délai prévu", async () => {
    vi.useFakeTimers();
    blockNetworkUntilAbort();
    const rejection = expect(getApiReadiness()).rejects.toBeInstanceOf(ApiError);

    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    await rejection;
  });
});
