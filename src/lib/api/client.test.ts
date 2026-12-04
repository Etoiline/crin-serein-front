/**
 * Vérifier les refus de capacité de l'API et du proxy sans afficher leur contenu brut.
 *
 * Les réponses d'erreur peuvent provenir de FastAPI ou du relais, avec du JSON ou un autre
 * contenu. Les tests vérifient la traduction en erreur publique et la préservation des
 * signaux de saturation, sans afficher la réponse technique brute.
 */
import { describe, expect, it, vi } from "vitest";

import {
  EXPORT_REQUEST_TIMEOUT_MS,
  postApiBlob,
  REQUEST_TIMEOUT_MS,
  requestApiJson,
  SESSION_EXPIRED_EVENT,
} from "./client";

describe("Limites HTTP et traitements occupés", () => {
  it.each([
    ["data_export_busy", 503, "Un export est déjà en cours. Patientez un instant puis réessayez."],
    [
      "data_export_timed_out",
      503,
      "La préparation de l’export a pris trop de temps. Réessayez plus tard.",
    ],
    [
      "data_export_too_large",
      413,
      "Le volume dépasse la limite de cet export. Contactez le support pour obtenir vos données.",
    ],
  ])(
    "explique le refus d’export %s sans afficher le message serveur",
    async (code, status, message) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
          Response.json(
            { error: { code, message: "Texte privé du serveur" } },
            { status: Number(status) },
          ),
        ),
      );
      await expect(requestApiJson("POST", "/auth/data-export", {})).rejects.toMatchObject({
        status,
        code,
        message,
      });
    },
  );

  it.each([true, false])(
    "borne tout le téléchargement ZIP, fin normale : %s",
    async (completed) => {
      vi.useFakeTimers();
      const zip = await new Response("zip", {
        headers: { "Content-Type": "application/zip" },
      }).blob();
      let downloadSignal: AbortSignal | undefined;
      let finish = () => {};
      const fetch = vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith("/auth/csrf")) return Response.json({ csrf_token: "a".repeat(43) });
        const response = new Response("", { headers: { "Content-Type": "application/zip" } });
        downloadSignal = init?.signal ?? undefined;
        vi.spyOn(response, "blob").mockImplementation(
          () =>
            new Promise<Blob>((resolve, reject) => {
              finish = () => resolve(zip);
              downloadSignal?.addEventListener("abort", () =>
                reject(new DOMException("Annulé", "AbortError")),
              );
            }),
        );
        return response;
      });
      vi.stubGlobal("fetch", fetch);
      const pending = postApiBlob("/auth/data-export", { current_password: "fictif" });
      // Attacher aussi le refus avant d'avancer l'horloge évite un rejet non observé.
      const result = completed
        ? expect(pending).resolves.toMatchObject({ size: 3 })
        : expect(pending).rejects.toMatchObject({
            message: "La connexion au service Crin Serein a échoué.",
          });
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS + 1);
      expect(downloadSignal?.aborted).toBe(false);
      if (completed) finish();
      else await vi.advanceTimersByTimeAsync(EXPORT_REQUEST_TIMEOUT_MS);
      await result;
      expect(downloadSignal?.aborted).toBe(!completed);
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(vi.getTimerCount()).toBe(0);
    },
  );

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
