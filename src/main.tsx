/** Monter l'application et ses fournisseurs communs dans la racine HTML. */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./app/App";
import { AppProviders } from "./app/AppProviders";
import "./styles/global.css";

const root = document.getElementById("root");
if (root === null) {
  throw new Error("La racine HTML de Crin Serein est absente.");
}

createRoot(root).render(
  <StrictMode>
    <AppProviders>
      <App />
    </AppProviders>
  </StrictMode>,
);
