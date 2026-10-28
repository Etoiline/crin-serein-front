/** Vérifier les refus de capacité de l'API et du proxy sans afficher leur contenu brut. */
import { describe, expect, it, vi } from "vitest";

import { requestApiJson } from "./client";

describe("Limites HTTP et traitement des photos", () => {
  it.each(["api", "proxy"])("explique un refus 413 émis par %s", async (source) => {
    const response =
      source === "api"
        ? Response.json(
            { error: { code: "request_too_large", message: "Texte privé du serveur" } },
            { status: 413 },
          )
        : new Response("Texte brut du proxy", { status: 413 });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => response),
    );
    await expect(requestApiJson("POST", "/horses", { name: "Essai" })).rejects.toMatchObject({
      status: 413,
      code: "request_too_large",
      message: "La demande est trop volumineuse. Réduisez la taille des fichiers puis réessayez.",
    });
  });

  it("explique une conversion occupée et conserve le délai de reprise", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json(
          { error: { code: "photo_processing_busy", message: "Texte privé du serveur" } },
          { status: 503, headers: { "Retry-After": "1" } },
        ),
      ),
    );
    await expect(requestApiJson("PUT", "/horses/essai", { name: "Essai" })).rejects.toMatchObject({
      status: 503,
      code: "photo_processing_busy",
      retryAfter: 1,
      message: "Le traitement des photos est occupé. Patientez un instant puis réessayez.",
    });
  });
});
