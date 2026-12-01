/**
 * Configurer le serveur web local, le relais /api et l'environnement des tests.
 * Le navigateur reste sur l'origine Vite pour ses pages et ses formulaires : le
 * proxy transmet les demandes au backend et retire seulement le préfixe /api.
 * Ce serveur de développement ne remplace pas la configuration HTTPS et les
 * en-têtes du serveur qui hébergera le build en production.
 *
 * Le mode de test partage les transformations React avec le développement, puis ajoute
 * jsdom et les fixtures communes. Les réglages de proxy vivent dans le processus Vite ; la
 * cible réseau interne n'a pas vocation à être recopiée dans le code livré au navigateur.
 */
import react from "@vitejs/plugin-react";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

export default defineConfig(({ mode }) => {
  // Le préfixe API_ charge seulement les réglages du relais côté serveur Vite.
  // API_PROXY_TARGET ne doit pas devenir un secret ou une URL envoyée au navigateur ;
  // seules les variables préfixées VITE_ sont destinées au code applicatif compilé.
  const environment = loadEnv(mode, process.cwd(), "API_");
  const apiTarget = environment.API_PROXY_TARGET || "http://127.0.0.1:8001";

  return {
    plugins: [react()],
    server: {
      // Protéger les pages portant momentanément un fragment de lien email : pas
      // de Referer sortant, pas d'interprétation MIME devinée ni d'inclusion en iframe.
      // Ces en-têtes devront aussi être définis par l'hébergement de production.
      headers: {
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
      },
      // Garder un port distinct d'AionFit et échouer clairement s'il est déjà occupé.
      host: "127.0.0.1",
      port: 5174,
      strictPort: true,
      // La frontière après /api exclut un chemin ressemblant, tel que /api-autre.
      // changeOrigin concerne l'hôte de destination du relais ; la protection CSRF
      // conserve l'origine réelle du formulaire contrôlée par FastAPI.
      proxy: {
        "^/api(?:/|$)": {
          target: apiTarget,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api(?=\/|$)/, "") || "/",
        },
      },
    },
    // preview sert le build local pour une relecture ; il ne constitue pas le serveur
    // de production et ne reprend pas automatiquement le proxy du mode dev.
    preview: {
      host: "127.0.0.1",
      port: 4174,
      strictPort: true,
    },
    // jsdom fournit le DOM aux parcours React. Les mocks sont nettoyés entre tests
    // afin qu'une session ou un refus fictif ne se propage pas au scénario suivant.
    test: {
      environment: "jsdom",
      setupFiles: ["./src/test/setup.ts"],
      clearMocks: true,
      restoreMocks: true,
    },
  };
});
