/**
 * Configurer le développement, la prévisualisation du build et les tests.
 * Les deux serveurs Vite relaient /api sur l'origine de la page pour que le
 * navigateur transmette le cookie de session avec les formulaires. Caddy
 * assure séparément ce rôle pour le déploiement.
 *
 * Le mode de test partage les transformations React avec le développement, puis ajoute
 * jsdom et les fixtures communes. Les réglages de proxy vivent dans le processus Vite ; la
 * cible réseau interne n'a pas vocation à être recopiée dans le code livré au navigateur.
 */
import { lstatSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { loadEnv, type ServerOptions } from "vite";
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

  // Partager explicitement le relais et les en-têtes entre les deux serveurs.
  // Le contrôle CSRF compare aussi le port. Refuser un port occupé évite de
  // servir une application dont les lectures passent mais les écritures échouent.
  const localServer = {
    host: "127.0.0.1",
    strictPort: true,
    // Protéger également les pages ouvertes depuis un lien de confirmation par
    // email lorsque le build est relu en local.
    headers: {
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
    },
    proxy: {
      // Retirer uniquement le segment /api. Un chemin tel que /api-autre
      // appartient au routeur React. changeOrigin adapte Host à la cible
      // tout en conservant l'Origin du navigateur pour le contrôle de l'API.
      "^/api(?:/|$)": {
        target: apiTarget,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api(?=\/|$)/, "") || "/",
      },
    },
  } satisfies ServerOptions;

  return {
    plugins: [react()],
    // Ces ports correspondent aux origines locales déclarées par le backend.
    server: { ...localServer, port: 5174 },
    preview: { ...localServer, port: 4174 },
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
