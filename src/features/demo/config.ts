/**
 * Activer la présentation de démonstration au build, sans remplacer les droits API.
 * Ces identifiants sont publics et réservés au compte synthétique de la base démo.
 */
export const DEMO_EMAIL = "demo@crinserein.etoiline.dev";
export const DEMO_PASSWORD = "Balade au pre fictif 2026!";

/** Lire le réglage au moment du rendu permet aussi d'exercer les deux modes en test. */
export function isDemoMode(): boolean {
  return import.meta.env.VITE_DEMO_MODE === "true";
}
