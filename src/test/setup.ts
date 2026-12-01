/**
 * Installer les assertions DOM et isoler le navigateur simulé après chaque test.
 *
 * Les méthodes de dialogue simulées représentent seulement l'état ouvert dans jsdom, pas
 * l'intégralité du comportement d'un navigateur natif. Le nettoyage démonte les
 * composants, retire les globals simulés et restaure les minuteries réelles entre
 * scénarios.
 */
import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeAll, vi } from "vitest";

// jsdom ne fournit pas les méthodes de dialogue ; le navigateur garde leur rôle natif.
beforeAll(() => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.setAttribute("open", "");
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.removeAttribute("open");
      },
    },
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
