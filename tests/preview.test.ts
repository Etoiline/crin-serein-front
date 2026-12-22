/**
 * Exercer le serveur de prévisualisation de Vite avec une API HTTP éphémère.
 * Les tests des composants simulent fetch. Ici, une vraie requête doit franchir
 * le relais avec son origine, son cookie et son jeton CSRF fictifs intacts.
 */
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadConfigFromFile, preview } from "vite";
import { expect, onTestFinished, test, vi } from "vitest";

const host = "127.0.0.1";

test("la prévisualisation sert le build et relaie les formulaires avec leur origine", async () => {
  // Les tests précèdent le build dans pnpm validate. Un index temporaire permet
  // de contrôler le repli des routes React sans toucher au dist/ du développeur.
  const dist = mkdtempSync(join(tmpdir(), "crin-preview-"));
  onTestFinished(() => rmSync(dist, { recursive: true, force: true }));
  writeFileSync(join(dist, "index.html"), "<main>Crin Serein</main>");

  const api = createServer((request, response) => {
    response.setHeader("Content-Type", "application/json");
    response.setHeader("Set-Cookie", "session=test; Path=/; HttpOnly");
    response.end(
      JSON.stringify({
        path: request.url,
        method: request.method,
        origin: request.headers.origin,
        cookie: request.headers.cookie,
        csrf: request.headers["x-csrf-token"],
      }),
    );
  });
  api.listen(0, host);
  await once(api, "listening");
  onTestFinished(() => api[Symbol.asyncDispose]());
  const address = api.address();
  if (!address || typeof address === "string") throw new Error("Port de l’API introuvable");
  const target = `http://${host}:${address.port}`;
  vi.stubEnv("API_PROXY_TARGET", target);
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });

  // Vérifier les ports déclarés avant de demander au système un port libre.
  // Une session pnpm dev ou pnpm preview déjà ouverte ne doit pas gêner la CI.
  const loaded = await loadConfigFromFile(
    { command: "serve", mode: "production", isPreview: true },
    resolve("vite.config.ts"),
  );
  if (!loaded) throw new Error("Configuration de Vite introuvable");
  const { server, preview: options } = loaded.config;
  expect(server).toMatchObject({ host, port: 5174, strictPort: true });
  expect(options).toMatchObject({ host, port: 4174, strictPort: true });
  expect(options?.proxy).toEqual(server?.proxy);
  expect(Object.values(options?.proxy ?? {})).toContainEqual(expect.objectContaining({ target }));

  const web = await preview({
    ...loaded.config,
    configFile: false,
    build: { outDir: dist },
    preview: { ...options, port: 0 },
    logLevel: "silent",
  });
  onTestFinished(() => web.close());
  const listener = web.httpServer.address();
  if (!listener || typeof listener === "string") throw new Error("Port de Vite introuvable");
  const origin = `http://${host}:${listener.port}`;

  // Le préfixe proche /api-autre doit rester une route du frontend.
  const page = await fetch(`${origin}/api-autre`, { headers: { Accept: "text/html" } });
  expect(await page.text()).toContain("<main>Crin Serein</main>");
  expect(page.headers.get("referrer-policy")).toBe("no-referrer");
  expect(page.headers.get("x-content-type-options")).toBe("nosniff");
  expect(page.headers.get("x-frame-options")).toBe("DENY");

  const result = await fetch(`${origin}/api/auth/logout?source=preview`, {
    method: "POST",
    headers: {
      Origin: origin,
      Cookie: "session=test",
      "X-CSRF-Token": "test",
      "Content-Type": "application/json",
    },
    body: "{}",
  });
  expect(await result.json()).toEqual({
    path: "/auth/logout?source=preview",
    method: "POST",
    origin,
    cookie: "session=test",
    csrf: "test",
  });
  expect(result.headers.get("set-cookie")).toBe("session=test; Path=/; HttpOnly");
}, 15000);
