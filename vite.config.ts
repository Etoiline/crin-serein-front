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
import { lstatSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

/**
 * Vite sert public/ directement et le copie dans dist/ sans consulter les règles
 * Git ou Docker. Contrôler ce dossier avant de lancer Vite protège aussi un build
 * local effectué avec une sauvegarde non suivie ou une clé déposée par erreur.
 *
 * Les cinq chemins correspondent au favicon et aux portraits de remplacement
 * de HorsePhoto. Un lien pourrait désigner un fichier extérieur malgré son nom
 * autorisé. Vérifier le type des entrées sans ouvrir leur contenu.
 */
function verifyPublicAssets() {
  const root = resolve("public");
  const portraits = join(root, "horses");
  const expected = new Set([
    join(root, "favicon.svg"),
    join(portraits, "gelding.svg"),
    join(portraits, "mare.svg"),
    join(portraits, "stallion.svg"),
    join(portraits, "unknown.svg"),
  ]);

  if (!lstatSync(root).isDirectory()) throw new Error("public/ doit être un dossier sans lien.");
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    const path = join(entry.parentPath, entry.name);
    if (entry.isDirectory() && path === portraits) continue;
    if (!entry.isFile() || !expected.delete(path)) {
      // Éviter de recopier le nom d'un fichier potentiellement privé dans les journaux CI.
      throw new Error(
        "Fichier, dossier ou lien non autorisé dans public/. Vérifier les ressources.",
      );
    }
  }
  // Détecter aussi une exclusion Docker trop large avant de livrer des images manquantes.
  if (expected.size > 0) throw new Error("Une ressource SVG attendue manque dans public/.");
}

export default defineConfig(({ mode }) => {
  verifyPublicAssets();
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
      // L'API vérifie l'origine complète des formulaires, port compris. Si 5174
      // est occupé, changer de port en silence ferait échouer les écritures et
      // les liens reçus par email continueraient à viser l'ancienne adresse.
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
