/**
 * Activer la présentation de démonstration au build, sans remplacer les droits API.
 * Ces identifiants sont publics et réservés au compte synthétique de la base démo.
 *
 * La comparaison exige la chaîne exacte true, car les variables Vite sont des chaînes de
 * compilation. Modifier une variable du conteneur après le build ne recompile pas ce
 * JavaScript ; l'API conserve son propre réglage de démonstration.
 */
export const DEMO_EMAIL = "demo@crinserein.etoiline.dev";
/**
 * Fournir la valeur publique du compte synthétique pour le parcours de démonstration.
 * Elle ne doit pas servir de mot de passe à un compte personnel ou à un service d'infrastructure.
 */
export const DEMO_PASSWORD = "Balade au pre fictif 2026!";

/** Lire le réglage au moment du rendu permet aussi d'exercer les deux modes en test. */
export function isDemoMode(): boolean {
  return import.meta.env.VITE_DEMO_MODE === "true";
}
