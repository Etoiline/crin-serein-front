/**
 * Partager les contrôles de saisie d'un nouveau mot de passe entre les parcours.
 * La longueur porte sur les points de code Unicode après NFC, comme le backend.
 * Les règles de mots courants et de lien à l'email restent appliquées par l'API.
 */
export function passwordError(password: string, confirmation: string): string | null {
  const length = Array.from(password.normalize("NFC")).length;
  if (length < 15 || length > 128)
    return "Le mot de passe doit contenir entre 15 et 128 caractères.";
  if (password !== confirmation) return "Les deux mots de passe doivent être identiques.";
  return null;
}
