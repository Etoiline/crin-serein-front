/**
 * Contrôler le code TypeScript, les règles des hooks React et les exports compatibles HMR.
 *
 * Les règles de hooks détectent les erreurs de dépendances et d'ordre d'appel dans les
 * composants. La configuration distingue le code navigateur des fichiers d'outillage ; les
 * résultats générés ne doivent pas être analysés comme des sources à maintenir.
 */
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig(
  { ignores: ["dist/**", "coverage/**", "node_modules/**"] },
  {
    files: ["**/*.{ts,tsx}"],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    languageOptions: { globals: globals.browser },
    rules: {
      // Séparer les imports de types des valeurs réellement nécessaires à l'exécution.
      "@typescript-eslint/consistent-type-imports": "error",
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    extends: [reactHooks.configs.flat.recommended],
    plugins: { "react-refresh": reactRefresh },
    rules: { "react-refresh/only-export-components": ["error", { allowConstantExport: true }] },
  },
  {
    files: ["*.config.{ts,mjs}"],
    languageOptions: { globals: globals.node },
  },
);
