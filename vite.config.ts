/** Configurer le serveur local, le relais HTTP vers FastAPI et les tests React. */
import react from "@vitejs/plugin-react";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

export default defineConfig(({ mode }) => {
  // Ce paramètre reste côté serveur Vite ; seules les variables VITE_* vont au navigateur.
  const environment = loadEnv(mode, process.cwd(), "API_");
  const apiTarget = environment.API_PROXY_TARGET || "http://127.0.0.1:8001";

  return {
    plugins: [react()],
    server: {
      // Garder un port distinct d'AionFit et échouer clairement s'il est déjà occupé.
      host: "127.0.0.1",
      port: 5174,
      strictPort: true,
      proxy: {
        "^/api(?:/|$)": {
          target: apiTarget,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api(?=\/|$)/, "") || "/",
        },
      },
    },
    preview: {
      host: "127.0.0.1",
      port: 4174,
      strictPort: true,
    },
    test: {
      environment: "jsdom",
      setupFiles: ["./src/test/setup.ts"],
      clearMocks: true,
      restoreMocks: true,
    },
  };
});
