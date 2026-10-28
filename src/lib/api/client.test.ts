/** Vérifier les refus de capacité de l'API et du proxy sans afficher leur contenu brut. */
import { describe, expect, it, vi } from "vitest";

import { requestApiJson, SESSION_EXPIRED_EVENT } from "./client";

describe("Limites HTTP et traitements occupés", () => {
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

  it("explique une vérification occupée sans annoncer une expiration de session", async () => {
    const expired = vi.fn();
    window.addEventListener(SESSION_EXPIRED_EVENT, expired);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json(
          { error: { code: "password_processing_busy", message: "Texte privé du serveur" } },
          { status: 503, headers: { "Retry-After": "1" } },
        ),
      ),
    );
    try {
      await expect(requestApiJson("POST", "/auth/login", {})).rejects.toMatchObject({
        status: 503,
        code: "password_processing_busy",
        retryAfter: 1,
        message:
          "La vérification des mots de passe est occupée. Patientez un instant puis réessayez.",
      });
      expect(expired).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(SESSION_EXPIRED_EVENT, expired);
    }
  });
});
