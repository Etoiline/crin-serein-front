/**
 * Vérifier les refus de capacité de l'API et du proxy sans afficher leur contenu brut.
 *
 * Les réponses d'erreur peuvent provenir de FastAPI ou du relais, avec du JSON ou un autre
 * contenu. Les tests vérifient la traduction en erreur publique et la préservation des
 * signaux de saturation, sans afficher la réponse technique brute.
 */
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

  it.each([
    ["request_processing_busy", "Le service est occupé. Patientez un instant puis réessayez."],
    [
      "account_busy",
      "Une opération est en cours sur votre compte. Patientez un instant puis réessayez.",
    ],
  ])("permet de reprendre après un refus %s sans fermer la session", async (code, message) => {
    const expired = vi.fn();
    window.addEventListener(SESSION_EXPIRED_EVENT, expired);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json(
          { error: { code, message: "Texte privé du serveur" } },
          { status: 503, headers: { "Retry-After": "1" } },
        ),
      ),
    );
    try {
      await expect(requestApiJson("POST", "/auth/login", {})).rejects.toMatchObject({
        status: 503,
        code,
        message,
        retryAfter: 1,
      });
      expect(expired).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(SESSION_EXPIRED_EVENT, expired);
    }
  });

  it.each(["api", "proxy"])("explique un délai d’envoi dépassé émis par %s", async (source) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        source === "api"
          ? Response.json(
              { error: { code: "request_body_timeout", message: "Texte privé" } },
              { status: 408 },
            )
          : new Response("Texte brut du proxy", { status: 408 }),
      ),
    );
    await expect(requestApiJson("POST", "/horses", {})).rejects.toMatchObject({
      status: 408,
      code: "request_body_timeout",
      message:
        "L’envoi de la demande a pris trop de temps. Vérifiez votre connexion puis réessayez.",
    });
  });
});
