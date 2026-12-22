/**
 * Lancer le navigateur dans le réseau de Caddy, sans serveur Vite ni port hôte.
 * La boucle locale désigne le conteneur web. Garder une origine fixe empêche
 * d'envoyer les données de l'essai à une instance configurée dans un .env local.
 */
import { defineConfig } from "@playwright/test";

// Le lanceur fournit cette valeur aux seuls processus de préparation et de
// test. Refuser un lancement isolé avant toute requête vers un serveur local.
if (!process.env.CRIN_E2E_ADMIN_PASSWORD) {
  throw new Error("Lancez les tests via scripts/verify_ci.py --e2e depuis le backend.");
}

export default defineConfig({
  testDir: ".",
  // Séparer les scénarios réseau des *.test.ts et *.spec.ts détectés par Vitest.
  testMatch: "**/*.e2e.ts",
  // Une exécution part d'une base vierge. Rejouer une inscription sur cette
  // même base masquerait l'étape qui a échoué et réutiliserait les anciens emails.
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  // Le lien de vérification est à usage unique. Ne conserver ni capture des
  // formulaires ni archive du trafic. Docker retire le répertoire avec le test.
  outputDir: "/tmp/crin-playwright",
  reporter: [["list", { printSteps: true }]],
  use: {
    baseURL: "http://127.0.0.1:8080",
    browserName: "chromium",
    locale: "fr-FR",
    trace: "off",
    screenshot: "off",
    video: "off",
  },
});
