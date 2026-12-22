/**
 * Vérifier les deux destinations de Caddy et l'authentification du relais.
 * Les requêtes HTTP de ce test ont leur propre contexte, sans les cookies
 * du navigateur qui s'inscrit. Elles ne changent aucune donnée métier.
 */
import { expect, test } from "@playwright/test";

test("Caddy distingue le site, les contrôles de santé et les routes de l’API", async ({
  request,
}) => {
  const site = await request.get("/health");
  expect(site.status()).toBe(200);
  expect(await site.text()).toBe("ok");

  // Le préfixe doit être retiré exactement une fois. Le JSON de disponibilité
  // prouve aussi que l'API peut joindre la base après les migrations.
  const ready = await request.get("/api/health/ready");
  expect(ready.status()).toBe(200);
  expect(await ready.json()).toEqual({ status: "ready", database: "ok" });

  // Le repli vers index.html est réservé aux pages React. Une route API
  // inconnue doit conserver le code HTTP et le format d'erreur du serveur.
  const missing = await request.get("/api/introuvable");
  expect(missing.status()).toBe(404);
  expect(missing.headers()["content-type"]).toContain("application/json");
});

test("l’API exige le relais pour consulter l’état des inscriptions", async ({ request }) => {
  // Les routes de santé sont volontairement publiques. Choisir une route
  // protégée par le relais pour détecter aussi un secret oublié côté API.
  const path = "/auth/registration-status";
  const direct = await request.get(`http://api:8000${path}`);
  expect(direct.status()).toBe(403);
  expect(await direct.json()).toMatchObject({ error: { code: "proxy_required" } });

  // Le proxy remplace ces deux valeurs, même lorsqu'un client les fournit.
  // L'état des inscriptions peut évoluer avec la publication des premières CGU.
  const proxied = await request.get(`/api${path}`, {
    headers: { "X-Crin-Proxy": "invalide", "X-Crin-Client-IP": "invalide" },
  });
  expect(proxied.status()).toBe(200);
  expect(proxied.headers()).not.toHaveProperty("x-crin-proxy");
  expect(["terms_unavailable", "open"]).toContain((await proxied.json()).status);
});
